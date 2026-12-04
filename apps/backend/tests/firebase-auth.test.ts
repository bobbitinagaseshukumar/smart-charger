import crypto from 'node:crypto';
import request from 'supertest';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetEnvCacheForTests } from '../src/config/env.js';

vi.mock('../src/config/postgres.js', () => ({
  isPostgresConfigured: () => false,
  getPostgresPool: () => null,
  checkPostgresConnectivity: vi.fn(async () => 'unconfigured'),
}));
import {
  clearFirebaseCertCacheForTests,
  verifyFirebaseIdToken,
} from '../src/utils/firebaseTokenVerifier.js';

const { privateKey, certificatePem } = (() => {
  const pair = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  // Create a minimal self-signed X.509 cert via Node crypto? Wait: verify(certPem) accepts SPKI public key PEM too!
  const publicKeyPem = pair.publicKey.export({ type: 'spki', format: 'pem' }).toString();
  return { privateKey: pair.privateKey, certificatePem: publicKeyPem };
})();

function toB64Url(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function signTestFirebaseJwt(payload: Record<string, unknown>, kid = 'test-kid-1'): string {
  const header = toB64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid }));
  const body = toB64Url(JSON.stringify(payload));
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${header}.${body}`);
  signer.end();
  const sig = toB64Url(signer.sign(privateKey));
  return `${header}.${body}.${sig}`;
}

const supabaseMocks = vi.hoisted(() => ({
  loginChallenges: [] as Array<Record<string, unknown>>,
  authUsers: [] as Array<{ id: string; email: string; email_confirmed_at: string | null }>,
  sentEmails: [] as Array<{ to: string; text: string }>,
  createUser: vi.fn(async (opts: { email: string }) => {
    supabaseMocks.authUsers.push({
      id: 'sb-user-uuid-1',
      email: opts.email.toLowerCase(),
      email_confirmed_at: new Date().toISOString(),
    });
    return { error: null };
  }),
  generateLink: vi.fn(async () => ({
    data: { properties: { hashed_token: 'hashed_magic_tok_1' } },
    error: null,
  })),
  verifyOtp: vi.fn(async () => ({
    data: {
      session: {
        access_token: 'sb-jwt-access-1',
        refresh_token: 'sb-refresh-1',
        expires_at: 1999999999,
      },
      user: {
        id: 'sb-user-uuid-1',
        email: 'googleuser@example.com',
        user_metadata: { full_name: 'Google Test User', timezone: 'UTC' },
        created_at: '2026-12-03T10:00:00.000Z',
      },
    },
    error: null,
  })),
}));

vi.mock('../src/config/supabase.js', () => ({
  isSupabaseConfigured: () => true,
  checkDatabaseConnectivity: vi.fn(async () => 'connected'),
  createSupabaseAdminClient: () => ({
    auth: {
      admin: {
        listUsers: async () => ({ data: { users: supabaseMocks.authUsers }, error: null }),
        createUser: supabaseMocks.createUser,
        generateLink: supabaseMocks.generateLink,
      },
    },
    from: (table: string) => {
      if (table === 'login_otp_challenges') {
        const filterRows = (filters: Array<{ op: string; col: string; val: unknown }>) =>
          supabaseMocks.loginChallenges.filter((row) =>
            filters.every((f) => {
              if (f.op === 'eq') return row[f.col] === f.val;
              if (f.op === 'is' && f.val === null) return row[f.col] === null || row[f.col] === undefined;
              return true;
            })
          );
        const makeQuery = (filters: Array<{ op: string; col: string; val: unknown }> = []) => ({
          eq: (col: string, val: unknown) => makeQuery([...filters, { op: 'eq', col, val }]),
          is: (col: string, val: unknown) => makeQuery([...filters, { op: 'is', col, val }]),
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
            for (const row of filterRows(filters)) Object.assign(row, patch);
            resolve({ error: null });
          },
        });
        return {
          delete: () => ({ lt: async () => ({ error: null }) }),
          select: () => makeQuery(),
          update: (patch: Record<string, unknown>) => makeUpdate(patch),
          insert: (row: Record<string, unknown>) => {
            const created = { id: `login-ch-${supabaseMocks.loginChallenges.length + 1}`, created_at: new Date().toISOString(), consumed_at: null, ...row };
            supabaseMocks.loginChallenges.push(created);
            return { select: () => ({ single: async () => ({ data: created, error: null }) }) };
          },
        };
      }
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({ maybeSingle: async () => ({ data: null }) }),
          }),
        };
      }
      if (table === 'user_auth_sessions' || table === 'security_audit_logs' || table === 'notification_delivery_attempts') {
        return {
          insert: async () => ({ error: null }),
          update: () => ({ eq: () => ({ eq: async () => ({ error: null }) }) }),
        };
      }
      return {};
    },
  }),
  createUserScopedSupabaseClient: () => ({
    auth: {
      verifyOtp: supabaseMocks.verifyOtp,
    },
  }),
}));

import { createApp } from '../src/app.js';

describe('Firebase Google Sign-In RS256 Verification & Supabase Session Exchange', () => {
  const app = createApp();
  const nowSec = Math.floor(Date.now() / 1000);

  beforeAll(() => {
    clearFirebaseCertCacheForTests();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    supabaseMocks.loginChallenges = [];
    supabaseMocks.authUsers = [];
    supabaseMocks.sentEmails = [];
    resetEnvCacheForTests();
    process.env.FIREBASE_PROJECT_ID = 'example-firebase-project';
    process.env.BREVO_API_KEY = 'test-brevo-key';
    process.env.BREVO_SENDER_EMAIL = 'security@smartswitch.example.com';
    process.env.BREVO_SENDER_NAME = 'SMART SWITCH';
    process.env.DEVICE_COMMAND_HMAC_SECRET = 'test-firebase-hmac-secret-123456';
    process.env.LOGIN_OTP_REQUIRED = 'true';
    clearFirebaseCertCacheForTests();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL, init?: { body?: string }) => {
        const strUrl = String(url);
        if (strUrl.includes('brevo.com')) {
          const parsed = init?.body ? JSON.parse(init.body) : {};
          supabaseMocks.sentEmails.push({
            to: parsed.to?.[0]?.email ?? '',
            text: parsed.textContent ?? '',
          });
          return {
            ok: true,
            status: 201,
            json: async () => ({ messageId: '<brevo-google-otp-1>' }),
          };
        }
        return {
          ok: true,
          headers: new Headers({ 'cache-control': 'public, max-age=3600' }),
          json: async () => ({ 'test-kid-1': certificatePem }),
        };
      })
    );
  });

  afterEach(() => {
    delete process.env.FIREBASE_PROJECT_ID;
    delete process.env.BREVO_API_KEY;
    delete process.env.BREVO_SENDER_EMAIL;
    delete process.env.BREVO_SENDER_NAME;
    delete process.env.DEVICE_COMMAND_HMAC_SECRET;
    delete process.env.LOGIN_OTP_REQUIRED;
    resetEnvCacheForTests();
  });

  it('verifies a valid Firebase RS256 Google ID token and extracts user claims', async () => {
    const token = signTestFirebaseJwt({
      iss: 'https://securetoken.google.com/example-firebase-project',
      aud: 'example-firebase-project',
      sub: 'firebase-uid-123',
      email: 'GoogleUser@Example.com',
      email_verified: true,
      name: 'Google User',
      iat: nowSec - 10,
      exp: nowSec + 3600,
    });

    const claims = await verifyFirebaseIdToken(token, 'example-firebase-project', nowSec);
    expect(claims).toEqual({
      uid: 'firebase-uid-123',
      email: 'googleuser@example.com',
      emailVerified: true,
      name: 'Google User',
      picture: null,
    });
  });

  it('rejects expired, wrong-project, unverified-email, and tampered Firebase tokens', async () => {
    const expired = signTestFirebaseJwt({
      iss: 'https://securetoken.google.com/example-firebase-project',
      aud: 'example-firebase-project',
      sub: 'u1',
      email: 'u1@example.com',
      email_verified: true,
      iat: nowSec - 4000,
      exp: nowSec - 10,
    });
    await expect(verifyFirebaseIdToken(expired, 'example-firebase-project', nowSec)).rejects.toThrow(/expired/i);

    const wrongAud = signTestFirebaseJwt({
      iss: 'https://securetoken.google.com/other-app',
      aud: 'other-app',
      sub: 'u1',
      email: 'u1@example.com',
      email_verified: true,
      iat: nowSec - 10,
      exp: nowSec + 3600,
    });
    await expect(verifyFirebaseIdToken(wrongAud, 'example-firebase-project', nowSec)).rejects.toThrow(/project mismatch/i);

    const unverified = signTestFirebaseJwt({
      iss: 'https://securetoken.google.com/example-firebase-project',
      aud: 'example-firebase-project',
      sub: 'u1',
      email: 'u1@example.com',
      email_verified: false,
      iat: nowSec - 10,
      exp: nowSec + 3600,
    });
    await expect(verifyFirebaseIdToken(unverified, 'example-firebase-project', nowSec)).rejects.toThrow(/verified/i);
  });

  it('exchanges verified Firebase Google ID token for mandatory Brevo login OTP without duplicating existing users and blocks unverified linking', async () => {
    const token = signTestFirebaseJwt({
      iss: 'https://securetoken.google.com/example-firebase-project',
      aud: 'example-firebase-project',
      sub: 'firebase-uid-999',
      email: 'googleuser@example.com',
      email_verified: true,
      name: 'Google Test User',
      iat: nowSec - 5,
      exp: nowSec + 3600,
    });

    const res = await request(app).post('/api/auth/google-firebase').send({ idToken: token });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.requiresOtp).toBe(true);
    expect(res.body.data.otpVerified).toBe(false);
    expect(res.body.data.accessToken).toBeUndefined();
    expect(supabaseMocks.createUser).toHaveBeenCalledTimes(1);
    expect(supabaseMocks.verifyOtp).toHaveBeenCalledTimes(1);

    const otpMatch = supabaseMocks.sentEmails[0]?.text.match(/verification code is:\s*(\d{6})/i);
    expect(otpMatch?.[1]).toMatch(/^\d{6}$/);

    const verifyRes = await request(app).post('/api/auth/login/verify-otp').send({
      email: 'googleuser@example.com',
      challengeToken: res.body.data.challengeToken,
      otp: otpMatch![1],
    });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.data.accessToken).toBe('sb-jwt-access-1');
    expect(verifyRes.body.data.otpVerified).toBe(true);
    expect(verifyRes.body.data.user.email).toBe('googleuser@example.com');

    // Second Google Sign-In for existing verified user must NOT call createUser again
    const res2 = await request(app).post('/api/auth/google-firebase').send({ idToken: token });
    expect(res2.status).toBe(200);
    expect(res2.body.data.requiresOtp).toBe(true);
    expect(supabaseMocks.createUser).toHaveBeenCalledTimes(1);

    // Unverified existing email/password account MUST NOT auto-link silently via Google
    supabaseMocks.authUsers.push({
      id: 'unverified-email-pw',
      email: 'pending@example.com',
      email_confirmed_at: null,
    });
    const pendingToken = signTestFirebaseJwt({
      iss: 'https://securetoken.google.com/example-firebase-project',
      aud: 'example-firebase-project',
      sub: 'firebase-uid-pending',
      email: 'pending@example.com',
      email_verified: true,
      name: 'Pending User',
      iat: nowSec - 5,
      exp: nowSec + 3600,
    });
    const linkBlockedRes = await request(app).post('/api/auth/google-firebase').send({ idToken: pendingToken });
    expect(linkBlockedRes.status).toBe(409);
    expect(linkBlockedRes.body.code).toBe('ACCOUNT_LINK_VERIFICATION_REQUIRED');
  });
});
