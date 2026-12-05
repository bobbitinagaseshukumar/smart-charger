import { createSupabaseAdminClient } from '../../../config/supabase.js';

export const deviceCloudRepository = {
  async findDeviceWithCredentials(deviceIdentifier: string) {
    const admin = createSupabaseAdminClient();
    const { data: device } = await admin
      .from('devices')
      .select(
        'id, owner_id, device_identifier, device_status, provisioning_status, connection_status, connection_state, connection_type, relay_state, firmware_version, firmware_health_state, last_seen_at, last_heartbeat_at, last_telemetry_at, last_command_ack_at, last_disconnect_reason'
      )
      .eq('device_identifier', deviceIdentifier)
      .is('deleted_at', null)
      .maybeSingle();

    if (!device) return null;

    const { data: creds } = await admin
      .from('device_internal_credentials')
      .select('device_auth_hash, rotated_at, revoked_at, credential_version')
      .eq('device_id', device.id)
      .maybeSingle();

    return { device, creds: creds ?? null };
  },

  async updateDeviceHeartbeatState(
    deviceId: string,
    patch: {
      connection_status: 'online' | 'offline' | 'reconnecting';
      connection_state?: 'ONLINE' | 'CONNECTING' | 'DEGRADED' | 'OFFLINE' | 'UNKNOWN';
      connection_type?: 'none' | 'wifi' | 'ble' | 'both';
      relay_state?: 'ON' | 'OFF' | 'FAULT' | 'UNKNOWN';
      firmware_version?: string;
      firmware_health_state?: string;
      last_seen_at: string;
      last_heartbeat_at?: string;
      last_disconnect_reason?: string | null;
      missed_heartbeat_count?: number;
    }
  ) {
    const admin = createSupabaseAdminClient();
    await admin.from('devices').update(patch).eq('id', deviceId);
  },

  async recordDeviceEvent(input: {
    deviceId: string;
    eventType: string;
    eventSource: 'hardware' | 'ble' | 'cloud_gateway' | 'backend_rule_engine';
    eventPayload: Record<string, unknown>;
    occurredAt: string;
  }) {
    const admin = createSupabaseAdminClient();
    await admin.from('device_events').insert({
      device_id: input.deviceId,
      event_type: input.eventType,
      event_source: input.eventSource,
      event_payload: input.eventPayload,
      occurred_at: input.occurredAt,
    });
  },

  async listOnlineDevicesWithLastSeen() {
    const admin = createSupabaseAdminClient();
    const { data } = await admin
      .from('devices')
      .select('id, owner_id, device_identifier, connection_status, connection_state, last_seen_at, last_heartbeat_at')
      .in('connection_status', ['online', 'reconnecting'])
      .is('deleted_at', null);
    return data ?? [];
  },
};
