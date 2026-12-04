import crypto from 'node:crypto';
import { getEnv } from '../config/env.js';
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
