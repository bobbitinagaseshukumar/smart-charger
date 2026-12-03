import type { ParsedQrPayload } from '@smart-switch/shared-types';
import { ApiError } from '../../utils/ApiError.js';

const FORBIDDEN_QR_KEYS = [
  'wifi_password',
  'psk',
  'private_key',
  'access_token',
  'refresh_token',
  'service_role_key',
];

function parsePairingQrRuntime(raw: string):
  | { ok: true; payload: ParsedQrPayload }
  | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: 'QR code is empty.' };
  }

  try {
    let record: Record<string, unknown>;
    if (trimmed.startsWith('smartswitch://')) {
      const url = new URL(trimmed);
      record = {
        v: Number(url.searchParams.get('v') ?? '1'),
        pid: url.searchParams.get('pid'),
        claim_code: url.searchParams.get('claim'),
        ble_name: url.searchParams.get('ble') ?? undefined,
      };
    } else {
      record = JSON.parse(trimmed) as Record<string, unknown>;
    }

    const version = Number(record.v ?? 1);
    const pid = typeof record.pid === 'string' ? record.pid.trim() : '';
    const claimCode = typeof record.claim_code === 'string' ? record.claim_code.trim() : '';

    if (!pid || !/^sw_[a-zA-Z0-9_-]{4,64}$/.test(pid)) {
      return { ok: false, error: 'Unrecognized SMART SWITCH device identifier in QR code.' };
    }
    if (!claimCode || claimCode.length < 8) {
      return { ok: false, error: 'Missing or invalid pairing claim code in QR code.' };
    }

    return {
      ok: true,
      payload: {
        version: Number.isFinite(version) ? version : 1,
        publicDeviceId: pid,
        claimCode,
        bleNamePrefix: typeof record.ble_name === 'string' ? record.ble_name : undefined,
      },
    };
  } catch {
    return { ok: false, error: 'QR code format is not a valid SMART SWITCH onboarding code.' };
  }
}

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

  const parsed = parsePairingQrRuntime(rawPayload);
  if (!parsed.ok) {
    throw new ApiError(400, 'INVALID_QR_PAYLOAD', parsed.error);
  }
  return parsed.payload;
}
