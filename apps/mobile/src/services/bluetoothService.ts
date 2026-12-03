import { State } from 'react-native-ble-plx';
import { BLE_CHARACTERISTICS, BLE_SERVICE_UUID } from '../modules/ble/constants/ble-uuids';
import { bleConnectionService } from '../modules/ble/services/ble-connection.service';
import { bleManagerService } from '../modules/ble/services/ble-manager.service';
import { bleScannerService } from '../modules/ble/services/ble-scanner.service';
import { bleStore } from '../modules/ble/state/ble.store';
import { BleModuleError } from '../modules/ble/types/ble.types';

export const SMART_SWITCH_BLE_SERVICE_UUID = BLE_SERVICE_UUID;
export const SMART_SWITCH_WIFI_CHAR_UUID = BLE_CHARACTERISTICS.WIFI_PROVISIONING;
export const SMART_SWITCH_CONTROL_CHAR_UUID = BLE_CHARACTERISTICS.COMMAND_REQUEST;
export const SMART_SWITCH_STATE_CHAR_UUID = BLE_CHARACTERISTICS.DEVICE_STATUS;

export interface DiscoveredBleDevice {
  id: string;
  name: string;
  rssi: number | null;
}

export interface BleResult<T> {
  ok: boolean;
  data?: T;
  error?: string;
}

/**
 * Facade delegating to the modular BLE architecture (`src/modules/ble/`)
 * to keep existing Wi-Fi provisioning and test contracts consistent without duplication.
 */
export const bluetoothService = {
  getConnectedDeviceId(): string | null {
    return bleStore.getSnapshot().connectedPeripheralId;
  },

  async requestPermissions(): Promise<BleResult<boolean>> {
    try {
      await bleManagerService.requestPlatformPermissions();
      return { ok: true, data: true };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof BleModuleError ? err.message : 'Bluetooth permission denied.',
      };
    }
  },

  async checkBluetoothAvailability(): Promise<BleResult<State>> {
    try {
      const state = await bleManagerService.ensureAdapterPoweredOn();
      return { ok: true, data: state };
    } catch (err) {
      return {
        ok: false,
        error:
          err instanceof BleModuleError
            ? err.message
            : 'Native Bluetooth module is unavailable in this runtime. Run an Expo Development Build on physical hardware.',
      };
    }
  },

  startScan(
    onDeviceFound: (device: DiscoveredBleDevice) => void,
    onError: (message: string) => void
  ): () => void {
    const seen = new Set<string>();
    const unsub = bleStore.subscribe((snap) => {
      for (const dev of snap.discoveredDevices) {
        if (!seen.has(dev.id)) {
          seen.add(dev.id);
          onDeviceFound({ id: dev.id, name: dev.name, rssi: dev.rssi });
        }
      }
    });
    void bleScannerService.startScan().catch((err) => {
      onError(err instanceof Error ? err.message : 'Bluetooth scan failed.');
    });
    return () => {
      unsub();
      bleScannerService.stopScan();
    };
  },

  async connectToDevice(deviceId: string): Promise<BleResult<DiscoveredBleDevice>> {
    try {
      const dev = await bleConnectionService.connect(deviceId);
      return {
        ok: true,
        data: { id: dev.id, name: dev.name ?? 'SMART SWITCH', rssi: dev.rssi },
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to connect via Bluetooth.',
      };
    }
  },

  async writeCharacteristicBase64(
    characteristicUuid: string,
    payloadBase64: string
  ): Promise<BleResult<void>> {
    try {
      await bleConnectionService.writeCharacteristicBase64(characteristicUuid, payloadBase64);
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Bluetooth characteristic write failed.',
      };
    }
  },

  async disconnect(): Promise<void> {
    await bleConnectionService.disconnect();
  },
};
