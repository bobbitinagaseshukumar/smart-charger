import crypto from 'node:crypto';
import { createSupabaseAdminClient } from '../config/supabase.js';
import { websocketGateway } from '../integrations/websocket/websocket.server.js';
import { ApiError } from '../utils/ApiError.js';
import { computeHmacSignature, hashSecret, timingSafeCompareHex } from '../utils/commandId.js';
import { notificationDispatcherService } from '../modules/notifications/services/notification-dispatcher.service.js';
import type { AuthenticatedUserContext } from '../types/express.js';

export const ownershipService = {
  async getPairingHistory(auth: AuthenticatedUserContext, deviceId: string) {
    const { data: sessions, error: sessErr } = await auth.supabase
      .from('device_pairing_sessions')
      .select('id, device_id, user_id, pairing_method, pairing_status, expires_at, completed_at, created_at')
      .eq('device_id', deviceId)
      .order('created_at', { ascending: false })
      .limit(25);

    if (sessErr) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to fetch device pairing history.');
    }

    const { data: ownershipEvents, error: ownErr } = await auth.supabase
      .from('device_ownership_history')
      .select('id, device_id, previous_owner_id, new_owner_id, event_type, created_at')
      .eq('device_id', deviceId)
      .order('created_at', { ascending: false })
      .limit(25);

    if (ownErr) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to fetch device ownership history.');
    }

    return {
      pairingSessions: sessions ?? [],
      ownershipEvents: ownershipEvents ?? [],
    };
  },

  async transferOwnership(
    auth: AuthenticatedUserContext,
    deviceId: string,
    input: {
      target_owner_email: string;
      device_proof: string;
    }
  ) {
    const admin = createSupabaseAdminClient();

    const { data: device } = await admin
      .from('devices')
      .select('id, owner_id, device_identifier, device_name, provisioning_status')
      .eq('id', deviceId)
      .eq('owner_id', auth.userId)
      .is('deleted_at', null)
      .maybeSingle();

    if (!device) {
      throw new ApiError(403, 'FORBIDDEN', 'Only the current device owner can transfer ownership.');
    }

    // Fail-closed per-device HMAC credential verification (never falls back to shared global secret)
    const { data: creds } = await admin
      .from('device_internal_credentials')
      .select('device_auth_hash, revoked_at, credential_version')
      .eq('device_id', device.id)
      .maybeSingle();

    if (creds?.revoked_at) {
      throw new ApiError(403, 'CREDENTIALS_REVOKED', 'Device credentials have been revoked; rotate before transfer.');
    }
    if (!creds?.device_auth_hash) {
      throw new ApiError(503, 'CREDENTIALS_UNAVAILABLE', 'Device authentication credentials unavailable.');
    }

    const expectedProof = computeHmacSignature(
      creds.device_auth_hash,
      `transfer:${device.id}:${input.target_owner_email.toLowerCase()}`
    );
    if (!timingSafeCompareHex(expectedProof, input.device_proof)) {
      await admin.from('security_audit_logs').insert({
        user_id: auth.userId,
        device_id: device.id,
        action: 'OWNERSHIP_TRANSFER_DENIED',
        resource_type: 'device',
        resource_id: device.id,
        result: 'denied',
        metadata: { reason: 'invalid_device_proof' },
      });
      throw new ApiError(403, 'INVALID_DEVICE_PROOF', 'Hardware authorization proof is invalid for ownership transfer.');
    }

    const { data: targetProfile } = await admin
      .from('profiles')
      .select('id, email, account_status')
      .eq('email', input.target_owner_email.trim())
      .maybeSingle();

    if (!targetProfile || targetProfile.account_status !== 'active') {
      throw new ApiError(404, 'TARGET_USER_NOT_FOUND', 'Target recipient account was not found or is inactive.');
    }

    if (targetProfile.id === auth.userId) {
      throw new ApiError(400, 'INVALID_TRANSFER', 'Device is already owned by this account.');
    }

    const nowIso = new Date().toISOString();
    const { data: updatedDevice, error: updErr } = await admin
      .from('devices')
      .update({
        owner_id: targetProfile.id,
        provisioning_status: 'REGISTERED',
        connection_status: 'offline',
        connection_state: 'OFFLINE',
        last_disconnect_reason: 'Ownership transferred; awaiting re-authentication',
        ownership_transferred_at: nowIso,
      })
      .eq('id', device.id)
      .select('id, owner_id, device_identifier, device_name, provisioning_status, ownership_transferred_at')
      .single();

    if (updErr || !updatedDevice) {
      throw new ApiError(500, 'TRANSFER_FAILED', 'Unable to transfer device ownership.');
    }

    websocketGateway.disconnectDevice(String(device.id), 'Ownership transferred; re-authenticate');

    // Disable previous owner's active configurations & schedules
    await admin.from('charging_configurations').update({ enabled: false }).eq('device_id', device.id);
    await admin.from('charging_schedules').update({ enabled: false }).eq('device_id', device.id);

    // Rotate device cloud auth credential hash on transfer
    const rotatedAuthHash = hashSecret(crypto.randomBytes(32).toString('hex'));
    const nextVersion = typeof creds.credential_version === 'number' ? creds.credential_version + 1 : 2;
    await admin
      .from('device_internal_credentials')
      .update({
        device_auth_hash: rotatedAuthHash,
        revoked_at: null,
        revoked_by_user_id: null,
        credential_version: nextVersion,
        rotated_at: nowIso,
      })
      .eq('device_id', device.id);

    await admin.from('device_ownership_history').insert({
      device_id: device.id,
      previous_owner_id: auth.userId,
      new_owner_id: targetProfile.id,
      event_type: 'TRANSFERRED',
      authorized_by_user_id: auth.userId,
    });

    await admin.from('security_audit_logs').insert({
      user_id: auth.userId,
      device_id: device.id,
      action: 'DEVICE_OWNERSHIP_TRANSFERRED',
      resource_type: 'device',
      resource_id: device.id,
      result: 'success',
      metadata: { new_owner_id: targetProfile.id, credential_version: nextVersion },
    });

    const transferMeta = {
      previousOwnerEmail: auth.email ?? 'previous owner',
      newOwnerEmail: targetProfile.email as string,
      reason: 'Hardware-authorized ownership transfer completed with credential rotation.',
    };
    await Promise.all([
      notificationDispatcherService.dispatch({
        userId: auth.userId,
        deviceId: device.id as string,
        deviceName: (device.device_name as string | null) ?? null,
        deviceIdentifier: device.device_identifier as string,
        eventType: 'device_ownership_changed',
        sourceEventId: `own_xfer_prev_${device.id}_${Date.now()}`,
        metadata: transferMeta,
      }),
      notificationDispatcherService.dispatch({
        userId: targetProfile.id as string,
        deviceId: device.id as string,
        deviceName: (device.device_name as string | null) ?? null,
        deviceIdentifier: device.device_identifier as string,
        eventType: 'device_ownership_changed',
        sourceEventId: `own_xfer_new_${device.id}_${Date.now()}`,
        metadata: transferMeta,
      }),
    ]).catch(() => undefined);

    return {
      transferred: true,
      device: updatedDevice,
      credentialsRotated: true,
    };
  },

  async revokeDeviceAccess(auth: AuthenticatedUserContext, deviceId: string) {
    const admin = createSupabaseAdminClient();
    const { data: device } = await admin
      .from('devices')
      .select('id, owner_id, device_identifier')
      .eq('id', deviceId)
      .eq('owner_id', auth.userId)
      .is('deleted_at', null)
      .maybeSingle();

    if (!device) {
      throw new ApiError(403, 'FORBIDDEN', 'Only the owner can revoke device access.');
    }

    const nowIso = new Date().toISOString();
    websocketGateway.disconnectDevice(String(device.id), 'Device credentials revoked');

    await admin
      .from('devices')
      .update({
        owner_id: null,
        device_status: 'unclaimed',
        provisioning_status: 'OWNERSHIP_REVOKED',
        connection_status: 'offline',
        connection_state: 'OFFLINE',
        last_disconnect_reason: 'Device access revoked by owner',
        relay_state: 'OFF',
      })
      .eq('id', device.id);

    await admin.from('charging_configurations').update({ enabled: false }).eq('device_id', device.id);
    await admin.from('charging_schedules').update({ enabled: false }).eq('device_id', device.id);

    await admin
      .from('device_internal_credentials')
      .update({
        device_auth_hash: null,
        ble_session_secret_encrypted: null,
        revoked_at: nowIso,
        revoked_by_user_id: auth.userId,
        rotated_at: nowIso,
      })
      .eq('device_id', device.id);

    await admin.from('device_ownership_history').insert({
      device_id: device.id,
      previous_owner_id: auth.userId,
      new_owner_id: null,
      event_type: 'REVOKED',
      authorized_by_user_id: auth.userId,
    });

    await admin.from('security_audit_logs').insert({
      user_id: auth.userId,
      device_id: device.id,
      action: 'DEVICE_ACCESS_REVOKED',
      resource_type: 'device',
      resource_id: device.id,
      result: 'success',
      metadata: { device_identifier: device.device_identifier },
    });

    await notificationDispatcherService
      .dispatch({
        userId: auth.userId,
        deviceId: device.id as string,
        deviceIdentifier: device.device_identifier as string,
        eventType: 'account_security_warning',
        sourceEventId: `own_revoke_${device.id}_${Date.now()}`,
        message: 'Cloud device access and internal credentials were revoked; device is now offline and unclaimed.',
      })
      .catch(() => undefined);

    return {
      revoked: true,
      deviceId: device.id,
      provisioningStatus: 'OWNERSHIP_REVOKED',
    };
  },

  async rotateDeviceCredentials(auth: AuthenticatedUserContext, deviceId: string) {
    const admin = createSupabaseAdminClient();
    const { data: device } = await admin
      .from('devices')
      .select('id, owner_id')
      .eq('id', deviceId)
      .eq('owner_id', auth.userId)
      .is('deleted_at', null)
      .maybeSingle();

    if (!device) {
      throw new ApiError(403, 'FORBIDDEN', 'Only the device owner can rotate credentials.');
    }

    const { data: currentCreds } = await admin
      .from('device_internal_credentials')
      .select('credential_version')
      .eq('device_id', device.id)
      .maybeSingle();

    const nextVersion =
      typeof currentCreds?.credential_version === 'number' ? currentCreds.credential_version + 1 : 2;
    const nowIso = new Date().toISOString();
    const newRawSecret = crypto.randomBytes(32).toString('hex');

    await admin
      .from('device_internal_credentials')
      .update({
        device_auth_hash: hashSecret(newRawSecret),
        revoked_at: null,
        revoked_by_user_id: null,
        credential_version: nextVersion,
        rotated_at: nowIso,
      })
      .eq('device_id', device.id);

    websocketGateway.disconnectDevice(String(device.id), 'Device credentials rotated; re-authenticate');

    await admin
      .from('devices')
      .update({
        connection_status: 'offline',
        connection_state: 'OFFLINE',
        last_disconnect_reason: 'Credentials rotated; awaiting controller re-authentication',
      })
      .eq('id', device.id);

    try {
      await admin.from('device_ownership_history').insert({
        device_id: device.id,
        previous_owner_id: auth.userId,
        new_owner_id: auth.userId,
        event_type: 'CREDENTIALS_ROTATED',
        authorized_by_user_id: auth.userId,
      });
    } catch {
      // Optional audit extension when minimal mock restricts enum
    }

    await admin.from('security_audit_logs').insert({
      user_id: auth.userId,
      device_id: device.id,
      action: 'DEVICE_CREDENTIALS_ROTATED',
      resource_type: 'device_internal_credentials',
      resource_id: device.id,
      result: 'success',
      metadata: { rotated_at: nowIso, credential_version: nextVersion },
    });

    return {
      rotated: true,
      rotatedAt: nowIso,
      credentialVersion: nextVersion,
    };
  },
};
