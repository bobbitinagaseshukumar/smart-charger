import { beforeEach, describe, expect, it, vi } from 'vitest';
import { computeHmacSignature } from '../../../utils/commandId.js';

const mockRepo = vi.hoisted(() => ({
  findDeviceWithCredentials: vi.fn(),
}));

vi.mock('../repositories/device-cloud.repository.js', () => ({
  deviceCloudRepository: mockRepo,
}));

vi.mock('../../../config/supabase.js', () => ({
  createSupabaseAdminClient: vi.fn(),
}));

import { deviceAuthService } from '../services/device-auth.service.js';

describe('Cloud Device Authentication (Simulated Hardware Fixtures)', () => {
  const fixedNowMs = new Date('2026-12-03T12:00:00.000Z').getTime();
  const deviceIdentifier = 'sw_cloud_001';
  const authHash = 'a'.repeat(64);

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('authenticates a claimed active device with valid timestamp and HMAC signature', async () => {
    mockRepo.findDeviceWithCredentials.mockResolvedValueOnce({
      device: {
        id: 'dev-uuid-1',
        owner_id: 'user-uuid-1',
        device_identifier: deviceIdentifier,
        device_status: 'active',
      },
      creds: { device_auth_hash: authHash, rotated_at: null },
    });

    const signature = computeHmacSignature(authHash, `${deviceIdentifier}:${fixedNowMs}`);
    const res = await deviceAuthService.authenticateHandshake(
      { deviceIdentifier, timestampMs: fixedNowMs, signature },
      fixedNowMs + 5000
    );

    expect(res).toEqual({
      authenticated: true,
      deviceId: 'dev-uuid-1',
      ownerId: 'user-uuid-1',
      deviceIdentifier,
      deviceAuthHash: authHash,
    });
  });

  it('rejects stale timestamps outside 5-minute clock skew window', async () => {
    const staleTs = fixedNowMs - 6 * 60 * 1000;
    const signature = computeHmacSignature(authHash, `${deviceIdentifier}:${staleTs}`);
    const res = await deviceAuthService.authenticateHandshake(
      { deviceIdentifier, timestampMs: staleTs, signature },
      fixedNowMs
    );

    expect(res).toEqual({ authenticated: false, reason: 'INVALID_TIMESTAMP' });
    expect(mockRepo.findDeviceWithCredentials).not.toHaveBeenCalled();
  });

  it('rejects OWNERSHIP_REVOKED and unclaimed devices cleanly', async () => {
    const signature = computeHmacSignature(authHash, `${deviceIdentifier}:${fixedNowMs}`);

    mockRepo.findDeviceWithCredentials.mockResolvedValueOnce({
      device: {
        id: 'dev-uuid-1',
        owner_id: 'user-uuid-1',
        device_identifier: deviceIdentifier,
        device_status: 'OWNERSHIP_REVOKED',
      },
      creds: { device_auth_hash: authHash, rotated_at: null },
    });
    expect(
      await deviceAuthService.authenticateHandshake(
        { deviceIdentifier, timestampMs: fixedNowMs, signature },
        fixedNowMs
      )
    ).toEqual({ authenticated: false, reason: 'OWNERSHIP_REVOKED' });

    mockRepo.findDeviceWithCredentials.mockResolvedValueOnce({
      device: {
        id: 'dev-uuid-2',
        owner_id: null,
        device_identifier: deviceIdentifier,
        device_status: 'active',
      },
      creds: { device_auth_hash: authHash, rotated_at: null },
    });
    expect(
      await deviceAuthService.authenticateHandshake(
        { deviceIdentifier, timestampMs: fixedNowMs, signature },
        fixedNowMs
      )
    ).toEqual({ authenticated: false, reason: 'UNCLAIMED_DEVICE' });
  });

  it('rejects forged HMAC signatures even for active devices', async () => {
    mockRepo.findDeviceWithCredentials.mockResolvedValueOnce({
      device: {
        id: 'dev-uuid-1',
        owner_id: 'user-uuid-1',
        device_identifier: deviceIdentifier,
        device_status: 'active',
      },
      creds: { device_auth_hash: authHash, rotated_at: null },
    });

    const badSig = '0'.repeat(64);
    const res = await deviceAuthService.authenticateHandshake(
      { deviceIdentifier, timestampMs: fixedNowMs, signature: badSig },
      fixedNowMs
    );
    expect(res).toEqual({ authenticated: false, reason: 'INVALID_SIGNATURE' });
  });
});
