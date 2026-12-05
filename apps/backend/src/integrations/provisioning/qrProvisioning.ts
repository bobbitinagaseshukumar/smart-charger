import { parsePairingQrPayload, type ParsedQrPayload } from '@smart-switch/shared-types';
import { ApiError } from '../../utils/ApiError.js';

const FORBIDDEN_QR_KEYS = [
  'wifi_password',
  'psk',
  'private_key',
  'access_token',
  'refresh_token',
  'service_role_key',
  'hmac_secret',
  'device_auth_hash',
  'device_secret',
];

export function validateQrProvisioningPayload(rawPayload: string): ParsedQrPayload {
  const lower = rawPayload.toLowerCase();
  for (const forbidden of FORBIDDEN_QR_KEYS) {
    if (lower.includes(forbidden)) {
      throw new ApiError(
        400,
        'INSECURE_QR_PAYLOAD',
        `QR payload contains forbidden sensitive key (${forbidden}).`
      );
    }
  }

  const parsed = parsePairingQrPayload(rawPayload);
  if (!parsed.ok) {
    const isExpired = parsed.error.toLowerCase().includes('expired');
    throw new ApiError(isExpired ? 410 : 400, isExpired ? 'QR_EXPIRED' : 'INVALID_QR_PAYLOAD', parsed.error);
  }
  return parsed.payload;
}
