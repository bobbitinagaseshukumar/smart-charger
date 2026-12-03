import { BLE_PROTOCOL_CONSTANTS } from '../constants/ble-protocol';
import type { BleMessageType, BleProtocolMessage } from '../types/ble-command.types';
import { computeMessageChecksum } from './message-validator';

function toBase64Utf8(text: string): string {
  const encoded = encodeURIComponent(text).replace(/%([0-9A-F]{2})/g, (_, p1) =>
    String.fromCharCode(parseInt(p1, 16))
  );
  if (typeof btoa === 'function') return btoa(encoded);
  return Buffer.from(text, 'utf8').toString('base64');
}

export function buildBleMessage<TPayload extends Record<string, unknown>>(input: {
  type: BleMessageType;
  cmdId: string;
  deviceId: string;
  cfgVer?: number;
  nonce: string;
  payload: TPayload;
  ts?: number;
  hmac?: string;
}): BleProtocolMessage<TPayload> {
  const ts = input.ts ?? Date.now();
  const base = {
    v: BLE_PROTOCOL_CONSTANTS.SUPPORTED_PROTOCOL_VERSION,
    type: input.type,
    cmdId: input.cmdId,
    deviceId: input.deviceId,
    ...(input.cfgVer !== undefined ? { cfgVer: input.cfgVer } : {}),
    ts,
    nonce: input.nonce,
    payload: input.payload,
  };
  const crc32 = computeMessageChecksum(base);
  return {
    ...base,
    crc32,
    ...(input.hmac ? { hmac: input.hmac } : {}),
  };
}

/**
 * Encodes a BLE message into MTU-bounded base64 chunk frames:
 * Frame format: "F|<tag>|<index>|<total>|<utf8_slice>" -> Base64 for GATT write.
 */
export function encodePacketChunks(
  message: BleProtocolMessage,
  maxChunkBytes: number = BLE_PROTOCOL_CONSTANTS.DEFAULT_MAX_PAYLOAD_BYTES
): string[] {
  const serialized = JSON.stringify(message);
  const tag = message.cmdId.replace(/[^a-zA-Z0-9]/g, '').slice(-8) || 'msg00001';
  const bodySize = Math.max(40, maxChunkBytes - 28);
  const total = Math.max(1, Math.ceil(serialized.length / bodySize));
  const frames: string[] = [];

  for (let i = 0; i < total; i++) {
    const slice = serialized.slice(i * bodySize, (i + 1) * bodySize);
    const frameText = `F|${tag}|${i}|${total}|${slice}`;
    frames.push(toBase64Utf8(frameText));
  }

  return frames;
}
