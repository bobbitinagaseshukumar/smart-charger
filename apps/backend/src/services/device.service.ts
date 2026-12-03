import { createSupabaseAdminClient } from '../config/supabase.js';
import { ApiError } from '../utils/ApiError.js';
import { hashSecret, timingSafeCompareHex } from '../utils/commandId.js';
import { notificationDispatcherService } from '../modules/notifications/services/notification-dispatcher.service.js';
import type { AuthenticatedUserContext } from '../types/express.js';

export const deviceService = {
  async listDevices(
    auth: AuthenticatedUserContext,
    filters?: {
      q?: string;
      connection_status?: string;
      provisioning_status?: string;
    }
  ) {
    let query = auth.supabase
      .from('devices')
      .select(
        'id, owner_id, device_identifier, serial_number, manufacturing_identifier, device_name, device_model, hardware_revision, firmware_version, device_status, provisioning_status, connection_type, connection_status, relay_state, last_state_seq, last_seen_at, registered_at, updated_at, ownership_transferred_at'
      )
      .eq('owner_id', auth.userId)
      .is('deleted_at', null);

    if (filters?.connection_status) {
      query = query.eq('connection_status', filters.connection_status);
    }
    if (filters?.provisioning_status) {
      query = query.eq('provisioning_status', filters.provisioning_status);
    }
    if (filters?.q && filters.q.trim()) {
      const term = filters.q.trim().replace(/[%_]/g, '');
      query = query.or(`device_name.ilike.%${term}%,device_identifier.ilike.%${term}%`);
    }

    const { data, error } = await query.order('registered_at', { ascending: false });

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to retrieve devices.');
    }
    return data ?? [];
  },

  async registerDevice(
    auth: AuthenticatedUserContext,
    input: {
      device_identifier: string;
      device_name: string;
      device_model?: string;
      claim_code: string;
    }
  ) {
    const admin = createSupabaseAdminClient();
    const { data: device, error } = await admin
      .from('devices')
      .select('id, owner_id, device_identifier, device_status')
      .eq('device_identifier', input.device_identifier)
      .is('deleted_at', null)
      .maybeSingle();

    if (error || !device) {
      throw new ApiError(404, 'DEVICE_NOT_FOUND', 'Device identifier is not recognized.');
    }

    if (device.owner_id !== null && device.device_status !== 'unclaimed') {
      throw new ApiError(
        409,
        'ALREADY_REGISTERED',
        'Device is already registered to an account.'
      );
    }

    const { data: creds } = await admin
      .from('device_internal_credentials')
      .select('claim_code_hash')
      .eq('device_id', device.id)
      .maybeSingle();

    if (!creds || !timingSafeCompareHex(creds.claim_code_hash, hashSecret(input.claim_code))) {
      await admin.from('security_audit_logs').insert({
        user_id: auth.userId,
        device_id: device.id,
        action: 'DEVICE_CLAIM_REJECTED',
        resource_type: 'device',
        resource_id: device.id,
        result: 'denied',
        metadata: { reason: 'invalid_claim_code' },
      });
      throw new ApiError(403, 'INVALID_CLAIM_CODE', 'Device claim code verification failed.');
    }

    const { data: updated, error: updateErr } = await admin
      .from('devices')
      .update({
        owner_id: auth.userId,
        device_name: input.device_name,
        device_model: input.device_model ?? 'SMART-SWITCH-GEN1',
        device_status: 'active',
        registered_at: new Date().toISOString(),
      })
      .eq('id', device.id)
      .select(
        'id, owner_id, device_identifier, device_name, device_model, hardware_revision, firmware_version, device_status, connection_type, connection_status, relay_state, last_state_seq, last_seen_at, registered_at, updated_at'
      )
      .single();

    if (updateErr || !updated) {
      throw new ApiError(500, 'DEVICE_CLAIM_FAILED', 'Unable to bind device to account.');
    }

    await notificationDispatcherService
      .dispatch({
        userId: auth.userId,
        deviceId: updated.id as string,
        deviceName: updated.device_name as string,
        deviceIdentifier: updated.device_identifier as string,
        eventType: 'device_registered',
        sourceEventId: `dev_reg_${updated.id}_${Date.now()}`,
      })
      .catch(() => undefined);

    return updated;
  },

  async getDeviceById(auth: AuthenticatedUserContext, deviceId: string) {
    const { data, error } = await auth.supabase
      .from('devices')
      .select(
        'id, owner_id, device_identifier, device_name, device_model, hardware_revision, firmware_version, device_status, connection_type, connection_status, relay_state, last_state_seq, last_seen_at, registered_at, updated_at'
      )
      .eq('id', deviceId)
      .eq('owner_id', auth.userId)
      .is('deleted_at', null)
      .maybeSingle();

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to fetch device.');
    }
    if (!data) {
      throw new ApiError(404, 'DEVICE_NOT_FOUND', 'Device not found.');
    }
    return data;
  },

  async updateDevice(
    auth: AuthenticatedUserContext,
    deviceId: string,
    updates: { device_name?: string; device_status?: 'active' | 'disabled' }
  ) {
    const { data, error } = await auth.supabase
      .from('devices')
      .update(updates)
      .eq('id', deviceId)
      .eq('owner_id', auth.userId)
      .is('deleted_at', null)
      .select(
        'id, owner_id, device_identifier, device_name, device_model, hardware_revision, firmware_version, device_status, connection_type, connection_status, relay_state, last_state_seq, last_seen_at, registered_at, updated_at'
      )
      .maybeSingle();

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to update device.');
    }
    if (!data) {
      throw new ApiError(404, 'DEVICE_NOT_FOUND', 'Device not found.');
    }
    await notificationDispatcherService
      .dispatch({
        userId: auth.userId,
        deviceId: data.id as string,
        deviceName: data.device_name as string,
        deviceIdentifier: data.device_identifier as string,
        eventType: 'device_configuration_changed',
        sourceEventId: `dev_cfg_${data.id}_${Date.now()}`,
        metadata: { reason: 'Device name or active status updated.' },
      })
      .catch(() => undefined);
    return data;
  },

  async deleteDevice(auth: AuthenticatedUserContext, deviceId: string) {
    // Verify ownership via RLS first
    const existing = await this.getDeviceById(auth, deviceId);

    const admin = createSupabaseAdminClient();
    const { error } = await admin
      .from('devices')
      .update({
        owner_id: null,
        device_status: 'unclaimed',
        connection_status: 'offline',
        relay_state: 'OFF',
      })
      .eq('id', deviceId)
      .eq('owner_id', auth.userId);

    if (error) {
      throw new ApiError(500, 'DEVICE_DELETE_FAILED', 'Unable to remove device from account.');
    }

    await admin
      .from('charging_configurations')
      .update({ enabled: false })
      .eq('device_id', deviceId);

    await admin
      .from('charging_schedules')
      .update({ enabled: false })
      .eq('device_id', deviceId);

    await notificationDispatcherService
      .dispatch({
        userId: auth.userId,
        deviceId,
        deviceName: (existing?.device_name as string | null) ?? null,
        deviceIdentifier: (existing?.device_identifier as string | null) ?? null,
        eventType: 'device_removed',
        sourceEventId: `dev_del_${deviceId}_${Date.now()}`,
      })
      .catch(() => undefined);

    return { removed: true, deviceId };
  },

  async getDeviceStatus(auth: AuthenticatedUserContext, deviceId: string) {
    const device = await this.getDeviceById(auth, deviceId);
    const { data: latestTelemetry } = await auth.supabase
      .from('device_telemetry')
      .select('battery_percentage, charging_state, power_state, connection_type, source, reported_at')
      .eq('device_id', deviceId)
      .order('reported_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    return {
      device,
      latestTelemetry: latestTelemetry ?? null,
    };
  },
};
