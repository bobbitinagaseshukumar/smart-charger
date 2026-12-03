import { createSupabaseAdminClient } from '../config/supabase.js';
import { ApiError } from '../utils/ApiError.js';
import { parsePagination } from '../utils/pagination.js';
import { websocketGateway } from '../integrations/websocket/websocket.server.js';
import type { AuthenticatedDeviceContext, AuthenticatedUserContext } from '../types/express.js';

export const telemetryService = {
  async listTelemetry(
    auth: AuthenticatedUserContext,
    deviceId: string,
    query: Record<string, unknown>
  ) {
    const { page, limit, from, to } = parsePagination(query);
    const { data, count, error } = await auth.supabase
      .from('device_telemetry')
      .select('*', { count: 'exact' })
      .eq('device_id', deviceId)
      .order('reported_at', { ascending: false })
      .range(from, to);

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to retrieve device telemetry.');
    }

    return {
      items: data ?? [],
      page,
      limit,
      total: count ?? null,
    };
  },

  async ingestTelemetry(
    deviceCtx: AuthenticatedDeviceContext,
    payload: {
      battery_percentage: number | null;
      charging_state: 'charging' | 'not_charging' | 'idle' | 'fault' | 'unknown';
      power_state: 'ON' | 'OFF' | 'FAULT' | 'UNKNOWN';
      voltage?: number | null;
      current?: number | null;
      temperature?: number | null;
      connection_type: 'wifi' | 'ble' | 'cloud' | 'unknown';
      source:
        | 'phone_os_android'
        | 'phone_os_ios'
        | 'phone_shortcut_ios'
        | 'hardware_sensor'
        | 'cloud_sync';
      reported_at: string;
      state_seq?: number;
    }
  ) {
    const reportedMs = new Date(payload.reported_at).getTime();
    if (!Number.isFinite(reportedMs) || reportedMs > Date.now() + 5 * 60 * 1000) {
      throw new ApiError(400, 'INVALID_TELEMETRY_TIMESTAMP', 'Telemetry timestamp is invalid or too far in the future.');
    }

    const admin = createSupabaseAdminClient();
    const { data, error } = await admin
      .from('device_telemetry')
      .insert({
        device_id: deviceCtx.deviceId,
        battery_percentage: payload.battery_percentage,
        charging_state: payload.charging_state,
        power_state: payload.power_state,
        voltage: payload.voltage ?? null,
        current: payload.current ?? null,
        temperature: payload.temperature ?? null,
        connection_type: payload.connection_type,
        source: payload.source,
        reported_at: payload.reported_at,
      })
      .select('*')
      .single();

    if (error || !data) {
      throw new ApiError(500, 'TELEMETRY_INGEST_FAILED', 'Unable to store telemetry.');
    }

    await admin
      .from('devices')
      .update({
        relay_state: payload.power_state,
        connection_status: 'online',
        last_seen_at: new Date().toISOString(),
        ...(payload.state_seq !== undefined ? { last_state_seq: payload.state_seq } : {}),
      })
      .eq('id', deviceCtx.deviceId);

    if (deviceCtx.ownerId) {
      websocketGateway.emitToUser(deviceCtx.ownerId, {
        type: 'telemetry.received',
        deviceId: deviceCtx.deviceId,
        payload: { telemetry: data },
        timestamp: new Date().toISOString(),
      });
    }

    return data;
  },
};
