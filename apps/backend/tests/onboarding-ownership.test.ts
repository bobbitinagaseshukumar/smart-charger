import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { computeHmacSignature, hashSecret } from '../src/utils/commandId.js';

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  userFrom: vi.fn(),
  adminFrom: vi.fn(),
}));

vi.mock('../src/config/supabase.js', () => ({
  isSupabaseConfigured: () => true,
  checkDatabaseConnectivity: vi.fn(async () => 'connected'),
  createUserScopedSupabaseClient: () => ({
    auth: { getUser: mocks.getUser },
    from: mocks.userFrom,
  }),
  createSupabaseAdminClient: () => ({
    from: mocks.adminFrom,
  }),
}));

import { createApp } from '../src/app.js';

const DEVICE_UUID = '11111111-1111-4111-8111-111111111111';
const SESSION_UUID = '22222222-2222-4222-8222-222222222222';

describe('Onboarding, QR Pairing, Wi-Fi Status, Multi-Device & Ownership Lifecycle', () => {
  const app = createApp();

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getUser.mockResolvedValue({
      data: { user: { id: 'owner-1', email: 'owner@example.com' } },
      error: null,
    });
  });

  it('validates clean QR payloads and rejects insecure QR payloads containing secrets', async () => {
    const okRes = await request(app)
      .post('/api/pairing/validate-qr')
      .set('Authorization', 'Bearer jwt')
      .send({ raw_qr_payload: 'smartswitch://pair?v=1&pid=sw_test_01&claim=claimsecret123' });
    expect(okRes.status).toBe(200);
    expect(okRes.body.data.publicDeviceId).toBe('sw_test_01');

    const badRes = await request(app)
      .post('/api/pairing/validate-qr')
      .set('Authorization', 'Bearer jwt')
      .send({
        raw_qr_payload: JSON.stringify({
          v: 1,
          pid: 'sw_test_01',
          claim_code: 'claimsecret123',
          wifi_password: 'exposed-password',
        }),
      });
    expect(badRes.status).toBe(400);
    expect(badRes.body.code).toBe('INSECURE_QR_PAYLOAD');
  });

  it('prevents duplicate registration when device already has an owner', async () => {
    mocks.adminFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          is: () => ({
            maybeSingle: async () => ({
              data: {
                id: DEVICE_UUID,
                owner_id: 'existing-owner',
                device_identifier: 'sw_test_01',
                device_status: 'active',
              },
              error: null,
            }),
          }),
        }),
      }),
    });

    const res = await request(app)
      .post('/api/pairing/sessions')
      .set('Authorization', 'Bearer jwt')
      .send({
        device_identifier: 'sw_test_01',
        claim_code: 'claimsecret123',
        pairing_method: 'qr',
      });

    expect(res.status).toBe(409);
    expect(res.body.code).toBe('ALREADY_REGISTERED');
  });

  it('verifies BLE challenge-response and handles invalid Wi-Fi credentials status', async () => {
    const authHash = hashSecret('hw-fixture-secret');
    const proof = computeHmacSignature(authHash, `${SESSION_UUID}:${DEVICE_UUID}`);

    mocks.adminFrom.mockImplementation((table: string) => {
      if (table === 'device_pairing_sessions') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: {
                    id: SESSION_UUID,
                    device_id: DEVICE_UUID,
                    user_id: 'owner-1',
                    pairing_status: 'initiated',
                    expires_at: new Date(Date.now() + 300_000).toISOString(),
                  },
                  error: null,
                }),
              }),
            }),
          }),
          update: () => ({
            eq: () => ({
              select: () => ({
                single: async () => ({
                  data: { id: SESSION_UUID, device_id: DEVICE_UUID, pairing_status: 'ble_verified' },
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      if (table === 'device_internal_credentials') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: { device_auth_hash: authHash }, error: null }),
            }),
          }),
        };
      }
      return {};
    });

    const bleRes = await request(app)
      .post(`/api/pairing/sessions/${SESSION_UUID}/ble-verify`)
      .set('Authorization', 'Bearer jwt')
      .send({ device_proof: proof });
    expect(bleRes.status).toBe(200);
    expect(bleRes.body.data.pairing_status).toBe('ble_verified');

    const wifiFailRes = await request(app)
      .post(`/api/pairing/sessions/${SESSION_UUID}/wifi-status`)
      .set('Authorization', 'Bearer jwt')
      .send({ status: 'invalid_credentials' });
    expect(wifiFailRes.status).toBe(200);
    expect(wifiFailRes.body.data.pairingStatus).toBe('failed');
  });

  it('supports multi-device search/filtering, renaming, ownership transfer, and access revocation', async () => {
    const authHash = hashSecret('hw-fixture-secret');
    const transferProof = computeHmacSignature(
      authHash,
      `transfer:${DEVICE_UUID}:newowner@example.com`
    );

    const eqChain = {
      is: () => eqChain,
      eq: () => eqChain,
      or: () => eqChain,
      order: async () => ({
        data: [
          { id: DEVICE_UUID, device_name: 'Desk Charger', device_identifier: 'sw_desk_01' },
          { id: '33333333-3333-4333-8333-333333333333', device_name: 'Travel Charger', device_identifier: 'sw_travel_02' },
        ],
        error: null,
      }),
      maybeSingle: async () => ({
        data: { id: DEVICE_UUID, owner_id: 'owner-1', device_name: 'Desk Charger' },
        error: null,
      }),
    };

    mocks.userFrom.mockReturnValue({
      select: () => eqChain,
      update: () => ({
        eq: () => ({
          eq: () => ({
            is: () => ({
              select: () => ({
                maybeSingle: async () => ({
                  data: { id: DEVICE_UUID, device_name: 'Renamed Charger' },
                  error: null,
                }),
              }),
            }),
          }),
        }),
      }),
    });

    const listRes = await request(app)
      .get('/api/devices?q=Charger&connection_status=online')
      .set('Authorization', 'Bearer jwt');
    expect(listRes.status).toBe(200);
    expect(listRes.body.data).toHaveLength(2);

    const renameRes = await request(app)
      .patch(`/api/devices/${DEVICE_UUID}`)
      .set('Authorization', 'Bearer jwt')
      .send({ device_name: 'Renamed Charger' });
    expect(renameRes.status).toBe(200);
    expect(renameRes.body.data.device_name).toBe('Renamed Charger');

    mocks.adminFrom.mockImplementation((table: string) => {
      if (table === 'devices') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                is: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: DEVICE_UUID,
                      owner_id: 'owner-1',
                      device_identifier: 'sw_desk_01',
                      device_name: 'Renamed Charger',
                    },
                    error: null,
                  }),
                }),
              }),
            }),
          }),
          update: () => ({
            eq: () => ({
              select: () => ({
                single: async () => ({
                  data: {
                    id: DEVICE_UUID,
                    owner_id: 'owner-2',
                    provisioning_status: 'REGISTERED',
                  },
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      if (table === 'device_internal_credentials') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: { device_auth_hash: authHash }, error: null }),
            }),
          }),
          update: () => ({ eq: async () => ({ error: null }) }),
        };
      }
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: 'owner-2', email: 'newowner@example.com', account_status: 'active' },
                error: null,
              }),
            }),
          }),
        };
      }
      return {
        update: () => ({ eq: async () => ({ error: null }) }),
        insert: async () => ({ error: null }),
      };
    });

    const transferRes = await request(app)
      .post(`/api/devices/${DEVICE_UUID}/transfer-ownership`)
      .set('Authorization', 'Bearer jwt')
      .send({
        target_owner_email: 'newowner@example.com',
        device_proof: transferProof,
      });
    expect(transferRes.status).toBe(200);
    expect(transferRes.body.data.transferred).toBe(true);
    expect(transferRes.body.data.credentialsRotated).toBe(true);

    const revokeRes = await request(app)
      .post(`/api/devices/${DEVICE_UUID}/revoke`)
      .set('Authorization', 'Bearer jwt');
    expect(revokeRes.status).toBe(200);
    expect(revokeRes.body.data.revoked).toBe(true);
    expect(revokeRes.body.data.provisioningStatus).toBe('OWNERSHIP_REVOKED');
  });
});
