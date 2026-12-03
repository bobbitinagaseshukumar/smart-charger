import { ApiError } from '../../../utils/ApiError.js';
import type { AuthenticatedUserContext } from '../../../types/express.js';
import {
  aggregateSessionsByGranularity,
  computeSessionOverview,
  type DeviceRecordForStats,
  type SessionRecordForStats,
} from './charging-statistics.service.js';
import { estimateEnergyFromTelemetry } from './energy-estimation.service.js';

/**
 * Provides DB-backed charging overview, time-bucketed trends, automation usage breakdown,
 * device connectivity/fault analytics, and electrical energy estimates.
 */
export const analyticsService = {
  async getOverview(auth: AuthenticatedUserContext, query: { from?: string; to?: string; deviceId?: string }) {
    const { data: devices, error: devErr } = await auth.supabase
      .from('devices')
      .select('id, device_name, connection_status, last_seen_at')
      .eq('owner_id', auth.userId)
      .is('deleted_at', null);

    if (devErr) {
      throw new ApiError(500, 'ANALYTICS_QUERY_FAILED', 'Unable to query user devices.');
    }

    let sessQuery = auth.supabase
      .from('charging_sessions')
      .select('id, device_id, started_at, stopped_at, duration_seconds, trigger_mode, session_status, stop_reason, estimated_energy_wh')
      .eq('owner_id', auth.userId)
      .order('started_at', { ascending: false })
      .limit(1000);

    if (query.deviceId) sessQuery = sessQuery.eq('device_id', query.deviceId);
    if (query.from) sessQuery = sessQuery.gte('started_at', query.from);
    if (query.to) sessQuery = sessQuery.lte('started_at', query.to);

    const { data: sessions, error: sessErr } = await sessQuery;
    if (sessErr) {
      throw new ApiError(500, 'ANALYTICS_QUERY_FAILED', 'Unable to query charging sessions.');
    }

    return {
      dateRange: { from: query.from ?? null, to: query.to ?? null },
      overview: computeSessionOverview(
        (devices ?? []) as DeviceRecordForStats[],
        (sessions ?? []) as SessionRecordForStats[]
      ),
    };
  },

  async getChargingTrends(
    auth: AuthenticatedUserContext,
    query: {
      granularity?: 'daily' | 'weekly' | 'monthly';
      from?: string;
      to?: string;
      deviceId?: string;
    }
  ) {
    const granularity = query.granularity ?? 'daily';
    const { data: devices } = await auth.supabase
      .from('devices')
      .select('id, device_name')
      .eq('owner_id', auth.userId)
      .is('deleted_at', null);

    const devicesById = new Map<string, string>(
      (devices ?? []).map((d) => [d.id as string, d.device_name as string])
    );

    let q = auth.supabase
      .from('charging_sessions')
      .select('id, device_id, started_at, stopped_at, duration_seconds, trigger_mode, session_status, stop_reason, estimated_energy_wh')
      .eq('owner_id', auth.userId)
      .order('started_at', { ascending: true })
      .limit(2000);

    if (query.deviceId) q = q.eq('device_id', query.deviceId);
    if (query.from) q = q.gte('started_at', query.from);
    if (query.to) q = q.lte('started_at', query.to);

    const { data: sessions, error } = await q;
    if (error) {
      throw new ApiError(500, 'ANALYTICS_QUERY_FAILED', 'Unable to compute charging trends.');
    }

    return {
      dateRange: { from: query.from ?? null, to: query.to ?? null },
      ...aggregateSessionsByGranularity(
        (sessions ?? []) as SessionRecordForStats[],
        devicesById,
        granularity
      ),
    };
  },

  async getAutomationAnalytics(auth: AuthenticatedUserContext, query: { deviceId?: string; from?: string; to?: string }) {
    let configsQ = auth.supabase
      .from('charging_configurations')
      .select('device_id, charging_mode, override_state, configuration_version, applied_version, sync_status, last_synced_at')
      .eq('owner_id', auth.userId);

    if (query.deviceId) configsQ = configsQ.eq('device_id', query.deviceId);
    const { data: configs } = await configsQ;

    let sessQ = auth.supabase
      .from('charging_sessions')
      .select('trigger_mode, automation_mode, stop_reason')
      .eq('owner_id', auth.userId)
      .limit(1000);

    if (query.deviceId) sessQ = sessQ.eq('device_id', query.deviceId);
    if (query.from) sessQ = sessQ.gte('started_at', query.from);
    if (query.to) sessQ = sessQ.lte('started_at', query.to);
    const { data: sessions } = await sessQ;

    const modeCounts: Record<string, number> = {
      AUTO_SOC: 0,
      MANUAL_ON: 0,
      MANUAL_OFF: 0,
      SCHEDULE: 0,
      DURATION: 0,
    };

    for (const c of configs ?? []) {
      const m = String(c.charging_mode ?? '');
      if (m in modeCounts) modeCounts[m] += 1;
    }

    const triggerCounts: Record<string, number> = {};
    for (const s of sessions ?? []) {
      const key = String(s.trigger_mode ?? 'unknown');
      triggerCounts[key] = (triggerCounts[key] ?? 0) + 1;
    }

    return {
      dateRange: { from: query.from ?? null, to: query.to ?? null },
      configuredModeCounts: modeCounts,
      sessionTriggerCounts: triggerCounts,
      activeOverridesCount: (configs ?? []).filter((c) => c.override_state !== null).length,
      synchronizedConfigurations: (configs ?? []).filter((c) => c.sync_status === 'SYNCHRONIZED').length,
    };
  },

  async getDeviceAnalytics(
    auth: AuthenticatedUserContext,
    query: { deviceId?: string; from?: string; to?: string }
  ) {
    let devicesQ = auth.supabase
      .from('devices')
      .select('id, device_name, connection_status, last_seen_at')
      .eq('owner_id', auth.userId)
      .is('deleted_at', null);

    if (query.deviceId) devicesQ = devicesQ.eq('id', query.deviceId);
    const { data: devices } = await devicesQ;

    let faultsQ = auth.supabase
      .from('device_faults')
      .select('id, device_id, category, severity, status, detected_at, recovered_at')
      .eq('owner_id', auth.userId)
      .order('detected_at', { ascending: false })
      .limit(200);

    if (query.deviceId) faultsQ = faultsQ.eq('device_id', query.deviceId);
    if (query.from) faultsQ = faultsQ.gte('detected_at', query.from);
    if (query.to) faultsQ = faultsQ.lte('detected_at', query.to);
    const { data: faults } = await faultsQ;

    let telemetrySamples: Array<{ voltage: number | null; current: number | null; reported_at: string }> = [];
    if (query.deviceId) {
      let telQ = auth.supabase
        .from('device_telemetry')
        .select('voltage, current, reported_at')
        .eq('device_id', query.deviceId)
        .eq('source', 'hardware_sensor')
        .order('reported_at', { ascending: true })
        .limit(500);
      if (query.from) telQ = telQ.gte('reported_at', query.from);
      if (query.to) telQ = telQ.lte('reported_at', query.to);
      const { data: telRows } = await telQ;
      telemetrySamples = (telRows ?? []) as Array<{
        voltage: number | null;
        current: number | null;
        reported_at: string;
      }>;
    }

    const energyEstimate = estimateEnergyFromTelemetry(
      telemetrySamples.map((row) => ({
        voltageV: row.voltage !== null ? Number(row.voltage) : null,
        currentA: row.current !== null ? Number(row.current) : null,
        reportedAt: row.reported_at,
      }))
    );

    return {
      dateRange: { from: query.from ?? null, to: query.to ?? null },
      devices: devices ?? [],
      faultSummary: {
        total: (faults ?? []).length,
        active: (faults ?? []).filter((f) => f.status === 'ACTIVE').length,
        recentFaults: (faults ?? []).slice(0, 20),
      },
      energyEstimate,
    };
  },
};
