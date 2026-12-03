import type { NextFunction, Request, Response } from 'express';
import { createSupabaseAdminClient } from '../config/supabase.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { computeHmacSignature, timingSafeCompareHex } from '../utils/commandId.js';

/**
 * Verifies that the authenticated user owns the target :deviceId
 * using their RLS-scoped Supabase client.
 */
export const requireDeviceOwnership = asyncHandler(
  async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    if (!req.auth) {
      throw new ApiError(401, 'UNAUTHORIZED', 'Authentication is required.');
    }

    const deviceId = req.params.deviceId;
    if (!deviceId) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Missing deviceId route parameter.');
    }

    const { data, error } = await req.auth.supabase
      .from('devices')
      .select('id, owner_id, device_identifier, device_status')
      .eq('id', deviceId)
      .is('deleted_at', null)
      .maybeSingle();

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to verify device ownership.');
    }

    if (!data || data.owner_id !== req.auth.userId) {
      throw new ApiError(403, 'FORBIDDEN', 'You do not have access to this device.');
    }

    next();
  }
);

/**
 * Authenticates physical SMART SWITCH hardware or trusted gateway requests
 * using per-device HMAC credentials (x-device-id, x-device-timestamp, x-device-signature).
 * Rejects ordinary user tokens on hardware-only telemetry endpoints.
 */
export const authenticateDeviceGateway = asyncHandler(
  async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const deviceIdParam = req.params.deviceId;
    const headerDeviceId = String(req.headers['x-device-id'] ?? '').trim();
    const headerTimestamp = String(req.headers['x-device-timestamp'] ?? '').trim();
    const headerSignature = String(req.headers['x-device-signature'] ?? '').trim();

    if (!headerDeviceId || !headerTimestamp || !headerSignature) {
      throw new ApiError(
        401,
        'DEVICE_AUTH_REQUIRED',
        'Device authentication headers (x-device-id, x-device-timestamp, x-device-signature) are required.'
      );
    }

    const tsMs = Number(headerTimestamp);
    if (!Number.isFinite(tsMs) || Math.abs(Date.now() - tsMs) > 5 * 60 * 1000) {
      throw new ApiError(401, 'STALE_DEVICE_SIGNATURE', 'Device signature timestamp is outside the 5-minute window.');
    }

    const admin = createSupabaseAdminClient();
    const { data: device, error: devErr } = await admin
      .from('devices')
      .select('id, device_identifier, owner_id, device_status')
      .eq('id', deviceIdParam)
      .is('deleted_at', null)
      .maybeSingle();

    if (devErr || !device || device.device_identifier !== headerDeviceId) {
      throw new ApiError(403, 'DEVICE_FORBIDDEN', 'Device identity mismatch or device not found.');
    }

    const { data: creds, error: credErr } = await admin
      .from('device_internal_credentials')
      .select('device_auth_hash')
      .eq('device_id', device.id)
      .maybeSingle();

    if (credErr || !creds?.device_auth_hash) {
      throw new ApiError(403, 'DEVICE_CREDENTIALS_MISSING', 'Device is not provisioned for cloud telemetry.');
    }

    const canonicalPayload = `${device.device_identifier}:${headerTimestamp}:${JSON.stringify(req.body ?? {})}`;
    const expectedSig = computeHmacSignature(creds.device_auth_hash, canonicalPayload);

    if (!timingSafeCompareHex(expectedSig, headerSignature)) {
      await admin.from('security_audit_logs').insert({
        user_id: device.owner_id,
        device_id: device.id,
        action: 'DEVICE_TELEMETRY_AUTH_FAILED',
        resource_type: 'device_telemetry',
        resource_id: device.id,
        result: 'denied',
        metadata: { device_identifier: device.device_identifier },
      });
      throw new ApiError(401, 'INVALID_DEVICE_SIGNATURE', 'Device cryptographic signature is invalid.');
    }

    req.deviceAuth = {
      deviceId: device.id,
      deviceIdentifier: device.device_identifier,
      ownerId: device.owner_id,
    };

    next();
  }
);
