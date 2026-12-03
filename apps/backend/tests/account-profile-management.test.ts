import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  authEmail: 'user1@example.com',
  pendingEmail: null as string | null,
  currentPassword: 'CurrentPass!2026',
  authProviders: ['email'] as string[],
  storageUploads: [] as Array<{ bucket: string; path: string; bytes: number; contentType: string }>,
  storageRemovals: [] as string[],
  signOutCalls: [] as Array<{ scope: string }>,
  deletedAuthUsers: [] as string[],
  brevoSent: [] as Array<{ to: string; subject: string; text: string }>,
  profile: {
    id: 'user-1',
    full_name: 'Seshu Kumar',
    email: 'user1@example.com',
    phone_number: '+1 555 200 1000',
    avatar_url: null as string | null,
    avatar_storage_path: null as string | null,
    timezone: 'Asia/Kolkata',
    language: 'en',
    theme_preference: 'light',
    date_format: 'YYYY-MM-DD',
    time_format: '24h',
    default_dashboard_view: 'overview',
    account_status: 'active',
    last_login_at: '2026-12-03T10:00:00.000Z',
    created_at: '2026-12-01T00:00:00.000Z',
    updated_at: '2026-12-03T10:00:00.000Z',
  },
  otherUserProfile: {
    id: 'user-2',
    email: 'other@example.com',
  },
  sessions: [
    {
      id: 'sess-row-1',
      user_id: 'user-1',
      auth_session_id: 'jwt-sid-1',
      device_type: 'Desktop',
      browser_or_platform: 'Google Chrome on Windows',
      login_method: 'password',
      approximate_location: null as string | null,
      created_at: '2026-12-03T09:00:00.000Z',
      last_active_at: '2026-12-03T10:00:00.000Z',
      revoked_at: null as string | null,
    },
    {
      id: 'sess-row-2',
      user_id: 'user-1',
      auth_session_id: 'jwt-sid-2',
      device_type: 'Mobile',
      browser_or_platform: 'SMART SWITCH Mobile App on Android',
      login_method: 'password',
      approximate_location: null as string | null,
      created_at: '2026-12-03T08:00:00.000Z',
      last_active_at: '2026-12-03T09:30:00.000Z',
      revoked_at: null as string | null,
    },
  ],
  pushTokens: [] as Array<Record<string, unknown>>,
  devices: [
    {
      id: 'dev-1',
      owner_id: 'user-1',
      device_status: 'active',
      connection_status: 'online',
      relay_state: 'ON',
    },
  ],
  auditLogs: [] as Array<Record<string, unknown>>,
  notifPrefs: {
    user_id: 'user-1',
    charging_events: true,
    automation_events: true,
    device_connectivity: true,
    safety_warnings: true,
    fault_notifications: true,
    push_enabled: true,
    email_alerts_enabled: true,
    in_app_enabled: true,
    informational_emails: true,
    warning_emails: true,
    account_security_emails: true,
    daily_summary_enabled: false,
    monthly_summary_enabled: true,
    device_preferences: {},
    channel_matrix: {},
  },
}));

function buildJwtWithSessionId(sessionId: string): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({ sub: 'user-1', session_id: sessionId })).toString('base64url');
  return `${header}.${payload}.mocksignature`;
}

vi.mock('../src/config/env.js', () => ({
  getEnv: () => ({
    NODE_ENV: 'test',
    PORT: 4000,
    SUPABASE_URL: 'https://test.supabase.co',
    SUPABASE_ANON_KEY: 'anon-test',
    SUPABASE_SERVICE_ROLE_KEY: 'service-test',
    DATABASE_URL: '',
    PG_SSL_REJECT_UNAUTHORIZED: 'false',
    CORS_ALLOWED_ORIGINS: 'http://localhost:5173',
    DEVICE_COMMAND_HMAC_SECRET: 'hmac-test-secret-0000000000000000',
    MQTT_BROKER_URL: '',
    MQTT_USERNAME: '',
    MQTT_PASSWORD: '',
    MQTT_CLIENT_ID_PREFIX: 'test',
    RATE_LIMIT_WINDOW_MS: 900000,
    RATE_LIMIT_MAX_REQUESTS: 200,
    AUTH_RATE_LIMIT_MAX: 30,
    EXPO_PUSH_ENABLED: 'false',
    EXPO_ACCESS_TOKEN: '',
    FIREBASE_PROJECT_ID: '',
    BREVO_API_KEY: 'test-brevo-key',
    BREVO_SENDER_EMAIL: 'no-reply@smartswitch.test',
    BREVO_SENDER_NAME: 'SMART SWITCH',
    BREVO_WEBHOOK_SECRET: 'webhook-test-secret',
    APP_WEB_URL: 'https://smart-charger.vercel.app',
    SUPPORT_EMAIL: 'support@smartswitch.test',
    ADMIN_USER_EMAILS: '',
    EMAIL_ALERT_COOLDOWN_SECONDS: 900,
    EMAIL_MAX_RETRIES: 3,
    EMAIL_ALERT_WEBHOOK_URL: '',
    TELEMETRY_RETENTION_DAYS: 90,
  }),
}));

vi.mock('../src/config/postgres.js', () => ({
  isPostgresConfigured: () => false,
  checkPostgresConnectivity: vi.fn(async () => 'not_configured'),
}));

function createTableQuery(table: string, mode: 'user' | 'admin') {
  return {
    select: () => {
      const filters: Record<string, unknown> = {};
      const notFilters: Record<string, unknown> = {};
      let isRevokedNull = false;

      const resolveRows = () => {
        if (table === 'profiles') {
          if (filters.email && String(filters.email).toLowerCase() === state.otherUserProfile.email) {
            return notFilters.id === state.otherUserProfile.id ? [] : [state.otherUserProfile];
          }
          if (filters.email && String(filters.email).toLowerCase() === state.profile.email.toLowerCase()) {
            if (notFilters.id === state.profile.id) return [];
            return [state.profile];
          }
          if (filters.id === state.profile.id) return [state.profile];
          return [];
        }
        if (table === 'user_auth_sessions') {
          return state.sessions.filter(
            (s) =>
              (!filters.user_id || s.user_id === filters.user_id) &&
              (!filters.id || s.id === filters.id) &&
              (!isRevokedNull || s.revoked_at === null)
          );
        }
        if (table === 'push_device_tokens') return state.pushTokens;
        if (table === 'security_audit_logs') return state.auditLogs;
        if (table === 'notification_preferences') return [state.notifPrefs];
        return [];
      };

      const chain: Record<string, any> = {
        eq: (k: string, v: unknown) => {
          filters[k] = v;
          return chain;
        },
        neq: (k: string, v: unknown) => {
          notFilters[k] = v;
          return chain;
        },
        is: (k: string, v: unknown) => {
          if (k === 'revoked_at' && v === null) isRevokedNull = true;
          return chain;
        },
        order: () => chain,
        limit: () => chain,
        single: async () => {
          const rows = resolveRows();
          return rows[0] ? { data: rows[0], error: null } : { data: null, error: { message: 'not found' } };
        },
        maybeSingle: async () => {
          const rows = resolveRows();
          return { data: rows[0] ?? null, error: null };
        },
        then: (resolve: (val: { data: unknown; error: null }) => void) =>
          resolve({ data: resolveRows(), error: null }),
      };
      return chain;
    },
    update: (patch: Record<string, unknown>) => {
      const filters: Record<string, unknown> = {};
      const notFilters: Record<string, unknown> = {};
      let filterRevokedNull = false;

      const applyUpdate = () => {
        if (table === 'profiles' && filters.id === state.profile.id) {
          Object.assign(state.profile, patch, { updated_at: new Date().toISOString() });
          return [state.profile];
        }
        if (table === 'user_auth_sessions') {
          const updated: Array<Record<string, unknown>> = [];
          for (const s of state.sessions) {
            if (filters.id && s.id !== filters.id) continue;
            if (filters.user_id && s.user_id !== filters.user_id) continue;
            if (filterRevokedNull && s.revoked_at !== null) continue;
            if (notFilters.auth_session_id && s.auth_session_id === notFilters.auth_session_id) continue;
            Object.assign(s, patch);
            updated.push(s);
          }
          return updated;
        }
        if (table === 'devices') {
          const updated: Array<Record<string, unknown>> = [];
          for (const d of state.devices) {
            if (filters.owner_id && d.owner_id !== filters.owner_id) continue;
            Object.assign(d, patch);
            updated.push(d);
          }
          return updated;
        }
        if (table === 'push_device_tokens') return [];
        return [];
      };

      const chain: Record<string, any> = {
        eq: (k: string, v: unknown) => {
          filters[k] = v;
          return chain;
        },
        neq: (k: string, v: unknown) => {
          notFilters[k] = v;
          return chain;
        },
        is: (k: string, v: unknown) => {
          if (k === 'revoked_at' && v === null) filterRevokedNull = true;
          return chain;
        },
        select: () => ({
          single: async () => {
            const rows = applyUpdate();
            return rows[0] ? { data: rows[0], error: null } : { data: null, error: { message: 'not found' } };
          },
          maybeSingle: async () => {
            const rows = applyUpdate();
            return { data: rows[0] ?? null, error: null };
          },
          then: (resolve: (val: { data: unknown[]; error: null }) => void) =>
            resolve({ data: applyUpdate(), error: null }),
        }),
        then: (resolve: (val: { data: unknown[]; error: null }) => void) =>
          resolve({ data: applyUpdate(), error: null }),
      };
      return chain;
    },
    upsert: (patch: Record<string, unknown>) => {
      if (table === 'notification_preferences') {
        Object.assign(state.notifPrefs, patch);
        return {
          select: () => ({
            single: async () => ({ data: state.notifPrefs, error: null }),
          }),
        };
      }
      return { error: null };
    },
    insert: async (row: Record<string, unknown>) => {
      if (table === 'security_audit_logs') {
        state.auditLogs.unshift({
          id: `audit-${state.auditLogs.length + 1}`,
          created_at: new Date().toISOString(),
          ...row,
        });
      }
      return { error: null };
    },
  };
}

vi.mock('../src/config/supabase.js', () => ({
  isSupabaseConfigured: () => true,
  checkDatabaseConnectivity: vi.fn(async () => 'connected'),
  createUserScopedSupabaseClient: (_token?: string) => ({
    auth: {
      getUser: vi.fn(async (token: string) => {
        if (!token || token.startsWith('bad')) {
          return { data: { user: null }, error: { message: 'Invalid JWT' } };
        }
        return {
          data: {
            user: {
              id: 'user-1',
              email: state.authEmail,
              new_email: state.pendingEmail,
              email_confirmed_at: '2026-12-01T00:00:00.000Z',
              last_sign_in_at: '2026-12-03T10:00:00.000Z',
              created_at: '2026-12-01T00:00:00.000Z',
              app_metadata: { providers: state.authProviders },
            },
          },
          error: null,
        };
      }),
      signInWithPassword: vi.fn(async ({ password }: { email: string; password: string }) => {
        if (password !== state.currentPassword) {
          return { data: { session: null, user: null }, error: { message: 'Invalid login credentials' } };
        }
        return {
          data: { session: { access_token: buildJwtWithSessionId('jwt-sid-1') }, user: { id: 'user-1' } },
          error: null,
        };
      }),
      updateUser: vi.fn(async ({ email }: { email?: string }) => {
        if (email) state.pendingEmail = email;
        return { data: { user: { id: 'user-1', new_email: state.pendingEmail } }, error: null };
      }),
      signOut: vi.fn(async () => ({ error: null })),
    },
    from: (table: string) => createTableQuery(table, 'user'),
  }),
  createSupabaseAdminClient: () => ({
    auth: {
      admin: {
        signOut: vi.fn(async (_jwt: string, scope: string) => {
          state.signOutCalls.push({ scope });
          return { error: null };
        }),
        deleteUser: vi.fn(async (id: string) => {
          state.deletedAuthUsers.push(id);
          return { error: null };
        }),
      },
    },
    storage: {
      from: (bucket: string) => ({
        upload: vi.fn(async (path: string, buf: Buffer, opts: { contentType: string }) => {
          state.storageUploads.push({ bucket, path, bytes: buf.length, contentType: opts.contentType });
          return { data: { path }, error: null };
        }),
        createSignedUrl: vi.fn(async (path: string) => ({
          data: { signedUrl: `https://storage.test/${bucket}/${path}?token=signed` },
          error: null,
        })),
        remove: vi.fn(async (paths: string[]) => {
          state.storageRemovals.push(...paths);
          return { error: null };
        }),
      }),
    },
    from: (table: string) => createTableQuery(table, 'admin'),
  }),
}));

import { createApp } from '../src/app.js';

const VALID_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

describe('User Account & Profile Management System (Prompt 14)', () => {
  const app = createApp();
  const validJwt = buildJwtWithSessionId('jwt-sid-1');

  beforeEach(() => {
    state.authEmail = 'user1@example.com';
    state.pendingEmail = null;
    state.currentPassword = 'CurrentPass!2026';
    state.authProviders = ['email'];
    state.storageUploads = [];
    state.storageRemovals = [];
    state.signOutCalls = [];
    state.deletedAuthUsers = [];
    state.brevoSent = [];
    state.auditLogs = [];
    state.profile = {
      id: 'user-1',
      full_name: 'Seshu Kumar',
      email: 'user1@example.com',
      phone_number: '+1 555 200 1000',
      avatar_url: null,
      avatar_storage_path: null,
      timezone: 'Asia/Kolkata',
      language: 'en',
      theme_preference: 'light',
      date_format: 'YYYY-MM-DD',
      time_format: '24h',
      default_dashboard_view: 'overview',
      account_status: 'active',
      last_login_at: '2026-12-03T10:00:00.000Z',
      created_at: '2026-12-01T00:00:00.000Z',
      updated_at: '2026-12-03T10:00:00.000Z',
    };
    state.sessions.forEach((s) => {
      s.revoked_at = null;
    });
    state.devices = [
      {
        id: 'dev-1',
        owner_id: 'user-1',
        device_status: 'active',
        connection_status: 'online',
        relay_state: 'ON',
      },
    ];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: { body?: string }) => {
        const parsed = init?.body ? JSON.parse(init.body) : {};
        state.brevoSent.push({
          to: parsed.to?.[0]?.email ?? '',
          subject: parsed.subject ?? '',
          text: parsed.textContent ?? '',
        });
        return {
          ok: true,
          status: 201,
          json: async () => ({ messageId: `<brevo-acct-${state.brevoSent.length}@relay>` }),
        };
      })
    );
  });

  it('retrieves and updates user profile, validates fields, and prevents unauthenticated access', async () => {
    const unauth = await request(app).get('/api/me');
    expect(unauth.status).toBe(401);

    const getRes = await request(app).get('/api/me').set('Authorization', `Bearer ${validJwt}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.data.fullName).toBe('Seshu Kumar');
    expect(getRes.body.data.phoneNumber).toBe('+1 555 200 1000');

    const badPhone = await request(app)
      .patch('/api/me')
      .set('Authorization', `Bearer ${validJwt}`)
      .send({ phoneNumber: 'abc' });
    expect(badPhone.status).toBe(400);

    const patchRes = await request(app)
      .patch('/api/me')
      .set('Authorization', `Bearer ${validJwt}`)
      .send({ fullName: 'Naga Seshu Kumar', phoneNumber: '+91 98765 43210', timezone: 'UTC' });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.fullName).toBe('Naga Seshu Kumar');
    expect(patchRes.body.data.phoneNumber).toBe('+91 98765 43210');
  });

  it('validates image format/size, uploads avatar under isolated user path, and removes photo cleanly', async () => {
    const badFormat = await request(app)
      .post('/api/me/avatar')
      .set('Authorization', `Bearer ${validJwt}`)
      .send({ dataUrl: `data:image/png;base64,${Buffer.from('not-a-real-png').toString('base64')}` });
    expect(badFormat.status).toBe(400);

    const uploadRes = await request(app)
      .post('/api/me/avatar')
      .set('Authorization', `Bearer ${validJwt}`)
      .send({ dataUrl: `data:image/png;base64,${VALID_PNG_BASE64}` });
    expect(uploadRes.status).toBe(200);
    expect(uploadRes.body.data.avatarUrl).toContain('https://storage.test/avatars/user-1/avatar-');
    expect(state.storageUploads[0].path).toMatch(/^user-1\/avatar-.*\.png$/);

    const removeRes = await request(app)
      .delete('/api/me/avatar')
      .set('Authorization', `Bearer ${validJwt}`);
    expect(removeRes.status).toBe(200);
    expect(removeRes.body.data.removed).toBe(true);
    expect(state.storageRemovals.length).toBe(1);
    expect(state.profile.avatar_storage_path).toBeNull();
  });

  it('requires reauth for email change, preserves unverified email until confirmed, and syncs post-verification', async () => {
    const wrongPw = await request(app)
      .post('/api/me/email-change')
      .set('Authorization', `Bearer ${validJwt}`)
      .send({ newEmail: 'newmail@example.com', currentPassword: 'WrongPassword1!' });
    expect(wrongPw.status).toBe(401);

    const duplicate = await request(app)
      .post('/api/me/email-change')
      .set('Authorization', `Bearer ${validJwt}`)
      .send({ newEmail: 'other@example.com', currentPassword: 'CurrentPass!2026' });
    expect(duplicate.status).toBe(409);

    const reqRes = await request(app)
      .post('/api/me/email-change')
      .set('Authorization', `Bearer ${validJwt}`)
      .send({ newEmail: 'verified.new@example.com', currentPassword: 'CurrentPass!2026' });
    expect(reqRes.status).toBe(200);
    expect(reqRes.body.data.pendingEmail).toBe('verified.new@example.com');
    // Profile email must remain unchanged prior to confirmation!
    expect(state.profile.email).toBe('user1@example.com');
    expect(state.brevoSent.some((m) => m.subject.includes('Email Change Verification Requested'))).toBe(true);

    // Simulate Supabase Auth completing email confirmation
    state.authEmail = 'verified.new@example.com';
    state.pendingEmail = null;
    const syncedProfile = await request(app).get('/api/me').set('Authorization', `Bearer ${validJwt}`);
    expect(syncedProfile.status).toBe(200);
    expect(syncedProfile.body.data.email).toBe('verified.new@example.com');
    expect(state.profile.email).toBe('verified.new@example.com');
    expect(state.brevoSent.some((m) => m.subject.includes('Your Account Email Address Was Updated'))).toBe(true);
  });

  it('exposes security overview, manages active sessions without fake locations, and synchronizes preferences', async () => {
    const secRes = await request(app)
      .get('/api/me/security-overview')
      .set('Authorization', `Bearer ${validJwt}`);
    expect(secRes.status).toBe(200);
    expect(secRes.body.data.sessions).toHaveLength(2);
    expect(secRes.body.data.sessions[0].current).toBe(true);
    expect(secRes.body.data.sessions[0].approximateLocation).toBeNull();

    const revokeOther = await request(app)
      .post('/api/me/sessions/revoke-others')
      .set('Authorization', `Bearer ${validJwt}`);
    expect(revokeOther.status).toBe(200);
    expect(state.signOutCalls.some((c) => c.scope === 'others')).toBe(true);
    expect(state.sessions[1].revoked_at).not.toBeNull();

    const prefRes = await request(app)
      .patch('/api/me/preferences')
      .set('Authorization', `Bearer ${validJwt}`)
      .send({
        themePreference: 'dark',
        language: 'hi',
        dateFormat: 'DD/MM/YYYY',
        timeFormat: '12h',
        defaultDashboardView: 'devices',
        notifications: { emailAlertsEnabled: false, dailySummaryEnabled: true },
      });
    expect(prefRes.status).toBe(200);
    expect(prefRes.body.data.themePreference).toBe('dark');
    expect(prefRes.body.data.language).toBe('hi');
    expect(prefRes.body.data.notifications.dailySummaryEnabled).toBe(true);
  });

  it('requires confirmation & reauth for account deletion, safely unbinds devices, revokes sessions, and emails confirmation', async () => {
    const missingPhrase = await request(app)
      .post('/api/me/delete-account')
      .set('Authorization', `Bearer ${validJwt}`)
      .send({ currentPassword: 'CurrentPass!2026', confirmationText: 'WRONG' });
    expect(missingPhrase.status).toBe(400);

    const wrongPw = await request(app)
      .post('/api/me/delete-account')
      .set('Authorization', `Bearer ${validJwt}`)
      .send({ currentPassword: 'BadPassword!123', confirmationText: 'DELETE' });
    expect(wrongPw.status).toBe(401);

    const delRes = await request(app)
      .post('/api/me/delete-account')
      .set('Authorization', `Bearer ${validJwt}`)
      .send({ currentPassword: 'CurrentPass!2026', confirmationText: 'DELETE' });
    expect(delRes.status).toBe(200);
    expect(delRes.body.data.deleted).toBe(true);
    expect(delRes.body.data.unboundDevicesCount).toBe(1);
    expect(state.devices[0].owner_id).toBeNull();
    expect(state.devices[0].relay_state).toBe('OFF');
    expect(state.devices[0].device_status).toBe('unclaimed');
    expect(state.signOutCalls.some((c) => c.scope === 'global')).toBe(true);
    expect(state.deletedAuthUsers).toEqual(['user-1']);
    expect(state.brevoSent.some((m) => m.subject.includes('Account Deletion Confirmed'))).toBe(true);
  });
});
