import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { evaluatePasswordPolicy } from '../src/utils/passwordPolicy.js';

const state = vi.hoisted(() => ({
  brevoSentEmails: [] as Array<{ to: string; subject: string; text: string; html: string }>,
  regChallenges: [] as Array<Record<string, unknown>>,
  authUsers: [] as Array<{
    id: string;
    email: string;
    password: string;
    email_confirmed_at: string | null;
    user_metadata: Record<string, unknown>;
  }>,
  profiles: [] as Array<Record<string, unknown>>,
  auditLogs: [] as Array<Record<string, unknown>>,
  deliveryAttempts: [] as Array<Record<string, unknown>>,
  legacySignUpCalls: 0,
  legacyResendCalls: 0,
  legacyResetEmailCalls: 0,
}));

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
    DEVICE_COMMAND_HMAC_SECRET: 'test-reg-otp-hmac-secret-123456',
    MQTT_BROKER_URL: '',
    MQTT_USERNAME: '',
    MQTT_PASSWORD: '',
    MQTT_CLIENT_ID_PREFIX: 'smart-switch',
    RATE_LIMIT_WINDOW_MS: 900000,
    RATE_LIMIT_MAX_REQUESTS: 200,
    AUTH_RATE_LIMIT_MAX: 50,
    EXPO_PUSH_ENABLED: 'false',
    EXPO_ACCESS_TOKEN: '',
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
  createUserScopedSupabaseClient: () => ({
    auth: {
      signUp: async () => {
        state.legacySignUpCalls += 1;
        return { data: {}, error: { message: 'Should not call signUp' } };
      },
      resend: async () => {
        state.legacyResendCalls += 1;
        return { error: null };
      },
      resetPasswordForEmail: async () => {
        state.legacyResetEmailCalls += 1;
        return { error: null };
      },
      signInWithPassword: async ({ email, password }: { email: string; password: string }) => {
        const hit = state.authUsers.find(
          (u) => u.email.toLowerCase() === email.toLowerCase() && u.password === password
        );
        if (!hit) {
          return { data: { session: null, user: null }, error: { message: 'Invalid login credentials' } };
        }
        return {
          data: {
            session: { access_token: 'jwt-ok', refresh_token: 'ref-ok', expires_at: 9999999999 },
            user: {
              id: hit.id,
              email: hit.email,
              email_confirmed_at: hit.email_confirmed_at,
              user_metadata: hit.user_metadata,
              created_at: new Date().toISOString(),
            },
          },
          error: null,
        };
      },
    },
    from: () => ({}),
  }),
  createSupabaseAdminClient: () => ({
    auth: {
      admin: {
        listUsers: async () => ({ data: { users: state.authUsers }, error: null }),
        createUser: async (opts: {
          email: string;
          password: string;
          email_confirm: boolean;
          user_metadata?: Record<string, unknown>;
        }) => {
          const exists = state.authUsers.some((u) => u.email.toLowerCase() === opts.email.toLowerCase());
          if (exists) {
            return { data: { user: null }, error: { message: 'User already registered' } };
          }
          const created = {
            id: `usr-${state.authUsers.length + 1}`,
            email: opts.email.toLowerCase(),
            password: opts.password,
            email_confirmed_at: opts.email_confirm ? new Date().toISOString() : null,
            user_metadata: opts.user_metadata ?? {},
          };
          state.authUsers.push(created);
          return { data: { user: created }, error: null };
        },
        updateUserById: async (uid: string, attrs: { password?: string; email_confirm?: boolean; user_metadata?: Record<string, unknown> }) => {
          const u = state.authUsers.find((item) => item.id === uid);
          if (!u) return { data: { user: null }, error: { message: 'Not found' } };
          if (attrs.password) u.password = attrs.password;
          if (attrs.email_confirm) u.email_confirmed_at = new Date().toISOString();
          if (attrs.user_metadata) u.user_metadata = { ...u.user_metadata, ...attrs.user_metadata };
          return { data: { user: u }, error: null };
        },
      },
    },
    from: (table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: (_c: string, val: string) => ({
              maybeSingle: async () => ({
                data: state.profiles.find((p) => p.email === val || p.id === val) ?? null,
              }),
            }),
          }),
          upsert: async (row: Record<string, unknown>) => {
            const idx = state.profiles.findIndex((p) => p.id === row.id);
            if (idx >= 0) state.profiles[idx] = { ...state.profiles[idx], ...row };
            else state.profiles.push(row);
            return { error: null };
          },
        };
      }

      if (table === 'registration_otp_challenges' || table === 'login_otp_challenges') {
        const filterRows = (filters: Array<{ op: string; col: string; val: unknown }>) =>
          state.regChallenges.filter((row) =>
            filters.every((f) => {
              if (f.op === 'eq') return row[f.col] === f.val;
              if (f.op === 'is' && f.val === null) return row[f.col] === null || row[f.col] === undefined;
              return true;
            })
          );

        const makeQuery = (filters: Array<{ op: string; col: string; val: unknown }> = []) => ({
          eq: (col: string, val: unknown) => makeQuery([...filters, { op: 'eq', col, val }]),
          is: (col: string, val: unknown) => makeQuery([...filters, { op: 'is', col, val }]),
          lt: () => Promise.resolve({ error: null }),
          maybeSingle: async () => ({ data: filterRows(filters)[0] ?? null }),
        });

        const makeUpdate = (patch: Record<string, unknown>, filters: Array<{ op: string; col: string; val: unknown }> = []) => ({
          eq: (col: string, val: unknown) => makeUpdate(patch, [...filters, { op: 'eq', col, val }]),
          is: (col: string, val: unknown) => makeUpdate(patch, [...filters, { op: 'is', col, val }]),
          select: () => ({
            maybeSingle: async () => {
              const matched = filterRows(filters);
              if (matched.length === 0) return { data: null };
              Object.assign(matched[0], patch);
              return { data: matched[0] };
            },
          }),
          then: (resolve: (v: { error: null }) => void) => {
            for (const row of filterRows(filters)) {
              Object.assign(row, patch);
            }
            resolve({ error: null });
          },
        });

        return {
          delete: () => ({ lt: async () => ({ error: null }) }),
          select: () => makeQuery(),
          update: (patch: Record<string, unknown>) => makeUpdate(patch),
          insert: (row: Record<string, unknown>) => {
            const created = {
              id: `reg-ch-${state.regChallenges.length + 1}`,
              created_at: new Date().toISOString(),
              consumed_at: null,
              verified_at: null,
              last_resent_at: null,
              ...row,
            };
            state.regChallenges.push(created);
            return { select: () => ({ single: async () => ({ data: created, error: null }) }) };
          },
        };
      }

      if (table === 'password_reset_challenges') {
        return {
          delete: () => ({ lt: async () => ({ error: null }) }),
          select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }) }),
          update: () => ({ eq: () => ({ eq: async () => ({ error: null }) }) }),
        };
      }

      if (table === 'security_audit_logs') {
        return {
          insert: async (row: Record<string, unknown>) => {
            state.auditLogs.push(row);
            return { error: null };
          },
        };
      }

      if (table === 'notification_delivery_attempts') {
        return {
          insert: async (row: Record<string, unknown>) => {
            state.deliveryAttempts.push(row);
            return { error: null };
          },
        };
      }

      if (table === 'user_auth_sessions') {
        return {
          insert: async () => ({ error: null }),
          update: () => ({ eq: () => ({ eq: async () => ({ error: null }) }) }),
        };
      }

      return {};
    },
  }),
}));

import { createApp } from '../src/app.js';

function extractLastOtp(): string {
  const latest = state.brevoSentEmails[state.brevoSentEmails.length - 1];
  const match = latest.text.match(/verification code is:\s*(\d{6})/i);
  if (!match) throw new Error('OTP code missing from sent email body');
  return match[1];
}

describe('Registration Numeric OTP, No Supabase Links & 6-Char Password Policy', () => {
  const app = createApp();
  let ipIdx = 1;

  const post = (path: string, body: Record<string, unknown>) =>
    request(app).post(path).set('X-Forwarded-For', `198.51.200.${ipIdx++}`).send(body);

  beforeEach(() => {
    state.brevoSentEmails = [];
    state.regChallenges = [];
    state.authUsers = [];
    state.profiles = [];
    state.auditLogs = [];
    state.deliveryAttempts = [];
    state.legacySignUpCalls = 0;
    state.legacyResendCalls = 0;
    state.legacyResetEmailCalls = 0;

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
          json: async () => ({ messageId: `<brevo-reg-${state.brevoSentEmails.length}@relay>` }),
        };
      })
    );
  });

  it('enforces 6-character minimum password policy while scoring stronger passwords', () => {
    expect(evaluatePasswordPolicy('abc12').valid).toBe(false);
    expect(evaluatePasswordPolicy('abc123').valid).toBe(true);
    expect(evaluatePasswordPolicy('nouppercase12!').valid).toBe(true);
    expect(evaluatePasswordPolicy('NOLOWERCASE12!').valid).toBe(true);
    expect(evaluatePasswordPolicy('NoNumbersHere!').valid).toBe(true);
    expect(evaluatePasswordPolicy('NoSpecialChar123').valid).toBe(true);
    expect(evaluatePasswordPolicy('Smart@Switch2026').valid).toBe(true);
    expect(evaluatePasswordPolicy('Smart@Switch2026').label).toBe('Strong');
    expect(evaluatePasswordPolicy('VeryLongPasswordExample2026!').valid).toBe(true);
  });

  it('completes Brevo numeric OTP registration, automatically establishes authenticated session without a second login, and enforces OTP security rules', async () => {
    // Rejects weak password (<6 characters)
    const shortPw = await post('/api/auth/register', {
      fullName: 'Seshu Kumar',
      email: 'new.user@example.com',
      password: '12345',
    });
    expect(shortPw.status).toBe(400);

    // Accepts 6+ character password and sends numeric OTP via Brevo (never calls auth.signUp)
    const regRes = await post('/api/auth/register', {
      fullName: 'Seshu Kumar',
      email: 'new.user@example.com',
      password: 'Smart@Switch2026',
      timezone: 'Asia/Kolkata',
    });
    expect(regRes.status).toBe(201);
    expect(regRes.body.data.requiresOtp).toBe(true);
    expect(regRes.body.data.challengeToken).toBeTruthy();
    expect(state.legacySignUpCalls).toBe(0);
    // Account MUST NOT exist yet before OTP verification
    expect(state.authUsers).toHaveLength(0);

    const challengeRow = state.regChallenges[0];
    const sentEmail = state.brevoSentEmails[0];
    const otp1 = extractLastOtp();
    expect(sentEmail.subject).toContain('Registration Code');
    // OTP must NOT be stored plaintext and OTP email must NOT contain clickable auth links
    expect(challengeRow.otp_hash).not.toBe(otp1);
    expect(challengeRow.encrypted_password_payload).not.toBe('Smart@Switch2026');
    expect(sentEmail.html).not.toContain('<a href="https://smart-charger.vercel.app/register"');
    expect(JSON.stringify(regRes.body)).not.toContain(otp1);

    // Resend cooldown enforced within 30s
    const cooldownRes = await post('/api/auth/register/resend-otp', {
      email: 'new.user@example.com',
      challengeToken: regRes.body.data.challengeToken,
    });
    expect(cooldownRes.status).toBe(429);

    // Advance clock past 30s cooldown & resend
    state.regChallenges[0].created_at = new Date(Date.now() - 35_000).toISOString();
    const resendRes = await post('/api/auth/register/resend-otp', {
      email: 'new.user@example.com',
      challengeToken: regRes.body.data.challengeToken,
    });
    expect(resendRes.status).toBe(200);
    const token2 = resendRes.body.data.challengeToken;
    const otp2 = extractLastOtp();

    // Old OTP challenge is superseded
    const oldVerify = await post('/api/auth/register/verify-otp', {
      email: 'new.user@example.com',
      challengeToken: regRes.body.data.challengeToken,
      otp: otp1,
    });
    expect(oldVerify.status).toBe(400);

    // Wrong OTP increments attempts and fails
    const badOtpRes = await post('/api/auth/register/verify-otp', {
      email: 'new.user@example.com',
      challengeToken: token2,
      otp: otp2 === '000000' ? '111111' : '000000',
    });
    expect(badOtpRes.status).toBe(400);

    // Valid OTP creates verified Supabase account, establishes session immediately, and scrubs transient payload
    const verifyRes = await post('/api/auth/register/verify-otp', {
      email: 'new.user@example.com',
      challengeToken: token2,
      otp: otp2,
    });
    expect(verifyRes.status).toBe(201);
    expect(verifyRes.body.data.registrationCompleted).toBe(true);
    expect(verifyRes.body.data.otpVerified).toBe(true);
    expect(verifyRes.body.data.accessToken).toBe('jwt-ok');
    expect(verifyRes.body.data.refreshToken).toBe('ref-ok');
    expect(verifyRes.body.data.user.fullName).toBe('Seshu Kumar');
    expect(state.authUsers).toHaveLength(1);
    expect(state.authUsers[0].email_confirmed_at).toBeTruthy();
    expect(state.regChallenges[1].encrypted_password_payload).toBeNull();

    // Reuse of verified OTP rejected
    const reuseRes = await post('/api/auth/register/verify-otp', {
      email: 'new.user@example.com',
      challengeToken: token2,
      otp: otp2,
    });
    expect(reuseRes.status).toBe(409);

    // Signing out and logging back in enforces mandatory Login OTP on subsequent sign-ins
    const loginRes = await post('/api/auth/login', {
      email: 'new.user@example.com',
      password: 'Smart@Switch2026',
    });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.data.requiresOtp).toBe(true);
    expect(loginRes.body.data.otpVerified).toBe(false);
    expect(loginRes.body.data.accessToken).toBeUndefined();

    const loginOtp = extractLastOtp();
    const verifyLoginRes = await post('/api/auth/login/verify-otp', {
      email: 'new.user@example.com',
      challengeToken: loginRes.body.data.challengeToken,
      otp: loginOtp,
    });
    expect(verifyLoginRes.status).toBe(200);
    expect(verifyLoginRes.body.data.accessToken).toBe('jwt-ok');
    expect(verifyLoginRes.body.data.otpVerified).toBe(true);

    // Duplicate registration with existing email rejected with 409
    const dupRes = await post('/api/auth/register', {
      fullName: 'Duplicate User',
      email: 'new.user@example.com',
      password: 'Another@Pass2026!',
    });
    expect(dupRes.status).toBe(409);
  });

  it('blocks unverified accounts from logging in and routes /forgot-password through Brevo OTP instead of Supabase links', async () => {
    state.authUsers.push({
      id: 'unverified-1',
      email: 'unverified@example.com',
      password: 'secret',
      email_confirmed_at: null,
      user_metadata: { full_name: 'Unverified' },
    });

    const unverifiedLogin = await post('/api/auth/login', {
      email: 'unverified@example.com',
      password: 'secret',
    });
    expect(unverifiedLogin.status).toBe(403);
    expect(unverifiedLogin.body.code).toBe('EMAIL_NOT_VERIFIED');

    const forgotRes = await post('/api/auth/forgot-password', {
      email: 'unverified@example.com',
    });
    expect(forgotRes.status).toBe(200);
    expect(state.legacyResetEmailCalls).toBe(0);
    expect(state.legacyResendCalls).toBe(0);
  });
});
