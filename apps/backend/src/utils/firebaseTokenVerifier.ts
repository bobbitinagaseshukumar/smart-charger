import crypto from 'node:crypto';
import { ApiError } from './ApiError.js';

const GOOGLE_X509_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let cachedCerts: { certs: Record<string, string>; expiresAtMs: number } | null = null;

export interface VerifiedFirebaseClaims {
  uid: string;
  email: string;
  emailVerified: boolean;
  name: string | null;
  picture: string | null;
}

function decodeBase64UrlToBuffer(segment: string): Buffer {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (segment.length % 4)) % 4);
  return Buffer.from(padded, 'base64');
}

function parseMaxAgeMs(cacheControl: string | null): number {
  const match = cacheControl?.match(/max-age=(\d+)/i);
  const seconds = match ? Number(match[1]) : 3600;
  return Number.isFinite(seconds) && seconds > 60 ? seconds * 1000 : 3600 * 1000;
}

async function getGooglePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (cachedCerts && cachedCerts.expiresAtMs > now) {
    return cachedCerts.certs;
  }

  const res = await fetch(GOOGLE_X509_CERTS_URL);
  if (!res.ok) {
    throw new ApiError(503, 'FIREBASE_CERTS_UNAVAILABLE', 'Unable to fetch Firebase verification keys.');
  }

  const certs = (await res.json()) as Record<string, string>;
  cachedCerts = {
    certs,
    expiresAtMs: now + parseMaxAgeMs(res.headers.get('cache-control')),
  };
  return certs;
}

export function clearFirebaseCertCacheForTests(): void {
  cachedCerts = null;
}

/**
 * Cryptographically verifies a Firebase Auth RS256 ID token against Google's
 * rotating X.509 public keys and enforces issuer, audience, expiry, and email verification.
 */
export async function verifyFirebaseIdToken(
  idToken: string,
  expectedProjectId: string,
  nowSec = Math.floor(Date.now() / 1000)
): Promise<VerifiedFirebaseClaims> {
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new ApiError(401, 'INVALID_FIREBASE_TOKEN', 'Malformed Firebase ID token.');
  }

  const [headerB64, payloadB64, signatureB64] = parts;
  let header: { alg?: string; kid?: string };
  let payload: Record<string, unknown>;

  try {
    header = JSON.parse(decodeBase64UrlToBuffer(headerB64).toString('utf8')) as {
      alg?: string;
      kid?: string;
    };
    payload = JSON.parse(decodeBase64UrlToBuffer(payloadB64).toString('utf8')) as Record<
      string,
      unknown
    >;
  } catch {
    throw new ApiError(401, 'INVALID_FIREBASE_TOKEN', 'Invalid Firebase JWT encoding.');
  }

  if (header.alg !== 'RS256' || !header.kid) {
    throw new ApiError(401, 'INVALID_FIREBASE_TOKEN', 'Unsupported Firebase token signature algorithm.');
  }

  const certs = await getGooglePublicCerts();
  const certPem = certs[header.kid];
  if (!certPem) {
    throw new ApiError(401, 'INVALID_FIREBASE_TOKEN', 'Unknown Firebase signing key ID.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();

  const signatureBytes = decodeBase64UrlToBuffer(signatureB64);
  if (!verifier.verify(certPem, signatureBytes)) {
    throw new ApiError(401, 'INVALID_FIREBASE_TOKEN', 'Invalid Firebase ID token signature.');
  }

  const exp = Number(payload.exp);
  const iat = Number(payload.iat);
  const expectedIssuer = `https://securetoken.google.com/${expectedProjectId}`;

  if (!Number.isFinite(exp) || exp <= nowSec) {
    throw new ApiError(401, 'FIREBASE_TOKEN_EXPIRED', 'Firebase ID token has expired.');
  }
  if (!Number.isFinite(iat) || iat > nowSec + 300) {
    throw new ApiError(401, 'INVALID_FIREBASE_TOKEN', 'Firebase token issued-at timestamp is invalid.');
  }
  if (payload.aud !== expectedProjectId || payload.iss !== expectedIssuer) {
    throw new ApiError(401, 'INVALID_FIREBASE_TOKEN', 'Firebase token project mismatch.');
  }

  const uid = typeof payload.sub === 'string' ? payload.sub.trim() : '';
  const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
  const emailVerified = payload.email_verified === true;

  if (!uid || !email) {
    throw new ApiError(401, 'INVALID_FIREBASE_TOKEN', 'Firebase token is missing user identity or email.');
  }
  if (!emailVerified) {
    throw new ApiError(403, 'EMAIL_NOT_VERIFIED', 'Google email address must be verified.');
  }

  return {
    uid,
    email,
    emailVerified,
    name: typeof payload.name === 'string' ? payload.name.trim() : null,
    picture: typeof payload.picture === 'string' ? payload.picture.trim() : null,
  };
}
