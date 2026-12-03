import { hmac } from '@noble/hashes/hmac';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';
import type { BleMessageType, BleProtocolMessage } from '../types/ble-command.types';
import { buildBleMessage } from '../protocol/packet-encoder';

export function computeBleHmacHex(sessionKeyHex: string, messageWithoutHmac: string): string {
  const mac = hmac(sha256, utf8ToBytes(sessionKeyHex), utf8ToBytes(messageWithoutHmac));
  return bytesToHex(mac);
}

export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length === 0 || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function createRandomNonceHex(byteLength = 12): string {
  const bytes = new Uint8Array(byteLength);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < byteLength; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return bytesToHex(bytes);
}

export const secureMessageService = {
  signMessage<TPayload extends Record<string, unknown>>(input: {
    type: BleMessageType;
    cmdId: string;
    deviceId: string;
    cfgVer?: number;
    payload: TPayload;
    sessionKeyHex: string;
    ts?: number;
  }): BleProtocolMessage<TPayload> {
    const nonce = createRandomNonceHex();
    const unsigned = buildBleMessage({
      type: input.type,
      cmdId: input.cmdId,
      deviceId: input.deviceId,
      cfgVer: input.cfgVer,
      nonce,
      payload: input.payload,
      ts: input.ts,
    });
    const canonical = `${unsigned.v}:${unsigned.type}:${unsigned.cmdId}:${unsigned.deviceId}:${unsigned.ts}:${unsigned.nonce}:${unsigned.crc32}`;
    const mac = computeBleHmacHex(input.sessionKeyHex, canonical);
    return { ...unsigned, hmac: mac };
  },

  verifyMessageHmac(msg: BleProtocolMessage, sessionKeyHex: string): boolean {
    if (!msg.hmac) return false;
    const canonical = `${msg.v}:${msg.type}:${msg.cmdId}:${msg.deviceId}:${msg.ts}:${msg.nonce}:${msg.crc32}`;
    const expected = computeBleHmacHex(sessionKeyHex, canonical);
    return constantTimeEqual(expected, msg.hmac);
  },
};
