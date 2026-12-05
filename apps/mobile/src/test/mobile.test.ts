import { describe, expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({
  Platform: { OS: 'android', Version: 34 },
  PermissionsAndroid: {
    PERMISSIONS: {
      BLUETOOTH_SCAN: 'android.permission.BLUETOOTH_SCAN',
      BLUETOOTH_CONNECT: 'android.permission.BLUETOOTH_CONNECT',
      ACCESS_FINE_LOCATION: 'android.permission.ACCESS_FINE_LOCATION',
    },
    RESULTS: { GRANTED: 'granted' },
    requestMultiple: vi.fn(async () => ({})),
    request: vi.fn(async () => 'granted'),
  },
}));

vi.mock('react-native-ble-plx', () => ({
  BleManager: class {
    constructor() {
      throw new Error('Native BLE module unavailable in test runtime');
    }
  },
  State: { PoweredOn: 'PoweredOn' },
}));

const mockBatteryState = {
  UNKNOWN: 0,
  UNPLUGGED: 1,
  CHARGING: 2,
  FULL: 3,
};

const batteryMocks = vi.hoisted(() => ({
  isAvailableAsync: vi.fn(async () => true),
  getBatteryLevelAsync: vi.fn(async () => -1),
  getBatteryStateAsync: vi.fn(async () => 0),
  addBatteryLevelListener: vi.fn(() => ({ remove: vi.fn() })),
  addBatteryStateListener: vi.fn(() => ({ remove: vi.fn() })),
}));

vi.mock('expo-battery', () => ({
  BatteryState: {
    UNKNOWN: 0,
    UNPLUGGED: 1,
    CHARGING: 2,
    FULL: 3,
  },
  isAvailableAsync: batteryMocks.isAvailableAsync,
  getBatteryLevelAsync: batteryMocks.getBatteryLevelAsync,
  getBatteryStateAsync: batteryMocks.getBatteryStateAsync,
  addBatteryLevelListener: batteryMocks.addBatteryLevelListener,
  addBatteryStateListener: batteryMocks.addBatteryStateListener,
}));

vi.mock('expo-secure-store', () => ({
  getItemAsync: vi.fn(async () => null),
  setItemAsync: vi.fn(async () => undefined),
  deleteItemAsync: vi.fn(async () => undefined),
}));

vi.mock('expo-notifications', () => ({
  AndroidImportance: { DEFAULT: 3, HIGH: 4, MAX: 5 },
  setNotificationHandler: vi.fn(),
  setNotificationChannelAsync: vi.fn(async () => undefined),
  getPermissionsAsync: vi.fn(async () => ({ status: 'denied' })),
  requestPermissionsAsync: vi.fn(async () => ({ status: 'denied' })),
  getExpoPushTokenAsync: vi.fn(async () => ({ data: '' })),
  getDevicePushTokenAsync: vi.fn(async () => ({ data: '' })),
  addPushTokenListener: vi.fn(() => ({ remove: () => {} })),
  addNotificationResponseReceivedListener: vi.fn(() => ({ remove: () => {} })),
  getLastNotificationResponseAsync: vi.fn(async () => null),
}));

import {
  createFirmwareService,
  createHelpService,
  createSupportService,
  formatBatterySourceLabel,
  normalizeBatterySourceCategory,
  resolveAnalyticsDateRange,
  SmartSwitchHttpClient,
} from '@smart-switch/shared-types';
import { BleFirmwareTransferService } from '../modules/ble/services/ble-firmware.service';
import { createRandomNonceHex } from '../modules/ble/security/secure-message.service';
import { batteryService } from '../services/batteryService';
import { bluetoothService } from '../services/bluetoothService';
import { pushRegistrationService } from '../services/pushRegistrationService';
import { wifiProvisioningService } from '../services/wifiProvisioningService';

describe('SMART SWITCH Mobile Services', () => {
  it('refuses to simulate a fake BLE connection when native BLE is unavailable', async () => {
    const avail = await bluetoothService.checkBluetoothAvailability();
    expect(avail.ok).toBe(false);
    expect(avail.error).toMatch(/Expo Development Build/i);
  });

  it('requires active BLE connection before Wi-Fi provisioning and validates SSID', async () => {
    const empty = await wifiProvisioningService.provisionWifi({ ssid: '  ', password: 'secret' });
    expect(empty.ok).toBe(false);

    const noBle = await wifiProvisioningService.provisionWifi({ ssid: 'HomeNet', password: 'secret' });
    expect(noBle.ok).toBe(false);
    expect(noBle.message).toMatch(/Bluetooth/i);
  });

  it('reports battery as UNAVAILABLE instead of fabricating percentages when OS returns -1', async () => {
    const snap = await batteryService.readCurrentBattery();
    expect(snap.percentage).toBeNull();
    expect(snap.source).toBe('UNAVAILABLE');
  });

  it('returns BACKEND_NOT_CONFIGURED when API URL is empty rather than mocking responses', async () => {
    const client = new SmartSwitchHttpClient({
      baseUrl: '',
      getAccessToken: () => null,
    });
    const res = await client.request('/api/devices');
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe('BACKEND_NOT_CONFIGURED');
    }
  });

  it('resolves push notification tap targets and rejects empty push tokens honestly', async () => {
    const emptyRes = await pushRegistrationService.registerTokenWithBackend({
      expoPushToken: '   ',
    });
    expect(emptyRes.ok).toBe(false);
    expect(emptyRes.permissionStatus).toBe('unavailable');

    expect(
      pushRegistrationService.resolveTapTarget({ notificationId: 'n-123' })
    ).toEqual({ screen: 'NotificationDetail', params: { notificationId: 'n-123' } });

    expect(
      pushRegistrationService.resolveTapTarget({ severity: 'critical', deepLink: '/app/alerts' })
    ).toEqual({ screen: 'CriticalAlerts' });

    expect(
      pushRegistrationService.resolveTapTarget({ deepLink: '/app/control', deviceId: 'dev-9' })
    ).toEqual({ screen: 'ChargingControl', params: { deviceId: 'dev-9' } });
  });

  it('resolves analytics date presets with valid timezone boundaries', () => {
    const todayRange = resolveAnalyticsDateRange('TODAY', 'Asia/Kolkata');
    expect(todayRange.fromIso).toBeTruthy();
    expect(todayRange.toIso).toBeTruthy();
    expect(new Date(todayRange.toIso!).getTime()).toBeGreaterThan(new Date(todayRange.fromIso!).getTime());

    const customRange = resolveAnalyticsDateRange('CUSTOM', 'UTC', '2026-12-01', '2026-12-03');
    expect(customRange.fromIso).toBe('2026-12-01T00:00:00.000Z');
    expect(customRange.toIso).toBe('2026-12-03T23:59:59.999Z');
  });

  it('rejects empty support diagnostics/help calls honestly when backend API URL is unconfigured', async () => {
    const client = new SmartSwitchHttpClient({ baseUrl: '', getAccessToken: () => null });
    const sup = createSupportService(client);
    const help = createHelpService(client);
    const diagRes = await sup.getDeviceDiagnostics('dev-1');
    const helpRes = await help.search({ q: 'bluetooth' });
    expect(diagRes.ok).toBe(false);
    expect(helpRes.ok).toBe(false);
  });

  it('streams sequence-numbered BLE OTA frames (manifest -> chunks -> finalize) and rejects unconfigured API URLs', async () => {
    const sentFrames: string[] = [];
    const progressPct: number[] = [];
    const mockCmdService = {
      sendFirmwareOtaFrame: vi.fn(async (req: { type: string }) => {
        sentFrames.push(req.type);
        return { ok: true, step: 'CONTROLLER_ACKNOWLEDGEMENT', commandId: 'c1', message: 'ACK' };
      }),
    };

    const transferSvc = new BleFirmwareTransferService(mockCmdService as never);
    const binB64 = Buffer.from('SMARTSWITCH_BLE_DFU_TEST_IMAGE_PAYLOAD_1234567890').toString('base64');
    const result = await transferSvc.transferFirmwareOverBle({
      deviceIdentifier: 'SS-BLE-01',
      jobId: 'job-1',
      releaseId: 'rel-1',
      version: '1.2.0',
      checksumSha256: 'a'.repeat(64),
      signatureEd25519: 'sigB64',
      signingKeyId: 'key-1',
      securityEpoch: 1,
      binaryBase64: binB64,
      chunkRawSize: 64,
      onProgress: (p) => {
        progressPct.push(p.progressPercent);
      },
    });

    expect(result.completedTransfer).toBe(true);
    expect(result.controllerVerified).toBe(true);
    expect(sentFrames[0]).toBe('OTA_MANIFEST');
    expect(sentFrames[sentFrames.length - 1]).toBe('OTA_FINALIZE');
    expect(sentFrames.filter((t) => t === 'OTA_CHUNK').length).toBeGreaterThanOrEqual(1);
    expect(Math.max(...progressPct)).toBeLessThanOrEqual(90);

    // Chunk failure aborts cleanly without claiming completion
    const failingCmdService = {
      sendFirmwareOtaFrame: vi.fn(async (req: { type: string }) => {
        if (req.type === 'OTA_CHUNK') {
          return { ok: false, step: 'FAILED', commandId: 'c2', message: 'CRC_MISMATCH' };
        }
        return { ok: true, step: 'CONTROLLER_ACKNOWLEDGEMENT', commandId: 'c1', message: 'ACK' };
      }),
    };
    const failSvc = new BleFirmwareTransferService(failingCmdService as never);
    const failRes = await failSvc.transferFirmwareOverBle({
      deviceIdentifier: 'SS-BLE-01',
      jobId: 'job-2',
      releaseId: 'rel-1',
      version: '1.2.0',
      checksumSha256: 'a'.repeat(64),
      signatureEd25519: 'sigB64',
      signingKeyId: 'key-1',
      securityEpoch: 1,
      binaryBase64: binB64,
    });
    expect(failRes.completedTransfer).toBe(false);
    expect(failRes.controllerVerified).toBe(false);
    expect(failRes.error).toContain('CRC_MISMATCH');

    const client = new SmartSwitchHttpClient({ baseUrl: '', getAccessToken: () => null });
    const fwSvc = createFirmwareService(client);
    const checkRes = await fwSvc.checkDeviceUpdate('dev-1');
    expect(checkRes.ok).toBe(false);
  });

  it('requires WebCrypto CSPRNG for BLE nonces (fails closed rather than degrading to Math.random)', () => {
    const origCrypto = globalThis.crypto;
    try {
      const validNonce = createRandomNonceHex(12);
      expect(validNonce).toHaveLength(24);

      Object.defineProperty(globalThis, 'crypto', { value: undefined, configurable: true });
      expect(() => createRandomNonceHex(12)).toThrow(/CSPRNG_UNAVAILABLE/i);
    } finally {
      Object.defineProperty(globalThis, 'crypto', { value: origCrypto, configurable: true });
    }
  });

  it('reads valid MOBILE_LOCAL battery reading with charging state and cleans up subscriptions', async () => {
    expect(mockBatteryState.CHARGING).toBe(2);
    batteryMocks.isAvailableAsync.mockResolvedValueOnce(true);
    batteryMocks.getBatteryLevelAsync.mockResolvedValueOnce(0.82);
    batteryMocks.getBatteryStateAsync.mockResolvedValueOnce(mockBatteryState.CHARGING);

    const validSnap = await batteryService.readCurrentBattery();
    expect(validSnap.percentage).toBe(82);
    expect(validSnap.source).toBe('MOBILE_LOCAL');
    expect(validSnap.sourceCategory).toBe('MOBILE_LOCAL');
    expect(validSnap.sourceLabel).toBe('Mobile Phone (Local)');
    expect(validSnap.chargingState).toBe('charging');
    expect(validSnap.isValid).toBe(true);
    expect(validSnap.isStale).toBe(false);

    // Permission / API unavailability handling
    batteryMocks.isAvailableAsync.mockResolvedValueOnce(false);
    const unavailableSnap = await batteryService.readCurrentBattery();
    expect(unavailableSnap.percentage).toBeNull();
    expect(unavailableSnap.source).toBe('UNAVAILABLE');
    expect(unavailableSnap.isValid).toBe(false);

    // Subscription & cleanup
    const levelRemove = vi.fn();
    const stateRemove = vi.fn();
    batteryMocks.addBatteryLevelListener.mockReturnValueOnce({ remove: levelRemove });
    batteryMocks.addBatteryStateListener.mockReturnValueOnce({ remove: stateRemove });
    const unsub = batteryService.subscribeBatteryUpdates(() => undefined);
    unsub();
    expect(levelRemove).toHaveBeenCalledTimes(1);
    expect(stateRemove).toHaveBeenCalledTimes(1);

    expect(normalizeBatterySourceCategory('hardware_sensor')).toBe('DEVICE_HARDWARE');
    expect(formatBatterySourceLabel('OS_INTEGRATION')).toBe('OS Integration');
  });
});
