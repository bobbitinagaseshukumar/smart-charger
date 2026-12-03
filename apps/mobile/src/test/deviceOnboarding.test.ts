import { describe, expect, it, vi } from 'vitest';

const bleMocks = vi.hoisted(() => ({
  connectedId: 'fixture-ble-device-1' as string | null,
  writeChar: vi.fn(async () => ({ ok: true })),
  disconnect: vi.fn(async () => undefined),
}));

vi.mock('react-native', () => ({
  Platform: { OS: 'ios', Version: '17.0' },
  PermissionsAndroid: { PERMISSIONS: {}, RESULTS: {} },
}));

vi.mock('react-native-ble-plx', () => ({
  BleManager: class {},
  State: { PoweredOn: 'PoweredOn' },
}));

vi.mock('expo-secure-store', () => ({
  getItemAsync: vi.fn(async () => null),
  setItemAsync: vi.fn(async () => undefined),
  deleteItemAsync: vi.fn(async () => undefined),
}));

vi.mock('../services/bluetoothService', () => ({
  SMART_SWITCH_WIFI_CHAR_UUID: '7b4c0006-8f2a-4c11-9d10-5a2e3f010000',
  bluetoothService: {
    getConnectedDeviceId: () => bleMocks.connectedId,
    writeCharacteristicBase64: bleMocks.writeChar,
    disconnect: bleMocks.disconnect,
  },
}));

import { deviceProvisioning } from '../features/devices/services/deviceProvisioning';

describe('Mobile Device Provisioning Protocol Fixture Tests', () => {
  it('clears Wi-Fi password from transient memory after BLE transmission (test fixture)', async () => {
    let transientPassword = 'SuperSecretWifiPassword123';
    const clearPasswordMemory = () => {
      transientPassword = '';
    };

    const res = await deviceProvisioning.provisionWifiWithSession({
      ssid: 'TestLabWiFi',
      getPassword: () => transientPassword,
      clearPasswordMemory,
    });

    expect(res.ok).toBe(true);
    expect(bleMocks.writeChar).toHaveBeenCalledTimes(1);
    expect(transientPassword).toBe('');
  });

  it('cleans up BLE transport cleanly when pairing is interrupted or cancelled', async () => {
    await deviceProvisioning.abortAndCleanup(null);
    expect(bleMocks.disconnect).toHaveBeenCalledTimes(1);
  });
});
