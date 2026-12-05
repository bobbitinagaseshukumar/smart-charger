import crypto from 'node:crypto';
import { createSupabaseAdminClient } from '../../../config/supabase.js';
import { computeHmacSignature, hashSecret, timingSafeCompareHex } from '../../../utils/commandId.js';
import { deviceCloudRepository } from '../repositories/device-cloud.repository.js';
import { faultMonitorService } from '../../monitoring/services/fault-monitor.service.js';

export interface DeviceAuthInput {
  deviceIdentifier: string;
  timestampMs: number;
  signature: string;
}

export type DeviceAuthResult =
  | {
      authenticated: true;
      deviceId: string;
      ownerId: string;
      deviceIdentifier: string;
      deviceAuthHash: string;
    }
  | {
      authenticated: false;
      reason:
        | 'INVALID_TIMESTAMP'
        | 'DEVICE_NOT_FOUND'
        | 'OWNERSHIP_REVOKED'
        | 'UNCLAIMED_DEVICE'
        | 'DEVICE_SUSPENDED'
        | 'MISSING_CREDENTIALS'
        | 'INVALID_SIGNATURE';
    };

const MAX_CLOCK_SKEW_MS = 5 * 60 * 1000;

/**
 * Authenticates physical or cloud device connections using timestamped HMAC-SHA256
 * bound to device_internal_credentials.device_auth_hash and enforces ownership state.
 */
export const deviceAuthService = {
  async authenticateHandshake(
    input: DeviceAuthInput,
    nowMs = Date.now()
  ): Promise<DeviceAuthResult> {
    if (
      !input.deviceIdentifier ||
      !input.signature ||
      !Number.isFinite(input.timestampMs) ||
      Math.abs(nowMs - input.timestampMs) > MAX_CLOCK_SKEW_MS
    ) {
      return { authenticated: false, reason: 'INVALID_TIMESTAMP' };
    }

    const record = await deviceCloudRepository.findDeviceWithCredentials(input.deviceIdentifier);
    if (!record) {
      return { authenticated: false, reason: 'DEVICE_NOT_FOUND' };
    }

    const { device, creds } = record;
    if (device.device_status === 'OWNERSHIP_REVOKED' || (creds as { revoked_at?: string | null } | null)?.revoked_at) {
      return { authenticated: false, reason: 'OWNERSHIP_REVOKED' };
    }
    if (
      device.device_status === 'SUSPENDED' ||
      device.device_status === 'disabled' ||
      device.device_status === 'decommissioned'
    ) {
      return { authenticated: false, reason: 'DEVICE_SUSPENDED' };
    }
    if (!device.owner_id || device.device_status === 'unclaimed') {
      return { authenticated: false, reason: 'UNCLAIMED_DEVICE' };
    }
    if (!creds?.device_auth_hash) {
      return { authenticated: false, reason: 'MISSING_CREDENTIALS' };
    }

    const expected = computeHmacSignature(
      creds.device_auth_hash,
      `${input.deviceIdentifier}:${input.timestampMs}`
    );

    if (!timingSafeCompareHex(expected, input.signature)) {
      if (device.owner_id) {
        await faultMonitorService
          .reportFault({
            deviceId: device.id,
            ownerId: device.owner_id,
            faultCode: 'DEVICE_AUTHENTICATION_FAILURE',
            faultDomain: 'CONTROLLER_COMM',
            category: 'security',
            severity: 'warning',
            source: 'cloud_gateway',
            description: 'Controller handshake rejected due to invalid HMAC signature.',
            chargingDisabled: true,
            safetyLockActivated: false,
            sourceEventId: `auth_fail_${device.id}_${input.timestampMs}`,
          })
          .catch(() => undefined);
      }
      return { authenticated: false, reason: 'INVALID_SIGNATURE' };
    }

    return {
      authenticated: true,
      deviceId: device.id,
      ownerId: device.owner_id,
      deviceIdentifier: device.device_identifier,
      deviceAuthHash: creds.device_auth_hash,
    };
  },

  verifyEnvelopeSignature(
    deviceAuthHash: string,
    canonicalPayload: string,
    signature: string
  ): boolean {
    const expected = computeHmacSignature(deviceAuthHash, canonicalPayload);
    return timingSafeCompareHex(expected, signature);
  },

  async rotateCredential(deviceId: string): Promise<{ rotatedAt: string; deviceSecret: string }> {
    const rawSecret = crypto.randomBytes(32).toString('hex');
    const authHash = hashSecret(rawSecret);
    const rotatedAt = new Date().toISOString();

    const admin = createSupabaseAdminClient();
    await admin
      .from('device_internal_credentials')
      .update({ device_auth_hash: authHash, rotated_at: rotatedAt })
      .eq('device_id', deviceId);

    return { rotatedAt, deviceSecret: rawSecret };
  },
};
