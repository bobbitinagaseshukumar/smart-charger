import { beforeEach, describe, expect, it, vi } from 'vitest';

const bleMocks = vi.hoisted(() => ({
  connectedDeviceId: 'ble-dev-1' as string | null,
  writeCharacteristicBase64: vi.fn(async () => ({ ok: true }) as { ok: true } | { ok: false; error?: string }),
}));

vi.mock('../services/bluetoothService', () => ({
  SMART_SWITCH_WIFI_CHAR_UUID: '7b4c0003-8f3d-4a91-9e12-1b6a9d22c001',
  bluetoothService: {
    getConnectedDeviceId: () => bleMocks.connectedDeviceId,
    writeCharacteristicBase64: bleMocks.writeCharacteristicBase64,
  },
}));

import {
  classifyWifiFailureMessage,
  wifiProvisioningService,
} from '../services/wifiProvisioningService';

describe('Wi-Fi Provisioning Service (BLE Simulated Fixture Tests)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    bleMocks.connectedDeviceId = 'ble-dev-1';
    bleMocks.writeCharacteristicBase64.mockResolvedValue({ ok: true });
  });

  it('rejects empty SSID and unsupported enterprise Wi-Fi security cleanly', async () => {
    const emptyRes = await wifiProvisioningService.provisionWifi({ ssid: '   ', password: 'secret' });
    expect(emptyRes.ok).toBe(false);
    expect(emptyRes.errorCode).toBe('EMPTY_SSID');

    const enterpriseRes = await wifiProvisioningService.provisionWifi({
      ssid: 'Corp8021X',
      password: 'secret',
      securityType: 'ENTERPRISE',
    });
    expect(enterpriseRes.ok).toBe(false);
    expect(enterpriseRes.errorCode).toBe('UNSUPPORTED_SECURITY');
  });

  it('classifies invalid password and unavailable network failures clearly', () => {
    expect(classifyWifiFailureMessage('BLE_AUTH_PASSWORD_WRONG').errorCode).toBe('INVALID_CREDENTIALS');
    expect(classifyWifiFailureMessage('SSID_UNAVAILABLE_NOT_FOUND').errorCode).toBe('NETWORK_UNAVAILABLE');
  });

  it('handles timeout and cancellation cleanly without marking connected', async () => {
    const abortController = new AbortController();
    abortController.abort();
    const cancelled = await wifiProvisioningService.provisionWifi({
      ssid: 'Home24G',
      password: 'password123',
      signal: abortController.signal,
    });
    expect(cancelled.ok).toBe(false);
    expect(cancelled.step).toBe('CANCELLED');

    bleMocks.writeCharacteristicBase64.mockImplementationOnce(
      () => new Promise(() => undefined)
    );
    const timedOut = await wifiProvisioningService.provisionWifi({
      ssid: 'Home24G',
      password: 'password123',
      timeoutMs: 25,
    });
    expect(timedOut.ok).toBe(false);
    expect(timedOut.step).toBe('TIMEOUT');
    expect(timedOut.wifiConnected).toBe(false);
    expect(timedOut.cloudConnected).toBe(false);
  });

  it('transmits WIFI_RESET frame over BLE when resetting stored device Wi-Fi credentials', async () => {
    const res = await wifiProvisioningService.resetWifiCredentials();
    expect(res.ok).toBe(true);
    expect(res.step).toBe('IDLE');
    expect(bleMocks.writeCharacteristicBase64).toHaveBeenCalledTimes(1);
  });
});
