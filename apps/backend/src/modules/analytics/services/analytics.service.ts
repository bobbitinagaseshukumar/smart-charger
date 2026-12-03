import { ApiError } from '../../../utils/ApiError.js';
import type { AuthenticatedUserContext } from '../../../types/express.js';
import {
  aggregateSessionsByGranularity,
  computeExtendedTrendBreakdowns,
  computeSessionOverview,
  type DeviceRecordForStats,
  type SessionRecordForStats,
} from './charging-statistics.service.js';
import { estimateEnergyFromTelemetry } from './energy-estimation.service.js';

async function resolveScopedDeviceIds(
  auth: AuthenticatedUserContext,
  filters: { deviceId?: string; roomId?: string; groupId?: string }
): Promise<{
  devices: Array<DeviceRecordForStats & { room_id?: string | null; room_name?: string | null }>;
  scopedIds: string[];
}> {
  let devQ = auth.supabase
    .from('devices')
    .select('id, device_name, connection_status, last_seen_at, room_id')
    .eq('owner_id', auth.userId)
    .is('deleted_at', null);

  if (filters.deviceId) devQ = devQ.eq('id', filters.deviceId);
  if (filters.roomId) devQ = devQ.eq('room_id', filters.roomId);

  const { data: devices, error } = await devQ;
  if (error) {
    throw new ApiError(500, 'ANALYTICS_QUERY_FAILED', 'Unable to query user devices.');
  }

  let deviceList = (devices ?? []) as Array<DeviceRecordForStats & { room_id?: string | null; room_name?: string | null }>;

  if (filters.groupId) {
    try {
      const { data: members } = await auth.supabase
        .from('device_group_members')
        .select('device_id')
        .eq('group_id', filters.groupId);
      const memberIds = new Set((members ?? []).map((m) => String(m.device_id)));
      deviceList = deviceList.filter((d) => memberIds.has(d.id));
    } catch {
      // Optional group filter
    }
  }

  try {
    const { data: rooms } = await auth.supabase
      .from('device_rooms')
      .select('id, room_name')
      .eq('owner_id', auth.userId);
    const roomMap = new Map((rooms ?? []).map((r) => [String(r.id), String(r.room_name)]));
    deviceList = deviceList.map((d) => ({
      ...d,
      room_name: d.room_id ? roomMap.get(d.room_id) ?? null : null,
    }));
  } catch {
    // Optional room enrichment
  }

  return { devices: deviceList, scopedIds: deviceList.map((d) => d.id) };
}

async function getRateConfig(auth: AuthenticatedUserContext) {
  try {
    const { data } = await auth.supabase
      .from('notification_preferences')
      .select(
        'electricity_rate_per_kwh, electricity_currency, report_frequency, report_delivery_email, report_timezone, report_device_id, daily_summary_enabled, weekly_summary_enabled, monthly_summary_enabled'
      )
      .eq('user_id', auth.userId)
      .maybeSingle();

    return {
      ratePerKwh:
        data?.electricity_rate_per_kwh !== null && data?.electricity_rate_per_kwh !== undefined
          ? Number(data.electricity_rate_per_kwh)
          : null,
      currency: String(data?.electricity_currency ?? 'USD'),
      raw: data,
    };
  } catch {
    return { ratePerKwh: null, currency: 'USD', raw: null };
  }
}

/**
 * Provides DB-backed charging overview, time-bucketed trends, automation usage breakdown,
 * device connectivity/fault analytics, cost estimation, and electrical energy integration.
 */
export const analyticsService = {
  async getOverview(
    auth: AuthenticatedUserContext,
    query: { from?: string; to?: string; deviceId?: string; roomId?: string; groupId?: string; timezone?: string }
  ) {
    const [{ devices, scopedIds }, rateConfig] = await Promise.all([
      resolveScopedDeviceIds(auth, query),
      getRateConfig(auth),
    ]);

    let sessions: SessionRecordForStats[] = [];
    if (scopedIds.length > 0 || (!query.deviceId && !query.roomId && !query.groupId)) {
      let sessQuery = auth.supabase
        .from('charging_sessions')
        .select(
          'id, device_id, started_at, stopped_at, duration_seconds, starting_battery_percentage, ending_battery_percentage, trigger_mode, automation_mode, session_status, stop_reason, measured_energy_wh, estimated_energy_wh'
        )
        .eq('owner_id', auth.userId)
        .order('started_at', { ascending: false })
        .limit(1000);

      if (query.deviceId) sessQuery = sessQuery.eq('device_id', query.deviceId);
      else if (scopedIds.length > 0 && (query.roomId || query.groupId)) {
        sessQuery = sessQuery.in('device_id', scopedIds);
      }
      if (query.from) sessQuery = sessQuery.gte('started_at', query.from);
      if (query.to) sessQuery = sessQuery.lte('started_at', query.to);

      const { data, error: sessErr } = await sessQuery;
      if (sessErr) {
        throw new ApiError(500, 'ANALYTICS_QUERY_FAILED', 'Unable to query charging sessions.');
      }
      sessions = (data ?? []) as SessionRecordForStats[];
    }

    return {
      dateRange: { from: query.from ?? null, to: query.to ?? null },
      timezone: query.timezone ?? 'UTC',
      overview: computeSessionOverview(devices, sessions, {
        ratePerKwh: rateConfig.ratePerKwh,
        currency: rateConfig.currency,
      }),
    };
  },

  async getChargingTrends(
    auth: AuthenticatedUserContext,
    query: {
      granularity?: 'daily' | 'weekly' | 'monthly';
      from?: string;
      to?: string;
      deviceId?: string;
      roomId?: string;
      groupId?: string;
      timezone?: string;
    }
  ) {
    const granularity = query.granularity ?? 'daily';
    const timezone = query.timezone ?? 'UTC';
    const { devices, scopedIds } = await resolveScopedDeviceIds(auth, query);
    const devicesById = new Map<string, string>(devices.map((d) => [d.id, d.device_name]));

    let sessions: SessionRecordForStats[] = [];
    if (scopedIds.length > 0 || (!query.deviceId && !query.roomId && !query.groupId)) {
      let q = auth.supabase
        .from('charging_sessions')
        .select(
          'id, device_id, started_at, stopped_at, duration_seconds, starting_battery_percentage, ending_battery_percentage, trigger_mode, automation_mode, session_status, stop_reason, measured_energy_wh, estimated_energy_wh'
        )
        .eq('owner_id', auth.userId)
        .order('started_at', { ascending: true })
        .limit(2000);

      if (query.deviceId) q = q.eq('device_id', query.deviceId);
      else if (scopedIds.length > 0 && (query.roomId || query.groupId)) {
        q = q.in('device_id', scopedIds);
      }
      if (query.from) q = q.gte('started_at', query.from);
      if (query.to) q = q.lte('started_at', query.to);

      const { data, error } = await q;
      if (error) {
        throw new ApiError(500, 'ANALYTICS_QUERY_FAILED', 'Unable to compute charging trends.');
      }
      sessions = (data ?? []) as SessionRecordForStats[];
    }

    const base = aggregateSessionsByGranularity(sessions, devicesById, granularity, timezone);
    const energyByDevice = new Map<string, number | null>();
    for (const s of sessions) {
      const e = s.measured_energy_wh ?? s.estimated_energy_wh ?? null;
      if (typeof e === 'number') {
        energyByDevice.set(s.device_id, Number(((energyByDevice.get(s.device_id) ?? 0) + e).toFixed(4)));
      }
    }

    return {
      dateRange: { from: query.from ?? null, to: query.to ?? null },
      timezone,
      ...base,
      deviceComparison: base.deviceComparison.map((dc) => ({
        ...dc,
        measuredEnergyWh: energyByDevice.get(dc.deviceId) ?? null,
      })),
      ...computeExtendedTrendBreakdowns(sessions, granularity, timezone),
    };
  },

  async getAutomationAnalytics(
    auth: AuthenticatedUserContext,
    query: { deviceId?: string; from?: string; to?: string }
  ) {
    let configsQ = auth.supabase
      .from('charging_configurations')
      .select('device_id, charging_mode, override_state, configuration_version, applied_version, sync_status, last_synced_at')
      .eq('owner_id', auth.userId);

    if (query.deviceId) configsQ = configsQ.eq('device_id', query.deviceId);
    const { data: configs } = await configsQ;

    let sessQ = auth.supabase
      .from('charging_sessions')
      .select('id, device_id, started_at, stopped_at, trigger_mode, automation_mode, start_trigger, stop_reason, session_status')
      .eq('owner_id', auth.userId)
      .order('started_at', { ascending: false })
      .limit(1000);

    if (query.deviceId) sessQ = sessQ.eq('device_id', query.deviceId);
    if (query.from) sessQ = sessQ.gte('started_at', query.from);
    if (query.to) sessQ = sessQ.lte('started_at', query.to);
    const { data: sessions } = await sessQ;

    let failedCommandsCount = 0;
    let missedSchedulesCount = 0;
    let telemetryInterruptionsCount = 0;
    let safetyOverridesCount = 0;
    const devNameMap = new Map<string, string>();

    try {
      const [{ data: devs }, { data: cmds }, { data: evts }, { data: faults }] = await Promise.all([
        auth.supabase.from('devices').select('id, device_name').eq('owner_id', auth.userId).is('deleted_at', null),
        auth.supabase
          .from('device_commands')
          .select('id, command_status, issued_at')
          .eq('owner_id', auth.userId)
          .in('command_status', ['FAILED', 'REJECTED', 'EXPIRED'])
          .limit(200),
        auth.supabase
          .from('device_events')
          .select('id, event_type, created_at')
          .in('event_type', ['charging_schedule_missed', 'battery_telemetry_stale', 'battery_telemetry_unavailable'])
          .limit(200),
        auth.supabase
          .from('device_faults')
          .select('id')
          .eq('owner_id', auth.userId)
          .eq('safety_lock_activated', true)
          .limit(200),
      ]);
      for (const d of devs ?? []) devNameMap.set(String(d.id), String(d.device_name));
      failedCommandsCount = cmds?.length ?? 0;
      missedSchedulesCount = (evts ?? []).filter((e) => e.event_type === 'charging_schedule_missed').length;
      telemetryInterruptionsCount = (evts ?? []).filter((e) => e.event_type !== 'charging_schedule_missed').length;
      safetyOverridesCount = faults?.length ?? 0;
    } catch {
      // Optional event metrics degrade cleanly under minimal mocks
    }

    const modeCounts: Record<string, number> = {
      AUTO_SOC: 0,
      MANUAL_ON: 0,
      MANUAL_OFF: 0,
      SCHEDULE: 0,
      DURATION: 0,
      PAUSED: 0,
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
      automationPausesCount: modeCounts.PAUSED,
      missedSchedulesCount,
      failedCommandsCount,
      telemetryInterruptionsCount,
      safetyOverridesCount,
      recentTransitions: (sessions ?? []).slice(0, 15).map((s) => ({
        sessionId: String(s.id),
        deviceId: String(s.device_id),
        deviceName: devNameMap.get(String(s.device_id)) ?? 'SMART SWITCH',
        startedAt: String(s.started_at),
        stoppedAt: (s.stopped_at as string | null) ?? null,
        triggerMode: String(s.trigger_mode),
        startTrigger: (s.start_trigger as string | null) ?? null,
        stopReason: (s.stop_reason as string | null) ?? null,
        sessionStatus: String(s.session_status),
      })),
    };
  },

  async getDeviceAnalytics(
    auth: AuthenticatedUserContext,
    query: { deviceId?: string; roomId?: string; groupId?: string; timezone?: string; from?: string; to?: string }
  ) {
    const [{ devices, scopedIds }, rateConfig] = await Promise.all([
      resolveScopedDeviceIds(auth, query),
      getRateConfig(auth),
    ]);

    let faultsQ = auth.supabase
      .from('device_faults')
      .select('id, device_id, category, severity, status, detected_at, recovered_at')
      .eq('owner_id', auth.userId)
      .order('detected_at', { ascending: false })
      .limit(200);

    if (query.deviceId) faultsQ = faultsQ.eq('device_id', query.deviceId);
    else if (scopedIds.length > 0 && (query.roomId || query.groupId)) faultsQ = faultsQ.in('device_id', scopedIds);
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

    let sessions: SessionRecordForStats[] = [];
    try {
      let sQ = auth.supabase
        .from('charging_sessions')
        .select('id, device_id, started_at, duration_seconds, measured_energy_wh, estimated_energy_wh')
        .eq('owner_id', auth.userId)
        .order('started_at', { ascending: false })
        .limit(1000);
      if (query.deviceId) sQ = sQ.eq('device_id', query.deviceId);
      if (query.from) sQ = sQ.gte('started_at', query.from);
      if (query.to) sQ = sQ.lte('started_at', query.to);
      const { data: sRows } = await sQ;
      sessions = (sRows ?? []) as SessionRecordForStats[];
    } catch {
      // Optional comparison lookup
    }

    const deviceComparisonRows = devices.map((d) => {
      const devSessions = sessions.filter((s) => s.device_id === d.id);
      const totalDur = devSessions.reduce((acc, s) => acc + Number(s.duration_seconds ?? 0), 0);
      const energyVals = devSessions
        .map((s) => s.measured_energy_wh ?? s.estimated_energy_wh ?? null)
        .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
      const measuredWh =
        energyVals.length > 0 ? Number(energyVals.reduce((a, b) => a + b, 0).toFixed(4)) : null;
      const estCost =
        measuredWh !== null && rateConfig.ratePerKwh !== null
          ? Number(((measuredWh / 1000) * rateConfig.ratePerKwh).toFixed(2))
          : null;

      return {
        deviceId: d.id,
        deviceName: d.device_name,
        roomName: d.room_name ?? null,
        sessionsCount: devSessions.length,
        totalDurationSeconds: totalDur,
        averageDurationSeconds: devSessions.length > 0 ? Math.round(totalDur / devSessions.length) : 0,
        measuredEnergyWh: measuredWh,
        estimatedCostAmount: estCost,
        estimatedCostCurrency: rateConfig.currency,
        lastSessionAt: devSessions[0]?.started_at ?? null,
        compatibleTelemetry: energyVals.length > 0,
      };
    });

    return {
      dateRange: { from: query.from ?? null, to: query.to ?? null },
      devices,
      faultSummary: {
        total: (faults ?? []).length,
        active: (faults ?? []).filter((f) => f.status === 'ACTIVE').length,
        recentFaults: (faults ?? []).slice(0, 20),
      },
      energyEstimate,
      deviceComparisonRows,
    };
  },

  async getReportSettings(auth: AuthenticatedUserContext) {
    const rateConfig = await getRateConfig(auth);
    const raw = rateConfig.raw as Record<string, unknown> | null;
    return {
      reportFrequency:
        (raw?.report_frequency as 'none' | 'daily' | 'weekly' | 'monthly' | undefined) ?? 'monthly',
      dailySummaryEnabled: Boolean(raw?.daily_summary_enabled ?? false),
      weeklySummaryEnabled: Boolean(raw?.weekly_summary_enabled ?? false),
      monthlySummaryEnabled: Boolean(raw?.monthly_summary_enabled ?? true),
      reportDeliveryEmail: (raw?.report_delivery_email as string | null) ?? auth.email ?? null,
      reportTimezone: String(raw?.report_timezone ?? 'UTC'),
      reportDeviceId: (raw?.report_device_id as string | null) ?? null,
      electricityRatePerKwh: rateConfig.ratePerKwh,
      electricityCurrency: rateConfig.currency,
    };
  },

  async updateReportSettings(auth: AuthenticatedUserContext, patch: Record<string, unknown>) {
    const updatePayload: Record<string, unknown> = {
      user_id: auth.userId,
      updated_at: new Date().toISOString(),
    };

    if (typeof patch.reportFrequency === 'string') {
      updatePayload.report_frequency = patch.reportFrequency;
    }
    if (typeof patch.dailySummaryEnabled === 'boolean') {
      updatePayload.daily_summary_enabled = patch.dailySummaryEnabled;
    }
    if (typeof patch.weeklySummaryEnabled === 'boolean') {
      updatePayload.weekly_summary_enabled = patch.weeklySummaryEnabled;
    }
    if (typeof patch.monthlySummaryEnabled === 'boolean') {
      updatePayload.monthly_summary_enabled = patch.monthlySummaryEnabled;
    }
    if (patch.reportDeliveryEmail === null || typeof patch.reportDeliveryEmail === 'string') {
      updatePayload.report_delivery_email = patch.reportDeliveryEmail;
    }
    if (typeof patch.reportTimezone === 'string') {
      updatePayload.report_timezone = patch.reportTimezone;
    }
    if (patch.reportDeviceId === null || typeof patch.reportDeviceId === 'string') {
      updatePayload.report_device_id = patch.reportDeviceId;
    }
    if (patch.electricityRatePerKwh === null || typeof patch.electricityRatePerKwh === 'number') {
      updatePayload.electricity_rate_per_kwh = patch.electricityRatePerKwh;
    }
    if (typeof patch.electricityCurrency === 'string') {
      updatePayload.electricity_currency = patch.electricityCurrency.toUpperCase();
    }

    const { error } = await auth.supabase
      .from('notification_preferences')
      .upsert(updatePayload, { onConflict: 'user_id' });

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to update report & electricity cost settings.');
    }

    return this.getReportSettings(auth);
  },
};
