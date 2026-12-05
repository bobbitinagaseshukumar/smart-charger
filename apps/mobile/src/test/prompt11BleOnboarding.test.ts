import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BLE_CHARACTERISTICS, BLE_SERVICE_UUID } from '@smart-switch/shared-types';

const rnMocks = vi.hoisted(() => ({
  permissionResult: 'denied' as 'granted' | 'denied',
  adapterState: 'PoweredOn' as 'PoweredOn' | 'PoweredOff',
  discoveredServices: [] as Array<{
    uuid: string;
    characteristics: () => Promise<Array<{ uuid: string }>>;
  }>,
  readIdentityBase64: Buffer.from('sw_other_charger_99', 'utf8').toString('base64'),
  cancelCount: 0,
}));

vi.mock('react-native', () => ({
  Platform: { OS: 'android', Version: 33 },
  PermissionsAndroid: {
    PERMISSIONS: {
      BLUETOOTH_SCAN: 'android.permission.BLUETOOTH_SCAN',
      BLUETOOTH_CONNECT: 'android.permission.BLUETOOTH_CONNECT',
      ACCESS_FINE_LOCATION: 'android.permission.ACCESS_FINE_LOCATION',
    },
    RESULTS: { GRANTED: 'granted', DENIED: 'denied' },
    requestMultiple: vi.fn(async () => ({
      'android.permission.BLUETOOTH_SCAN': rnMocks.permissionResult,
      'android.permission.BLUETOOTH_CONNECT': rnMocks.permissionResult,
    })),
    request: vi.fn(async () => rnMocks.permissionResult),
  },
}));

vi.mock('react-native-ble-plx', () => ({
  BleManager: class {
    async state() {
      return rnMocks.adapterState;
    }
    async connectToDevice(id: string) {
      const dev = {
        id,
        name: 'Simulated BLE Unit',
        mtu: 247,
        discoverAllServicesAndCharacteristics: async () => undefined,
        services: async () => rnMocks.discoveredServices,
        requestMTU: async () => dev,
        readCharacteristicForService: async () => ({
          value: rnMocks.readIdentityBase64,
        }),
        writeCharacteristicWithResponseForService: async () => undefined,
      };
      return dev;
    }
    onDeviceDisconnected() {
      return { remove: () => undefined };
    }
    async cancelDeviceConnection() {
      rnMocks.cancelCount += 1;
    }
    stopDeviceScan() {
      return undefined;
    }
  },
  State: { PoweredOn: 'PoweredOn', PoweredOff: 'PoweredOff' },
}));

vi.mock('expo-secure-store', () => ({
  getItemAsync: vi.fn(async () => null),
  setItemAsync: vi.fn(async () => undefined),
  deleteItemAsync: vi.fn(async () => undefined),
}));

import { bleConnectionService } from '../modules/ble/services/ble-connection.service';
import { bleManagerService } from '../modules/ble/services/ble-manager.service';
import { deviceProvisioning } from '../features/devices/services/deviceProvisioning';

describe('Prompt 11 — Mobile BLE Permission, GATT Validation & Provisioning Safety', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    rnMocks.cancelCount = 0;
    rnMocks.permissionResult = 'granted';
    rnMocks.adapterState = 'PoweredOn';
    await bleConnectionService.disconnect();
  });

  it('9. rejects BLE operations cleanly when Bluetooth permission is denied or adapter is OFF', async () => {
    rnMocks.permissionResult = 'denied';
    await expect(bleConnectionService.connect('ble-perm-1')).rejects.toMatchObject({
      code: 'PERMISSION_DENIED',
    });

    rnMocks.permissionResult = 'granted';
    rnMocks.adapterState = 'PoweredOff';
    await expect(bleManagerService.ensureAdapterPoweredOn()).rejects.toMatchObject({
      code: 'BLUETOOTH_UNAVAILABLE',
    });
  });

  it('10. disconnects and rejects unsupported BLE peripherals missing documented GATT service or characteristics', async () => {
    rnMocks.discoveredServices = [
      {
        uuid: '0000ffe0-0000-1000-8000-00805f9b34fb',
        characteristics: async () => [{ uuid: '0000ffe1-0000-1000-8000-00805f9b34fb' }],
      },
    ];
    await expect(bleConnectionService.connect('ble-wrong-service')).rejects.toMatchObject({
      code: 'UNSUPPORTED_PROTOCOL',
    });
    expect(rnMocks.cancelCount).toBe(1);

    // Documented service UUID present, but missing WIFI_PROVISIONING characteristic
    rnMocks.discoveredServices = [
      {
        uuid: BLE_SERVICE_UUID,
        characteristics: async () => [{ uuid: BLE_CHARACTERISTICS.DEVICE_IDENTITY }],
      },
    ];
    await expect(bleConnectionService.connect('ble-missing-char')).rejects.toMatchObject({
      code: 'UNSUPPORTED_PROTOCOL',
    });
    expect(rnMocks.cancelCount).toBe(2);
  });

  it('20. blocks sending Wi-Fi credentials to mismatched BLE device identity & releases lock on error', async () => {
    rnMocks.discoveredServices = [
      {
        uuid: BLE_SERVICE_UUID,
        characteristics: async () => [
          { uuid: BLE_CHARACTERISTICS.DEVICE_IDENTITY },
          { uuid: BLE_CHARACTERISTICS.WIFI_PROVISIONING },
          { uuid: BLE_CHARACTERISTICS.DEVICE_STATUS },
        ],
      },
    ];
    rnMocks.readIdentityBase64 = Buffer.from('sw_unexpected_unit', 'utf8').toString('base64');

    await bleConnectionService.connect('ble-valid-gatt');
    let pwd = 'SensitiveWifiPassword';
    await expect(
      deviceProvisioning.provisionWifiWithSession({
        expectedDeviceIdentifier: 'sw_expected_unit',
        ssid: 'Home24G',
        getPassword: () => pwd,
        clearPasswordMemory: () => {
          pwd = '';
        },
      })
    ).rejects.toMatchObject({ code: 'AUTHENTICATION_FAILED' });

    expect(pwd).toBe('');
    expect(bleConnectionService.isProvisioningActive()).toBe(false);
    expect(rnMocks.cancelCount).toBeGreaterThanOrEqual(1);
  });
});
