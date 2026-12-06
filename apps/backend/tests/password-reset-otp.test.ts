import crypto from 'node:crypto';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  brevoShouldFail: false,
  brevoSentEmails: [] as Array<{ to: string; subject: string; text: string; html: string }>,
  supabasePassword: 'OldStrongPass!2026',
  supabaseUpdateFail: false,
  signOutCalls: [] as Array<{ jwt: string; scope?: string }>,
  challenges: [] as Array<Record<string, unknown>>,
  auditLogs: [] as Array<Record<string, unknown>>,
  deliveryAttempts: [] as Array<Record<string, unknown>>,
  authUserId: 'user-reset-1',
  authEmail: 'reset.user@example.com',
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
    DEVICE_COMMAND_HMAC_SECRET: 'test-otp-hmac-secret-123456',
    MQTT_BROKER_URL: '',
    MQTT_USERNAME: '',
    MQTT_PASSWORD: '',
    MQTT_CLIENT_ID_PREFIX: 'smart-switch',
    RATE_LIMIT_WINDOW_MS: 900000,
    RATE_LIMIT_MAX_REQUESTS: 200,
    AUTH_RATE_LIMIT_MAX: 50,
    EXPO_PUSH_ENABLED: 'false',
    EXPO_ACCESS_TOKEN: '',
    FIREBASE_PROJECT_ID: 'example-firebase',
    BREVO_API_KEY: 'test-brevo-key',
    BREVO_SENDER_EMAIL: 'security@smartswitch.example.com',
    BREVO_SENDER_NAME: 'SMART SWITCH',
    BREVO_WEBHOOK_SECRET: '',
    APP_WEB_URL: 'https://app.smartswitch.example.com',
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
      getUser: async (tok?: string) =>
        tok === 'valid-user-jwt'
          ? { data: { user: { id: state.authUserId, email: state.authEmail } }, error: null }
          : { data: { user: null }, error: { message: 'Invalid token' } },
      signInWithPassword: async ({ email, password }: { email: string; password: string }) => {
        if (email.toLowerCase() === state.authEmail && password === state.supabasePassword) {
          return {
            data: {
              session: { access_token: 'supabase-session-jwt', refresh_token: 'ref-1', expires_at: 9999999999 },
              user: { id: state.authUserId, email: state.authEmail, email_confirmed_at: '2026-12-01T00:00:00Z' },
            },
            error: null,
          };
        }
        return { data: { session: null, user: null }, error: { message: 'Invalid login credentials' } };
      },
    },
    from: () => ({}),
  }),
  createSupabaseAdminClient: () => ({
    auth: {
      admin: {
        updateUserById: async (_uid: string, attrs: { password?: string }) => {
          if (state.supabaseUpdateFail) {
            return { data: { user: null }, error: { message: 'Auth service failed' } };
          }
          if (attrs.password) {
            state.supabasePassword = attrs.password;
          }
          return { data: { user: { id: state.authUserId } }, error: null };
        },
        signOut: async (jwt: string, scope?: string) => {
          state.signOutCalls.push({ jwt, scope });
          return { data: null, error: null };
        },
      },
    },
    from: (table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: (_col: string, val: string) => ({
              maybeSingle: async () => {
                if (val === state.authUserId || val.toLowerCase() === state.authEmail) {
                  return {
                    data: {
                      id: state.authUserId,
                      email: state.authEmail,
                      full_name: 'Test User',
                      timezone: 'UTC',
                      account_status: 'active',
                    },
                  };
                }
                return { data: null };
              },
            }),
          }),
        };
      }

      if (table === 'password_reset_challenges' || table === 'login_otp_challenges') {
        const bucket = table === 'login_otp_challenges' ? state.challenges : state.challenges;
        const filterRows = (filters: Array<{ op: string; col: string; val: unknown }>) =>
          bucket.filter((row) =>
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
              id: `ch-${state.challenges.length + 1}`,
              created_at: new Date().toISOString(),
              consumed_at: null,
              verified_at: null,
              completed_at: null,
              last_resent_at: null,
              verified_session_token_hash: null,
              ...row,
            };
            state.challenges.push(created);
            return { select: () => ({ single: async () => ({ data: created, error: null }) }) };
          },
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

      if (table === 'push_device_tokens') {
        return {
          update: () => ({ eq: async () => ({ error: null }) }),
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

      return {};
    },
  }),
}));

import { createApp } from '../src/app.js';

function extractOtpFromSentEmail(): string {
  const latest = state.brevoSentEmails[state.brevoSentEmails.length - 1];
  const match = latest.text.match(/verification code is:\s*(\d{6})/i);
  if (!match) throw new Error('OTP code missing from sent email body');
  return match[1];
}

describe('OTP-Based Password Reset & Authenticated Password Change (Prompt 13)', () => {
  const app = createApp();
  let testCaseIndex = 0;
  let testIp = '198.51.100.1';

  const postAuth = (path: string, body: Record<string, unknown>, bearerToken?: string) => {
    const req = request(app).post(path).set('X-Forwarded-For', testIp);
    if (bearerToken) {
      req.set('Authorization', `Bearer ${bearerToken}`);
    }
    return req.send(body);
  };

  beforeEach(() => {
    testCaseIndex += 1;
    testIp = `198.51.100.${testCaseIndex}`;
    state.brevoShouldFail = false;
    state.brevoSentEmails = [];
    state.supabasePassword = 'OldStrongPass!2026';
    state.supabaseUpdateFail = false;
    state.signOutCalls = [];
    state.challenges = [];
    state.auditLogs = [];
    state.deliveryAttempts = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: { body?: string }) => {
        if (state.brevoShouldFail) {
          return {
            ok: false,
            status: 503,
            json: async () => ({ message: 'Brevo relay unavailable' }),
          };
        }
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
          json: async () => ({ messageId: `<brevo-otp-${state.brevoSentEmails.length}@relay>` }),
        };
      })
    );
  });

  it('completes full OTP password reset, hashes OTP & token, updates Supabase Auth, revokes sessions, and emails confirmation', async () => {
    const reqRes = await postAuth('/api/auth/password-reset/request-otp', {
      email: 'reset.user@example.com',
    });

    expect(reqRes.status).toBe(200);
    expect(reqRes.body.data.accepted).toBe(true);
    expect(reqRes.body.data.maskedEmail).toBe('re***@example.com');
    const challengeToken = reqRes.body.data.challengeToken as string;
    expect(challengeToken).toMatch(/^[a-f0-9]{64}$/);

    // Verify OTP was hashed in DB (never plaintext!)
    const otp = extractOtpFromSentEmail();
    expect(state.brevoSentEmails[0].subject).toBe('Smart Switch | Password Reset Verification Code');
    expect(state.challenges[0].otp_hash).not.toBe(otp);
    expect(state.challenges[0].challenge_token_hash).not.toBe(challengeToken);
    expect(JSON.stringify(state.deliveryAttempts)).not.toContain(otp);

    // Verify wrong OTP fails and increments attempts
    const badVerify = await postAuth('/api/auth/password-reset/verify-otp', {
      email: 'reset.user@example.com',
      challengeToken,
      otp: '000000' === otp ? '111111' : '000000',
    });
    expect(badVerify.status).toBe(400);
    expect(state.challenges[0].attempts).toBe(1);

    // Verify valid OTP succeeds
    const goodVerify = await postAuth('/api/auth/password-reset/verify-otp', {
      email: 'reset.user@example.com',
      challengeToken,
      otp,
    });
    expect(goodVerify.status).toBe(200);
    expect(goodVerify.body.data.verified).toBe(true);
    const resetToken = goodVerify.body.data.resetToken as string;

    // OTP cannot be reused once verified
    const replayOtp = await postAuth('/api/auth/password-reset/verify-otp', {
      email: 'reset.user@example.com',
      challengeToken,
      otp,
    });
    expect(replayOtp.status).toBe(409);

    // Weak password rejected without consuming resetToken
    const weakRes = await postAuth('/api/auth/password-reset/complete', {
      resetToken,
      newPassword: 'weak',
      confirmPassword: 'weak',
    });
    expect(weakRes.status).toBe(400);

    // Same password as current rejected
    const sameRes = await postAuth('/api/auth/password-reset/complete', {
      resetToken,
      newPassword: 'OldStrongPass!2026',
      confirmPassword: 'OldStrongPass!2026',
    });
    expect(sameRes.status).toBe(400);
    expect(sameRes.body.code).toBe('PASSWORD_REUSE_REJECTED');

    // Valid strong new password updates Supabase Auth, revokes global sessions, sends confirmation email
    const newStrong = 'NewSecurePass#2026!';
    const completeRes = await postAuth('/api/auth/password-reset/complete', {
      resetToken,
      newPassword: newStrong,
      confirmPassword: newStrong,
    });

    expect(completeRes.status).toBe(200);
    expect(completeRes.body.data.passwordUpdated).toBe(true);
    expect(completeRes.body.data.sessionsRevoked).toBe(true);
    expect(completeRes.body.data.session?.accessToken).toBe('supabase-session-jwt');
    expect(completeRes.body.data.session?.otpVerified).toBe(true);
    expect(state.supabasePassword).toBe(newStrong);
    expect(state.signOutCalls.some((s) => s.scope === 'global')).toBe(true);

    // Confirmation email sent via Brevo
    const confirmEmail = state.brevoSentEmails.find((e) =>
      e.subject.includes('Your Password Was Changed Successfully')
    );
    expect(confirmEmail).toBeTruthy();
    expect(confirmEmail?.text).toContain('re***@example.com');

    // Replay of completeReset with same resetToken is blocked
    const replayComplete = await postAuth('/api/auth/password-reset/complete', {
      resetToken,
      newPassword: 'AnotherPass#2026!',
      confirmPassword: 'AnotherPass#2026!',
    });
    expect(replayComplete.status).toBe(409);

    // Old password no longer signs in; new password succeeds
    const oldLogin = await postAuth('/api/auth/login', {
      email: 'reset.user@example.com',
      password: 'OldStrongPass!2026',
    });
    expect(oldLogin.status).toBe(401);

    const newLogin = await postAuth('/api/auth/login', {
      email: 'reset.user@example.com',
      password: newStrong,
    });
    expect(newLogin.status).toBe(200);
    expect(newLogin.body.data.requiresOtp).toBe(true);
    expect(newLogin.body.data.challengeToken).toBeTruthy();
  });

  it('prevents user enumeration on unknown email and returns 503 safely if Brevo fails', async () => {
    const unknownRes = await postAuth('/api/auth/password-reset/request-otp', {
      email: 'nonexistent@example.com',
    });
    expect(unknownRes.status).toBe(200);
    expect(unknownRes.body.data.accepted).toBe(true);
    expect(state.brevoSentEmails).toHaveLength(0);

    state.brevoShouldFail = true;
    const failedMailRes = await postAuth('/api/auth/password-reset/request-otp', {
      email: 'reset.user@example.com',
    });
    expect(failedMailRes.status).toBe(503);
    expect(state.challenges[0].status).toBe('expired');
  });

  it('rejects expired OTPs, enforces max attempt lockouts, and supersedes old OTPs on resend', async () => {
    const reqRes = await postAuth('/api/auth/password-reset/request-otp', {
      email: 'reset.user@example.com',
    });
    const token1 = reqRes.body.data.challengeToken as string;
    const otp1 = extractOtpFromSentEmail();

    // Resend cooldown check (<30s) -> 429
    const fastResend = await postAuth('/api/auth/password-reset/resend-otp', {
      email: 'reset.user@example.com',
      challengeToken: token1,
    });
    expect(fastResend.status).toBe(429);

    // Backdate challenge created_at to bypass cooldown & test valid resend superseding old challenge
    state.challenges[0].created_at = new Date(Date.now() - 45_000).toISOString();
    const resendRes = await postAuth('/api/auth/password-reset/resend-otp', {
      email: 'reset.user@example.com',
      challengeToken: token1,
    });
    expect(resendRes.status).toBe(200);
    const token2 = resendRes.body.data.challengeToken as string;
    const otp2 = extractOtpFromSentEmail();

    // Old challenge is superseded
    const oldVerify = await postAuth('/api/auth/password-reset/verify-otp', {
      email: 'reset.user@example.com',
      challengeToken: token1,
      otp: otp1,
    });
    expect(oldVerify.status).toBe(400);

    // Unauthorized email mismatch against token2 rejected
    const wrongEmailVerify = await postAuth('/api/auth/password-reset/verify-otp', {
      email: 'attacker@example.com',
      challengeToken: token2,
      otp: otp2,
    });
    expect(wrongEmailVerify.status).toBe(400);

    // 5 incorrect attempts lock the challenge cleanly
    for (let i = 0; i < 5; i++) {
      const wrongOtp = otp2 === '999999' ? '888888' : '999999';
      const attemptRes = await postAuth('/api/auth/password-reset/verify-otp', {
        email: 'reset.user@example.com',
        challengeToken: token2,
        otp: wrongOtp,
      });
      expect(attemptRes.status).toBe(i === 4 ? 429 : 400);
    }

    // Even valid OTP fails after lockout
    const lockedVerify = await postAuth('/api/auth/password-reset/verify-otp', {
      email: 'reset.user@example.com',
      challengeToken: token2,
      otp: otp2,
    });
    expect(lockedVerify.status).toBe(429);

    // Expired OTP rejected with 410
    const req3 = await postAuth('/api/auth/password-reset/request-otp', {
      email: 'reset.user@example.com',
    });
    const latestIdx = state.challenges.length - 1;
    state.challenges[latestIdx].expires_at = new Date(Date.now() - 10_000).toISOString();
    const expVerify = await postAuth('/api/auth/password-reset/verify-otp', {
      email: 'reset.user@example.com',
      challengeToken: req3.body.data.challengeToken,
      otp: extractOtpFromSentEmail(),
    });
    expect(expVerify.status).toBe(410);
  });

  it('supports authenticated change-password verifying currentPassword and sending Brevo confirmation', async () => {
    const unauth = await postAuth('/api/auth/change-password', {
      currentPassword: 'OldStrongPass!2026',
      newPassword: 'ChangedStrong!2026#',
      confirmPassword: 'ChangedStrong!2026#',
    });
    expect(unauth.status).toBe(401);

    const badCurrent = await postAuth(
      '/api/auth/change-password',
      {
        currentPassword: 'WrongPassword123!',
        newPassword: 'ChangedStrong!2026#',
        confirmPassword: 'ChangedStrong!2026#',
      },
      'valid-user-jwt'
    );
    expect(badCurrent.status).toBe(401);

    const okChange = await postAuth(
      '/api/auth/change-password',
      {
        currentPassword: 'OldStrongPass!2026',
        newPassword: 'ChangedStrong!2026#',
        confirmPassword: 'ChangedStrong!2026#',
      },
      'valid-user-jwt'
    );
    expect(okChange.status).toBe(200);
    expect(state.supabasePassword).toBe('ChangedStrong!2026#');
    expect(
      state.brevoSentEmails.some((e) => e.subject.includes('Your Password Was Changed Successfully'))
    ).toBe(true);
  });
});
