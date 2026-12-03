import crypto from 'node:crypto';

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
