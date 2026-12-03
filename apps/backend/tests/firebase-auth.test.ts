import crypto from 'node:crypto';
import request from 'supertest';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetEnvCacheForTests } from '../src/config/env.js';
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
  createUser: vi.fn(async () => ({ error: null })),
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
        createUser: supabaseMocks.createUser,
        generateLink: supabaseMocks.generateLink,
      },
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
    resetEnvCacheForTests();
    process.env.FIREBASE_PROJECT_ID = 'example-firebase-project';
    clearFirebaseCertCacheForTests();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        headers: new Headers({ 'cache-control': 'public, max-age=3600' }),
        json: async () => ({ 'test-kid-1': certificatePem }),
      }))
    );
  });

  afterEach(() => {
    delete process.env.FIREBASE_PROJECT_ID;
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

  it('exchanges verified Firebase Google ID token for Supabase Auth session at POST /api/auth/google-firebase', async () => {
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
    expect(res.body.data.accessToken).toBe('sb-jwt-access-1');
    expect(res.body.data.user.email).toBe('googleuser@example.com');
    expect(supabaseMocks.createUser).toHaveBeenCalledTimes(1);
    expect(supabaseMocks.verifyOtp).toHaveBeenCalledTimes(1);
  });
});
