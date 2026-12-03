import { BLE_PROTOCOL_CONSTANTS } from '../constants/ble-protocol';
import { BLE_CHARACTERISTICS } from '../constants/ble-uuids';
import { encodePacketChunks } from '../protocol/packet-encoder';
import { bleAuthenticationService } from '../security/ble-authentication.service';
import { createRandomNonceHex, secureMessageService } from '../security/secure-message.service';
import { bleStore } from '../state/ble.store';
import { BleModuleError } from '../types/ble.types';
import type { BleCommandResult, BleMessageType, BleProtocolMessage } from '../types/ble-command.types';
import { bleConnectionService } from './ble-connection.service';
import { bleNotificationService } from './ble-notification.service';

export interface BleTransportAdapter {
  writeCharacteristicBase64(charUuid: string, b64: string): Promise<void>;
  getPayloadLimit(): number;
  subscribeMessages(cb: (msg: BleProtocolMessage) => void): () => void;
}

const defaultAdapter: BleTransportAdapter = {
  writeCharacteristicBase64: (charUuid, b64) =>
    bleConnectionService.writeCharacteristicBase64(charUuid, b64),
  getPayloadLimit: () => bleConnectionService.getNegotiatedPayloadLimit(),
  subscribeMessages: (cb) => bleNotificationService.subscribeMessages(cb),
};

export interface QueuedSyncTask {
  deviceIdentifier: string;
  configVersion: number;
  payload: Record<string, unknown>;
}

export class BleCommandService {
  private readonly adapter: BleTransportAdapter;
  // Safe local queue holds ONLY idempotent configuration syncs — NEVER stale CHARGING_ON_REQUEST.
  private pendingConfigQueue: QueuedSyncTask[] = [];

  constructor(adapter: BleTransportAdapter = defaultAdapter) {
    this.adapter = adapter;
  }

  public getQueuedSyncTasks(): QueuedSyncTask[] {
    return [...this.pendingConfigQueue];
  }

  public async sendChargingSwitchCommand(input: {
    deviceIdentifier: string;
    action: 'ON' | 'OFF';
    commandId?: string;
    timeoutMs?: number;
  }): Promise<BleCommandResult> {
    const cmdId = input.commandId ?? `ble_${createRandomNonceHex(6)}`;
    const type: BleMessageType =
      input.action === 'ON' ? 'CHARGING_ON_REQUEST' : 'CHARGING_OFF_REQUEST';

    return this.executeAuthenticatedCommand({
      deviceIdentifier: input.deviceIdentifier,
      characteristicUuid: BLE_CHARACTERISTICS.COMMAND_REQUEST,
      type,
      cmdId,
      payload: { requestedState: input.action },
      expectedResponseTypes: ['CHARGING_STATE_RESPONSE', 'ERROR_RESPONSE'],
      timeoutMs: input.timeoutMs,
    });
  }

  public async requestDeviceStatus(deviceIdentifier: string): Promise<BleCommandResult> {
    return this.executeAuthenticatedCommand({
      deviceIdentifier,
      characteristicUuid: BLE_CHARACTERISTICS.COMMAND_REQUEST,
      type: 'DEVICE_STATUS_REQUEST',
      cmdId: `stat_${createRandomNonceHex(6)}`,
      payload: {},
      expectedResponseTypes: ['DEVICE_STATUS_RESPONSE', 'ERROR_RESPONSE'],
    });
  }

  public async syncAutomationConfig(input: {
    deviceIdentifier: string;
    configurationVersion: number;
    configPayload: Record<string, unknown>;
    queueIfOffline?: boolean;
  }): Promise<BleCommandResult> {
    const snap = bleStore.getSnapshot();
    if (
      snap.lastAppliedConfigVersion !== null &&
      input.configurationVersion < snap.lastAppliedConfigVersion
    ) {
      throw new BleModuleError(
        'SYNCHRONIZATION_FAILED',
        `Rejected older configuration v${input.configurationVersion}; controller already applied v${snap.lastAppliedConfigVersion}.`
      );
    }

    bleStore.update({
      lifecycleState: 'SYNCHRONIZING',
      pendingConfigVersion: input.configurationVersion,
      syncStatus: 'SYNCHRONIZING',
    });

    try {
      const res = await this.executeAuthenticatedCommand({
        deviceIdentifier: input.deviceIdentifier,
        characteristicUuid: BLE_CHARACTERISTICS.AUTOMATION_CONFIG,
        type: 'AUTOMATION_CONFIG_UPDATE',
        cmdId: `cfg_${input.configurationVersion}_${createRandomNonceHex(4)}`,
        cfgVer: input.configurationVersion,
        payload: input.configPayload,
        expectedResponseTypes: ['AUTOMATION_CONFIG_ACK', 'ERROR_RESPONSE'],
      });

      bleStore.update({
        lifecycleState: res.ok ? 'READY' : 'AUTHENTICATED',
        syncStatus: res.ok ? 'SYNCHRONIZED' : 'FAILED',
        ...(res.appliedConfigVersion !== undefined
          ? { lastAppliedConfigVersion: res.appliedConfigVersion }
          : {}),
      });
      return res;
    } catch (err) {
      if (input.queueIfOffline && err instanceof BleModuleError && err.code === 'DISCONNECTED') {
        this.pendingConfigQueue = this.pendingConfigQueue.filter(
          (q) => q.deviceIdentifier !== input.deviceIdentifier
        );
        this.pendingConfigQueue.push({
          deviceIdentifier: input.deviceIdentifier,
          configVersion: input.configurationVersion,
          payload: input.configPayload,
        });
      }
      bleStore.update({ syncStatus: 'FAILED' });
      throw err;
    }
  }

  public async sendFirmwareOtaFrame(input: {
    deviceIdentifier: string;
    type: 'OTA_MANIFEST' | 'OTA_CHUNK' | 'OTA_FINALIZE';
    cmdId: string;
    payload: Record<string, unknown>;
    timeoutMs?: number;
  }): Promise<BleCommandResult> {
    return this.executeAuthenticatedCommand({
      deviceIdentifier: input.deviceIdentifier,
      characteristicUuid: BLE_CHARACTERISTICS.COMMAND_REQUEST,
      type: input.type,
      cmdId: input.cmdId,
      payload: input.payload,
      expectedResponseTypes: ['OTA_STATUS_RESPONSE', 'ERROR_RESPONSE'],
      timeoutMs: input.timeoutMs ?? 8000,
    });
  }

  private async executeAuthenticatedCommand(input: {
    deviceIdentifier: string;
    characteristicUuid: string;
    type: BleMessageType;
    cmdId: string;
    cfgVer?: number;
    payload: Record<string, unknown>;
    expectedResponseTypes: BleMessageType[];
    timeoutMs?: number;
  }): Promise<BleCommandResult> {
    const session = await bleAuthenticationService.requireActiveSession(input.deviceIdentifier);
    const signed = secureMessageService.signMessage({
      type: input.type,
      cmdId: input.cmdId,
      deviceId: input.deviceIdentifier,
      cfgVer: input.cfgVer,
      payload: input.payload,
      sessionKeyHex: session.sessionKeyHex,
    });

    const chunks = encodePacketChunks(signed, this.adapter.getPayloadLimit());
    const timeoutMs = input.timeoutMs ?? BLE_PROTOCOL_CONSTANTS.COMMAND_ACK_TIMEOUT_MS;

    return new Promise<BleCommandResult>((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        unsub();
        reject(
          new BleModuleError(
            'COMMAND_TIMEOUT',
            `Controller did not confirm ${input.type} within ${timeoutMs}ms.`
          )
        );
      }, timeoutMs);

      const unsub = this.adapter.subscribeMessages((msg) => {
        if (settled) return;
        if (msg.cmdId !== input.cmdId) return;
        if (!input.expectedResponseTypes.includes(msg.type)) return;

        settled = true;
        clearTimeout(timer);
        unsub();

        const p = msg.payload as Record<string, unknown>;
        if (msg.type === 'ERROR_RESPONSE' || p.rejected === true) {
          resolve({
            ok: false,
            step: 'FAILED',
            commandId: input.cmdId,
            errorCode: typeof p.errorCode === 'string' ? p.errorCode : 'COMMAND_REJECTED',
            message:
              typeof p.message === 'string' ? p.message : 'Controller rejected the command.',
          });
          return;
        }

        const relay = p.relayState;
        const confirmedRelayState =
          relay === 'ON' || relay === 'OFF' || relay === 'FAULT' ? relay : undefined;
        const appliedConfigVersion =
          typeof p.appliedConfigVersion === 'number' ? p.appliedConfigVersion : undefined;

        resolve({
          ok: true,
          step: 'UI_UPDATE',
          commandId: input.cmdId,
          confirmedRelayState,
          appliedConfigVersion,
          message:
            confirmedRelayState !== undefined
              ? `Controller confirmed physical state: ${confirmedRelayState}.`
              : 'Controller acknowledged configuration.',
        });
      });

      void (async () => {
        try {
          for (const frame of chunks) {
            await this.adapter.writeCharacteristicBase64(input.characteristicUuid, frame);
          }
        } catch (err) {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          unsub();
          reject(
            err instanceof BleModuleError
              ? err
              : new BleModuleError('DISCONNECTED', 'BLE write failed during command transmission.')
          );
        }
      })();
    });
  }
}

export const bleCommandService = new BleCommandService();
