import { BLE_PROTOCOL_CONSTANTS } from '../constants/ble-protocol';
import { BleModuleError } from '../types/ble.types';
import type { BleMessageType, BleProtocolMessage } from '../types/ble-command.types';
import { computeCrc32Hex } from './checksum';
import { assertSupportedProtocolVersion } from './message-version';

const VALID_MESSAGE_TYPES = new Set<BleMessageType>([
  'DEVICE_INFO_REQUEST',
  'DEVICE_INFO_RESPONSE',
  'AUTH_CHALLENGE',
  'AUTH_RESPONSE',
  'DEVICE_STATUS_REQUEST',
  'DEVICE_STATUS_RESPONSE',
  'CHARGING_ON_REQUEST',
  'CHARGING_OFF_REQUEST',
  'CHARGING_STATE_RESPONSE',
  'AUTOMATION_CONFIG_UPDATE',
  'AUTOMATION_CONFIG_ACK',
  'TELEMETRY_UPDATE',
  'SAFETY_STATUS_UPDATE',
  'ERROR_RESPONSE',
  'HEARTBEAT',
]);

export function computeMessageChecksum(msg: Omit<BleProtocolMessage, 'crc32' | 'hmac'>): string {
  const canonical = JSON.stringify({
    v: msg.v,
    type: msg.type,
    cmdId: msg.cmdId,
    deviceId: msg.deviceId,
    cfgVer: msg.cfgVer ?? null,
    ts: msg.ts,
    nonce: msg.nonce,
    payload: msg.payload,
  });
  return computeCrc32Hex(canonical);
}

export class BleMessageValidator {
  private readonly seenCommandIds: string[] = [];

  public validate(raw: unknown): BleProtocolMessage {
    if (!raw || typeof raw !== 'object') {
      throw new BleModuleError('INVALID_PACKET', 'BLE packet must be a JSON object.');
    }

    const msg = raw as Partial<BleProtocolMessage>;
    assertSupportedProtocolVersion(msg.v);

    if (!msg.type || !VALID_MESSAGE_TYPES.has(msg.type)) {
      throw new BleModuleError('INVALID_PACKET', `Unknown BLE message type: ${String(msg.type)}`);
    }
    if (!msg.cmdId || typeof msg.cmdId !== 'string' || msg.cmdId.length < 4) {
      throw new BleModuleError('INVALID_PACKET', 'Missing or invalid command identifier.');
    }
    if (!msg.deviceId || typeof msg.deviceId !== 'string') {
      throw new BleModuleError('INVALID_PACKET', 'Missing device identifier.');
    }
    if (typeof msg.ts !== 'number' || !Number.isFinite(msg.ts)) {
      throw new BleModuleError('INVALID_PACKET', 'Invalid message timestamp.');
    }
    if (!msg.nonce || typeof msg.nonce !== 'string') {
      throw new BleModuleError('INVALID_PACKET', 'Missing message nonce.');
    }
    if (!msg.payload || typeof msg.payload !== 'object') {
      throw new BleModuleError('INVALID_PACKET', 'Missing message payload.');
    }
    if (!msg.crc32 || typeof msg.crc32 !== 'string') {
      throw new BleModuleError('INVALID_PACKET', 'Missing packet checksum.');
    }

    const expectedCrc = computeMessageChecksum({
      v: msg.v!,
      type: msg.type,
      cmdId: msg.cmdId,
      deviceId: msg.deviceId,
      cfgVer: msg.cfgVer,
      ts: msg.ts,
      nonce: msg.nonce,
      payload: msg.payload,
    });

    if (expectedCrc !== msg.crc32) {
      throw new BleModuleError('INVALID_PACKET', 'BLE packet CRC32 checksum mismatch.');
    }

    const dedupKey = `${msg.deviceId}:${msg.cmdId}`;
    if (this.seenCommandIds.includes(dedupKey)) {
      throw new BleModuleError('COMMAND_REJECTED', `Duplicate BLE command ID rejected: ${msg.cmdId}`);
    }

    this.seenCommandIds.push(dedupKey);
    if (this.seenCommandIds.length > BLE_PROTOCOL_CONSTANTS.DEDUP_CACHE_MAX_SIZE) {
      this.seenCommandIds.shift();
    }

    return msg as BleProtocolMessage;
  }

  public resetDedupCache() {
    this.seenCommandIds.length = 0;
  }
}
