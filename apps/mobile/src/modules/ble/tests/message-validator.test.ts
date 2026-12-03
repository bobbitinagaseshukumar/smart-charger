import { describe, expect, it } from 'vitest';
import { BleMessageValidator } from '../protocol/message-validator';
import { buildBleMessage } from '../protocol/packet-encoder';

describe('BLE Message Validator', () => {
  it('rejects unsupported protocol versions and tampered CRC32 checksums', () => {
    const validator = new BleMessageValidator();
    const valid = buildBleMessage({
      type: 'CHARGING_ON_REQUEST',
      cmdId: 'cmd_val_001',
      deviceId: 'sw_unit_01',
      nonce: 'n123',
      payload: { requestedState: 'ON' },
    });

    expect(() => validator.validate({ ...valid, v: 99 })).toThrow(/Unsupported BLE protocol version/i);
    expect(() => validator.validate({ ...valid, crc32: 'deadbeef' })).toThrow(/checksum mismatch/i);
  });

  it('rejects duplicate command IDs to prevent replay attacks', () => {
    const validator = new BleMessageValidator();
    const msg = buildBleMessage({
      type: 'CHARGING_OFF_REQUEST',
      cmdId: 'cmd_replay_01',
      deviceId: 'sw_unit_01',
      nonce: 'n456',
      payload: { requestedState: 'OFF' },
    });

    expect(validator.validate(msg).cmdId).toBe('cmd_replay_01');
    expect(() => validator.validate(msg)).toThrow(/Duplicate BLE command ID/i);
  });
});
