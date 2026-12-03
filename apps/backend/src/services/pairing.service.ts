import { createSupabaseAdminClient } from '../config/supabase.js';
import { getEnv } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';
import { computeHmacSignature, hashSecret, timingSafeCompareHex } from '../utils/commandId.js';
import {
  issueBleChallenge,
  verifyBleChallengeResponse,
} from '../integrations/provisioning/bluetoothProvisioning.js';
import { validateQrProvisioningPayload } from '../integrations/provisioning/qrProvisioning.js';
import {
  mapWifiStatusToPairingState,
  type WifiStatusReport,
} from '../integrations/provisioning/wifiProvisioning.js';
import { notificationDispatcherService } from '../modules/notifications/services/notification-dispatcher.service.js';
import type { AuthenticatedUserContext } from '../types/express.js';

export const pairingService = {
  async createSession(
    auth: AuthenticatedUserContext,
    input: {
      device_identifier: string;
      claim_code: string;
      pairing_method: 'qr' | 'ble' | 'manual' | 'wifi_provisioning';
      ttl_seconds: number;
    }
  ) {
    const admin = createSupabaseAdminClient();
    const { data: device } = await admin
      .from('devices')
      .select('id, owner_id, device_identifier, device_status')
      .eq('device_identifier', input.device_identifier)
      .is('deleted_at', null)
      .maybeSingle();

    if (!device) {
      throw new ApiError(404, 'DEVICE_NOT_FOUND', 'Device identifier not found.');
    }

    if (device.owner_id !== null && device.device_status !== 'unclaimed') {
      throw new ApiError(409, 'ALREADY_REGISTERED', 'Device is already claimed by an owner.');
    }

    const { data: creds } = await admin
      .from('device_internal_credentials')
      .select('claim_code_hash')
      .eq('device_id', device.id)
      .maybeSingle();

    if (!creds || !timingSafeCompareHex(creds.claim_code_hash, hashSecret(input.claim_code))) {
      throw new ApiError(403, 'INVALID_CLAIM_CODE', 'Claim code verification failed.');
    }

    const rawChallengeToken = issueBleChallenge().challengeNonce;
    const expiresAt = new Date(Date.now() + input.ttl_seconds * 1000).toISOString();

    const { data: session, error } = await admin
      .from('device_pairing_sessions')
      .insert({
        device_id: device.id,
        user_id: auth.userId,
        pairing_method: input.pairing_method,
        pairing_status: 'initiated',
        pairing_token_hash: hashSecret(rawChallengeToken),
        expires_at: expiresAt,
      })
      .select('id, device_id, user_id, pairing_method, pairing_status, expires_at, created_at')
      .single();

    if (error || !session) {
      throw new ApiError(500, 'PAIRING_CREATE_FAILED', 'Unable to initiate pairing session.');
    }

    await admin
      .from('devices')
      .update({ provisioning_status: 'PAIRING' })
      .eq('id', device.id);

    await notificationDispatcherService
      .dispatch({
        userId: auth.userId,
        deviceId: device.id as string,
        deviceIdentifier: device.device_identifier as string,
        eventType: 'pairing_request_received',
        sourceEventId: `pair_req_${session.id}`,
        metadata: { reason: `Pairing initiated via ${input.pairing_method}.` },
      })
      .catch(() => undefined);

    return {
      session,
      ble_challenge_token: rawChallengeToken,
    };
  },

  validateQr(rawPayload: string) {
    return validateQrProvisioningPayload(rawPayload);
  },

  async verifyBleSession(
    auth: AuthenticatedUserContext,
    sessionId: string,
    deviceProof: string
  ) {
    const admin = createSupabaseAdminClient();
    const { data: session } = await admin
      .from('device_pairing_sessions')
      .select('*')
      .eq('id', sessionId)
      .eq('user_id', auth.userId)
      .maybeSingle();

    if (!session) {
      throw new ApiError(404, 'PAIRING_NOT_FOUND', 'Pairing session not found.');
    }
    if (new Date(session.expires_at).getTime() <= Date.now()) {
      await admin
        .from('device_pairing_sessions')
        .update({ pairing_status: 'expired' })
        .eq('id', sessionId);
      throw new ApiError(410, 'PAIRING_EXPIRED', 'Pairing session has expired.');
    }

    const { data: creds } = await admin
      .from('device_internal_credentials')
      .select('device_auth_hash')
      .eq('device_id', session.device_id)
      .maybeSingle();

    const secret = creds?.device_auth_hash || getEnv().DEVICE_COMMAND_HMAC_SECRET;
    if (
      !secret ||
      !verifyBleChallengeResponse({
        deviceSecretHash: secret,
        sessionId: session.id,
        deviceId: session.device_id,
        deviceProof,
      })
    ) {
      throw new ApiError(403, 'INVALID_DEVICE_PROOF', 'Bluetooth challenge-response verification failed.');
    }

    const { data: updated, error } = await admin
      .from('device_pairing_sessions')
      .update({ pairing_status: 'ble_verified' })
      .eq('id', sessionId)
      .select('id, device_id, pairing_status, expires_at')
      .single();

    if (error || !updated) {
      throw new ApiError(500, 'BLE_VERIFY_FAILED', 'Unable to update BLE verification status.');
    }
    return updated;
  },

  async reportWifiProvisioningStatus(
    auth: AuthenticatedUserContext,
    sessionId: string,
    report: WifiStatusReport
  ) {
    const admin = createSupabaseAdminClient();
    const { data: session } = await admin
      .from('device_pairing_sessions')
      .select('*')
      .eq('id', sessionId)
      .eq('user_id', auth.userId)
      .maybeSingle();

    if (!session) {
      throw new ApiError(404, 'PAIRING_NOT_FOUND', 'Pairing session not found.');
    }
    if (new Date(session.expires_at).getTime() <= Date.now()) {
      throw new ApiError(410, 'PAIRING_EXPIRED', 'Pairing session has expired.');
    }

    const mapped = mapWifiStatusToPairingState(report);
    const nowIso = new Date().toISOString();

    await admin
      .from('device_pairing_sessions')
      .update({
        pairing_status: mapped.pairingStatus,
        wifi_provisioning_ref: report.wifi_provisioning_ref ?? null,
        ...(mapped.pairingStatus === 'completed' ? { completed_at: nowIso } : {}),
      })
      .eq('id', sessionId);

    if (mapped.pairingStatus === 'completed') {
      await admin
        .from('devices')
        .update({
          connection_status: mapped.connectionStatus,
          connection_type: report.connection_type,
          provisioning_status: 'REGISTERED',
          last_seen_at: nowIso,
        })
        .eq('id', session.device_id);
    }

    return {
      sessionId,
      ...mapped,
    };
  },

  async getSession(auth: AuthenticatedUserContext, sessionId: string) {
    const { data, error } = await auth.supabase
      .from('device_pairing_sessions')
      .select('id, device_id, user_id, pairing_method, pairing_status, expires_at, completed_at, created_at')
      .eq('id', sessionId)
      .eq('user_id', auth.userId)
      .maybeSingle();

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to fetch pairing session.');
    }
    if (!data) {
      throw new ApiError(404, 'PAIRING_NOT_FOUND', 'Pairing session not found.');
    }
    return data;
  },

  /**
   * Completing pairing requires BOTH an unexpired pairing session owned by the user
   * AND cryptographic device_proof proving hardware authorization (not QR possession alone).
   */
  async completeSession(
    auth: AuthenticatedUserContext,
    sessionId: string,
    input: {
      device_proof: string;
      device_name?: string;
      wifi_provisioning_ref?: string;
    }
  ) {
    const admin = createSupabaseAdminClient();
    const { data: session } = await admin
      .from('device_pairing_sessions')
      .select('*')
      .eq('id', sessionId)
      .eq('user_id', auth.userId)
      .maybeSingle();

    if (!session) {
      throw new ApiError(404, 'PAIRING_NOT_FOUND', 'Pairing session not found.');
    }

    if (session.pairing_status === 'completed' || session.pairing_status === 'cancelled') {
      throw new ApiError(409, 'PAIRING_ALREADY_FINALIZED', `Pairing session is already ${session.pairing_status}.`);
    }

    if (new Date(session.expires_at).getTime() <= Date.now()) {
      await admin
        .from('device_pairing_sessions')
        .update({ pairing_status: 'expired' })
        .eq('id', sessionId);
      throw new ApiError(410, 'PAIRING_EXPIRED', 'Pairing session has expired.');
    }

    const { data: creds } = await admin
      .from('device_internal_credentials')
      .select('device_auth_hash')
      .eq('device_id', session.device_id)
      .maybeSingle();

    const secret = creds?.device_auth_hash || getEnv().DEVICE_COMMAND_HMAC_SECRET;
    if (!secret) {
      throw new ApiError(503, 'PAIRING_SECRET_UNAVAILABLE', 'Hardware proof key is not configured.');
    }

    const expectedProof = computeHmacSignature(secret, `${session.id}:${session.device_id}`);
    if (!timingSafeCompareHex(expectedProof, input.device_proof)) {
      await admin.from('security_audit_logs').insert({
        user_id: auth.userId,
        device_id: session.device_id,
        action: 'PAIRING_PROOF_REJECTED',
        resource_type: 'device_pairing_session',
        resource_id: session.id,
        result: 'denied',
        metadata: {},
      });
      await notificationDispatcherService
        .dispatch({
          userId: auth.userId,
          deviceId: session.device_id as string,
          eventType: 'pairing_failure',
          sourceEventId: `pair_fail_${session.id}_${Date.now()}`,
          metadata: { reason: 'Hardware authorization proof verification failed.' },
        })
        .catch(() => undefined);
      throw new ApiError(403, 'INVALID_DEVICE_PROOF', 'Hardware authorization proof verification failed.');
    }

    const nowIso = new Date().toISOString();
    await admin
      .from('device_pairing_sessions')
      .update({
        pairing_status: 'completed',
        completed_at: nowIso,
        wifi_provisioning_ref: input.wifi_provisioning_ref ?? null,
      })
      .eq('id', session.id);

    const { data: device, error: bindErr } = await admin
      .from('devices')
      .update({
        owner_id: auth.userId,
        device_status: 'active',
        provisioning_status: 'REGISTERED',
        ...(input.device_name ? { device_name: input.device_name } : {}),
        registered_at: nowIso,
      })
      .eq('id', session.device_id)
      .select(
        'id, owner_id, device_identifier, serial_number, manufacturing_identifier, device_name, device_model, firmware_version, device_status, provisioning_status, connection_type, connection_status, relay_state, registered_at'
      )
      .single();

    if (bindErr || !device) {
      throw new ApiError(500, 'PAIRING_BIND_FAILED', 'Unable to finalize device ownership.');
    }

    await admin.from('device_ownership_history').insert({
      device_id: session.device_id,
      previous_owner_id: null,
      new_owner_id: auth.userId,
      event_type: 'REGISTERED',
      authorized_by_user_id: auth.userId,
    });

    await notificationDispatcherService
      .dispatch({
        userId: auth.userId,
        deviceId: device.id as string,
        deviceName: (device.device_name as string | null) ?? null,
        deviceIdentifier: (device.device_identifier as string | null) ?? null,
        eventType: 'device_paired',
        sourceEventId: `pair_done_${session.id}`,
      })
      .catch(() => undefined);

    return { pairingStatus: 'completed', device };
  },

  async cancelSession(auth: AuthenticatedUserContext, sessionId: string) {
    const admin = createSupabaseAdminClient();
    const { data: session } = await admin
      .from('device_pairing_sessions')
      .select('id, user_id, pairing_status')
      .eq('id', sessionId)
      .eq('user_id', auth.userId)
      .maybeSingle();

    if (!session) {
      throw new ApiError(404, 'PAIRING_NOT_FOUND', 'Pairing session not found.');
    }
    if (session.pairing_status === 'completed') {
      throw new ApiError(409, 'PAIRING_ALREADY_COMPLETED', 'Completed pairing sessions cannot be cancelled.');
    }

    const { data, error } = await admin
      .from('device_pairing_sessions')
      .update({ pairing_status: 'cancelled' })
      .eq('id', sessionId)
      .select('id, pairing_status')
      .single();

    if (error || !data) {
      throw new ApiError(500, 'PAIRING_CANCEL_FAILED', 'Unable to cancel pairing session.');
    }
    return data;
  },
};
