import { describe, expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({ Platform: { OS: 'ios' }, PermissionsAndroid: {} }));
vi.mock('react-native-ble-plx', () => ({ BleManager: class {}, State: { PoweredOn: 'PoweredOn' } }));

import { BLE_SERVICE_UUID } from '../constants/ble-uuids';
import { isCompatibleSmartSwitchAdvertisement } from '../services/ble-scanner.service';
import { buildBleMessage, encodePacketChunks } from '../protocol/packet-encoder';

describe('BLE Device Filtering & Packet Encoder', () => {
  it('filters compatible SMART SWITCH peripherals and rejects unrelated BLE devices', () => {
    expect(
      isCompatibleSmartSwitchAdvertisement({
        name: 'Unknown Headset',
        serviceUUIDs: ['0000180d-0000-1000-8000-00805f9b34fb'],
      })
    ).toBe(false);

    expect(
      isCompatibleSmartSwitchAdvertisement({
        name: null,
        localName: null,
        serviceUUIDs: [BLE_SERVICE_UUID],
      })
    ).toBe(true);
  });

  it('encodes large payloads into multiple MTU-bounded Base64 chunks', () => {
    const msg = buildBleMessage({
      type: 'AUTOMATION_CONFIG_UPDATE',
      cmdId: 'cmd_enc_001',
      deviceId: 'sw_test_01',
      cfgVer: 4,
      nonce: 'nonce12345',
      payload: {
        mode: 'SCHEDULE',
        schedules: [
          { id: 's1', startTime: '22:00', endTime: '06:00', timezone: 'Asia/Kolkata' },
          { id: 's2', startTime: '13:00', endTime: '14:30', timezone: 'Asia/Kolkata' },
        ],
      },
    });

    const chunks = encodePacketChunks(msg, 90);
    expect(chunks.length).toBeGreaterThan(2);
    for (const c of chunks) {
      expect(Buffer.from(c, 'base64').toString('utf8')).toMatch(/^F\|/);
    }
  });
});
