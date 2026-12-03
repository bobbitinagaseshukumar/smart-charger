import { BLE_CHARACTERISTICS } from '../constants/ble-uuids';
import { BleModuleError } from '../types/ble.types';
import type { BleDeviceInfoPayload } from '../types/ble-device.types';
import { bleConnectionService } from './ble-connection.service';

function decodeBase64(b64: string): string {
  if (typeof atob === 'function') return atob(b64);
  return Buffer.from(b64, 'base64').toString('utf8');
}

export const bleDiscoveryService = {
  async readDeviceInfo(): Promise<BleDeviceInfoPayload> {
    const rawB64 = await bleConnectionService.readCharacteristicBase64(
      BLE_CHARACTERISTICS.DEVICE_INFO
    );
    if (!rawB64) {
      throw new BleModuleError('INVALID_PACKET', 'Device did not return DEVICE_INFO payload.');
    }
    try {
      const parsed = JSON.parse(decodeBase64(rawB64)) as Partial<BleDeviceInfoPayload>;
      if (!parsed.deviceIdentifier) {
        throw new Error('Missing deviceIdentifier');
      }
      return {
        deviceIdentifier: parsed.deviceIdentifier,
        model: parsed.model ?? 'SMART-SWITCH-GEN1',
        hardwareRevision: parsed.hardwareRevision ?? 'unknown',
        firmwareVersion: parsed.firmwareVersion ?? 'unknown',
        protocolVersion: parsed.protocolVersion ?? 1,
        maxMtuBytes: parsed.maxMtuBytes ?? 185,
      };
    } catch {
      throw new BleModuleError('INVALID_PACKET', 'Malformed DEVICE_INFO GATT response.');
    }
  },
};
