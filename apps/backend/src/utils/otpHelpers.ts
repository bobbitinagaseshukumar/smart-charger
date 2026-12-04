import crypto from 'node:crypto';
import { getEnv } from '../config/env.js';
import { createSupabaseAdminClient } from '../config/supabase.js';
import * as postgresConfig from '../config/postgres.js';
import { ApiError } from './ApiError.js';
import { evaluatePasswordPolicy } from './passwordPolicy.js';

export const OTP_EXPIRY_SECONDS = 5 * 60;
export const RESEND_COOLDOWN_SECONDS = 30;
export const MAX_ATTEMPTS_PER_CHALLENGE = 5;
export const MAX_RESENDS_PER_CHALLENGE = 3;

export function getOtpSigningKey(): string {
  const env = getEnv();
  const key = env.DEVICE_COMMAND_HMAC_SECRET?.trim() || env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (key) return key;
  if (env.NODE_ENV === 'production') {
    throw new ApiError(503, 'SECURITY_MISCONFIGURATION', 'OTP signing secret is not configured.');
  }
  return 'smart-switch-otp-dev-key';
}

export function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function hashOtpForChallenge(challengeTokenHash: string, otp: string): string {
  return crypto
    .createHmac('sha256', getOtpSigningKey())
    .update(`${challengeTokenHash}:${otp}`)
    .digest('hex');
}

/** Generates a cryptographically secure 6-digit numeric OTP, preserving leading zeros. */
export function generateNumericOtp(): string {
  return crypto.randomInt(0, 1_000_000).toString().padStart(6, '0');
}

export function generateOpaqueToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function assertValidPassword(password: string): void {
  const policy = evaluatePasswordPolicy(password);
  if (!policy.valid) {
    throw new ApiError(
      400,
      'WEAK_PASSWORD',
      `Password does not meet security requirements: ${policy.errors.join(', ')}.`
    );
  }
}

function deriveAesKey(): Buffer {
  return crypto.createHash('sha256').update(`aes-reg-otp:${getOtpSigningKey()}`).digest();
}

/**
 * Encrypts short-lived signup payload during the 5-minute OTP verification window
 * so plaintext passwords are never stored in PostgreSQL.
 */
export function encryptTransientSecret(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', deriveAesKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptTransientSecret(payload: string): string {
  const parts = payload.split(':');
  if (parts.length !== 3) {
    throw new ApiError(400, 'CHALLENGE_INVALID', 'Registration verification session is invalid.');
  }
  const [ivHex, tagHex, dataHex] = parts;
  try {
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      deriveAesKey(),
      Buffer.from(ivHex, 'hex')
    );
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataHex, 'hex')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    throw new ApiError(400, 'CHALLENGE_INVALID', 'Registration verification session has expired or is corrupted.');
  }
}

export async function findAuthUserByEmail(
  email: string
): Promise<{ id: string; email_confirmed_at?: string | null } | null> {
  const normalized = email.trim().toLowerCase();
  try {
    const mod = postgresConfig as Record<string, unknown>;
    const poolFn = Object.prototype.hasOwnProperty.call(mod, 'getPostgresPool') ? mod.getPostgresPool : null;
    const pool =
      typeof poolFn === 'function'
        ? (poolFn as () => { query: <T>(sql: string, params: unknown[]) => Promise<{ rows: T[] }> } | null)()
        : null;
    if (pool) {
      const { rows } = await pool.query<{ id: string; email_confirmed_at: string | null }>(
        'SELECT id, email_confirmed_at FROM auth.users WHERE lower(email) = $1 LIMIT 1',
        [normalized]
      );
      return rows[0] ?? null;
    }
  } catch {
    // Fall back to Supabase Admin API if auth.users direct query or pool helper is unavailable
  }

  const admin = createSupabaseAdminClient();
  const listFn = admin.auth?.admin?.listUsers;
  if (typeof listFn !== 'function') return null;

  try {
    let page = 1;
    while (page <= 10) {
      const { data, error } = await listFn.call(admin.auth.admin, { page, perPage: 200 });
      if (error || !data?.users?.length) break;
      const hit = data.users.find((u) => (u.email ?? '').toLowerCase() === normalized);
      if (hit) return hit;
      if (data.users.length < 200) break;
      page += 1;
    }
  } catch {
    // Fall back gracefully when listUsers is unavailable in minimal test mocks
  }
  return null;
}
