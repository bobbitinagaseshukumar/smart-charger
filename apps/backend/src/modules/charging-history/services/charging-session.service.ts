import { createSupabaseAdminClient } from '../../../config/supabase.js';
import { estimateEnergyFromTelemetry } from '../../analytics/services/energy-estimation.service.js';
import { notificationDispatcherService } from '../../notifications/services/notification-dispatcher.service.js';

export interface ConfirmedRelayTransitionInput {
  deviceId: string;
  ownerId: string | null;
  deviceName?: string | null;
  previousState: 'ON' | 'OFF' | 'FAULT' | 'UNKNOWN';
  newState: 'ON' | 'OFF' | 'FAULT';
  triggerMode?: 'automatic' | 'manual' | 'scheduled' | 'duration' | 'target_percentage';
  automationMode?: string;
  triggerLabel?: string;
  stopReason?:
    | 'target_reached'
    | 'user_stopped'
    | 'schedule_ended'
    | 'duration_elapsed'
    | 'safety_cutoff'
    | 'stale_telemetry'
    | 'device_offline'
    | 'power_loss'
    | 'unexpected_off'
    | 'controller_restart';
  batteryPercentage?: number | null;
  telemetrySource?: string | null;
  sourceEventId: string;
  commandId?: string | null;
  requestedPowerW?: number | null;
  startThresholdPercent?: number | null;
  stopThresholdPercent?: number | null;
  occurredAt?: string;
  estimatedEnergyWh?: number | null;
}

/**
 * Manages charging_sessions lifecycle exclusively from confirmed controller state transitions.
 * Captures immutable target-device identity snapshots on ON, aggregates real session electrical stats on OFF,
 * prevents duplicate active sessions, and never fabricates missing SoC percentages.
 */
export const chargingSessionService = {
  async handleConfirmedRelayTransition(input: ConfirmedRelayTransitionInput) {
    const admin = createSupabaseAdminClient();
    const nowIso = input.occurredAt ?? new Date().toISOString();

    if (input.newState === 'ON') {
      if (!input.ownerId) return { action: 'skipped_unowned' as const };

      const { data: existingByEvent } = await admin
        .from('charging_sessions')
        .select('id')
        .eq('device_id', input.deviceId)
        .eq('source_start_event_id', input.sourceEventId)
        .maybeSingle();

      if (existingByEvent) {
        return { action: 'deduplicated' as const, sessionId: existingByEvent.id as string };
      }

      const { data: openSession } = await admin
        .from('charging_sessions')
        .select('id')
        .eq('device_id', input.deviceId)
        .eq('session_status', 'active')
        .maybeSingle();

      if (openSession) {
        return { action: 'already_active' as const, sessionId: openSession.id as string };
      }

      let activeTargetProfileId: string | null = null;
      let targetCategorySnapshot: string | null = null;
      let targetDisplayNameSnapshot: string | null = null;
      let negotiatedProtocol: string | null = null;
      let negotiatedVoltageV: number | null = null;
      let negotiatedCurrentA: number | null = null;
      let negotiatedPowerW: number | null = null;
      let startThresh: number | null = input.startThresholdPercent ?? null;
      let stopThresh: number | null = input.stopThresholdPercent ?? null;

      try {
        const { data: activeProfile } = await admin
          .from('target_device_profiles')
          .select('*')
          .eq('charger_device_id', input.deviceId)
          .eq('is_active', true)
          .limit(1)
          .maybeSingle();
        if (activeProfile) {
          const prof = activeProfile as Record<string, unknown>;
          activeTargetProfileId = (prof.id as string | undefined) ?? null;
          targetCategorySnapshot = (prof.category as string | undefined) ?? null;
          targetDisplayNameSnapshot = (prof.display_name as string | undefined) ?? null;
          negotiatedProtocol = (prof.detected_protocol as string | undefined) ?? null;
          negotiatedVoltageV =
            typeof prof.negotiated_voltage_v === 'number' ? prof.negotiated_voltage_v : null;
          negotiatedCurrentA =
            typeof prof.negotiated_current_a === 'number' ? prof.negotiated_current_a : null;
          negotiatedPowerW =
            typeof prof.negotiated_power_w === 'number' ? prof.negotiated_power_w : null;
          if (startThresh === null && typeof prof.start_percent === 'number') {
            startThresh = prof.start_percent;
          }
          if (stopThresh === null && typeof prof.stop_percent === 'number') {
            stopThresh = prof.stop_percent;
          }
        }
      } catch {
        activeTargetProfileId = null;
      }

      let pdSessionExtras: Record<string, unknown> = {};
      try {
        const [{ data: contractRow }, { data: capRow }, { data: cableRow }] = await Promise.all([
          admin
            .from('usb_pd_negotiated_contracts')
            .select('*')
            .eq('device_id', input.deviceId)
            .eq('is_active', true)
            .limit(1)
            .maybeSingle(),
          admin
            .from('device_power_capabilities')
            .select('source_pdos, sink_pdos, trust_source')
            .eq('device_id', input.deviceId)
            .maybeSingle(),
          admin
            .from('cable_capability_observations')
            .select('*')
            .eq('device_id', input.deviceId)
            .order('observed_at', { ascending: false })
            .limit(1)
            .maybeSingle(),
        ]);

        if (contractRow) {
          negotiatedProtocol = (contractRow.pd_generation as string | null) ?? negotiatedProtocol;
          negotiatedVoltageV = typeof contractRow.voltage_v === 'number' ? contractRow.voltage_v : negotiatedVoltageV;
          negotiatedCurrentA = typeof contractRow.current_a === 'number' ? contractRow.current_a : negotiatedCurrentA;
          negotiatedPowerW = typeof contractRow.power_w === 'number' ? contractRow.power_w : negotiatedPowerW;
          pdSessionExtras = {
            ...(capRow?.source_pdos ? { source_capability_snapshot: { pdos: capRow.source_pdos } } : {}),
            ...(capRow?.sink_pdos ? { sink_capability_snapshot: { pdos: capRow.sink_pdos } } : {}),
            ...(cableRow ? { cable_capability_snapshot: cableRow } : {}),
            negotiated_pdo_snapshot: contractRow.selected_pdo ?? {},
            epr_state_snapshot: contractRow.epr_active ? 'EPR_ACTIVE' : 'INACTIVE',
            pps_state_snapshot: contractRow.pps_active ? 'PPS_ACTIVE' : 'INACTIVE',
            capability_verification_source: (capRow?.trust_source as string | undefined) ?? 'controller_reported',
            power_limit_explanation: (contractRow.limit_explanation as string | undefined) ?? null,
            ...(typeof contractRow.allowed_max_power_w === 'number'
              ? { max_allowed_power_w: contractRow.allowed_max_power_w }
              : {}),
          };
        }
      } catch {
        pdSessionExtras = {};
      }

      const baseInsertRow = {
        device_id: input.deviceId,
        owner_id: input.ownerId,
        started_at: nowIso,
        starting_battery_percentage: input.batteryPercentage ?? null,
        trigger_mode: input.triggerMode ?? 'automatic',
        automation_mode: input.automationMode ?? null,
        start_trigger: input.triggerLabel ?? 'controller_confirmed_on',
        actual_controller_state: 'ON',
        telemetry_source: input.telemetrySource ?? null,
        source_start_event_id: input.sourceEventId,
        ...(activeTargetProfileId ? { target_profile_id: activeTargetProfileId } : {}),
        session_status: 'active',
      };

      const extendedFields: Record<string, unknown> = {
        ...(targetCategorySnapshot ? { target_category_snapshot: targetCategorySnapshot } : {}),
        ...(targetDisplayNameSnapshot
          ? { target_display_name_snapshot: targetDisplayNameSnapshot }
          : {}),
        ...(startThresh !== null ? { start_threshold_percent: startThresh } : {}),
        ...(stopThresh !== null ? { stop_threshold_percent: stopThresh } : {}),
        ...(input.requestedPowerW !== undefined && input.requestedPowerW !== null
          ? { requested_power_w: input.requestedPowerW }
          : {}),
        ...(negotiatedProtocol ? { negotiated_protocol: negotiatedProtocol } : {}),
        ...(negotiatedVoltageV !== null ? { negotiated_voltage_v: negotiatedVoltageV } : {}),
        ...(negotiatedCurrentA !== null ? { negotiated_current_a: negotiatedCurrentA } : {}),
        ...(negotiatedPowerW !== null ? { negotiated_power_w: negotiatedPowerW } : {}),
        ...(input.commandId ? { start_command_id: input.commandId } : {}),
        ...pdSessionExtras,
      };

      let created: { id?: unknown } | null = null;
      if (Object.keys(extendedFields).length > 0) {
        const res = await admin
          .from('charging_sessions')
          .insert({ ...baseInsertRow, ...extendedFields })
          .select('id')
          .single();
        if (!res.error && res.data) {
          created = res.data;
        }
      }

      if (!created) {
        const fallback = await admin
          .from('charging_sessions')
          .insert(baseInsertRow)
          .select('id')
          .single();
        created = fallback.data;
      }

      if (created) {
        const startEventType =
          input.triggerMode === 'manual'
            ? 'manual_charging_started'
            : input.triggerMode === 'scheduled'
            ? 'scheduled_charging_started'
            : input.triggerLabel === 'min_threshold_reached'
            ? 'min_threshold_reached'
            : 'charging_started';

        await notificationDispatcherService.dispatch({
          userId: input.ownerId,
          deviceId: input.deviceId,
          deviceName: input.deviceName,
          eventType: startEventType,
          sourceEventId: `session_start_${input.sourceEventId}`,
          metadata: {
            batteryPercentage: input.batteryPercentage ?? null,
            chargingMode: input.automationMode ?? input.triggerMode ?? 'Automatic',
            reason: input.triggerLabel ?? 'Confirmed by Smart Switch controller',
          },
        });
      }

      return { action: 'started' as const, sessionId: (created?.id as string) ?? null };
    }

    // Confirmed OFF or FAULT closes any active session idempotently
    const { data: activeSession } = await admin
      .from('charging_sessions')
      .select('id, started_at, owner_id, estimated_energy_wh, measured_energy_wh, energy_method, peak_power_w, peak_temperature_c, peak_connector_temperature_c')
      .eq('device_id', input.deviceId)
      .eq('session_status', 'active')
      .order('started_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!activeSession) {
      return { action: 'no_active_session' as const };
    }

    const startMs = new Date(activeSession.started_at as string).getTime();
    const stopMs = new Date(nowIso).getTime();
    const durationSeconds =
      Number.isFinite(startMs) && Number.isFinite(stopMs) && stopMs >= startMs
        ? Math.floor((stopMs - startMs) / 1000)
        : 0;

    const isInterrupted =
      input.newState === 'FAULT' ||
      input.stopReason === 'safety_cutoff' ||
      input.stopReason === 'device_offline' ||
      input.stopReason === 'power_loss' ||
      input.stopReason === 'stale_telemetry' ||
      input.stopReason === 'unexpected_off' ||
      input.stopReason === 'controller_restart';

    const resolvedStatus = isInterrupted ? 'interrupted' : 'completed';
    const resolvedStopReason =
      input.stopReason ?? (input.newState === 'FAULT' ? 'safety_cutoff' : 'user_stopped');

    // Compute final session electrical stats safely from valid associated samples
    let avgPowerW: number | null = null;
    let peakPowerW: number | null =
      typeof activeSession.peak_power_w === 'number' ? activeSession.peak_power_w : null;
    let peakChargerTempC: number | null =
      typeof activeSession.peak_temperature_c === 'number'
        ? activeSession.peak_temperature_c
        : null;
    let peakConnectorTempC: number | null =
      typeof activeSession.peak_connector_temperature_c === 'number'
        ? activeSession.peak_connector_temperature_c
        : null;
    let finalEnergyWh: number | null =
      input.estimatedEnergyWh ??
      (typeof activeSession.measured_energy_wh === 'number'
        ? activeSession.measured_energy_wh
        : typeof activeSession.estimated_energy_wh === 'number'
        ? activeSession.estimated_energy_wh
        : null);
    let telemetrySampleCount = 0;
    let incompleteTelemetry = finalEnergyWh === null;

    try {
      const { data: telRows } = await admin
        .from('device_telemetry')
        .select('voltage, current, calculated_power_w, temperature, connector_temperature_c, reported_at, measurement_valid')
        .eq('device_id', input.deviceId)
        .eq('source', 'hardware_sensor')
        .gte('reported_at', activeSession.started_at as string)
        .lte('reported_at', nowIso)
        .order('reported_at', { ascending: true })
        .limit(500);

      const rows = ((telRows as Array<Record<string, unknown>> | null) ?? []).filter(
        (r) => r.measurement_valid !== false
      );
      telemetrySampleCount = rows.length;
      if (rows.length > 0) {
        const powers = rows
          .map((r) => {
            if (typeof r.calculated_power_w === 'number') return r.calculated_power_w;
            if (r.voltage !== null && r.current !== null) {
              return Number((Number(r.voltage) * Number(r.current)).toFixed(3));
            }
            return null;
          })
          .filter((p): p is number => p !== null && Number.isFinite(p));
        if (powers.length > 0) {
          avgPowerW = Number((powers.reduce((a, b) => a + b, 0) / powers.length).toFixed(3));
          const maxP = Math.max(...powers);
          peakPowerW = peakPowerW !== null ? Math.max(peakPowerW, maxP) : maxP;
        }
        const temps = rows
          .map((r) => (r.temperature !== null && r.temperature !== undefined ? Number(r.temperature) : null))
          .filter((t): t is number => t !== null && Number.isFinite(t));
        if (temps.length > 0) {
          const maxT = Math.max(...temps);
          peakChargerTempC = peakChargerTempC !== null ? Math.max(peakChargerTempC, maxT) : maxT;
        }
        const connTemps = rows
          .map((r) =>
            r.connector_temperature_c !== null && r.connector_temperature_c !== undefined
              ? Number(r.connector_temperature_c)
              : null
          )
          .filter((t): t is number => t !== null && Number.isFinite(t));
        if (connTemps.length > 0) {
          const maxCT = Math.max(...connTemps);
          peakConnectorTempC = peakConnectorTempC !== null ? Math.max(peakConnectorTempC, maxCT) : maxCT;
        }
        if (finalEnergyWh === null) {
          const est = estimateEnergyFromTelemetry(
            rows.map((r) => ({
              voltageV: r.voltage !== null && r.voltage !== undefined ? Number(r.voltage) : null,
              currentA: r.current !== null && r.current !== undefined ? Number(r.current) : null,
              reportedAt: String(r.reported_at),
            }))
          );
          if (est.estimatedEnergyWh !== null) {
            finalEnergyWh = est.estimatedEnergyWh;
          }
          incompleteTelemetry = est.skippedGapCount > 0 || finalEnergyWh === null;
        } else {
          incompleteTelemetry = false;
        }
      }
    } catch {
      // Optional telemetry summary lookup degrades cleanly under minimal unit test mocks
    }

    const baseClosePatch = {
      stopped_at: nowIso,
      ending_battery_percentage: input.batteryPercentage ?? null,
      stop_reason: resolvedStopReason,
      stop_trigger: input.triggerLabel ?? `controller_confirmed_${input.newState.toLowerCase()}`,
      actual_controller_state: input.newState,
      telemetry_source: input.telemetrySource ?? null,
      source_stop_event_id: input.sourceEventId,
      duration_seconds: durationSeconds,
      estimated_energy_wh: finalEnergyWh,
      session_status: resolvedStatus,
    };

    const extendedClosePatch = {
      ...baseClosePatch,
      ...(avgPowerW !== null ? { average_power_w: avgPowerW } : {}),
      ...(peakPowerW !== null ? { peak_power_w: peakPowerW } : {}),
      ...(peakChargerTempC !== null ? { peak_temperature_c: peakChargerTempC } : {}),
      ...(peakConnectorTempC !== null ? { peak_connector_temperature_c: peakConnectorTempC } : {}),
      ...(input.commandId ? { stop_command_id: input.commandId } : {}),
      incomplete_telemetry: incompleteTelemetry,
      telemetry_sample_count: telemetrySampleCount,
    };

    const closeRes = await admin
      .from('charging_sessions')
      .update(extendedClosePatch as typeof baseClosePatch)
      .eq('id', activeSession.id);

    if (closeRes?.error) {
      await admin
        .from('charging_sessions')
        .update(baseClosePatch)
        .eq('id', activeSession.id);
    }

    if (input.ownerId) {
      const eventType =
        resolvedStopReason === 'target_reached'
          ? 'target_reached'
          : resolvedStopReason === 'duration_elapsed'
          ? 'charging_duration_completed'
          : resolvedStopReason === 'schedule_ended'
          ? 'scheduled_charging_completed'
          : isInterrupted
          ? 'charging_interrupted'
          : input.triggerMode === 'manual'
          ? 'manual_charging_stopped'
          : 'charging_stopped';

      const durationMinutes = Math.round(durationSeconds / 60);

      await notificationDispatcherService.dispatch({
        userId: input.ownerId,
        deviceId: input.deviceId,
        deviceName: input.deviceName,
        eventType,
        sourceEventId: `session_stop_${input.sourceEventId}`,
        metadata: {
          batteryPercentage: input.batteryPercentage ?? null,
          durationMinutes,
          estimatedEnergyWh: finalEnergyWh,
          chargingMode: input.automationMode ?? input.triggerMode ?? 'Automatic',
          reason: resolvedStopReason.replace(/_/g, ' '),
        },
      });
    }

    return {
      action: 'closed' as const,
      sessionId: activeSession.id as string,
      status: resolvedStatus,
      durationSeconds,
    };
  },
};
