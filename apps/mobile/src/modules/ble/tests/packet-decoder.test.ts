import { describe, expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({ Platform: { OS: 'ios' }, PermissionsAndroid: {} }));
vi.mock('react-native-ble-plx', () => ({ BleManager: class {}, State: { PoweredOn: 'PoweredOn' } }));
vi.mock('expo-secure-store', () => ({
  getItemAsync: vi.fn(async () => null),
  setItemAsync: vi.fn(async () => undefined),
  deleteItemAsync: vi.fn(async () => undefined),
}));

import { buildBleMessage, encodePacketChunks } from '../protocol/packet-encoder';
import { BlePacketDecoder } from '../protocol/packet-decoder';
import { parseAndValidateBleTelemetry } from '../services/ble-notification.service';

describe('BLE Packet Decoder & Telemetry Validation', () => {
  it('reassembles out-of-order chunked BLE frames into a validated message', () => {
    const original = buildBleMessage({
      type: 'TELEMETRY_UPDATE',
      cmdId: 'tel_chunk_01',
      deviceId: 'sw_test_01',
      nonce: 'nonce_abc',
      payload: {
        relayState: 'ON',
        activeMode: 'AUTO_SOC',
        appliedConfigVersion: 2,
        outputVoltageV: 5.05,
        outputCurrentA: 1.85,
        temperatureC: 34.2,
        safetyLocked: false,
      },
    });

    const chunks = encodePacketChunks(original, 80);
    expect(chunks.length).toBeGreaterThan(1);

    const decoder = new BlePacketDecoder();
    // Feed in reverse order to verify out-of-order reassembly
    let decoded = null;
    for (let i = chunks.length - 1; i >= 0; i--) {
      const res = decoder.feedBase64Chunk(chunks[i]);
      if (i > 0) expect(res).toBeNull();
      else decoded = res;
    }

    expect(decoded).not.toBeNull();
    expect(decoded?.cmdId).toBe('tel_chunk_01');

    const telemetry = parseAndValidateBleTelemetry(decoded!);
    expect(telemetry?.outputVoltageV).toBe(5.05);
    // Phone battery % is never manufactured from USB V/I
    expect(telemetry?.batteryPercentage).toBeNull();
    expect(telemetry?.batterySource).toBe('UNAVAILABLE');
  });

  it('rejects malformed payloads and future-skewed telemetry timestamps', () => {
    const decoder = new BlePacketDecoder();
    expect(() => decoder.feedBase64Chunk(Buffer.from('NOT_A_VALID_FRAME').toString('base64'))).toThrow();
    expect(() => decoder.feedBase64Chunk(Buffer.from('{bad json').toString('base64'))).toThrow();

    const futureMsg = buildBleMessage({
      type: 'TELEMETRY_UPDATE',
      cmdId: 'tel_future_01',
      deviceId: 'sw_test_01',
      nonce: 'n1',
      ts: Date.now() + 60 * 60 * 1000,
      payload: { relayState: 'ON' },
    });
    expect(parseAndValidateBleTelemetry(futureMsg)).toBeNull();
  });
});
