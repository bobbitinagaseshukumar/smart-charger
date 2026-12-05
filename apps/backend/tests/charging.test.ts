import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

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
import { resetEnvCacheForTests } from '../src/config/env.js';

const DEVICE_UUID = '11111111-1111-4111-8111-111111111111';

describe('Charging Commands & Configuration Validation', () => {
  const app = createApp();

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.DEVICE_COMMAND_HMAC_SECRET = 'test-charging-hmac-secret-0001';
    resetEnvCacheForTests();
    mocks.getUser.mockResolvedValue({
      data: { user: { id: 'user-1', email: 'alice@example.com' } },
      error: null,
    });
    mocks.userFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          is: () => ({
            maybeSingle: async () => ({
              data: { id: DEVICE_UUID, owner_id: 'user-1' },
              error: null,
            }),
          }),
        }),
      }),
    });
  });

  it('rejects invalid charging configuration (start >= stop) with 400 VALIDATION_ERROR', async () => {
    const res = await request(app)
      .put(`/api/devices/${DEVICE_UUID}/charging/configuration`)
      .set('Authorization', 'Bearer jwt')
      .send({
        start_percentage: 85,
        stop_percentage: 85,
        charging_mode: 'AUTO_SOC',
        duration_minutes: 60,
      });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
  });

  it('creates charging OFF command as PENDING (never claiming execution without hardware ACK)', async () => {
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
                      owner_id: 'user-1',
                      device_identifier: 'sw_unit_01',
                      connection_status: 'offline',
                    },
                    error: null,
                  }),
                }),
              }),
            }),
          }),
        };
      }
      if (table === 'device_commands') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: null, error: null }),
            }),
          }),
          insert: () => ({
            select: () => ({
              single: async () => ({
                data: { id: 'cmd-row-1', command_identifier: 'cmd_test_001' },
                error: null,
              }),
            }),
          }),
        };
      }
      return {};
    });

    const res = await request(app)
      .post(`/api/devices/${DEVICE_UUID}/charging/off`)
      .set('Authorization', 'Bearer jwt')
      .send({ command_identifier: 'cmd_test_001' });

    expect(res.status).toBe(202);
    expect(res.body.data.status).toBe('PENDING');
    expect(res.body.data.executedAt).toBeNull();
  });

  it('rejects duplicate command_identifier with 409 DUPLICATE_COMMAND', async () => {
    mocks.adminFrom.mockImplementation((table: string) => {
      if (table === 'devices') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                is: () => ({
                  maybeSingle: async () => ({
                    data: { id: DEVICE_UUID, owner_id: 'user-1', device_identifier: 'sw_unit_01' },
                    error: null,
                  }),
                }),
              }),
            }),
          }),
        };
      }
      if (table === 'device_commands') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: { id: 'existing-cmd' }, error: null }),
            }),
          }),
        };
      }
      return {};
    });

    const res = await request(app)
      .post(`/api/devices/${DEVICE_UUID}/charging/on`)
      .set('Authorization', 'Bearer jwt')
      .send({ command_identifier: 'cmd_duplicate_001' });

    expect(res.status).toBe(409);
    expect(res.body.code).toBe('DUPLICATE_COMMAND');
  });
});
