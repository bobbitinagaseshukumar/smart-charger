import crypto from 'node:crypto';
import { getEnv } from '../config/env.js';
import { logger } from '../config/logger.js';
import { ApiError } from './ApiError.js';

export function requireCommandSigningSecret(purpose = 'command_dispatch'): string {
  const secret = getEnv().DEVICE_COMMAND_HMAC_SECRET?.trim();
  if (!secret) {
    logger.error(
      { purpose },
      'Command signing secret (DEVICE_COMMAND_HMAC_SECRET) is missing; refusing unsigned dispatch.'
    );
    throw new ApiError(
      503,
      'COMMAND_SIGNING_SECRET_UNCONFIGURED',
      'Device command signing is unavailable due to missing server configuration.'
    );
  }
  return secret;
}

export function generateCommandIdentifier(deviceId: string): string {
  const nonce = crypto.randomBytes(6).toString('hex');
  return `cmd_${deviceId.slice(0, 8)}_${Date.now()}_${nonce}`;
}

export function hashSecret(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function computeHmacSignature(secret: string, payload: string): string {
  return crypto.createHmac('sha256', secret).update(payload).digest('hex');
}

export function timingSafeCompareHex(a: string, b: string): boolean {
  try {
    const bufA = Buffer.from(a, 'hex');
    const bufB = Buffer.from(b, 'hex');
    if (bufA.length === 0 || bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
  } catch {
    return false;
  }
}
