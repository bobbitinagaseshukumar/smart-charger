import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({ Platform: { OS: 'android', Version: 34 }, PermissionsAndroid: {} }));
vi.mock('react-native-ble-plx', () => ({ BleManager: class {}, State: { PoweredOn: 'PoweredOn' } }));
vi.mock('expo-secure-store', () => ({
  getItemAsync: vi.fn(async () => null),
  setItemAsync: vi.fn(async () => undefined),
  deleteItemAsync: vi.fn(async () => undefined),
}));

import { BLE_PROTOCOL_CONSTANTS } from '../constants/ble-protocol';
import { bleAuthenticationService } from '../security/ble-authentication.service';
import { secureMessageService } from '../security/secure-message.service';
import { BlePacketDecoder } from '../protocol/packet-decoder';
import { BleCommandService, type BleTransportAdapter } from '../services/ble-command.service';
import { bleStore } from '../state/ble.store';
import { bleReconnectionService } from '../services/ble-reconnection.service';
import { BleModuleError } from '../types/ble.types';
import type { BleProtocolMessage } from '../types/ble-command.types';

describe('BLE Authentication, Command Lifecycle, Sync & Simulated Hardware ACK', () => {
  beforeEach(async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-03T12:00:00.000Z'));
    await bleAuthenticationService.terminateSession('sw_sim_01');
    bleStore.update({
      lifecycleState: 'IDLE',
      lastAppliedConfigVersion: null,
      pendingConfigVersion: null,
      syncStatus: 'IDLE',
    });
  });

  afterEach(() => {
    bleReconnectionService.reset();
    vi.useRealTimers();
  });

  it('rejects unauthenticated commands and expires sessions deterministically', async () => {
    const adapter: BleTransportAdapter = {
      writeCharacteristicBase64: vi.fn(async () => undefined),
      getPayloadLimit: () => 185,
      subscribeMessages: () => () => {},
    };
    const svc = new BleCommandService(adapter);

    await expect(
      svc.sendChargingSwitchCommand({ deviceIdentifier: 'sw_sim_01', action: 'ON' })
    ).rejects.toThrow(/missing or expired/i);

    await bleAuthenticationService.establishAuthenticatedSession({
      deviceIdentifier: 'sw_sim_01',
      challengeNonce: 'chal_01',
      pairingSessionSecretHex: 'secret_hex_abc',
    });

    // Advance past 30-minute BLE session TTL
    vi.advanceTimersByTime(BLE_PROTOCOL_CONSTANTS.SESSION_TTL_MS + 1000);
    await expect(
      svc.sendChargingSwitchCommand({ deviceIdentifier: 'sw_sim_01', action: 'ON' })
    ).rejects.toThrow(/missing or expired/i);
  });

  it('completes authenticated ON command only after simulated controller confirmation and handles timeouts', async () => {
    const session = await bleAuthenticationService.establishAuthenticatedSession({
      deviceIdentifier: 'sw_sim_01',
      challengeNonce: 'chal_02',
      pairingSessionSecretHex: 'secret_hex_abc',
    });

    let notifyListener: ((msg: BleProtocolMessage) => void) | null = null;
    const decoder = new BlePacketDecoder();

    // Simulated BLE hardware transport fixture (NOT real physical hardware)
    const simulatedAdapter: BleTransportAdapter = {
      getPayloadLimit: () => 185,
      subscribeMessages: (cb) => {
        notifyListener = cb;
        return () => {
          notifyListener = null;
        };
      },
      writeCharacteristicBase64: async (_char, frame) => {
        const decoded = decoder.feedBase64Chunk(frame);
        if (decoded && notifyListener) {
          expect(secureMessageService.verifyMessageHmac(decoded, session.sessionKeyHex)).toBe(true);
          const ack = secureMessageService.signMessage({
            type: 'CHARGING_STATE_RESPONSE',
            cmdId: decoded.cmdId,
            deviceId: 'sw_sim_01',
            payload: { relayState: 'ON' },
            sessionKeyHex: session.sessionKeyHex,
          });
          notifyListener(ack);
        }
      },
    };

    const svc = new BleCommandService(simulatedAdapter);
    const res = await svc.sendChargingSwitchCommand({
      deviceIdentifier: 'sw_sim_01',
      action: 'ON',
    });
    expect(res.ok).toBe(true);
    expect(res.confirmedRelayState).toBe('ON');

    // Timeout simulation when controller does not reply
    const silentAdapter: BleTransportAdapter = {
      getPayloadLimit: () => 185,
      subscribeMessages: () => () => {},
      writeCharacteristicBase64: async () => undefined,
    };
    const silentSvc = new BleCommandService(silentAdapter);
    const pending = silentSvc.sendChargingSwitchCommand({
      deviceIdentifier: 'sw_sim_01',
      action: 'OFF',
      timeoutMs: 2000,
    });
    const assertion = expect(pending).rejects.toThrow(/did not confirm/i);
    await vi.advanceTimersByTimeAsync(2100);
    await assertion;
  });

  it('rejects older config sync versions and never queues stale ON commands when offline', async () => {
    await bleAuthenticationService.establishAuthenticatedSession({
      deviceIdentifier: 'sw_sim_01',
      challengeNonce: 'chal_03',
      pairingSessionSecretHex: 'secret_hex_abc',
    });
    bleStore.update({ lastAppliedConfigVersion: 5 });

    const offlineAdapter: BleTransportAdapter = {
      getPayloadLimit: () => 185,
      subscribeMessages: () => () => {},
      writeCharacteristicBase64: async () => {
        throw new BleModuleError('DISCONNECTED', 'No active Bluetooth connection.');
      },
    };

    const svc = new BleCommandService(offlineAdapter);

    // Reject older version
    await expect(
      svc.syncAutomationConfig({
        deviceIdentifier: 'sw_sim_01',
        configurationVersion: 4,
        configPayload: { start: 20, stop: 85 },
      })
    ).rejects.toThrow(/Rejected older configuration v4/i);

    // Offline safe config sync may queue
    await expect(
      svc.syncAutomationConfig({
        deviceIdentifier: 'sw_sim_01',
        configurationVersion: 6,
        configPayload: { start: 20, stop: 85 },
        queueIfOffline: true,
      })
    ).rejects.toThrow(/No active Bluetooth connection/i);
    expect(svc.getQueuedSyncTasks()).toHaveLength(1);

    // Offline CHARGING_ON_REQUEST must fail honestly and never queue
    await expect(
      svc.sendChargingSwitchCommand({ deviceIdentifier: 'sw_sim_01', action: 'ON' })
    ).rejects.toThrow(/No active Bluetooth connection/i);
    expect(svc.getQueuedSyncTasks()).toHaveLength(1);
  });
});
