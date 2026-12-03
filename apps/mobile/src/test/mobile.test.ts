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

vi.mock('expo-battery', () => ({
  getBatteryLevelAsync: vi.fn(async () => -1),
  addBatteryLevelListener: vi.fn(() => ({ remove: () => {} })),
}));

vi.mock('expo-secure-store', () => ({
  getItemAsync: vi.fn(async () => null),
  setItemAsync: vi.fn(async () => undefined),
  deleteItemAsync: vi.fn(async () => undefined),
}));

import { createHelpService, createSupportService, resolveAnalyticsDateRange, SmartSwitchHttpClient } from '@smart-switch/shared-types';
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
});
