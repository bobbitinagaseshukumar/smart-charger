import { ApiError } from '../../../utils/ApiError.js';
import {
  BASE_CHARGING_SESSION_COLUMNS,
  isSchemaMismatchError,
} from '../../../utils/supabaseFallback.js';
import type { AuthenticatedUserContext } from '../../../types/express.js';
import {
  aggregateSessionsByGranularity,
  computeExtendedTrendBreakdowns,
  computeSessionOverview,
  type DeviceRecordForStats,
  type SessionRecordForStats,
} from './charging-statistics.service.js';
import { estimateEnergyFromTelemetry } from './energy-estimation.service.js';
import { computeMeasuredOutputPowerW } from '../../monitoring/services/electrical-telemetry.service.js';

const EXTENDED_SESSION_STATS_COLUMNS =
  'id, device_id, started_at, stopped_at, duration_seconds, starting_battery_percentage, ending_battery_percentage, trigger_mode, automation_mode, session_status, stop_reason, measured_energy_wh, estimated_energy_wh, target_profile_id, target_category_snapshot, target_display_name_snapshot, peak_power_w, average_power_w, incomplete_telemetry';

async function queryChargingSessionsSafe(
  auth: AuthenticatedUserContext,
  opts: {
    columns: string;
    ascending: boolean;
    limit: number;
    deviceId?: string;
    scopedIds?: string[];
    useScopedIds?: boolean;
    from?: string;
    to?: string;
    errorMessage: string;
  }
): Promise<SessionRecordForStats[]> {
  const build = (cols: string) => {
    let q = auth.supabase
      .from('charging_sessions')
      .select(cols)
      .eq('owner_id', auth.userId)
      .order('started_at', { ascending: opts.ascending })
      .limit(opts.limit);

    if (opts.deviceId) q = q.eq('device_id', opts.deviceId);
    else if (opts.useScopedIds && opts.scopedIds && opts.scopedIds.length > 0) {
      q = q.in('device_id', opts.scopedIds);
    }
    if (opts.from) q = q.gte('started_at', opts.from);
    if (opts.to) q = q.lte('started_at', opts.to);
    return q;
  };

  let { data, error } = await build(opts.columns);
  if (error && isSchemaMismatchError(error)) {
    console.warn('[analyticsService] Falling back to base charging_sessions columns:', error.code, error.message);
    const fallback = await build(BASE_CHARGING_SESSION_COLUMNS);
    data = fallback.data;
    error = fallback.error;
  }

  if (error) {
    console.error('[analyticsService] charging_sessions query failed:', error.code, error.message);
    throw new ApiError(500, 'ANALYTICS_QUERY_FAILED', opts.errorMessage);
  }

  return (data ?? []) as unknown as SessionRecordForStats[];
}

async function resolveScopedDeviceIds(
  auth: AuthenticatedUserContext,
  filters: { deviceId?: string; roomId?: string; groupId?: string }
): Promise<{
  devices: Array<DeviceRecordForStats & { room_id?: string | null; room_name?: string | null }>;
  scopedIds: string[];
}> {
  const buildDevQ = (cols: string, includeRoomFilter: boolean) => {
    let devQ = auth.supabase
      .from('devices')
      .select(cols)
      .eq('owner_id', auth.userId)
      .is('deleted_at', null);

    if (filters.deviceId) devQ = devQ.eq('id', filters.deviceId);
    if (includeRoomFilter && filters.roomId) devQ = devQ.eq('room_id', filters.roomId);
    return devQ;
  };

  const [devRes, membersRes, roomsRes] = await Promise.all([
    buildDevQ('id, device_name, connection_status, last_seen_at, room_id', true),
    filters.groupId
      ? Promise.resolve(
          auth.supabase
            .from('device_group_memberships')
            .select('device_id')
            .eq('group_id', filters.groupId)
        ).catch(() => ({ data: null }))
      : Promise.resolve({ data: null }),
    Promise.resolve(
      auth.supabase.from('device_rooms').select('id, name').eq('owner_id', auth.userId)
    ).catch(() => ({ data: null })),
  ]);

  let devices = devRes.data as Array<DeviceRecordForStats & { room_id?: string | null; room_name?: string | null }> | null;
  let error = devRes.error;

  if (error && isSchemaMismatchError(error)) {
    console.warn('[analyticsService.resolveScopedDeviceIds] Falling back to core device columns:', error.code, error.message);
    const fallbackDev = await buildDevQ('id, device_name, connection_status, last_seen_at', false);
    devices = fallbackDev.data as typeof devices;
    error = fallbackDev.error;
  }

  if (error) {
    throw new ApiError(500, 'ANALYTICS_QUERY_FAILED', 'Unable to query user devices.');
  }

  let deviceList = devices ?? [];

  if (filters.groupId && membersRes?.data) {
    const memberIds = new Set((membersRes.data as Array<Record<string, unknown>>).map((m) => String(m.device_id)));
    deviceList = deviceList.filter((d) => memberIds.has(d.id));
  }

  if (roomsRes?.data) {
    const roomMap = new Map(
      (roomsRes.data as Array<Record<string, unknown>>).map((r) => [
        String(r.id),
        String(r.name ?? r.room_name ?? ''),
      ])
    );
    deviceList = deviceList.map((d) => ({
      ...d,
      room_name: d.room_id ? roomMap.get(d.room_id) ?? null : null,
    }));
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
    const needsRoomOrGroupScope = Boolean(query.roomId || query.groupId);
    const [{ devices, scopedIds }, rateConfig, directSessions] = await Promise.all([
      resolveScopedDeviceIds(auth, query),
      getRateConfig(auth),
      needsRoomOrGroupScope
        ? Promise.resolve<SessionRecordForStats[] | null>(null)
        : queryChargingSessionsSafe(auth, {
            columns: EXTENDED_SESSION_STATS_COLUMNS,
            ascending: false,
            limit: 1000,
            deviceId: query.deviceId,
            from: query.from,
            to: query.to,
            errorMessage: 'Unable to query charging sessions.',
          }),
    ]);

    let sessions: SessionRecordForStats[] = directSessions ?? [];
    if (needsRoomOrGroupScope && scopedIds.length > 0) {
      sessions = await queryChargingSessionsSafe(auth, {
        columns: EXTENDED_SESSION_STATS_COLUMNS,
        ascending: false,
        limit: 1000,
        deviceId: query.deviceId,
        scopedIds,
        useScopedIds: true,
        from: query.from,
        to: query.to,
        errorMessage: 'Unable to query charging sessions.',
      });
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
    const needsRoomOrGroupScope = Boolean(query.roomId || query.groupId);

    const [{ devices, scopedIds }, directSessions] = await Promise.all([
      resolveScopedDeviceIds(auth, query),
      needsRoomOrGroupScope
        ? Promise.resolve<SessionRecordForStats[] | null>(null)
        : queryChargingSessionsSafe(auth, {
            columns: EXTENDED_SESSION_STATS_COLUMNS,
            ascending: true,
            limit: 2000,
            deviceId: query.deviceId,
            from: query.from,
            to: query.to,
            errorMessage: 'Unable to compute charging trends.',
          }),
    ]);
    const devicesById = new Map<string, string>(devices.map((d) => [d.id, d.device_name]));

    let sessions: SessionRecordForStats[] = directSessions ?? [];
    if (needsRoomOrGroupScope && scopedIds.length > 0) {
      sessions = await queryChargingSessionsSafe(auth, {
        columns: EXTENDED_SESSION_STATS_COLUMNS,
        ascending: true,
        limit: 2000,
        deviceId: query.deviceId,
        scopedIds,
        useScopedIds: true,
        from: query.from,
        to: query.to,
        errorMessage: 'Unable to compute charging trends.',
      });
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

    const buildAutoSessQ = (cols: string) => {
      let q = auth.supabase
        .from('charging_sessions')
        .select(cols)
        .eq('owner_id', auth.userId)
        .order('started_at', { ascending: false })
        .limit(1000);
      if (query.deviceId) q = q.eq('device_id', query.deviceId);
      if (query.from) q = q.gte('started_at', query.from);
      if (query.to) q = q.lte('started_at', query.to);
      return q;
    };

    const [configsRes, sessRes, devsRes, cmdsRes, evtsRes, faultsRes] = await Promise.all([
      Promise.resolve(configsQ).catch(() => ({ data: null })),
      Promise.resolve(
        buildAutoSessQ(
          'id, device_id, started_at, stopped_at, trigger_mode, automation_mode, start_trigger, stop_reason, session_status'
        )
      ).catch(() => ({ data: null, error: null })),
      Promise.resolve(
        auth.supabase.from('devices').select('id, device_name').eq('owner_id', auth.userId).is('deleted_at', null)
      ).catch(() => ({ data: null })),
      Promise.resolve(
        auth.supabase
          .from('device_commands')
          .select('id, command_status, issued_at')
          .eq('owner_id', auth.userId)
          .in('command_status', ['FAILED', 'REJECTED', 'EXPIRED'])
          .limit(200)
      ).catch(() => ({ data: null })),
      Promise.resolve(
        auth.supabase
          .from('device_events')
          .select('id, event_type, created_at')
          .in('event_type', ['charging_schedule_missed', 'battery_telemetry_stale', 'battery_telemetry_unavailable'])
          .limit(200)
      ).catch(() => ({ data: null })),
      Promise.resolve(
        auth.supabase
          .from('device_faults')
          .select('id')
          .eq('owner_id', auth.userId)
          .eq('safety_lock_activated', true)
          .limit(200)
      ).catch(() => ({ data: null })),
    ]);

    const configs = (configsRes as { data?: Array<Record<string, unknown>> | null })?.data ?? null;
    let sessions = ((sessRes as { data?: Array<Record<string, unknown>> | null; error?: { code?: string; message?: string } | null })?.data ?? null);
    const sessErr = (sessRes as { error?: { code?: string; message?: string } | null })?.error ?? null;
    if (sessErr && isSchemaMismatchError(sessErr)) {
      const fb = await buildAutoSessQ(BASE_CHARGING_SESSION_COLUMNS);
      sessions = (fb.data as Array<Record<string, unknown>> | null) ?? [];
    }

    const devNameMap = new Map<string, string>();
    const devs = (devsRes as { data?: Array<Record<string, unknown>> | null })?.data ?? [];
    for (const d of devs) devNameMap.set(String(d.id), String(d.device_name));
    const cmds = (cmdsRes as { data?: Array<Record<string, unknown>> | null })?.data ?? [];
    const evts = (evtsRes as { data?: Array<Record<string, unknown>> | null })?.data ?? [];
    const faults = (faultsRes as { data?: Array<Record<string, unknown>> | null })?.data ?? [];
    const failedCommandsCount = cmds.length;
    const missedSchedulesCount = evts.filter((e) => e.event_type === 'charging_schedule_missed').length;
    const telemetryInterruptionsCount = evts.filter((e) => e.event_type !== 'charging_schedule_missed').length;
    const safetyOverridesCount = faults.length;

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
    const needsRoomOrGroupScope = Boolean(query.roomId || query.groupId);

    const buildTelQ = () => {
      let telQ = auth.supabase
        .from('device_telemetry')
        .select('voltage, current, reported_at')
        .eq('device_id', query.deviceId!)
        .eq('source', 'hardware_sensor')
        .order('reported_at', { ascending: true })
        .limit(500);
      if (query.from) telQ = telQ.gte('reported_at', query.from);
      if (query.to) telQ = telQ.lte('reported_at', query.to);
      return telQ;
    };

    const buildDevSessQ = (cols: string) => {
      let sQ = auth.supabase
        .from('charging_sessions')
        .select(cols)
        .eq('owner_id', auth.userId)
        .order('started_at', { ascending: false })
        .limit(1000);
      if (query.deviceId) sQ = sQ.eq('device_id', query.deviceId);
      if (query.from) sQ = sQ.gte('started_at', query.from);
      if (query.to) sQ = sQ.lte('started_at', query.to);
      return sQ;
    };

    const buildFaultsQ = (filterScopedIds?: string[]) => {
      let faultsQ = auth.supabase
        .from('device_faults')
        .select('id, device_id, category, severity, status, detected_at, recovered_at')
        .eq('owner_id', auth.userId)
        .order('detected_at', { ascending: false })
        .limit(200);
      if (query.deviceId) faultsQ = faultsQ.eq('device_id', query.deviceId);
      else if (filterScopedIds && filterScopedIds.length > 0) faultsQ = faultsQ.in('device_id', filterScopedIds);
      if (query.from) faultsQ = faultsQ.gte('detected_at', query.from);
      if (query.to) faultsQ = faultsQ.lte('detected_at', query.to);
      return faultsQ;
    };

    const [{ devices, scopedIds }, rateConfig, directFaultsRes, telRes, sRes] = await Promise.all([
      resolveScopedDeviceIds(auth, query),
      getRateConfig(auth),
      needsRoomOrGroupScope
        ? Promise.resolve(null)
        : Promise.resolve(buildFaultsQ()).catch(() => ({ data: null })),
      query.deviceId
        ? Promise.resolve(buildTelQ()).catch(() => ({ data: null }))
        : Promise.resolve({ data: null }),
      Promise.resolve(
        buildDevSessQ('id, device_id, started_at, duration_seconds, measured_energy_wh, estimated_energy_wh')
      ).catch(() => ({ data: null, error: null })),
    ]);

    const faults = needsRoomOrGroupScope
      ? (await Promise.resolve(buildFaultsQ(scopedIds)).catch(() => ({ data: null })))?.data ?? []
      : (directFaultsRes as { data?: Array<Record<string, unknown>> | null } | null)?.data ?? [];

    const telemetrySamples = ((telRes as { data?: Array<{ voltage: number | null; current: number | null; reported_at: string }> | null })?.data ?? []);

    const energyEstimate = estimateEnergyFromTelemetry(
      telemetrySamples.map((row) => ({
        voltageV: row.voltage !== null ? Number(row.voltage) : null,
        currentA: row.current !== null ? Number(row.current) : null,
        reportedAt: row.reported_at,
      }))
    );

    let sessions = ((sRes as { data?: SessionRecordForStats[] | null })?.data ?? []) as SessionRecordForStats[];
    const sErr = (sRes as { error?: { code?: string; message?: string } | null })?.error ?? null;
    if (sErr && isSchemaMismatchError(sErr)) {
      const fb = await buildDevSessQ(BASE_CHARGING_SESSION_COLUMNS);
      sessions = ((fb.data as unknown) as SessionRecordForStats[]) ?? [];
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

  /**
   * Computes time-series electrical analytics (V, A, W, Wh, temp, gaps, sensor faults)
   * exclusively from persisted hardware_sensor records and owner-authorized charging sessions.
   * Never generates artificial chart points across telemetry gaps.
   */
  async getElectricalAnalytics(
    auth: AuthenticatedUserContext,
    query: {
      deviceId?: string;
      from?: string;
      to?: string;
      timezone?: string;
      limit?: number;
    }
  ) {
    const timezone = query.timezone || 'UTC';
    const boundedLimit = Math.min(Math.max(1, query.limit ?? 500), 1000);
    const { scopedIds } = await resolveScopedDeviceIds(auth, { deviceId: query.deviceId });
    const emptyResponse = {
      deviceId: query.deviceId ?? null,
      dateRange: { from: query.from ?? null, to: query.to ?? null },
      timezone,
      summary: {
        maxObservedPowerW: null,
        averageObservedPowerW: null,
        totalEnergyWh: null,
        totalEnergyKwh: null,
        energyMethod: 'unavailable' as const,
        totalChargingDurationSeconds: 0,
        sampleCount: 0,
        validSampleCount: 0,
        gapCount: 0,
        sensorFaultCount: 0,
        maxChargerTempC: null,
        maxConnectorTempC: null,
        methodologyNote: 'No hardware electrical telemetry samples available for the selected range.',
      },
      series: [],
      gaps: [],
      dailyEnergySummaries: [],
      weeklyEnergySummaries: [],
    };

    if (scopedIds.length === 0) {
      return emptyResponse;
    }

    let telRows: Array<Record<string, unknown>> = [];
    try {
      let telQ = auth.supabase
        .from('device_telemetry')
        .select('*')
        .in('device_id', scopedIds)
        .eq('source', 'hardware_sensor')
        .order('reported_at', { ascending: true })
        .limit(boundedLimit);

      if (query.from) telQ = telQ.gte('reported_at', query.from);
      if (query.to) telQ = telQ.lte('reported_at', query.to);

      const { data, error } = await telQ;
      if (error) {
        throw new ApiError(500, 'ANALYTICS_QUERY_FAILED', 'Unable to query electrical telemetry.');
      }
      telRows = (data as Array<Record<string, unknown>> | null) ?? [];
    } catch (err) {
      if (err instanceof ApiError) throw err;
      return emptyResponse;
    }

    let sessRows: Array<Record<string, unknown>> = [];
    try {
      let sQ = auth.supabase
        .from('charging_sessions')
        .select('id, device_id, started_at, stopped_at, duration_seconds, measured_energy_wh, estimated_energy_wh, energy_method')
        .eq('owner_id', auth.userId)
        .in('device_id', scopedIds)
        .order('started_at', { ascending: true })
        .limit(1000);
      if (query.from) sQ = sQ.gte('started_at', query.from);
      if (query.to) sQ = sQ.lte('started_at', query.to);
      const { data: sData } = await sQ;
      sessRows = (sData as Array<Record<string, unknown>> | null) ?? [];
    } catch {
      sessRows = [];
    }

    const toNum = (v: unknown): number | null => {
      if (v === null || v === undefined) return null;
      const n = Number(v);
      return Number.isFinite(n) ? n : null;
    };

    const formatLocalDay = (iso: string): string => {
      try {
        return new Intl.DateTimeFormat('en-CA', {
          timeZone: timezone,
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        }).format(new Date(iso));
      } catch {
        return iso.slice(0, 10);
      }
    };

    const formatWeekBucket = (iso: string): string => {
      const d = new Date(iso);
      const day = d.getUTCDay();
      const diff = d.getUTCDate() - day + (day === 0 ? -6 : 1);
      const monday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), diff));
      return monday.toISOString().slice(0, 10);
    };

    const series: Array<{
      reportedAt: string;
      voltageV: number | null;
      currentA: number | null;
      calculatedPowerW: number | null;
      reportedPowerW: number | null;
      energyWh: number | null;
      chargerTempC: number | null;
      connectorTempC: number | null;
      measurementValid: boolean;
      sensorId: string | null;
      chargingSessionId: string | null;
      targetProfileId: string | null;
    }> = [];

    const gaps: Array<{ from: string; to: string; durationSeconds: number }> = [];
    let prevValidMs: number | null = null;
    let prevValidIso: string | null = null;
    let prevValidPowerW: number | null = null;
    let maxPowerW: number | null = null;
    let maxChargerTempC: number | null = null;
    let maxConnectorTempC: number | null = null;
    let powerSum = 0;
    let powerCount = 0;
    let validSampleCount = 0;
    let sensorFaultCount = 0;
    let hasHwEnergy = false;
    let integratedEnergyWh = 0;
    let hasIntegratedEnergy = false;

    const dailyMap = new Map<string, { energyWh: number; durationSeconds: number; sampleCount: number }>();
    const weeklyMap = new Map<string, { energyWh: number; durationSeconds: number; sampleCount: number }>();

    for (const row of telRows) {
      const reportedAt = String(row.reported_at);
      const validFlag = row.measurement_valid !== false && row.charging_state !== 'fault' && row.power_state !== 'FAULT';
      const v = toNum(row.voltage);
      const i = toNum(row.current);
      const storedCalcP = toNum(row.calculated_power_w);
      const calcPowerW = validFlag ? storedCalcP ?? computeMeasuredOutputPowerW(v, i) : null;
      const reportedPowerW = validFlag ? toNum(row.measured_power_w) : null;
      const chargerTempC = toNum(row.temperature);
      const connectorTempC = toNum(row.connector_temperature_c);
      const energyWh = toNum(row.energy_wh);
      if (row.energy_source === 'hardware_counter' && energyWh !== null) {
        hasHwEnergy = true;
      }

      if (!validFlag) {
        sensorFaultCount += 1;
      } else {
        validSampleCount += 1;
      }

      const effPower = calcPowerW ?? reportedPowerW;
      if (effPower !== null) {
        maxPowerW = maxPowerW === null ? effPower : Math.max(maxPowerW, effPower);
        powerSum += effPower;
        powerCount += 1;
      }
      if (chargerTempC !== null) {
        maxChargerTempC = maxChargerTempC === null ? chargerTempC : Math.max(maxChargerTempC, chargerTempC);
      }
      if (connectorTempC !== null) {
        maxConnectorTempC =
          maxConnectorTempC === null ? connectorTempC : Math.max(maxConnectorTempC, connectorTempC);
      }

      const rowMs = new Date(reportedAt).getTime();
      const dayKey = formatLocalDay(reportedAt);
      const weekKey = formatWeekBucket(reportedAt);
      const dEntry = dailyMap.get(dayKey) ?? { energyWh: 0, durationSeconds: 0, sampleCount: 0 };
      const wEntry = weeklyMap.get(weekKey) ?? { energyWh: 0, durationSeconds: 0, sampleCount: 0 };
      dEntry.sampleCount += 1;
      wEntry.sampleCount += 1;

      if (validFlag && Number.isFinite(rowMs)) {
        if (prevValidMs !== null && prevValidIso !== null) {
          const dtSec = (rowMs - prevValidMs) / 1000;
          if (dtSec > 300) {
            gaps.push({
              from: prevValidIso,
              to: reportedAt,
              durationSeconds: Math.round(dtSec),
            });
          } else if (dtSec > 0 && effPower !== null && prevValidPowerW !== null) {
            const sliceWh = (((prevValidPowerW + effPower) / 2) * dtSec) / 3600;
            integratedEnergyWh += sliceWh;
            hasIntegratedEnergy = true;
            dEntry.energyWh += sliceWh;
            dEntry.durationSeconds += Math.round(dtSec);
            wEntry.energyWh += sliceWh;
            wEntry.durationSeconds += Math.round(dtSec);
          }
        }
        prevValidMs = rowMs;
        prevValidIso = reportedAt;
        prevValidPowerW = effPower;
      }

      dailyMap.set(dayKey, dEntry);
      weeklyMap.set(weekKey, wEntry);

      series.push({
        reportedAt,
        voltageV: v,
        currentA: i,
        calculatedPowerW: calcPowerW,
        reportedPowerW,
        energyWh,
        chargerTempC,
        connectorTempC,
        measurementValid: validFlag,
        sensorId: typeof row.sensor_id === 'string' ? row.sensor_id : null,
        chargingSessionId: typeof row.charging_session_id === 'string' ? row.charging_session_id : null,
        targetProfileId: typeof row.target_profile_id === 'string' ? row.target_profile_id : null,
      });
    }

    const totalChargingDurationSeconds = sessRows.reduce(
      (acc, s) => acc + Math.max(0, Number(s.duration_seconds ?? 0)),
      0
    );
    const sessionEnergyVals = sessRows
      .map((s) => toNum(s.measured_energy_wh) ?? toNum(s.estimated_energy_wh))
      .filter((v): v is number => v !== null);
    const totalEnergyWhRaw =
      sessionEnergyVals.length > 0
        ? sessionEnergyVals.reduce((a, b) => a + b, 0)
        : hasIntegratedEnergy
        ? integratedEnergyWh
        : null;
    const totalEnergyWh = totalEnergyWhRaw !== null ? Number(totalEnergyWhRaw.toFixed(4)) : null;
    const energyMethod =
      totalEnergyWh === null
        ? ('unavailable' as const)
        : hasHwEnergy || sessRows.some((s) => s.energy_method === 'hardware_counter')
        ? ('hardware_counter' as const)
        : ('calculated_trapezoidal' as const);

    return {
      deviceId: query.deviceId ?? null,
      dateRange: { from: query.from ?? null, to: query.to ?? null },
      timezone,
      summary: {
        maxObservedPowerW: maxPowerW !== null ? Number(maxPowerW.toFixed(2)) : null,
        averageObservedPowerW: powerCount > 0 ? Number((powerSum / powerCount).toFixed(2)) : null,
        totalEnergyWh,
        totalEnergyKwh: totalEnergyWh !== null ? Number((totalEnergyWh / 1000).toFixed(5)) : null,
        energyMethod,
        totalChargingDurationSeconds,
        sampleCount: series.length,
        validSampleCount,
        gapCount: gaps.length,
        sensorFaultCount,
        maxChargerTempC,
        maxConnectorTempC,
        methodologyNote:
          energyMethod === 'hardware_counter'
            ? 'Measured from hardware controller cumulative energy counters.'
            : energyMethod === 'calculated_trapezoidal'
            ? 'Calculated energy via trapezoidal V*I integration over contiguous <=300s intervals; gaps excluded.'
            : 'Insufficient ordered hardware V/I samples to calculate energy.',
      },
      series,
      gaps,
      dailyEnergySummaries: Array.from(dailyMap.entries()).map(([bucket, val]) => ({
        bucket,
        energyWh: Number(val.energyWh.toFixed(4)),
        kwh: Number((val.energyWh / 1000).toFixed(5)),
        durationSeconds: val.durationSeconds,
        sampleCount: val.sampleCount,
      })),
      weeklyEnergySummaries: Array.from(weeklyMap.entries()).map(([bucket, val]) => ({
        bucket,
        energyWh: Number(val.energyWh.toFixed(4)),
        kwh: Number((val.energyWh / 1000).toFixed(5)),
        durationSeconds: val.durationSeconds,
        sampleCount: val.sampleCount,
      })),
    };
  },
};
