import type { Subscription } from 'react-native-ble-plx';
import { BLE_CHARACTERISTICS, BLE_SERVICE_UUID } from '../constants/ble-uuids';
import { BlePacketDecoder } from '../protocol/packet-decoder';
import { secureMessageService } from '../security/secure-message.service';
import { sessionKeyService } from '../security/session-key.service';
import { bleStore } from '../state/ble.store';
import type { BleProtocolMessage } from '../types/ble-command.types';
import type { BleControllerTelemetry } from '../types/ble-telemetry.types';
import { bleConnectionService } from './ble-connection.service';

type MessageListener = (msg: BleProtocolMessage) => void;

export function parseAndValidateBleTelemetry(
  msg: BleProtocolMessage,
  nowMs: number = Date.now()
): BleControllerTelemetry | null {
  const p = msg.payload as Record<string, unknown>;
  if (!Number.isFinite(msg.ts) || msg.ts > nowMs + 5 * 60 * 1000) {
    return null;
  }

  const relayRaw = p.relayState;
  const relayState: BleControllerTelemetry['relayState'] =
    relayRaw === 'ON' || relayRaw === 'OFF' || relayRaw === 'FAULT' ? relayRaw : 'UNKNOWN';

  const v = typeof p.outputVoltageV === 'number' && p.outputVoltageV >= 0 ? p.outputVoltageV : null;
  const a = typeof p.outputCurrentA === 'number' && p.outputCurrentA >= 0 ? p.outputCurrentA : null;
  const t =
    typeof p.temperatureC === 'number' && p.temperatureC >= -40 && p.temperatureC <= 150
      ? p.temperatureC
      : null;

  return {
    deviceIdentifier: msg.deviceId,
    relayState,
    activeMode: typeof p.activeMode === 'string' ? p.activeMode : 'UNKNOWN',
    appliedConfigVersion: typeof p.appliedConfigVersion === 'number' ? p.appliedConfigVersion : 0,
    uptimeSeconds: typeof p.uptimeSeconds === 'number' && p.uptimeSeconds >= 0 ? p.uptimeSeconds : null,
    outputVoltageV: v,
    outputCurrentA: a,
    temperatureC: t,
    safetyLocked: Boolean(p.safetyLocked),
    faultCode: typeof p.faultCode === 'string' ? p.faultCode : null,
    faultReason: typeof p.faultReason === 'string' ? p.faultReason : null,
    // Controller electrical measurements never manufacture phone battery percentages.
    batteryPercentage: null,
    batterySource: 'UNAVAILABLE',
    reportedAtMs: msg.ts,
  };
}

class BleNotificationService {
  private readonly decoder = new BlePacketDecoder();
  private subscriptions: Subscription[] = [];
  private listeners = new Set<MessageListener>();

  public subscribeMessages(cb: MessageListener): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  public startListening(): void {
    this.stopListening();
    const device = bleConnectionService.getActiveDevice();
    if (!device) return;

    const chars = [
      BLE_CHARACTERISTICS.COMMAND_RESPONSE,
      BLE_CHARACTERISTICS.TELEMETRY_NOTIFY,
      BLE_CHARACTERISTICS.CONFIG_ACK,
      BLE_CHARACTERISTICS.SAFETY_FAULT_STATUS,
      BLE_CHARACTERISTICS.DEVICE_STATUS,
    ];

    for (const charUuid of chars) {
      const sub = device.monitorCharacteristicForService(
        BLE_SERVICE_UUID,
        charUuid,
        (error, characteristic) => {
          if (error || !characteristic?.value) return;
          void this.handleIncomingChunk(characteristic.value);
        }
      );
      this.subscriptions.push(sub);
    }
  }

  public async handleIncomingChunk(base64Chunk: string): Promise<BleProtocolMessage | null> {
    try {
      const msg = this.decoder.feedBase64Chunk(base64Chunk);
      if (!msg) return null;

      const session = await sessionKeyService.getValidSession(msg.deviceId);
      if (session && msg.hmac && !secureMessageService.verifyMessageHmac(msg, session.sessionKeyHex)) {
        bleStore.update({ lastError: 'Rejected BLE notification with invalid HMAC signature.' });
        return null;
      }

      if (
        msg.type === 'TELEMETRY_UPDATE' ||
        msg.type === 'DEVICE_STATUS_RESPONSE' ||
        msg.type === 'SAFETY_STATUS_UPDATE'
      ) {
        const telemetry = parseAndValidateBleTelemetry(msg);
        if (telemetry) {
          bleStore.update({
            telemetry,
            lastAppliedConfigVersion: telemetry.appliedConfigVersion,
            ...(telemetry.safetyLocked || telemetry.relayState === 'FAULT'
              ? { lifecycleState: 'HARDWARE_FAULT', lastError: telemetry.faultReason ?? 'Hardware fault reported.' }
              : {}),
          });
        }
      } else if (msg.type === 'AUTOMATION_CONFIG_ACK') {
        const applied = Number((msg.payload as Record<string, unknown>).appliedConfigVersion ?? 0);
        bleStore.update({
          lastAppliedConfigVersion: applied,
          syncStatus: 'SYNCHRONIZED',
        });
      }

      this.listeners.forEach((fn) => fn(msg));
      return msg;
    } catch (err) {
      bleStore.update({
        lastError: err instanceof Error ? err.message : 'Rejected malformed BLE packet.',
      });
      return null;
    }
  }

  public stopListening(): void {
    for (const sub of this.subscriptions) {
      sub.remove();
    }
    this.subscriptions = [];
    this.decoder.clear();
  }
}

export const bleNotificationService = new BleNotificationService();
