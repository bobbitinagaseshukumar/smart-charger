import http from 'node:http';
import request from 'supertest';
import { WebSocket } from 'ws';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { computeHmacSignature } from '../src/utils/commandId.js';
import { validateAndDeduplicateMqttMessage } from '../src/integrations/mqtt/mqtt.subscriber.js';
import { websocketGateway } from '../src/integrations/websocket/websocket.server.js';

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  adminFrom: vi.fn(),
}));

vi.mock('../src/config/supabase.js', () => ({
  isSupabaseConfigured: () => true,
  checkDatabaseConnectivity: vi.fn(async () => 'connected'),
  createUserScopedSupabaseClient: () => ({
    auth: { getUser: mocks.getUser },
    from: vi.fn(),
  }),
  createSupabaseAdminClient: () => ({
    from: mocks.adminFrom,
  }),
}));

import { createApp } from '../src/app.js';

const DEVICE_UUID = '11111111-1111-4111-8111-111111111111';

describe('API Security, Telemetry Auth, MQTT Validation, WebSocket Auth & Rate Limiting', () => {
  const app = createApp();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('rejects telemetry ingestion without hardware HMAC authentication headers', async () => {
    const res = await request(app)
      .post(`/api/devices/${DEVICE_UUID}/telemetry`)
      .set('Authorization', 'Bearer ordinary-user-jwt')
      .send({
        battery_percentage: 60,
        charging_state: 'charging',
        power_state: 'ON',
        connection_type: 'wifi',
        source: 'hardware_sensor',
        reported_at: new Date().toISOString(),
      });

    expect(res.status).toBe(401);
    expect(res.body.code).toBe('DEVICE_AUTH_REQUIRED');
  });

  it('accepts valid signed device telemetry ingestion', async () => {
    const deviceSecretHash = 'device-secret-hash-xyz';
    const ts = String(Date.now());
    const payload = {
      battery_percentage: 72,
      charging_state: 'charging',
      power_state: 'ON',
      connection_type: 'wifi',
      source: 'phone_os_android',
      reported_at: new Date().toISOString(),
    };
    const sig = computeHmacSignature(
      deviceSecretHash,
      `sw_unit_01:${ts}:${JSON.stringify(payload)}`
    );

    mocks.adminFrom.mockImplementation((table: string) => {
      if (table === 'devices') {
        return {
          select: () => ({
            eq: () => ({
              is: () => ({
                maybeSingle: async () => ({
                  data: {
                    id: DEVICE_UUID,
                    device_identifier: 'sw_unit_01',
                    owner_id: 'user-1',
                    device_status: 'active',
                  },
                  error: null,
                }),
              }),
            }),
          }),
          update: () => ({
            eq: async () => ({ error: null }),
          }),
        };
      }
      if (table === 'device_internal_credentials') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { device_auth_hash: deviceSecretHash },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === 'device_telemetry') {
        return {
          insert: () => ({
            select: () => ({
              single: async () => ({ data: { id: 'tel-1', ...payload }, error: null }),
            }),
          }),
        };
      }
      return {};
    });

    const res = await request(app)
      .post(`/api/devices/${DEVICE_UUID}/telemetry`)
      .set('x-device-id', 'sw_unit_01')
      .set('x-device-timestamp', ts)
      .set('x-device-signature', sig)
      .send(payload);

    expect(res.status).toBe(201);
    expect(res.body.data.battery_percentage).toBe(72);
  });

  it('validates MQTT messages and blocks duplicate message_ids or mismatched topics', () => {
    const validMsg = Buffer.from(
      JSON.stringify({
        message_id: 'msg-unique-100',
        device_identifier: 'sw_unit_01',
        timestamp: new Date().toISOString(),
        signature: 'a'.repeat(64),
        payload: { power_state: 'ON' },
      })
    );

    const first = validateAndDeduplicateMqttMessage('smart-switch/devices/sw_unit_01/status', validMsg);
    expect(first.ok).toBe(true);

    const dup = validateAndDeduplicateMqttMessage('smart-switch/devices/sw_unit_01/status', validMsg);
    expect(dup.ok).toBe(false);

    const mismatch = validateAndDeduplicateMqttMessage('smart-switch/devices/sw_other_99/status', validMsg);
    expect(mismatch.ok).toBe(false);
  });

  it('rejects unauthorized WebSocket upgrade on /ws/client', async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: { message: 'invalid' } });
    const server = http.createServer(app);
    websocketGateway.attach(server);

    await new Promise<void>((resolve) => server.listen(0, resolve));
    const addr = server.address() as { port: number };

    const rejected = await new Promise<boolean>((resolve) => {
      const ws = new WebSocket(`ws://127.0.0.1:${addr.port}/ws/client?token=bad`);
      ws.on('unexpected-response', () => resolve(true));
      ws.on('error', () => resolve(true));
      ws.on('open', () => {
        ws.close();
        resolve(false);
      });
    });

    expect(rejected).toBe(true);
    await websocketGateway.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('enforces rate-limit headers and safe 404/JSON error envelopes', async () => {
    const notFoundRes = await request(app).get('/api/unknown-route');
    expect(notFoundRes.status).toBe(404);
    expect(notFoundRes.headers['ratelimit-limit']).toBeDefined();
    expect(notFoundRes.body.success).toBe(false);
    expect(notFoundRes.body.code).toBe('NOT_FOUND');

    const badJsonRes = await request(app)
      .post('/api/auth/password-recovery')
      .set('Content-Type', 'application/json')
      .send('{bad json');
    expect(badJsonRes.status).toBe(400);
    expect(badJsonRes.body.code).toBe('INVALID_JSON');
  });
});
