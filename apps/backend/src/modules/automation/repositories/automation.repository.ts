import type { SupabaseClient } from '@supabase/supabase-js';
import { createSupabaseAdminClient } from '../../../config/supabase.js';
import { ApiError } from '../../../utils/ApiError.js';
import type { ScheduleDefinition } from '../domain/automation.types.js';

export interface ConfigurationRow {
  id: string;
  device_id: string;
  owner_id: string;
  start_percentage: number;
  stop_percentage: number;
  charging_mode: string;
  duration_minutes: number;
  auto_revert_to_auto: boolean;
  enabled: boolean;
  configuration_version: number;
  applied_version: number;
  sync_status: string;
  last_synced_at: string | null;
  idempotency_key: string | null;
  override_state: 'ON' | 'OFF' | null;
  override_policy: string | null;
  override_started_at: string | null;
  override_expires_at: string | null;
  override_reason: string | null;
  duration_started_at: string | null;
  duration_expires_at: string | null;
  duration_status: string;
  duration_off_dispatched_at: string | null;
  stale_telemetry_policy?: string | null;
  safety_locked: boolean;
  safety_lock_reason: string | null;
  desired_charging_state: 'ON' | 'OFF';
  automation_state: string;
  last_winning_rule: string | null;
  last_decision_reason: string | null;
  updated_at: string;
}

export const automationRepository = {
  async getDeviceForUser(client: SupabaseClient, deviceId: string, userId: string) {
    const { data, error } = await client
      .from('devices')
      .select(
        'id, owner_id, device_identifier, device_name, connection_status, relay_state, last_seen_at, target_device_kind, paired_phone_client_id'
      )
      .eq('id', deviceId)
      .eq('owner_id', userId)
      .is('deleted_at', null)
      .maybeSingle();

    if (error) throw new ApiError(500, 'DATABASE_ERROR', 'Unable to query device.');
    if (!data) throw new ApiError(404, 'DEVICE_NOT_FOUND', 'Device not found.');
    return data;
  },

  async getActiveConfiguration(client: SupabaseClient, deviceId: string): Promise<ConfigurationRow | null> {
    const { data, error } = await client
      .from('charging_configurations')
      .select('*')
      .eq('device_id', deviceId)
      .eq('enabled', true)
      .maybeSingle();

    if (error) throw new ApiError(500, 'DATABASE_ERROR', 'Unable to load charging configuration.');
    return (data as ConfigurationRow | null) ?? null;
  },

  async findConfigurationByIdempotency(
    client: SupabaseClient,
    deviceId: string,
    idempotencyKey: string
  ): Promise<ConfigurationRow | null> {
    const { data } = await client
      .from('charging_configurations')
      .select('*')
      .eq('device_id', deviceId)
      .eq('idempotency_key', idempotencyKey)
      .maybeSingle();
    return (data as ConfigurationRow | null) ?? null;
  },

  async listSchedules(client: SupabaseClient, deviceId: string): Promise<ScheduleDefinition[]> {
    const { data, error } = await client
      .from('charging_schedules')
      .select('*')
      .eq('device_id', deviceId)
      .order('created_at', { ascending: true });

    if (error) throw new ApiError(500, 'DATABASE_ERROR', 'Unable to load schedules.');
    return (data ?? []).map((row) => ({
      id: row.id,
      scheduleName: row.schedule_name,
      startTime: row.start_time,
      endTime: row.end_time,
      timezone: row.timezone,
      repeatDays: row.repeat_days,
      repeatWeekly: row.repeat_weekly,
      isOneTime: Boolean(row.is_one_time),
      scheduledDate: row.scheduled_date ?? null,
      scheduleAction: (row.schedule_action as ScheduleDefinition['scheduleAction']) ?? 'CHARGE_WINDOW',
      priority: typeof row.priority === 'number' ? row.priority : 10,
      enabled: Boolean(row.enabled),
      lastTriggeredWindowKey: row.last_triggered_window_key ?? null,
    }));
  },

  async getLatestPhoneTelemetry(client: SupabaseClient, deviceId: string) {
    const baseQuery = client
      .from('device_telemetry')
      .select(
        'battery_percentage, reported_at, source, received_at, battery_source_category, device_association_verified'
      )
      .eq('device_id', deviceId)
      .in('source', [
        'phone_os_android',
        'phone_os_ios',
        'phone_shortcut_ios',
        'mobile_local',
        'hardware_sensor',
        'os_integration',
        'cloud_sync',
      ]);
    const filteredQuery =
      typeof (baseQuery as unknown as { not?: unknown }).not === 'function'
        ? (baseQuery as unknown as {
            not: (col: string, op: string, val: unknown) => typeof baseQuery;
          }).not('battery_percentage', 'is', null)
        : baseQuery;
    const { data } = await filteredQuery
      .order('reported_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!data || data.battery_percentage === null || data.battery_percentage === undefined) {
      return null;
    }
    if ((data as { device_association_verified?: boolean | null }).device_association_verified === false) {
      return null;
    }
    return data;
  },

  async listActiveDurationConfigs() {
    const admin = createSupabaseAdminClient();
    const { data, error } = await admin
      .from('charging_configurations')
      .select('*, devices!inner(id, device_identifier, owner_id, connection_status, relay_state)')
      .eq('enabled', true)
      .eq('duration_status', 'ACTIVE');

    if (error) throw new ApiError(500, 'DATABASE_ERROR', 'Unable to query active duration sessions.');
    return data ?? [];
  },
};
