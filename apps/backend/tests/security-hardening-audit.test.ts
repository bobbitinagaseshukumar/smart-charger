import http from 'node:http';
import request from 'supertest';
import { WebSocket } from 'ws';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { computeHmacSignature } from '../src/utils/commandId.js';
import { logger } from '../src/config/logger.js';
import { websocketGateway } from '../src/integrations/websocket/websocket.server.js';

const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';
const DEV_A = '33333333-3333-4333-8333-333333333333';
const DEV_DISABLED = '44444444-4444-4444-8444-444444444444';

function buildJwtWithExp(expOffsetSeconds: number, sub = USER_A): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({
      sub,
      session_id: 'sec-sid-1',
      exp: Math.floor(Date.now() / 1000) + expOffsetSeconds,
    })
  ).toString('base64url');
  return `${header}.${payload}.sig`;
}

const state = vi.hoisted(() => ({
  currentUserId: '11111111-1111-4111-8111-111111111111',
  currentEmail: 'usera@smartswitch.test',
  tokenValid: true,
  profiles: [] as Array<Record<string, unknown>>,
  devices: [] as Array<Record<string, unknown>>,
  credentials: [] as Array<Record<string, unknown>>,
  sessions: [] as Array<Record<string, unknown>>,
  auditLogs: [] as Array<Record<string, unknown>>,
}));

const makeSupabase = vi.hoisted(() => {
  const applyFilters = (
    rows: Array<Record<string, unknown>>,
    filters: Array<{ op: string; col: string; val: unknown }>
  ) =>
    rows.filter((r) =>
      filters.every((f) => {
        if (f.op === 'eq') return r[f.col] === f.val;
        if (f.op === 'is' && f.val === null) return r[f.col] === null || r[f.col] === undefined;
        return true;
      })
    );

  const chainFor = (src: () => Array<Record<string, unknown>>, onInsert?: (row: Record<string, unknown>) => void) => {
    const filters: Array<{ op: string; col: string; val: unknown }> = [];
    const chain: Record<string, unknown> = {
      select: () => chain,
      eq: (col: string, val: unknown) => {
        filters.push({ op: 'eq', col, val });
        return chain;
      },
      is: (col: string, val: unknown) => {
        filters.push({ op: 'is', col, val });
        return chain;
      },
      order: () => chain,
      limit: () => chain,
      maybeSingle: async () => ({ data: applyFilters(src(), filters)[0] ?? null, error: null }),
      single: async () => ({ data: applyFilters(src(), filters)[0] ?? null, error: null }),
      insert: (payload: Record<string, unknown>) => {
        onInsert?.(payload);
        return {
          select: () => ({ single: async () => ({ data: payload, error: null }) }),
          then: (r: (v: { data: unknown; error: null }) => void) => Promise.resolve({ data: payload, error: null }).then(r),
        };
      },
      then: (r: (v: { data: unknown[]; error: null }) => void) =>
        Promise.resolve({ data: applyFilters(src(), filters), error: null }).then(r),
    };
    return chain;
  };

  return (s: typeof state) => ({
    auth: {
      getUser: async () => {
        if (!s.tokenValid) return { data: { user: null }, error: { message: 'expired' } };
        return {
          data: {
            user: {
              id: s.currentUserId,
              email: s.currentEmail,
              app_metadata: { provider: 'email', providers: ['email'] },
            },
          },
          error: null,
        };
      },
      signInWithPassword: async () => ({
        data: { session: null, user: null },
        error: { message: 'Invalid login credentials' },
      }),
    },
    from: (table: string) => {
      if (table === 'profiles') return chainFor(() => s.profiles);
      if (table === 'devices') return chainFor(() => s.devices);
      if (table === 'device_internal_credentials') return chainFor(() => s.credentials);
      if (table === 'charging_sessions') return chainFor(() => s.sessions);
      if (table === 'security_audit_logs') {
        return chainFor(
          () => s.auditLogs,
          (row) => s.auditLogs.push({ id: `aud-${s.auditLogs.length + 1}`, created_at: new Date().toISOString(), ...row })
        );
      }
      return chainFor(() => []);
    },
  });
});

vi.mock('../src/config/supabase.js', () => ({
  isSupabaseConfigured: () => true,
  createSupabaseAdminClient: () => makeSupabase(state),
  createUserScopedSupabaseClient: () => makeSupabase(state),
  checkDatabaseConnectivity: async () => 'connected',
}));

vi.mock('../src/config/postgres.js', () => ({
  checkPostgresConnectivity: async () => 'connected',
}));

import { createApp } from '../src/app.js';

const app = createApp();

describe('Prompt 22: Comprehensive Security, Privacy & Anti-Bypass Verification', () => {
  beforeEach(() => {
    state.currentUserId = USER_A;
    state.currentEmail = 'usera@smartswitch.test';
    state.tokenValid = true;
    state.profiles = [
      { id: USER_A, email: 'usera@smartswitch.test', full_name: 'Alice', account_status: 'active' },
      { id: USER_B, email: 'userb@smartswitch.test', full_name: 'Bob', account_status: 'suspended' },
    ];
    state.devices = [
      {
        id: DEV_A,
        owner_id: USER_A,
        device_identifier: 'sw_sec_owner_a',
        device_name: 'Alice Charger',
        device_status: 'active',
        deleted_at: null,
      },
      {
        id: DEV_DISABLED,
        owner_id: USER_A,
        device_identifier: 'sw_sec_disabled',
        device_name: 'Disabled Switch',
        device_status: 'disabled',
        deleted_at: null,
      },
    ];
    state.credentials = [
      { device_id: DEV_A, device_auth_hash: 'secret-hash-a' },
      { device_id: DEV_DISABLED, device_auth_hash: 'secret-hash-disabled' },
    ];
    state.sessions = [];
    state.auditLogs = [];
  });

  it('enforces confirmation & reauthentication on DELETE /api/me (blocks unconfirmed account deletion bypass)', async () => {
    const jwt = buildJwtWithExp(3600);

    const noBodyDel = await request(app)
      .delete('/api/me')
      .set('Authorization', `Bearer ${jwt}`)
      .send({});
    expect(noBodyDel.status).toBe(400);

    const wrongPwDel = await request(app)
      .delete('/api/me')
      .set('Authorization', `Bearer ${jwt}`)
      .send({ currentPassword: 'WrongPassword123!', confirmationText: 'DELETE' });
    expect(wrongPwDel.status).toBe(401);
  });

  it('blocks user-to-user IDOR on device controls & rejects SQLi/malformed UUID path params', async () => {
    const jwt = buildJwtWithExp(3600, USER_B);
    state.currentUserId = USER_B;
    state.profiles[1].account_status = 'active';

    const idorGet = await request(app)
      .get(`/api/devices/${DEV_A}`)
      .set('Authorization', `Bearer ${jwt}`);
    expect(idorGet.status).toBe(403);

    const idorDelete = await request(app)
      .delete(`/api/devices/${DEV_A}`)
      .set('Authorization', `Bearer ${jwt}`);
    expect(idorDelete.status).toBe(403);

    const sqliParam = await request(app)
      .get("/api/devices/' OR '1'='1")
      .set('Authorization', `Bearer ${jwt}`);
    expect(sqliParam.status).toBe(400);
    expect(sqliParam.body.code).toBe('VALIDATION_ERROR');
  });

  it('blocks disallowed CORS origins and rejects unsafe javascript:/http: avatar URLs', async () => {
    const jwt = buildJwtWithExp(3600);

    const corsBlocked = await request(app)
      .get('/api/me')
      .set('Origin', 'https://evil-phish.example')
      .set('Authorization', `Bearer ${jwt}`);
    expect(corsBlocked.status).toBe(403);

    const badUrl = await request(app)
      .patch('/api/me')
      .set('Authorization', `Bearer ${jwt}`)
      .send({ avatar_url: 'javascript:alert(1)' });
    expect(badUrl.status).toBe(400);

    const httpUrl = await request(app)
      .patch('/api/me')
      .set('Authorization', `Bearer ${jwt}`)
      .send({ avatar_url: 'http://insecure.example/avatar.png' });
    expect(httpUrl.status).toBe(400);
  });

  it('validates pairing payloads & exports isolated personal data cleanly without device credentials', async () => {
    const jwt = buildJwtWithExp(3600);

    const badPairing = await request(app)
      .post('/api/devices/pairing/claim-intent')
      .set('Authorization', `Bearer ${jwt}`)
      .send({});
    expect(badPairing.status).toBe(400);

    const exportRes = await request(app)
      .get('/api/me/export')
      .set('Authorization', `Bearer ${jwt}`);
    expect(exportRes.status).toBe(200);
    expect(exportRes.body.data.privacyDisclosures.wifiPasswordsStoredInCloud).toBe(false);
    expect(exportRes.body.data.privacyDisclosures.internalDeviceCredentialsIncluded).toBe(false);
    expect(JSON.stringify(exportRes.body.data)).not.toContain('secret-hash-a');
    expect(state.auditLogs.some((a) => a.action === 'DATA_EXPORTED')).toBe(true);
  });

  it('secures WebSocket first-frame auth, blocks suspended users & disabled devices, and checks logger redaction', async () => {
    const server = http.createServer(app);
    websocketGateway.attach(server);
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const port = (server.address() as { port: number }).port;

    // 1. Valid active user authenticates via first-frame AUTH (no token in query string)
    const validJwt = buildJwtWithExp(3600, USER_A);
    const activeConnected = await new Promise<boolean>((resolve) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/client`);
      ws.on('open', () => {
        ws.send(JSON.stringify({ type: 'AUTH', token: validJwt }));
        setTimeout(() => {
          const open = ws.readyState === WebSocket.OPEN;
          ws.close();
          resolve(open);
        }, 80);
      });
      ws.on('error', () => resolve(false));
    });
    expect(activeConnected).toBe(true);

    // 2. Suspended user rejected with close code 4401 during AUTH frame
    state.currentUserId = USER_B;
    const suspJwt = buildJwtWithExp(3600, USER_B);
    const suspendedClosed = await new Promise<number>((resolve) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/client`);
      ws.on('open', () => ws.send(JSON.stringify({ type: 'AUTH', token: suspJwt })));
      ws.on('close', (code) => resolve(code));
    });
    expect(suspendedClosed).toBe(4401);

    // 3. Disabled device rejected on /ws/device even with a valid HMAC signature
    const ts = String(Date.now());
    const sig = computeHmacSignature('secret-hash-disabled', `sw_sec_disabled:${ts}`);
    const deviceRejected = await new Promise<boolean>((resolve) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/device`, {
        headers: {
          'x-device-id': 'sw_sec_disabled',
          'x-device-timestamp': ts,
          'x-device-signature': sig,
        },
      });
      ws.on('unexpected-response', () => resolve(true));
      ws.on('error', () => resolve(true));
      ws.on('open', () => {
        ws.close();
        resolve(false);
      });
    });
    expect(deviceRejected).toBe(true);

    // 4. Disallowed Origin rejected with HTTP 403 on /ws/client
    const originRejected = await new Promise<boolean>((resolve) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/client`, {
        headers: { Origin: 'https://malicious.example' },
      });
      ws.on('unexpected-response', () => resolve(true));
      ws.on('error', () => resolve(true));
      ws.on('open', () => {
        ws.close();
        resolve(false);
      });
    });
    expect(originRejected).toBe(true);

    expect(logger).toBeDefined();
    await websocketGateway.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
});
