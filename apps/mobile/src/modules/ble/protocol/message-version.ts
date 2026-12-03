import { BLE_PROTOCOL_CONSTANTS } from '../constants/ble-protocol';
import { BleModuleError } from '../types/ble.types';

export function assertSupportedProtocolVersion(version: unknown): number {
  if (typeof version !== 'number' || !Number.isInteger(version)) {
    throw new BleModuleError('INVALID_PACKET', 'Missing or invalid protocol version.', false);
  }
  if (version !== BLE_PROTOCOL_CONSTANTS.SUPPORTED_PROTOCOL_VERSION) {
    throw new BleModuleError(
      'UNSUPPORTED_PROTOCOL',
      `Unsupported BLE protocol version v${version}. Expected v${BLE_PROTOCOL_CONSTANTS.SUPPORTED_PROTOCOL_VERSION}.`,
      false
    );
  }
  return version;
}
