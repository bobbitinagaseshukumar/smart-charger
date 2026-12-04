import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const USER_A_ID = '11111111-1111-4111-8111-111111111111';
const USER_B_ID = '22222222-2222-4222-8222-222222222222';
const DEV_A_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const DEV_B_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const state = vi.hoisted(() => ({
  brevoSentEmails: [] as Array<{ to: string; subject: string; text: string; html: string }>,
  loginChallenges: [] as Array<Record<string, unknown>>,
  authUsers: [] as Array<{
    id: string;
    email: string;
    password: string;
    email_confirmed_at: string | null;
    user_metadata: Record<string, unknown>;
  }>,
  profiles: [] as Array<Record<string, unknown>>,
  devices: [] as Array<Record<string, unknown>>,
  chargingConfigs: [] as Array<Record<string, unknown>>,
  chargingSessions: [] as Array<Record<string, unknown>>,
  chargingSchedules: [] as Array<Record<string, unknown>>,
  automationRules: [] as Array<Record<string, unknown>>,
  notifications: [] as Array<Record<string, unknown>>,
  deviceEvents: [] as Array<Record<string, unknown>>,
  authSessions: [] as Array<Record<string, unknown>>,
  auditLogs: [] as Array<Record<string, unknown>>,
}));

function makeTestJwt(sub: string, sessionId = `sid-${sub.slice(0, 8)}`): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({ sub, session_id: sessionId, exp: 2000000000 })).toString('base64url');
  return `${header}.${payload}.sig`;
}

const TOKEN_A = makeTestJwt(USER_A_ID, 'sid-user-a');
const TOKEN_B = makeTestJwt(USER_B_ID, 'sid-user-b');
const UNVERIFIED_SESSION_TOKEN_A = makeTestJwt(USER_A_ID, 'sid-unverified-a');

function getTable(table: string): Array<Record<string, unknown>> {
  switch (table) {
    case 'profiles':
      return state.profiles;
    case 'devices':
      return state.devices;
    case 'charging_configurations':
      return state.chargingConfigs;
    case 'charging_sessions':
      return state.chargingSessions;
    case 'charging_schedules':
      return state.chargingSchedules;
    case 'automation_rules':
      return state.automationRules;
    case 'notifications':
      return state.notifications;
    case 'device_events':
      return state.deviceEvents;
    case 'user_auth_sessions':
      return state.authSessions;
    case 'login_otp_challenges':
      return state.loginChallenges;
    case 'security_audit_logs':
      return state.auditLogs;
    default:
      return [];
  }
}

function makeTableClient(table: string, scopeOwnerId?: string) {
  const rowsRef = () => getTable(table);

  const matchRow = (
    row: Record<string, unknown>,
    filters: Array<{ op: string; col: string; val: unknown }>
  ) => {
    // Emulate RLS owner enforcement for user-scoped queries
    if (scopeOwnerId) {
      if (table === 'profiles' && row.id !== scopeOwnerId) return false;
      if (
        ['devices', 'charging_configurations', 'charging_sessions', 'charging_schedules', 'automation_rules'].includes(
          table
        ) &&
        row.owner_id !== scopeOwnerId
      ) {
        return false;
      }
      if (table === 'notifications' && row.user_id !== scopeOwnerId) return false;
    }

    return filters.every((f) => {
      if (f.op === 'eq') return row[f.col] === f.val;
      if (f.op === 'in' && Array.isArray(f.val)) return f.val.includes(row[f.col]);
      if (f.op === 'is' && f.val === null) return row[f.col] === null || row[f.col] === undefined;
      return true;
    });
  };

  const makeSelectChain = (filters: Array<{ op: string; col: string; val: unknown }> = []) => ({
    eq: (col: string, val: unknown) => makeSelectChain([...filters, { op: 'eq', col, val }]),
    in: (col: string, val: unknown[]) => makeSelectChain([...filters, { op: 'in', col, val }]),
    is: (col: string, val: unknown) => makeSelectChain([...filters, { op: 'is', col, val }]),
    not: () => makeSelectChain(filters),
    order: () => makeSelectChain(filters),
    limit: () => makeSelectChain(filters),
    range: () => makeSelectChain(filters),
    maybeSingle: async () => ({
      data: rowsRef().find((r) => matchRow(r, filters)) ?? null,
      error: null,
    }),
    single: async () => {
      const hit = rowsRef().find((r) => matchRow(r, filters)) ?? null;
      return { data: hit, error: hit ? null : { message: 'Not found' } };
    },
    then: (resolve: (v: { data: Array<Record<string, unknown>>; count: number; error: null }) => void) => {
      const matched = rowsRef().filter((r) => matchRow(r, filters));
      resolve({ data: matched, count: matched.length, error: null });
    },
  });

  const makeUpdateChain = (
    patch: Record<string, unknown>,
    filters: Array<{ op: string; col: string; val: unknown }> = []
  ) => ({
    eq: (col: string, val: unknown) => makeUpdateChain(patch, [...filters, { op: 'eq', col, val }]),
    is: (col: string, val: unknown) => makeUpdateChain(patch, [...filters, { op: 'is', col, val }]),
    select: () => ({
      maybeSingle: async () => {
        const matched = rowsRef().filter((r) => matchRow(r, filters));
        if (matched.length === 0) return { data: null, error: null };
        Object.assign(matched[0], patch);
        return { data: matched[0], error: null };
      },
      then: (resolve: (v: { data: Array<Record<string, unknown>>; error: null }) => void) => {
        const matched = rowsRef().filter((r) => matchRow(r, filters));
        matched.forEach((r) => Object.assign(r, patch));
        resolve({ data: matched, error: null });
      },
    }),
    then: (resolve: (v: { error: null }) => void) => {
      rowsRef()
        .filter((r) => matchRow(r, filters))
        .forEach((r) => Object.assign(r, patch));
      resolve({ error: null });
    },
  });

  const makeDeleteChain = (filters: Array<{ op: string; col: string; val: unknown }> = []) => ({
    eq: (col: string, val: unknown) => makeDeleteChain([...filters, { op: 'eq', col, val }]),
    in: (col: string, val: unknown[]) => makeDeleteChain([...filters, { op: 'in', col, val }]),
    lt: () => makeDeleteChain(filters),
    select: () => ({
      then: (resolve: (v: { data: Array<Record<string, unknown>>; error: null }) => void) => {
        const arr = rowsRef();
        const removed: Array<Record<string, unknown>> = [];
        for (let i = arr.length - 1; i >= 0; i -= 1) {
          if (matchRow(arr[i], filters)) {
            removed.push(arr[i]);
            arr.splice(i, 1);
          }
        }
        resolve({ data: removed, error: null });
      },
    }),
    then: (resolve: (v: { error: null }) => void) => {
      const arr = rowsRef();
      for (let i = arr.length - 1; i >= 0; i -= 1) {
        if (matchRow(arr[i], filters)) arr.splice(i, 1);
      }
      resolve({ error: null });
    },
  });

  return {
    select: () => makeSelectChain(),
    update: (patch: Record<string, unknown>) => makeUpdateChain(patch),
    delete: () => makeDeleteChain(),
    insert: (row: Record<string, unknown>) => {
      const created = {
        id: `${table}-${rowsRef().length + 1}`,
        created_at: new Date().toISOString(),
        consumed_at: null,
        revoked_at: null,
        ...row,
      };
      rowsRef().push(created);
      return {
        select: () => ({
          single: async () => ({ data: created, error: null }),
          maybeSingle: async () => ({ data: created, error: null }),
        }),
        then: (resolve: (v: { error: null }) => void) => resolve({ error: null }),
      };
    },
    upsert: async (row: Record<string, unknown>) => {
      rowsRef().push(row);
      return { error: null };
    },
  };
}

const mockState = vi.hoisted(() => ({ loginOtpRequired: 'true' as 'true' | 'false' }));

vi.mock('../src/config/env.js', () => ({
  getEnv: () => ({
    NODE_ENV: 'test',
    PORT: 4000,
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_ANON_KEY: 'anon-key',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
    DATABASE_URL: '',
    PG_SSL_REJECT_UNAUTHORIZED: 'false',
    CORS_ALLOWED_ORIGINS: 'http://localhost:5173',
    DEVICE_COMMAND_HMAC_SECRET: 'test-login-otp-isolation-secret-1234',
    MQTT_BROKER_URL: '',
    MQTT_USERNAME: '',
    MQTT_PASSWORD: '',
    MQTT_CLIENT_ID_PREFIX: 'smart-switch',
    RATE_LIMIT_WINDOW_MS: 900000,
    RATE_LIMIT_MAX_REQUESTS: 200,
    AUTH_RATE_LIMIT_MAX: 50,
    EXPO_PUSH_ENABLED: 'false',
    EXPO_ACCESS_TOKEN: '',
    LOGIN_OTP_REQUIRED: mockState.loginOtpRequired,
    FIREBASE_PROJECT_ID: '',
    BREVO_API_KEY: 'test-brevo-key',
    BREVO_SENDER_EMAIL: 'security@smartswitch.example.com',
    BREVO_SENDER_NAME: 'SMART SWITCH',
    BREVO_WEBHOOK_SECRET: '',
    APP_WEB_URL: 'https://smart-charger.vercel.app',
    SUPPORT_EMAIL: 'support@smartswitch.example.com',
    ADMIN_USER_EMAILS: '',
    EMAIL_ALERT_COOLDOWN_SECONDS: 900,
    EMAIL_MAX_RETRIES: 3,
    EMAIL_ALERT_WEBHOOK_URL: '',
    TELEMETRY_RETENTION_DAYS: 90,
  }),
  resetEnvCacheForTests: vi.fn(),
}));

vi.mock('../src/config/postgres.js', () => ({
  isPostgresConfigured: () => true,
  checkPostgresConnectivity: vi.fn(async () => 'connected'),
}));

vi.mock('../src/config/supabase.js', () => ({
  isSupabaseConfigured: () => true,
  checkDatabaseConnectivity: vi.fn(async () => 'connected'),
  createUserScopedSupabaseClient: (accessToken: string) => {
    const resolveUser = (token: string) => {
      if (token === TOKEN_A || token === UNVERIFIED_SESSION_TOKEN_A) {
        return state.authUsers.find((u) => u.id === USER_A_ID) ?? null;
      }
      if (token === TOKEN_B) {
        return state.authUsers.find((u) => u.id === USER_B_ID) ?? null;
      }
      return null;
    };
    const scopedUser = resolveUser(accessToken);

    return {
      auth: {
        getUser: async (tok: string) => {
          const hit = resolveUser(tok);
          return hit ? { data: { user: hit }, error: null } : { data: { user: null }, error: { message: 'Invalid' } };
        },
        signInWithPassword: async ({ email, password }: { email: string; password: string }) => {
          const hit = state.authUsers.find(
            (u) => u.email.toLowerCase() === email.toLowerCase() && u.password === password
          );
          if (!hit) {
            return { data: { session: null, user: null }, error: { message: 'Invalid login credentials' } };
          }
          const tok = hit.id === USER_A_ID ? TOKEN_A : TOKEN_B;
          return {
            data: {
              session: { access_token: tok, refresh_token: `refresh-${hit.id}`, expires_at: 2000000000 },
              user: hit,
            },
            error: null,
          };
        },
        signOut: async () => ({ error: null }),
      },
      from: (table: string) => makeTableClient(table, scopedUser?.id),
    };
  },
  createSupabaseAdminClient: () => ({
    auth: {
      admin: {
        listUsers: async () => ({ data: { users: state.authUsers }, error: null }),
        deleteUser: async (uid: string) => {
          state.authUsers = state.authUsers.filter((u) => u.id !== uid);
          state.profiles = state.profiles.filter((p) => p.id !== uid);
          return { error: null };
        },
        signOut: async () => ({ error: null }),
      },
    },
    storage: {
      from: () => ({ remove: async () => ({ error: null }) }),
    },
    from: (table: string) => makeTableClient(table),
  }),
}));

import { createApp } from '../src/app.js';

function extractLastOtp(): string {
  const latest = state.brevoSentEmails[state.brevoSentEmails.length - 1];
  const match = latest.text.match(/verification code is:\s*(\d{6})/i);
  if (!match) throw new Error('OTP code missing from email');
  return match[1];
}

describe('Mandatory Login OTP, Multi-User Data Isolation, Selected Deletion & Account Deletion', () => {
  const app = createApp();
  let ipCounter = 1;
  const nextIp = () => `203.0.113.${ipCounter++}`;

  beforeEach(() => {
    state.brevoSentEmails = [];
    state.loginChallenges = [];
    state.auditLogs = [];
    state.authUsers = [
      {
        id: USER_A_ID,
        email: 'user.a@example.com',
        password: 'userA123',
        email_confirmed_at: '2026-12-01T00:00:00.000Z',
        user_metadata: { full_name: 'User Alpha', timezone: 'UTC' },
      },
      {
        id: USER_B_ID,
        email: 'user.b@example.com',
        password: 'userB123',
        email_confirmed_at: '2026-12-01T00:00:00.000Z',
        user_metadata: { full_name: 'User Beta', timezone: 'UTC' },
      },
    ];
    state.profiles = [
      { id: USER_A_ID, email: 'user.a@example.com', full_name: 'User Alpha', timezone: 'UTC', account_status: 'active' },
      { id: USER_B_ID, email: 'user.b@example.com', full_name: 'User Beta', timezone: 'UTC', account_status: 'active' },
    ];
    state.authSessions = [
      { id: 'sess-a', user_id: USER_A_ID, auth_session_id: 'sid-user-a', otp_verified: true, revoked_at: null },
      { id: 'sess-a-unverified', user_id: USER_A_ID, auth_session_id: 'sid-unverified-a', otp_verified: false, revoked_at: null },
      { id: 'sess-b', user_id: USER_B_ID, auth_session_id: 'sid-user-b', otp_verified: true, revoked_at: null },
    ];
    state.devices = [
      {
        id: DEV_A_ID,
        owner_id: USER_A_ID,
        device_identifier: 'SW-ALPHA-01',
        device_name: 'Alpha Desk',
        device_status: 'active',
        connection_status: 'online',
        relay_state: 'OFF',
        deleted_at: null,
      },
      {
        id: DEV_B_ID,
        owner_id: USER_B_ID,
        device_identifier: 'SW-BETA-01',
        device_name: 'Beta Charger',
        device_status: 'active',
        connection_status: 'online',
        relay_state: 'ON',
        deleted_at: null,
      },
    ];
    state.chargingConfigs = [
      { id: 'cfg-a', owner_id: USER_A_ID, device_id: DEV_A_ID, charging_mode: 'AUTO_SOC', start_percentage: 20, stop_percentage: 80, enabled: true },
      { id: 'cfg-b', owner_id: USER_B_ID, device_id: DEV_B_ID, charging_mode: 'AUTO_SOC', start_percentage: 25, stop_percentage: 90, enabled: true },
    ];
    state.chargingSessions = [
      { id: 'cs-a', owner_id: USER_A_ID, device_id: DEV_A_ID, started_at: '2026-12-03T10:00:00Z' },
      { id: 'cs-b', owner_id: USER_B_ID, device_id: DEV_B_ID, started_at: '2026-12-03T11:00:00Z' },
    ];
    state.chargingSchedules = [
      { id: 'sch-a', owner_id: USER_A_ID, device_id: DEV_A_ID, start_time: '22:00', end_time: '06:00', enabled: true },
      { id: 'sch-b', owner_id: USER_B_ID, device_id: DEV_B_ID, start_time: '23:00', end_time: '07:00', enabled: true },
    ];
    state.automationRules = [
      { id: 'rule-a', owner_id: USER_A_ID, device_id: DEV_A_ID, enabled: true },
      { id: 'rule-b', owner_id: USER_B_ID, device_id: DEV_B_ID, enabled: true },
    ];
    state.notifications = [
      { id: 'not-a', user_id: USER_A_ID, title: 'Alpha alert', is_read: false },
      { id: 'not-b', user_id: USER_B_ID, title: 'Beta alert', is_read: false },
    ];
    state.deviceEvents = [
      { id: 'ev-a', device_id: DEV_A_ID, event_type: 'CHARGING_STARTED' },
      { id: 'ev-b', device_id: DEV_B_ID, event_type: 'CHARGING_STARTED' },
    ];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: { body?: string }) => {
        const parsed = init?.body ? JSON.parse(init.body) : {};
        state.brevoSentEmails.push({
          to: parsed.to?.[0]?.email ?? '',
          subject: parsed.subject ?? '',
          text: parsed.textContent ?? '',
          html: parsed.htmlContent ?? '',
        });
        return {
          ok: true,
          status: 201,
          json: async () => ({ messageId: `<brevo-${state.brevoSentEmails.length}>` }),
        };
      })
    );
  });

  it('enforces mandatory Brevo numeric OTP on every login when LOGIN_OTP_REQUIRED=true, rejects wrong/reused/unverified sessions, and blocks unverified JWT dashboard access', async () => {
    mockState.loginOtpRequired = 'true';

    // Wrong / unregistered email explicitly reports EMAIL_NOT_FOUND
    const unknownEmailRes = await request(app)
      .post('/api/auth/login')
      .set('X-Forwarded-For', nextIp())
      .send({ email: 'wrong.email@example.com', password: 'userA123' });
    expect(unknownEmailRes.status).toBe(401);
    expect(unknownEmailRes.body.code).toBe('EMAIL_NOT_FOUND');

    const loginRes = await request(app)
      .post('/api/auth/login')
      .set('X-Forwarded-For', nextIp())
      .send({ email: 'user.a@example.com', password: 'userA123' });

    expect(loginRes.status).toBe(200);
    expect(loginRes.body.data.requiresOtp).toBe(true);
    expect(loginRes.body.data.otpVerified).toBe(false);
    expect(loginRes.body.data.accessToken).toBeUndefined();
    const { challengeToken } = loginRes.body.data;
    const realOtp = extractLastOtp();
    expect(state.brevoSentEmails[0].text).toContain(realOtp);
    expect(state.brevoSentEmails[0].html).not.toContain('magiclink');
    expect(state.brevoSentEmails[0].html).not.toContain('CTA Button');

    // Unverified session JWT is blocked server-side from accessing dashboard endpoints
    const blockedRes = await request(app)
      .get('/api/dashboard/overview')
      .set('Authorization', `Bearer ${UNVERIFIED_SESSION_TOKEN_A}`);
    expect(blockedRes.status).toBe(403);
    expect(blockedRes.body.code).toBe('OTP_VERIFICATION_REQUIRED');

    // Wrong OTP is rejected with attempts remaining
    const wrongOtp = realOtp === '000000' ? '111111' : '000000';
    const badRes = await request(app)
      .post('/api/auth/login/verify-otp')
      .set('X-Forwarded-For', nextIp())
      .send({ email: 'user.a@example.com', challengeToken, otp: wrongOtp });
    expect(badRes.status).toBe(400);

    // Cross-user attempt with User B email against User A challenge fails
    const crossUserRes = await request(app)
      .post('/api/auth/login/verify-otp')
      .set('X-Forwarded-For', nextIp())
      .send({ email: 'user.b@example.com', challengeToken, otp: realOtp });
    expect(crossUserRes.status).toBe(400);

    // Valid OTP unlocks verified session & wipes sealed session payload
    const verifyRes = await request(app)
      .post('/api/auth/login/verify-otp')
      .set('X-Forwarded-For', nextIp())
      .send({ email: 'user.a@example.com', challengeToken, otp: realOtp });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.data.otpVerified).toBe(true);
    expect(verifyRes.body.data.accessToken).toBe(TOKEN_A);
    expect(state.loginChallenges[0].encrypted_session_payload).toBeNull();

    // OTP reuse is rejected
    const replayRes = await request(app)
      .post('/api/auth/login/verify-otp')
      .set('X-Forwarded-For', nextIp())
      .send({ email: 'user.a@example.com', challengeToken, otp: realOtp });
    expect(replayRes.status).toBe(409);
  });

  it('strictly isolates User A and User B data and blocks unauthenticated requests', async () => {
    // Unauthenticated access rejected across private endpoints
    const unauthDash = await request(app).get('/api/dashboard/overview');
    expect(unauthDash.status).toBe(401);

    const unauthMe = await request(app).get('/api/me');
    expect(unauthMe.status).toBe(401);

    // User A sees ONLY Alpha Desk, never Beta Charger
    const devicesA = await request(app).get('/api/devices').set('Authorization', `Bearer ${TOKEN_A}`);
    expect(devicesA.status).toBe(200);
    expect(devicesA.body.data.map((d: { id: string }) => d.id)).toEqual([DEV_A_ID]);

    // User A cannot inspect User B device or history or charging commands
    const getDevB = await request(app).get(`/api/devices/${DEV_B_ID}`).set('Authorization', `Bearer ${TOKEN_A}`);
    expect([403, 404]).toContain(getDevB.status);

    const histB = await request(app).get(`/api/devices/${DEV_B_ID}/history`).set('Authorization', `Bearer ${TOKEN_A}`);
    expect([403, 404]).toContain(histB.status);

    const cmdB = await request(app)
      .post(`/api/devices/${DEV_B_ID}/commands`)
      .set('Authorization', `Bearer ${TOKEN_A}`)
      .send({ commandType: 'POWER_OFF' });
    expect([403, 404]).toContain(cmdB.status);

    // User B profile endpoint returns User B only
    const meB = await request(app).get('/api/me').set('Authorization', `Bearer ${TOKEN_B}`);
    expect(meB.status).toBe(200);
    expect(meB.body.data.id).toBe(USER_B_ID);
  });

  it('deletes User A selected data cleanly without affecting User B or security audit logs, and deletes User A account completely', async () => {
    const delSel = await request(app)
      .post('/api/me/delete-selected-data')
      .set('Authorization', `Bearer ${TOKEN_A}`)
      .set('X-Forwarded-For', nextIp())
      .send({
        categories: ['charging_history', 'notifications', 'device_events', 'automation_schedules'],
        confirm: true,
      });

    expect(delSel.status).toBe(200);
    expect(delSel.body.data.deletedCounts.charging_history).toBe(1);
    expect(delSel.body.data.deletedCounts.notifications).toBe(1);
    expect(delSel.body.data.deletedCounts.device_events).toBe(1);
    expect(delSel.body.data.deletedCounts.automation_schedules).toBe(1);
    // User B data remains intact
    expect(state.chargingSessions.some((s) => s.owner_id === USER_B_ID)).toBe(true);
    expect(state.notifications.some((n) => n.user_id === USER_B_ID)).toBe(true);
    expect(state.deviceEvents.some((e) => e.device_id === DEV_B_ID)).toBe(true);
    expect(state.chargingSchedules.some((s) => s.owner_id === USER_B_ID)).toBe(true);
    expect(state.auditLogs.length).toBeGreaterThanOrEqual(1);

    // Permanent account deletion for User A unbinds Device A safely and invalidates access
    const delAcct = await request(app)
      .post('/api/me/delete-account')
      .set('Authorization', `Bearer ${TOKEN_A}`)
      .set('X-Forwarded-For', nextIp())
      .send({ currentPassword: 'userA123', confirmationText: 'DELETE' });

    expect(delAcct.status).toBe(200);
    expect(delAcct.body.data.deleted).toBe(true);
    expect(state.devices.find((d) => d.id === DEV_A_ID)?.owner_id).toBeNull();
    expect(state.devices.find((d) => d.id === DEV_A_ID)?.relay_state).toBe('OFF');
    expect(state.devices.find((d) => d.id === DEV_B_ID)?.owner_id).toBe(USER_B_ID);

    // Post-deletion requests by deleted User A fail cleanly
    const postDelAccess = await request(app).get('/api/me').set('Authorization', `Bearer ${TOKEN_A}`);
    expect(postDelAccess.status).toBe(401);
  });
});
