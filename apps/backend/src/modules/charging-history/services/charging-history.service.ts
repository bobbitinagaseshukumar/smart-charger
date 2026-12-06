import { ApiError } from '../../../utils/ApiError.js';
import { parsePagination } from '../../../utils/pagination.js';
import {
  BASE_CHARGING_SESSION_COLUMNS,
  isSchemaMismatchError,
} from '../../../utils/supabaseFallback.js';
import type { AuthenticatedUserContext } from '../../../types/express.js';
import { estimateEnergyFromTelemetry } from '../../analytics/services/energy-estimation.service.js';

function mapSessionRow(
  row: Record<string, unknown>,
  devMap: Map<string, { name: string; publicId: string }>,
  faultCountMap?: Map<string, number>
) {
  const devId = String(row.device_id);
  const dev = devMap.get(devId);
  const statusRaw = String(row.session_status ?? 'unknown').toLowerCase();
  const normalizedStatus =
    statusRaw === 'completed' ||
    statusRaw === 'interrupted' ||
    statusRaw === 'failed' ||
    statusRaw === 'incomplete' ||
    statusRaw === 'active'
      ? statusRaw
      : statusRaw === 'aborted'
        ? 'failed'
        : 'unknown';

  const toNum = (v: unknown): number | null => {
    if (v === null || v === undefined) return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };

  return {
    ...row,
    id: String(row.id),
    deviceId: devId,
    deviceName: dev?.name ?? 'SMART SWITCH',
    publicDeviceId: dev?.publicId ?? null,
    targetProfileId: (row.target_profile_id as string | null) ?? null,
    targetCategory: (row.target_category_snapshot as string | null) ?? null,
    targetDisplayName: (row.target_display_name_snapshot as string | null) ?? null,
    startedAt: String(row.started_at),
    stoppedAt: (row.stopped_at as string | null) ?? null,
    durationSeconds:
      typeof row.duration_seconds === 'number' ? row.duration_seconds : null,
    startPercent:
      typeof row.starting_battery_percentage === 'number'
        ? row.starting_battery_percentage
        : null,
    endPercent:
      typeof row.ending_battery_percentage === 'number'
        ? row.ending_battery_percentage
        : null,
    startThresholdPercent: toNum(row.start_threshold_percent),
    stopThresholdPercent: toNum(row.stop_threshold_percent),
    requestedPowerW: toNum(row.requested_power_w),
    negotiatedProtocol: (row.negotiated_protocol as string | null) ?? null,
    negotiatedVoltageV: toNum(row.negotiated_voltage_v),
    negotiatedCurrentA: toNum(row.negotiated_current_a),
    negotiatedPowerW: toNum(row.negotiated_power_w),
    maxAllowedPowerW: toNum(row.max_allowed_power_w),
    eprStateSnapshot: (row.epr_state_snapshot as string | null) ?? null,
    ppsStateSnapshot: (row.pps_state_snapshot as string | null) ?? null,
    capabilityVerificationSource: (row.capability_verification_source as string | null) ?? null,
    powerLimitExplanation: (row.power_limit_explanation as string | null) ?? null,
    peakPowerW: toNum(row.peak_power_w),
    averagePowerW: toNum(row.average_power_w),
    peakChargerTempC: toNum(row.peak_temperature_c),
    peakConnectorTempC: toNum(row.peak_connector_temperature_c),
    energyMethod: (row.energy_method as string | null) ?? null,
    incompleteTelemetry: Boolean(row.incomplete_telemetry),
    telemetrySampleCount:
      typeof row.telemetry_sample_count === 'number' ? row.telemetry_sample_count : 0,
    startCommandId: (row.start_command_id as string | null) ?? null,
    stopCommandId: (row.stop_command_id as string | null) ?? null,
    faultCount: faultCountMap?.get(String(row.id)) ?? 0,
    triggerMode: String(row.trigger_mode ?? 'automatic'),
    automationMode: (row.automation_mode as string | null) ?? null,
    startReason: (row.start_trigger as string | null) ?? null,
    stopReason: (row.stop_reason as string | null) ?? null,
    actualControllerState: (row.actual_controller_state as string | null) ?? null,
    sessionStatus: normalizedStatus,
    telemetrySource: (row.telemetry_source as string | null) ?? null,
    measuredEnergyWh:
      row.measured_energy_wh !== null && row.measured_energy_wh !== undefined
        ? Number(row.measured_energy_wh)
        : row.estimated_energy_wh !== null && row.estimated_energy_wh !== undefined
          ? Number(row.estimated_energy_wh)
          : null,
    estimatedEnergyWh:
      row.estimated_energy_wh !== null && row.estimated_energy_wh !== undefined
        ? Number(row.estimated_energy_wh)
        : null,
  };
}

/**
 * Queries authorized charging sessions with device/target/category/date/mode/status/search filtering,
 * whitelisted sorting, pagination, electrical telemetry isolation, and fault/command audit timelines.
 */
export const chargingHistoryService = {
  async listDeviceSessions(
    auth: AuthenticatedUserContext,
    deviceId: string | undefined,
    query: Record<string, unknown>
  ) {
    const { page, limit, from, to } = parsePagination(query);
    const sortAsc = query.sort === 'asc';
    const sortColumn =
      query.sortBy === 'duration'
        ? 'duration_seconds'
        : query.sortBy === 'energy'
        ? 'estimated_energy_wh'
        : query.sortBy === 'peak_power'
        ? 'peak_power_w'
        : 'started_at';

    const buildHistoryQ = (columns: string, safeMinimal: boolean) => {
      let q = auth.supabase
        .from('charging_sessions')
        .select(columns, { count: 'exact' })
        .eq('owner_id', auth.userId);

      if (deviceId) q = q.eq('device_id', deviceId);
      if (!safeMinimal && typeof query.targetProfileId === 'string' && query.targetProfileId) {
        q = q.eq('target_profile_id', query.targetProfileId);
      }
      if (!safeMinimal && typeof query.category === 'string' && query.category) {
        q = q.eq('target_category_snapshot', query.category.toLowerCase());
      }
      if (typeof query.from === 'string' && query.from) q = q.gte('started_at', query.from);
      if (typeof query.to === 'string' && query.to) q = q.lte('started_at', query.to);
      if (typeof query.mode === 'string' && query.mode) q = q.eq('trigger_mode', query.mode);
      if (typeof query.status === 'string' && query.status) q = q.eq('session_status', query.status);
      if (typeof query.stopReason === 'string' && query.stopReason) q = q.eq('stop_reason', query.stopReason);

      return q.order(safeMinimal ? 'started_at' : sortColumn, { ascending: sortAsc }).range(from, to);
    };

    let { data, count, error } = await buildHistoryQ('*', false);
    if (error && isSchemaMismatchError(error)) {
      console.warn('[chargingHistoryService.listDeviceSessions] Falling back to base columns:', error.code, error.message);
      const fallback = await buildHistoryQ(BASE_CHARGING_SESSION_COLUMNS, true);
      data = fallback.data;
      count = fallback.count;
      error = fallback.error;
    }

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to retrieve charging sessions.');
    }

    const devMap = new Map<string, { name: string; publicId: string }>();
    try {
      const devsRes = await auth.supabase
        .from('devices')
        .select('id, device_name, device_identifier')
        .eq('owner_id', auth.userId)
        .is('deleted_at', null);
      for (const d of devsRes?.data ?? []) {
        devMap.set(String(d.id), {
          name: String(d.device_name ?? 'SMART SWITCH'),
          publicId: String(d.device_identifier ?? ''),
        });
      }
    } catch {
      // Minimal unit test mocks without devices lookup degrade cleanly
    }

    const rows = (data ?? []) as unknown as Array<Record<string, unknown>>;
    let mapped = rows.map((row) => mapSessionRow(row, devMap));
    if (typeof query.search === 'string' && query.search.trim()) {
      const term = query.search.trim().toLowerCase();
      mapped = mapped.filter(
        (s) =>
          s.id.toLowerCase().includes(term) ||
          s.deviceName.toLowerCase().includes(term) ||
          (s.targetDisplayName ?? '').toLowerCase().includes(term) ||
          (s.targetCategory ?? '').toLowerCase().includes(term) ||
          (s.stopReason ?? '').toLowerCase().includes(term)
      );
    }

    return {
      items: mapped,
      page,
      limit,
      total: count ?? null,
    };
  },

  async getSessionDetail(auth: AuthenticatedUserContext, deviceId: string, sessionId: string) {
    const { data: session, error } = await auth.supabase
      .from('charging_sessions')
      .select('*')
      .eq('id', sessionId)
      .eq('device_id', deviceId)
      .eq('owner_id', auth.userId)
      .maybeSingle();

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to load charging session details.');
    }
    if (!session) {
      throw new ApiError(404, 'SESSION_NOT_FOUND', 'Charging session not found.');
    }

    let faults: Array<Record<string, unknown>> = [];
    try {
      let faultsQuery = auth.supabase
        .from('device_faults')
        .select('*')
        .eq('device_id', deviceId)
        .eq('owner_id', auth.userId)
        .gte('detected_at', session.started_at)
        .order('detected_at', { ascending: true });

      if (session.stopped_at) {
        faultsQuery = faultsQuery.lte('detected_at', session.stopped_at);
      }
      const { data: faultRows } = await faultsQuery;
      faults = (faultRows ?? []) as Array<Record<string, unknown>>;
    } catch {
      // Optional enrichment
    }

    let deviceSummary: {
      id: string;
      name: string;
      publicDeviceId: string;
      relayState: string;
      isOnline: boolean;
      firmwareVersion: string | null;
    } | null = null;
    const devMap = new Map<string, { name: string; publicId: string }>();
    let telemetryRows: Array<Record<string, unknown>> = [];
    let configRow: Record<string, unknown> | null = null;
    let commandRows: Array<Record<string, unknown>> = [];
    let eventRows: Array<Record<string, unknown>> = [];

    try {
      let telQ = auth.supabase
        .from('device_telemetry')
        .select('*')
        .eq('device_id', deviceId)
        .gte('reported_at', session.started_at)
        .order('reported_at', { ascending: true })
        .limit(300);
      if (session.stopped_at) telQ = telQ.lte('reported_at', session.stopped_at);

      const endWindow = session.stopped_at ?? new Date().toISOString();
      const [devRes, telRes, cfgRes, cmdRes, evtRes] = await Promise.all([
        auth.supabase
          .from('devices')
          .select('id, device_name, device_identifier, relay_state, connection_status, firmware_version')
          .eq('id', deviceId)
          .eq('owner_id', auth.userId)
          .maybeSingle(),
        telQ,
        auth.supabase
          .from('charging_configurations')
          .select('start_percentage, stop_percentage, last_winning_rule')
          .eq('device_id', deviceId)
          .eq('enabled', true)
          .maybeSingle(),
        auth.supabase
          .from('device_commands')
          .select('id, command_type, command_status, issued_at, acked_at')
          .eq('device_id', deviceId)
          .gte('issued_at', new Date(new Date(session.started_at).getTime() - 120_000).toISOString())
          .lte('issued_at', new Date(new Date(endWindow).getTime() + 120_000).toISOString())
          .order('issued_at', { ascending: true }),
        auth.supabase
          .from('device_events')
          .select('id, event_type, summary, created_at')
          .eq('device_id', deviceId)
          .gte('created_at', session.started_at)
          .lte('created_at', endWindow)
          .order('created_at', { ascending: true })
          .limit(20),
      ]);

      if (devRes.data) {
        devMap.set(deviceId, {
          name: String(devRes.data.device_name),
          publicId: String(devRes.data.device_identifier),
        });
        deviceSummary = {
          id: String(devRes.data.id),
          name: String(devRes.data.device_name),
          publicDeviceId: String(devRes.data.device_identifier),
          relayState: String(devRes.data.relay_state ?? 'UNKNOWN'),
          isOnline: devRes.data.connection_status === 'online',
          firmwareVersion: (devRes.data.firmware_version as string | null) ?? null,
        };
      }
      telemetryRows = (telRes.data ?? []) as Array<Record<string, unknown>>;
      configRow = (cfgRes.data as Record<string, unknown> | null) ?? null;
      commandRows = (cmdRes.data ?? []) as Array<Record<string, unknown>>;
      eventRows = (evtRes.data ?? []) as Array<Record<string, unknown>>;
    } catch {
      // Optional enrichment degrades cleanly under minimal test mocks
    }

    // Isolate telemetry strictly to matching session/target profile; reject stale samples from other targets
    const sessionTargetId = (session as Record<string, unknown>).target_profile_id as string | null | undefined;
    const hwSamples = telemetryRows.filter((r) => {
      if (r.voltage === null && r.current === null) return false;
      if (r.measurement_valid === false) return false;
      if (r.charging_session_id && String(r.charging_session_id) !== sessionId) return false;
      if (sessionTargetId && r.target_profile_id && String(r.target_profile_id) !== sessionTargetId) {
        return false;
      }
      return true;
    });

    const energy = estimateEnergyFromTelemetry(
      hwSamples.map((r) => ({
        voltageV: r.voltage !== null && r.voltage !== undefined ? Number(r.voltage) : null,
        currentA: r.current !== null && r.current !== undefined ? Number(r.current) : null,
        reportedAt: String(r.reported_at),
      }))
    );

    const avgOf = (vals: number[]) =>
      vals.length > 0 ? Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(3)) : null;

    const voltages = hwSamples
      .map((s) => (s.voltage !== null && s.voltage !== undefined ? Number(s.voltage) : null))
      .filter((v): v is number => v !== null && Number.isFinite(v));
    const currents = hwSamples
      .map((s) => (s.current !== null && s.current !== undefined ? Number(s.current) : null))
      .filter((v): v is number => v !== null && Number.isFinite(v));
    const temps = hwSamples
      .map((s) => (s.temperature !== null && s.temperature !== undefined ? Number(s.temperature) : null))
      .filter((v): v is number => v !== null && Number.isFinite(v));
    const connTemps = hwSamples
      .map((s) =>
        s.connector_temperature_c !== null && s.connector_temperature_c !== undefined
          ? Number(s.connector_temperature_c)
          : null
      )
      .filter((v): v is number => v !== null && Number.isFinite(v));
    const powers = hwSamples
      .map((s) =>
        s.voltage !== null && s.current !== null ? Number((Number(s.voltage) * Number(s.current)).toFixed(3)) : null
      )
      .filter((v): v is number => v !== null && Number.isFinite(v));

    const startCmd = commandRows.find((c) => c.command_type === 'POWER_ON') ?? null;
    const stopCmd = [...commandRows].reverse().find((c) => c.command_type === 'POWER_OFF') ?? null;

    const mappedSession = mapSessionRow(session as Record<string, unknown>, devMap);
    const resolvedEnergyMethod =
      mappedSession.energyMethod === 'hardware_counter' ||
      mappedSession.energyMethod === 'calculated_trapezoidal'
        ? mappedSession.energyMethod
        : mappedSession.measuredEnergyWh !== null || energy.estimatedEnergyWh !== null
        ? 'calculated_trapezoidal'
        : 'unavailable';

    return {
      session: mappedSession,
      device: deviceSummary,
      battery: {
        startPercent: mappedSession.startPercent,
        endPercent: mappedSession.endPercent,
        recordedAt: (session.battery_telemetry_recorded_at as string | null) ?? null,
        source: mappedSession.telemetrySource,
      },
      electrical: {
        avgVoltageV: avgOf(voltages),
        avgCurrentA: avgOf(currents),
        avgPowerW: mappedSession.averagePowerW ?? energy.averagePowerW ?? avgOf(powers),
        peakPowerW: mappedSession.peakPowerW ?? (powers.length > 0 ? Math.max(...powers) : null),
        avgTemperatureC: avgOf(temps),
        avgConnectorTempC: avgOf(connTemps),
        peakTemperatureC:
          mappedSession.peakChargerTempC ?? (temps.length > 0 ? Math.max(...temps) : null),
        peakConnectorTempC:
          mappedSession.peakConnectorTempC ?? (connTemps.length > 0 ? Math.max(...connTemps) : null),
        measuredEnergyWh: mappedSession.measuredEnergyWh ?? energy.estimatedEnergyWh,
        energyMethod: resolvedEnergyMethod,
        isEstimated: resolvedEnergyMethod !== 'hardware_counter',
        incompleteTelemetry:
          mappedSession.incompleteTelemetry ||
          hwSamples.length === 0 ||
          energy.skippedGapCount > 0,
        sampleCount: energy.measuredSamplesCount || hwSamples.length,
        skippedGapCount: energy.skippedGapCount,
        methodologyNote: energy.methodologyNote,
        samples: hwSamples.slice(-60).map((s) => ({
          reportedAt: String(s.reported_at),
          voltageV: s.voltage !== null && s.voltage !== undefined ? Number(s.voltage) : null,
          currentA: s.current !== null && s.current !== undefined ? Number(s.current) : null,
          powerW:
            s.voltage !== null && s.current !== null
              ? Number((Number(s.voltage) * Number(s.current)).toFixed(3))
              : null,
          temperatureC: s.temperature !== null && s.temperature !== undefined ? Number(s.temperature) : null,
          connectorTempC:
            s.connector_temperature_c !== null && s.connector_temperature_c !== undefined
              ? Number(s.connector_temperature_c)
              : null,
        })),
      },
      automation: {
        triggeringRule:
          mappedSession.startReason ?? (configRow?.last_winning_rule as string | null) ?? null,
        startThresholdPercent:
          mappedSession.startThresholdPercent ??
          (typeof configRow?.start_percentage === 'number' ? configRow.start_percentage : null),
        stopThresholdPercent:
          mappedSession.stopThresholdPercent ??
          (typeof configRow?.stop_percentage === 'number' ? configRow.stop_percentage : null),
        startCommand: startCmd
          ? {
              id: String(startCmd.id),
              status: String(startCmd.command_status),
              issuedAt: String(startCmd.issued_at),
              ackedAt: (startCmd.acked_at as string | null) ?? null,
            }
          : null,
        stopCommand: stopCmd
          ? {
              id: String(stopCmd.id),
              status: String(stopCmd.command_status),
              issuedAt: String(stopCmd.issued_at),
              ackedAt: (stopCmd.acked_at as string | null) ?? null,
            }
          : null,
      },
      faults,
      events: eventRows.map((ev) => ({
        id: String(ev.id),
        deviceId,
        eventType: String(ev.event_type ?? 'event'),
        eventSource: 'controller',
        occurredAt: String(ev.created_at ?? new Date().toISOString()),
        summary: String(ev.summary ?? ''),
      })),
    };
  },
};
