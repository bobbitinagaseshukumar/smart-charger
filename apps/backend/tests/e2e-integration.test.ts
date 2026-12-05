import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SmartSwitchHttpClient } from '@smart-switch/shared-types';

const DEVICE_UUID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  wsSent: false,
  dispatchedPayloads: [] as unknown[],
  devices: [
    {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      owner_id: 'user-e2e-1',
      device_identifier: 'sw_e2e_001',
      device_name: 'Office Desk Switch',
      device_model: 'SMART-SWITCH-GEN1',
      firmware_version: '1.2.0',
      relay_state: 'OFF',
      connection_type: 'wifi',
      connection_status: 'online',
      last_seen_at: '2026-12-03T12:00:00.000Z',
      last_state_seq: 12,
      registered_at: '2026-12-01T10:00:00.000Z',
    },
  ],
}));

vi.mock('../src/config/supabase.js', () => ({
  isSupabaseConfigured: () => true,
  checkDatabaseConnectivity: vi.fn(async () => 'connected'),
  createUserScopedSupabaseClient: () => ({
    auth: { getUser: mocks.getUser },
    from: (table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: {
                  id: 'user-e2e-1',
                  full_name: 'E2E User',
                  email: 'e2e@smartswitch.dev',
                  timezone: 'UTC',
                  account_status: 'active',
                },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === 'devices') {
        const devChain = {
          select: () => devChain,
          eq: () => devChain,
          is: () => ({
            maybeSingle: async () => ({ data: mocks.devices[0], error: null }),
            order: async () => ({ data: mocks.devices, error: null }),
          }),
        };
        return devChain;
      }
      if (table === 'charging_configurations') {
        return {
          select: () => ({
            eq: () => ({
              eq: async () => ({
                data: [
                  {
                    device_id: DEVICE_UUID,
                    charging_mode: 'AUTO_SOC',
                    start_percentage: 20,
                    stop_percentage: 85,
                    duration_minutes: 60,
                    auto_revert_to_auto: true,
                    configuration_version: 2,
                    last_synced_at: '2026-12-03T12:00:00.000Z',
                    duration_status: 'IDLE',
                    duration_expires_at: null,
                    updated_at: '2026-12-03T12:00:00.000Z',
                  },
                ],
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === 'charging_sessions') {
        return {
          select: () => ({
            eq: () => ({
              order: () => ({
                limit: async () => ({ data: [], error: null }),
              }),
            }),
          }),
        };
      }
      if (table === 'notifications') {
        return {
          select: () => ({
            eq: () => ({
              eq: async () => ({ count: 2, error: null }),
            }),
          }),
        };
      }
      return {
        select: () => ({
          eq: async () => ({ data: [], count: 0, error: null }),
        }),
      };
    },
  }),
  createSupabaseAdminClient: () => ({
    from: (table: string) => {
      if (table === 'devices') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                is: () => ({
                  maybeSingle: async () => ({ data: mocks.devices[0], error: null }),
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
              single: async () => ({ data: { id: 'cmd-e2e-1' }, error: null }),
            }),
          }),
          update: () => ({
            eq: async () => ({ error: null }),
          }),
        };
      }
      return {};
    },
  }),
}));

vi.mock('../src/integrations/websocket/websocket.server.js', () => ({
  websocketGateway: {
    getMetrics: () => ({ connectedUsers: 1, connectedDevices: 1 }),
    sendToDevice: (_id: string, payload: unknown) => {
      mocks.dispatchedPayloads.push(payload);
      return mocks.wsSent;
    },
    emitToUser: vi.fn(),
  },
}));

vi.mock('../src/integrations/mqtt/mqtt.publisher.js', () => ({
  publishDeviceCommand: async () => false,
}));

import { createApp } from '../src/app.js';
import { resetEnvCacheForTests } from '../src/config/env.js';

describe('SMART SWITCH End-to-End API & Client Contract Integration (Simulated Cloud Fixtures)', () => {
  const app = createApp();

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.DEVICE_COMMAND_HMAC_SECRET = 'test-e2e-hmac-secret-0001';
    resetEnvCacheForTests();
    mocks.wsSent = false;
    mocks.dispatchedPayloads = [];
    mocks.getUser.mockResolvedValue({
      data: { user: { id: 'user-e2e-1', email: 'e2e@smartswitch.dev' } },
      error: null,
    });
  });

  it('unwraps backend SuccessEnvelope transparently in SmartSwitchHttpClient and preserves raw flat mocks', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          message: 'OK',
          data: { totalDevices: 1, online: true },
          timestamp: new Date().toISOString(),
        }),
      }))
    );

    const client = new SmartSwitchHttpClient({
      baseUrl: 'https://api.example.test',
      getAccessToken: () => 'jwt-token',
    });
    const res = await client.request<{ totalDevices: number; online: boolean }>('/api/dashboard/overview');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data).toEqual({ totalDevices: 1, online: true });
    }
    vi.unstubAllGlobals();
  });

  it('serves /api/dashboard/overview and /api/me for authenticated clients with security headers', async () => {
    const overview = await request(app)
      .get('/api/dashboard/overview')
      .set('Authorization', 'Bearer valid-jwt');

    expect(overview.status).toBe(200);
    expect(overview.headers['x-content-type-options']).toBe('nosniff');
    expect(overview.body.success).toBe(true);
    expect(overview.body.data.totalDevices).toBe(1);
    expect(overview.body.data.connectedDevices).toBe(1);
    expect(overview.body.data.unreadNotifications).toBe(2);

    const me = await request(app).get('/api/me').set('Authorization', 'Bearer valid-jwt');
    expect(me.status).toBe(200);
    expect(me.body.data.email).toBe('e2e@smartswitch.dev');
  });

  it('routes /api/devices/:id/commands safely: expires offline POWER_ON and sends when device socket active', async () => {
    const offlinePowerOn = await request(app)
      .post(`/api/devices/${DEVICE_UUID}/commands`)
      .set('Authorization', 'Bearer valid-jwt')
      .send({ commandType: 'POWER_ON', commandIdentifier: 'e2e_cmd_offline_on' });

    expect(offlinePowerOn.status).toBe(202);
    expect(offlinePowerOn.body.data.status).toBe('EXPIRED');

    mocks.wsSent = true;
    const onlinePowerOn = await request(app)
      .post(`/api/devices/${DEVICE_UUID}/commands`)
      .set('Authorization', 'Bearer valid-jwt')
      .send({ commandType: 'POWER_ON', commandIdentifier: 'e2e_cmd_online_on' });

    expect(onlinePowerOn.status).toBe(202);
    expect(onlinePowerOn.body.data.status).toBe('SENT');
    expect(mocks.dispatchedPayloads).toHaveLength(2);
  });

  it('handles repeated concurrent dashboard requests cleanly without unhandled failures', async () => {
    const responses = await Promise.all(
      Array.from({ length: 10 }, () =>
        request(app).get('/api/dashboard/overview').set('Authorization', 'Bearer valid-jwt')
      )
    );
    expect(responses.every((r) => r.status === 200)).toBe(true);
  });
});
