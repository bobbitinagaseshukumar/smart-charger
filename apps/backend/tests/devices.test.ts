import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { hashSecret } from '../src/utils/commandId.js';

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

describe('Devices, Ownership & Pairing Expiration', () => {
  const app = createApp();

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getUser.mockResolvedValue({
      data: { user: { id: 'user-1', email: 'alice@example.com' } },
      error: null,
    });
  });

  it('registers an unclaimed device when claim code matches', async () => {
    const claimHash = hashSecret('valid-claim-code-123');
    mocks.adminFrom.mockImplementation((table: string) => {
      if (table === 'devices') {
        return {
          select: () => ({
            eq: () => ({
              is: () => ({
                maybeSingle: async () => ({
                  data: {
                    id: DEVICE_UUID,
                    owner_id: null,
                    device_identifier: 'sw_unit_01',
                    device_status: 'unclaimed',
                  },
                  error: null,
                }),
              }),
            }),
          }),
          update: () => {
            const selectChain = {
              select: () => ({
                single: async () => ({
                  data: {
                    id: DEVICE_UUID,
                    owner_id: 'user-1',
                    device_identifier: 'sw_unit_01',
                    device_name: 'Desk Charger',
                    device_status: 'active',
                  },
                  error: null,
                }),
              }),
            };
            return {
              eq: () => ({
                ...selectChain,
                is: () => selectChain,
              }),
            };
          },
        };
      }
      if (table === 'device_internal_credentials') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { claim_code_hash: claimHash },
                error: null,
              }),
            }),
          }),
        };
      }
      return {};
    });

    const res = await request(app)
      .post('/api/devices')
      .set('Authorization', 'Bearer jwt')
      .send({
        device_identifier: 'sw_unit_01',
        device_name: 'Desk Charger',
        claim_code: 'valid-claim-code-123',
      });

    expect(res.status).toBe(201);
    expect(res.body.data.owner_id).toBe('user-1');
  });

  it('denies access when non-owner requests device details', async () => {
    mocks.userFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          is: () => ({
            maybeSingle: async () => ({
              data: { id: DEVICE_UUID, owner_id: 'other-user' },
              error: null,
            }),
          }),
        }),
      }),
    });

    const res = await request(app)
      .get(`/api/devices/${DEVICE_UUID}`)
      .set('Authorization', 'Bearer jwt');

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('FORBIDDEN');
  });

  it('deletes (unbinds) owned device cleanly', async () => {
    mocks.userFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          is: () => ({
            maybeSingle: async () => ({
              data: { id: DEVICE_UUID, owner_id: 'user-1' },
              error: null,
            }),
          }),
          eq: () => ({
            is: () => ({
              maybeSingle: async () => ({
                data: { id: DEVICE_UUID, owner_id: 'user-1' },
                error: null,
              }),
            }),
          }),
        }),
      }),
    });
    mocks.adminFrom.mockReturnValue({
      update: () => ({
        eq: () => ({
          eq: async () => ({ error: null }),
        }),
      }),
    });

    const res = await request(app)
      .delete(`/api/devices/${DEVICE_UUID}`)
      .set('Authorization', 'Bearer jwt');

    expect(res.status).toBe(200);
    expect(res.body.data.removed).toBe(true);
  });

  it('rejects expired pairing sessions with 410 PAIRING_EXPIRED', async () => {
    mocks.adminFrom.mockImplementation(() => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: {
                id: SESSION_UUID,
                device_id: DEVICE_UUID,
                user_id: 'user-1',
                pairing_status: 'initiated',
                expires_at: new Date(Date.now() - 60_000).toISOString(),
              },
              error: null,
            }),
          }),
        }),
      }),
      update: () => ({
        eq: async () => ({ error: null }),
      }),
    }));

    const res = await request(app)
      .post(`/api/pairing/sessions/${SESSION_UUID}/complete`)
      .set('Authorization', 'Bearer jwt')
      .send({
        device_proof: '0123456789abcdef0123456789abcdef',
      });

    expect(res.status).toBe(410);
    expect(res.body.code).toBe('PAIRING_EXPIRED');
  });
});
