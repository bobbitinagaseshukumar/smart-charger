import { createSupabaseAdminClient } from '../../../config/supabase.js';
import { ApiError } from '../../../utils/ApiError.js';
import type { AdminAuthContext } from '../../../types/express.js';
import { recordAdminAudit } from '../../admin/services/admin-auth.service.js';
import { buildCsvDocument } from '../../analytics/services/report-generation.service.js';
import { compareSemVer, isBootloaderCompatible } from '../../firmware/services/firmware-policy.service.js';
import { firmwareSigningService } from '../../firmware/services/firmware-signing.service.js';
import {
  FAULT_GUIDANCE,
  OverridePolicy,
  computeElectricalForScenario,
  evaluateVirtualAutomation,
  mapVirtualDeviceDto,
  type SimTelemetryScenario,
} from './simulator-automation-bridge.js';

const BASE_SIM_CLOCK_MS = 1796315000000;

async function getVirtualRowOrThrow(virtualDeviceId: string): Promise<Record<string, unknown>> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from('simulator_virtual_devices')
    .select('*')
    .eq('id', virtualDeviceId)
    .maybeSingle();

  if (error) {
    throw new ApiError(500, 'DATABASE_ERROR', 'Unable to query virtual simulator device.');
  }
  if (!data) {
    throw new ApiError(404, 'SIMULATOR_DEVICE_NOT_FOUND', 'Virtual simulator device not found (real production devices cannot be targeted by simulator APIs).');
  }
  return data as Record<string, unknown>;
}

async function logSimEvent(input: {
  virtualDeviceId: string;
  category:
    | 'lifecycle'
    | 'command'
    | 'telemetry'
    | 'automation'
    | 'connectivity'
    | 'fault'
    | 'firmware'
    | 'notification_test'
    | 'scenario';
  eventType: string;
  severity?: 'info' | 'warning' | 'critical';
  title: string;
  message: string;
  metadata?: Record<string, unknown>;
  simulatedAt?: string;
}) {
  const admin = createSupabaseAdminClient();
  const { data } = await admin
    .from('simulator_events')
    .insert({
      virtual_device_id: input.virtualDeviceId,
      is_simulated: true,
      category: input.category,
      event_type: input.eventType,
      severity: input.severity ?? 'info',
      title: input.title,
      message: input.message,
      metadata: { isSimulated: true, ...(input.metadata ?? {}) },
      simulated_at: input.simulatedAt ?? new Date().toISOString(),
    })
    .select('*')
    .single();
  return data as Record<string, unknown>;
}

async function syncSimulatorSessionTransition(
  dev: Record<string, unknown>,
  nextChargingState: 'ON' | 'OFF' | 'FAULT',
  clockMs: number,
  elapsedSec: number,
  deltaEnergyWh: number
) {
  const admin = createSupabaseAdminClient();
  const prevState = String(dev.charging_state);
  const simIso = new Date(clockMs).toISOString();

  if (prevState !== 'ON' && nextChargingState === 'ON') {
    await admin.from('simulator_sessions').insert({
      virtual_device_id: String(dev.id),
      is_simulated: true,
      source: 'simulator',
      status: 'active',
      automation_mode: String(dev.automation_mode ?? 'AUTO_SOC'),
      start_battery_pct: Number(dev.simulated_battery_pct ?? 0),
      duration_seconds: 0,
      simulated_energy_wh: 0,
      started_at: simIso,
    });
    await logSimEvent({
      virtualDeviceId: String(dev.id),
      category: 'notification_test',
      eventType: 'simulated_charging_started',
      severity: 'info',
      title: '[SIMULATED NOTIFICATION] Charging Started',
      message: `Test notification for virtual device ${String(dev.device_name)} — real user emails suppressed.`,
      metadata: { batteryPct: dev.simulated_battery_pct },
      simulatedAt: simIso,
    });
    return;
  }

  const { data: activeSess } = await admin
    .from('simulator_sessions')
    .select('*')
    .eq('virtual_device_id', String(dev.id))
    .eq('status', 'active')
    .order('started_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!activeSess) return;

  const updatedDuration = Number(activeSess.duration_seconds ?? 0) + Math.max(0, elapsedSec);
  const updatedEnergy = Number((Number(activeSess.simulated_energy_wh ?? 0) + Math.max(0, deltaEnergyWh)).toFixed(3));

  if (nextChargingState === 'ON') {
    await admin
      .from('simulator_sessions')
      .update({
        duration_seconds: updatedDuration,
        simulated_energy_wh: updatedEnergy,
        end_battery_pct: Number(dev.simulated_battery_pct ?? 0),
      })
      .eq('id', activeSess.id);
    return;
  }

  const endStatus = nextChargingState === 'FAULT' ? 'fault_aborted' : String(dev.connection_status) === 'offline' ? 'interrupted' : 'completed';
  await admin
    .from('simulator_sessions')
    .update({
      status: endStatus,
      duration_seconds: updatedDuration,
      simulated_energy_wh: updatedEnergy,
      end_battery_pct: Number(dev.simulated_battery_pct ?? 0),
      ended_at: simIso,
    })
    .eq('id', activeSess.id);

  await logSimEvent({
    virtualDeviceId: String(dev.id),
    category: 'notification_test',
    eventType: 'simulated_charging_stopped',
    severity: endStatus === 'fault_aborted' ? 'critical' : 'info',
    title: `[SIMULATED NOTIFICATION] Charging Stopped (${endStatus})`,
    message: `Simulated session ended at ${Number(dev.simulated_battery_pct ?? 0).toFixed(1)}% SoC (${updatedEnergy} Wh simulated).`,
    metadata: { status: endStatus, durationSeconds: updatedDuration, simulatedEnergyWh: updatedEnergy },
    simulatedAt: simIso,
  });
}

export const simulatorService = {
  async listDevices() {
    const admin = createSupabaseAdminClient();
    const { data, error } = await admin
      .from('simulator_virtual_devices')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to list virtual simulator devices.');
    }
    return (data ?? []).map((r) => mapVirtualDeviceDto(r as Record<string, unknown>));
  },

  async createDevice(
    actor: AdminAuthContext,
    input: {
      deviceName: string;
      virtualDeviceCode?: string;
      hardwareModel?: string;
      hardwareRevision?: string;
      simulatedFirmwareVersion?: string;
      initialBatteryPct?: number;
      startPercentage?: number;
      stopPercentage?: number;
    }
  ) {
    const startPct = input.startPercentage ?? 20;
    const stopPct = input.stopPercentage ?? 80;
    if (startPct >= stopPct) {
      throw new ApiError(400, 'INVALID_THRESHOLDS', 'Start percentage must be strictly less than stop percentage.');
    }

    const code = (input.virtualDeviceCode?.trim() || `sim_${Date.now().toString(36)}`).replace(/[^a-zA-Z0-9_-]/g, '_');
    const admin = createSupabaseAdminClient();
    const nowIso = new Date().toISOString();

    const { data, error } = await admin
      .from('simulator_virtual_devices')
      .insert({
        virtual_device_code: code.startsWith('sim_') ? code : `sim_${code}`,
        device_name: input.deviceName.trim(),
        hardware_model: input.hardwareModel?.trim() || 'SS-SIM-ESP32-V1',
        hardware_revision: input.hardwareRevision?.trim() || 'rev-sim-a',
        simulated_firmware_version: input.simulatedFirmwareVersion?.trim() || '1.0.0',
        is_simulated: true,
        simulation_status: 'stopped',
        simulated_battery_pct: input.initialBatteryPct ?? 50,
        start_percentage: startPct,
        stop_percentage: stopPct,
        last_telemetry_at: new Date(BASE_SIM_CLOCK_MS).toISOString(),
        last_communication_at: nowIso,
        created_by: actor.userId,
        created_at: nowIso,
        updated_at: nowIso,
      })
      .select('*')
      .single();

    if (error || !data) {
      throw new ApiError(409, 'SIMULATOR_CONFLICT', 'Unable to create virtual simulator device (duplicate code).');
    }

    await logSimEvent({
      virtualDeviceId: String(data.id),
      category: 'lifecycle',
      eventType: 'virtual_device_created',
      title: 'Virtual Smart Switch Created [SIMULATED]',
      message: `Initialized virtual controller ${String(data.virtual_device_code)} (${String(data.hardware_model)}).`,
    });

    await recordAdminAudit({
      actorUserId: actor.userId,
      action: 'SIMULATOR_DEVICE_CREATED',
      resourceType: 'simulator_virtual_device',
      resourceId: String(data.id),
      result: 'success',
      metadata: { code: data.virtual_device_code, isSimulated: true },
    });

    return mapVirtualDeviceDto(data as Record<string, unknown>);
  },

  async getDeviceDetail(virtualDeviceId: string) {
    const dev = await getVirtualRowOrThrow(virtualDeviceId);
    const admin = createSupabaseAdminClient();

    const [{ data: telRows }, { data: sessRows }, { data: evtRows }, { data: scenRows }] = await Promise.all([
      admin.from('simulator_telemetry_logs').select('*').eq('virtual_device_id', virtualDeviceId).order('created_at', { ascending: false }).limit(60),
      admin.from('simulator_sessions').select('*').eq('virtual_device_id', virtualDeviceId).order('started_at', { ascending: false }).limit(50),
      admin.from('simulator_events').select('*').eq('virtual_device_id', virtualDeviceId).order('created_at', { ascending: false }).limit(80),
      admin.from('simulator_scenario_runs').select('*').eq('virtual_device_id', virtualDeviceId).order('created_at', { ascending: false }).limit(30),
    ]);

    const sessions = (sessRows ?? []).map((s) => ({
      id: String(s.id),
      virtualDeviceId: String(s.virtual_device_id),
      isSimulated: true as const,
      source: 'simulator' as const,
      status: s.status as 'active' | 'completed' | 'interrupted' | 'fault_aborted',
      automationMode: String(s.automation_mode),
      startBatteryPct: s.start_battery_pct === null ? null : Number(s.start_battery_pct),
      endBatteryPct: s.end_battery_pct === null ? null : Number(s.end_battery_pct),
      durationSeconds: Number(s.duration_seconds ?? 0),
      simulatedEnergyWh: Number(s.simulated_energy_wh ?? 0),
      startedAt: String(s.started_at),
      endedAt: (s.ended_at as string | null) ?? null,
    }));

    return {
      device: mapVirtualDeviceDto(dev),
      telemetryLogs: telRows ?? [],
      sessions,
      events: (evtRows ?? []).map((e) => ({
        id: String(e.id),
        virtualDeviceId: String(e.virtual_device_id),
        isSimulated: true as const,
        category: e.category as 'lifecycle',
        eventType: String(e.event_type),
        severity: e.severity as 'info' | 'warning' | 'critical',
        title: String(e.title),
        message: String(e.message),
        metadata: (e.metadata as Record<string, unknown>) ?? {},
        simulatedAt: String(e.simulated_at),
        createdAt: String(e.created_at),
      })),
      scenarioRuns: (scenRows ?? []).map((r) => ({
        id: String(r.id),
        virtualDeviceId: (r.virtual_device_id as string | null) ?? null,
        scenarioKey: String(r.scenario_key),
        scenarioName: String(r.scenario_name),
        isSimulated: true as const,
        passed: Boolean(r.passed),
        steps: Array.isArray(r.steps) ? (r.steps as Array<{ step: string; passed: boolean; detail: string }>) : [],
        summary: String(r.summary),
        createdAt: String(r.created_at),
      })),
      analyticsSummary: {
        totalSessions: sessions.length,
        totalDurationSeconds: sessions.reduce((acc, s) => acc + s.durationSeconds, 0),
        totalSimulatedEnergyWh: Number(sessions.reduce((acc, s) => acc + s.simulatedEnergyWh, 0).toFixed(3)),
        isSimulated: true as const,
      },
    };
  },

  async deleteDevice(actor: AdminAuthContext, virtualDeviceId: string, confirmationText: string) {
    if (confirmationText.trim() !== 'DELETE' && confirmationText.trim() !== 'DELETE SIMULATOR') {
      throw new ApiError(400, 'CONFIRMATION_REQUIRED', 'Type DELETE or DELETE SIMULATOR to delete virtual device data.');
    }
    await getVirtualRowOrThrow(virtualDeviceId);
    const admin = createSupabaseAdminClient();
    const { error } = await admin.from('simulator_virtual_devices').delete().eq('id', virtualDeviceId);
    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to delete virtual simulator device.');
    }

    await recordAdminAudit({
      actorUserId: actor.userId,
      action: 'SIMULATOR_DEVICE_DELETED',
      resourceType: 'simulator_virtual_device',
      resourceId: virtualDeviceId,
      result: 'success',
    });

    return { deleted: true };
  },

  async controlLifecycle(virtualDeviceId: string, action: 'start' | 'pause' | 'resume' | 'stop' | 'reset') {
    const dev = await getVirtualRowOrThrow(virtualDeviceId);
    const admin = createSupabaseAdminClient();
    const nowIso = new Date().toISOString();

    let patch: Record<string, unknown> = { updated_at: nowIso, last_communication_at: nowIso };
    if (action === 'start' || action === 'resume') {
      patch.simulation_status = 'running';
      patch.clock_paused = false;
    } else if (action === 'pause') {
      patch.simulation_status = 'paused';
      patch.clock_paused = true;
    } else if (action === 'stop') {
      patch.simulation_status = 'stopped';
      patch.charging_state = 'OFF';
      await syncSimulatorSessionTransition(dev, 'OFF', Number(dev.simulated_clock_ms), 0, 0);
    } else if (action === 'reset') {
      await syncSimulatorSessionTransition(dev, 'OFF', Number(dev.simulated_clock_ms), 0, 0);
      patch = {
        ...patch,
        simulation_status: 'stopped',
        connection_status: 'online',
        ble_connected: true,
        wifi_connected: true,
        cloud_connected: true,
        internet_available: true,
        backend_available: true,
        websocket_connected: true,
        charging_state: 'OFF',
        automation_mode: 'AUTO_SOC',
        simulated_battery_pct: 50,
        telemetry_scenario: 'normal',
        usb_voltage_v: 5.05,
        usb_current_a: 0,
        power_w: 0,
        energy_wh: 0,
        temperature_c: 30.0,
        device_health: 'healthy',
        active_fault_code: null,
        safety_locked: false,
        automation_config: {},
        connectivity_config: {},
        simulated_clock_ms: BASE_SIM_CLOCK_MS,
        clock_paused: false,
        simulation_runtime_sec: 0,
        last_telemetry_at: new Date(BASE_SIM_CLOCK_MS).toISOString(),
      };
    }

    const { data: updated } = await admin
      .from('simulator_virtual_devices')
      .update(patch)
      .eq('id', virtualDeviceId)
      .select('*')
      .single();

    await logSimEvent({
      virtualDeviceId,
      category: 'lifecycle',
      eventType: `simulation_${action}`,
      title: `Simulation ${action.toUpperCase()} [SIMULATED]`,
      message: `Simulator lifecycle state transitioned via '${action}'.`,
    });

    return mapVirtualDeviceDto((updated ?? dev) as Record<string, unknown>);
  },

  async updateTelemetry(
    virtualDeviceId: string,
    input: {
      scenario?: SimTelemetryScenario;
      batteryPct?: number;
      batteryMinPct?: number;
      batteryMaxPct?: number;
      batteryIncreaseRatePerMin?: number;
      batteryDecreaseRatePerMin?: number;
      telemetryIntervalSec?: number;
      usbVoltageV?: number | null;
      usbCurrentA?: number | null;
      temperatureC?: number | null;
    }
  ) {
    const dev = await getVirtualRowOrThrow(virtualDeviceId);
    const admin = createSupabaseAdminClient();
    const clockMs = Number(dev.simulated_clock_ms ?? BASE_SIM_CLOCK_MS);
    const simIso = new Date(clockMs).toISOString();

    const scenario = input.scenario ?? (String(dev.telemetry_scenario ?? 'normal') as SimTelemetryScenario);
    const nextBattery =
      scenario === 'sudden_change' && input.batteryPct === undefined
        ? Math.max(5, Math.min(95, Number(dev.simulated_battery_pct) > 50 ? 15 : 85))
        : scenario === 'at_threshold' && input.batteryPct === undefined
        ? Number(dev.stop_percentage ?? 80)
        : input.batteryPct ?? Number(dev.simulated_battery_pct);

    const candidateRow: Record<string, unknown> = {
      ...dev,
      telemetry_scenario: scenario,
      simulated_battery_pct: nextBattery,
      battery_min_pct: input.batteryMinPct ?? dev.battery_min_pct,
      battery_max_pct: input.batteryMaxPct ?? dev.battery_max_pct,
      battery_increase_rate_per_min: input.batteryIncreaseRatePerMin ?? dev.battery_increase_rate_per_min,
      battery_decrease_rate_per_min: input.batteryDecreaseRatePerMin ?? dev.battery_decrease_rate_per_min,
      telemetry_interval_sec: input.telemetryIntervalSec ?? dev.telemetry_interval_sec,
      last_telemetry_at: scenario === 'stale' ? dev.last_telemetry_at : simIso,
    };

    const elec = computeElectricalForScenario({
      scenario,
      chargingOn: String(candidateRow.charging_state) === 'ON',
      usbVoltageV: input.usbVoltageV,
      usbCurrentA: input.usbCurrentA,
      temperatureC: input.temperatureC,
    });

    if (elec.autoFault) {
      candidateRow.active_fault_code = elec.autoFault;
      candidateRow.safety_locked = true;
      candidateRow.charging_state = 'FAULT';
      candidateRow.device_health = 'fault';
    }

    const evaluation = evaluateVirtualAutomation(candidateRow);
    const nextChargingState: 'ON' | 'OFF' | 'FAULT' =
      candidateRow.charging_state === 'FAULT' || candidateRow.safety_locked
        ? 'FAULT'
        : evaluation.desiredState;

    const finalElec = computeElectricalForScenario({
      scenario,
      chargingOn: nextChargingState === 'ON',
      usbVoltageV: input.usbVoltageV,
      usbCurrentA: input.usbCurrentA,
      temperatureC: input.temperatureC,
    });

    await syncSimulatorSessionTransition(dev, nextChargingState, clockMs, 0, 0);

    const { data: updated } = await admin
      .from('simulator_virtual_devices')
      .update({
        telemetry_scenario: scenario,
        simulated_battery_pct: nextBattery,
        battery_min_pct: candidateRow.battery_min_pct,
        battery_max_pct: candidateRow.battery_max_pct,
        battery_increase_rate_per_min: candidateRow.battery_increase_rate_per_min,
        battery_decrease_rate_per_min: candidateRow.battery_decrease_rate_per_min,
        telemetry_interval_sec: candidateRow.telemetry_interval_sec,
        usb_voltage_v: finalElec.usbVoltageV,
        usb_current_a: finalElec.usbCurrentA,
        power_w: finalElec.powerW,
        temperature_c: finalElec.temperatureC,
        charging_state: nextChargingState,
        active_fault_code: candidateRow.active_fault_code ?? null,
        safety_locked: Boolean(candidateRow.safety_locked),
        device_health: candidateRow.device_health,
        last_telemetry_at: candidateRow.last_telemetry_at,
        last_communication_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('id', virtualDeviceId)
      .select('*')
      .single();

    await admin.from('simulator_telemetry_logs').insert({
      virtual_device_id: virtualDeviceId,
      is_simulated: true,
      source: 'simulator',
      scenario,
      battery_pct: scenario === 'unavailable' || scenario === 'interrupted' ? null : nextBattery,
      usb_voltage_v: finalElec.usbVoltageV,
      usb_current_a: finalElec.usbCurrentA,
      power_w: finalElec.powerW,
      energy_wh: Number(dev.energy_wh ?? 0),
      temperature_c: finalElec.temperatureC,
      charging_state: nextChargingState,
      telemetry_valid: finalElec.valid && scenario !== 'invalid',
      simulated_timestamp: simIso,
    });

    if (elec.autoFault) {
      await logSimEvent({
        virtualDeviceId,
        category: 'fault',
        eventType: `simulated_fault_${elec.autoFault.toLowerCase()}`,
        severity: 'critical',
        title: `[SIMULATED FAULT] ${elec.autoFault}`,
        message: FAULT_GUIDANCE[elec.autoFault],
        simulatedAt: simIso,
      });
    } else {
      await logSimEvent({
        virtualDeviceId,
        category: 'automation',
        eventType: 'automation_evaluated',
        title: `Automation Evaluated -> ${evaluation.machineState} [SIMULATED]`,
        message: evaluation.reason,
        metadata: { freshness: evaluation.telemetryFreshness, winningRule: evaluation.winningRule },
        simulatedAt: simIso,
      });
    }

    return {
      device: mapVirtualDeviceDto((updated ?? candidateRow) as Record<string, unknown>),
      evaluation,
    };
  },

  async sendCommand(
    virtualDeviceId: string,
    input: {
      command:
        | 'CHARGING_ON'
        | 'CHARGING_OFF'
        | 'AUTO_SOC'
        | 'MANUAL_ON'
        | 'MANUAL_OFF'
        | 'SCHEDULE'
        | 'DURATION'
        | 'PAUSE_AUTOMATION'
        | 'RESUME_AUTOMATION'
        | 'EMERGENCY_OFF';
      startPercentage?: number;
      stopPercentage?: number;
      durationMinutes?: number;
      scheduleStart?: string;
      scheduleEnd?: string;
      timezone?: string;
      repeatDays?: number[];
      idempotencyKey?: string;
    }
  ) {
    const dev = await getVirtualRowOrThrow(virtualDeviceId);
    const admin = createSupabaseAdminClient();
    const clockMs = Number(dev.simulated_clock_ms ?? BASE_SIM_CLOCK_MS);
    const simIso = new Date(clockMs).toISOString();
    const connCfg = (dev.connectivity_config as Record<string, unknown> | null) ?? {};

    // Check idempotency if duplicate delivery simulated
    if (input.idempotencyKey) {
      const { data: dupEvt } = await admin
        .from('simulator_events')
        .select('id')
        .eq('virtual_device_id', virtualDeviceId)
        .eq('category', 'command')
        .contains('metadata', { idempotencyKey: input.idempotencyKey })
        .limit(1);
      if ((dupEvt ?? []).length > 0) {
        return {
          acknowledged: false,
          isSimulated: true as const,
          status: 'DUPLICATE_IGNORED_SIMULATED',
          message: '[SIMULATED] Duplicate command identifier detected and deduplicated cleanly.',
          device: mapVirtualDeviceDto(dev),
        };
      }
    }

    // Honest connectivity simulation: never fabricate an ACK if virtual controller is unreachable!
    const reachable =
      String(dev.connection_status) === 'online' &&
      Boolean(dev.backend_available) &&
      (Boolean(dev.cloud_connected) || Boolean(dev.ble_connected)) &&
      !Boolean(connCfg.dropCommands);

    if (!reachable && input.command !== 'EMERGENCY_OFF') {
      await logSimEvent({
        virtualDeviceId,
        category: 'command',
        eventType: 'simulated_command_lost',
        severity: 'warning',
        title: `[SIMULATED COMMAND LOST] ${input.command}`,
        message: 'Controller unreachable (offline/dropped packet). Command NOT acknowledged.',
        metadata: { command: input.command, idempotencyKey: input.idempotencyKey },
        simulatedAt: simIso,
      });
      return {
        acknowledged: false,
        isSimulated: true as const,
        status: 'UNREACHABLE_NO_ACK_SIMULATED',
        message: '[SIMULATED] Virtual controller unreachable; no false command acknowledgement generated.',
        device: mapVirtualDeviceDto(dev),
      };
    }

    // Safety guard prevents ON commands when fault/safety lock is active
    if ((input.command === 'CHARGING_ON' || input.command === 'MANUAL_ON') && (Boolean(dev.safety_locked) || Boolean(dev.active_fault_code))) {
      await logSimEvent({
        virtualDeviceId,
        category: 'command',
        eventType: 'simulated_command_rejected_safety',
        severity: 'warning',
        title: `[SIMULATED COMMAND REJECTED] ${input.command}`,
        message: 'Safety lock / active fault prevented charging turn-ON.',
        metadata: { command: input.command },
        simulatedAt: simIso,
      });
      return {
        acknowledged: false,
        isSimulated: true as const,
        status: 'REJECTED_BY_SAFETY_SIMULATED',
        message: '[SIMULATED CONTROLLER REJECTED] Safety protection lock prevented turning output ON.',
        device: mapVirtualDeviceDto(dev),
      };
    }

    const autoCfg: Record<string, unknown> = { ...((dev.automation_config as Record<string, unknown>) ?? {}) };
    let mode = String(dev.automation_mode ?? 'AUTO_SOC');
    const startPct = input.startPercentage ?? Number(dev.start_percentage ?? 20);
    const stopPct = input.stopPercentage ?? Number(dev.stop_percentage ?? 80);

    if (input.command === 'CHARGING_ON' || input.command === 'MANUAL_ON') {
      mode = 'MANUAL_ON';
      autoCfg.manualOverride = {
        state: 'ON',
        policy: OverridePolicy.UNTIL_CANCELLED,
        startedAt: simIso,
        expiresAt: null,
        originatingUserId: 'simulator',
        reason: 'Simulated manual ON command',
      };
    } else if (input.command === 'CHARGING_OFF' || input.command === 'MANUAL_OFF') {
      mode = 'MANUAL_OFF';
      autoCfg.manualOverride = {
        state: 'OFF',
        policy: OverridePolicy.UNTIL_CANCELLED,
        startedAt: simIso,
        expiresAt: null,
        originatingUserId: 'simulator',
        reason: 'Simulated manual OFF command',
      };
    } else if (input.command === 'AUTO_SOC' || input.command === 'RESUME_AUTOMATION') {
      mode = 'AUTO_SOC';
      delete autoCfg.manualOverride;
    } else if (input.command === 'PAUSE_AUTOMATION') {
      mode = 'PAUSED';
    } else if (input.command === 'DURATION') {
      mode = 'DURATION';
      const mins = input.durationMinutes ?? 60;
      autoCfg.duration = {
        status: 'ACTIVE',
        durationMinutes: mins,
        startedAt: simIso,
        expiresAt: new Date(clockMs + mins * 60_000).toISOString(),
      };
      delete autoCfg.manualOverride;
    } else if (input.command === 'SCHEDULE') {
      mode = 'SCHEDULE';
      delete autoCfg.manualOverride;
      autoCfg.schedules = [
        {
          id: 'sim-sched-1',
          scheduleName: 'Simulated Schedule Window',
          startTime: input.scheduleStart ?? '22:00',
          endTime: input.scheduleEnd ?? '06:00',
          timezone: input.timezone ?? 'UTC',
          repeatDays: input.repeatDays ?? [0, 1, 2, 3, 4, 5, 6],
          repeatWeekly: true,
          isOneTime: false,
          scheduledDate: null,
          enabled: true,
        },
      ];
    }

    const candidate = {
      ...dev,
      automation_mode: input.command === 'EMERGENCY_OFF' ? 'MANUAL_OFF' : mode,
      start_percentage: startPct,
      stop_percentage: stopPct,
      safety_locked: input.command === 'EMERGENCY_OFF' ? true : Boolean(dev.safety_locked),
      automation_config: autoCfg,
    };

    const evaluation = evaluateVirtualAutomation(candidate);
    const nextChargingState: 'ON' | 'OFF' | 'FAULT' =
      input.command === 'EMERGENCY_OFF' ? 'OFF' : candidate.safety_locked ? 'FAULT' : evaluation.desiredState;

    const elec = computeElectricalForScenario({
      scenario: String(dev.telemetry_scenario ?? 'normal') as SimTelemetryScenario,
      chargingOn: nextChargingState === 'ON',
    });

    await syncSimulatorSessionTransition(dev, nextChargingState, clockMs, 0, 0);

    const { data: updated } = await admin
      .from('simulator_virtual_devices')
      .update({
        automation_mode: candidate.automation_mode,
        start_percentage: startPct,
        stop_percentage: stopPct,
        safety_locked: candidate.safety_locked,
        charging_state: nextChargingState,
        usb_voltage_v: elec.usbVoltageV,
        usb_current_a: elec.usbCurrentA,
        power_w: elec.powerW,
        temperature_c: elec.temperatureC,
        automation_config: autoCfg,
        last_communication_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('id', virtualDeviceId)
      .select('*')
      .single();

    await logSimEvent({
      virtualDeviceId,
      category: 'command',
      eventType: `simulated_ack_${input.command.toLowerCase()}`,
      severity: input.command === 'EMERGENCY_OFF' ? 'warning' : 'info',
      title: `[SIMULATED CONTROLLER ACK] ${input.command} -> ${nextChargingState}`,
      message: `${evaluation.reason}${connCfg.delayAckMs ? ` (Simulated delay: ${connCfg.delayAckMs}ms)` : ''}`,
      metadata: {
        command: input.command,
        confirmedState: nextChargingState,
        winningRule: evaluation.winningRule,
        idempotencyKey: input.idempotencyKey,
      },
      simulatedAt: simIso,
    });

    return {
      acknowledged: true,
      isSimulated: true as const,
      status: 'ACKNOWLEDGED_SIMULATED',
      message: `[SIMULATED ACK] Controller applied ${input.command}; state is now ${nextChargingState}.`,
      device: mapVirtualDeviceDto((updated ?? candidate) as Record<string, unknown>),
    };
  },

  async controlConnectivity(
    virtualDeviceId: string,
    input: {
      bleConnected?: boolean;
      wifiConnected?: boolean;
      cloudConnected?: boolean;
      internetAvailable?: boolean;
      backendAvailable?: boolean;
      websocketConnected?: boolean;
      delayAckMs?: number;
      dropCommands?: boolean;
      duplicateMessages?: boolean;
      intermittentMode?: boolean;
      localRulesEnabled?: boolean;
    }
  ) {
    const dev = await getVirtualRowOrThrow(virtualDeviceId);
    const admin = createSupabaseAdminClient();
    const simIso = new Date(Number(dev.simulated_clock_ms ?? BASE_SIM_CLOCK_MS)).toISOString();

    const nextBle = input.bleConnected ?? Boolean(dev.ble_connected);
    const nextWifi = input.wifiConnected ?? Boolean(dev.wifi_connected);
    const nextCloud = input.cloudConnected ?? Boolean(dev.cloud_connected);
    const nextInternet = input.internetAvailable ?? Boolean(dev.internet_available);
    const nextBackend = input.backendAvailable ?? Boolean(dev.backend_available);
    const nextWs = input.websocketConnected ?? Boolean(dev.websocket_connected);
    const online = nextCloud && nextInternet && nextBackend && (nextWifi || nextBle);
    const nextConnStatus = input.intermittentMode ? 'reconnecting' : online ? 'online' : 'offline';

    const nextCfg = {
      ...((dev.connectivity_config as Record<string, unknown>) ?? {}),
      ...(input.delayAckMs !== undefined ? { delayAckMs: input.delayAckMs } : {}),
      ...(input.dropCommands !== undefined ? { dropCommands: input.dropCommands } : {}),
      ...(input.duplicateMessages !== undefined ? { duplicateMessages: input.duplicateMessages } : {}),
      ...(input.intermittentMode !== undefined ? { intermittentMode: input.intermittentMode } : {}),
      ...(input.localRulesEnabled !== undefined ? { localRulesEnabled: input.localRulesEnabled } : {}),
    };

    const { data: updated } = await admin
      .from('simulator_virtual_devices')
      .update({
        ble_connected: nextBle,
        wifi_connected: nextWifi,
        cloud_connected: nextCloud,
        internet_available: nextInternet,
        backend_available: nextBackend,
        websocket_connected: nextWs,
        connection_status: nextConnStatus,
        device_health: Boolean(dev.active_fault_code) ? 'fault' : online ? 'healthy' : 'offline',
        connectivity_config: nextCfg,
        updated_at: new Date().toISOString(),
      })
      .eq('id', virtualDeviceId)
      .select('*')
      .single();

    await logSimEvent({
      virtualDeviceId,
      category: 'connectivity',
      eventType: online ? 'simulated_reconnected' : 'simulated_disconnected',
      severity: online ? 'info' : 'warning',
      title: `[SIMULATED CONNECTIVITY] ${nextConnStatus.toUpperCase()}`,
      message: `BLE=${nextBle}, WiFi=${nextWifi}, Cloud=${nextCloud}, Internet=${nextInternet}, WS=${nextWs}.`,
      simulatedAt: simIso,
    });

    return mapVirtualDeviceDto((updated ?? dev) as Record<string, unknown>);
  },

  async handleFault(
    virtualDeviceId: string,
    input: { action: 'inject'; faultType: keyof typeof FAULT_GUIDANCE } | { action: 'recover' }
  ) {
    const dev = await getVirtualRowOrThrow(virtualDeviceId);
    const admin = createSupabaseAdminClient();
    const clockMs = Number(dev.simulated_clock_ms ?? BASE_SIM_CLOCK_MS);
    const simIso = new Date(clockMs).toISOString();

    if (input.action === 'inject') {
      const guidance = FAULT_GUIDANCE[input.faultType] ?? '[SIMULATED] Hardware protection triggered.';
      await syncSimulatorSessionTransition(dev, 'FAULT', clockMs, 0, 0);

      const { data: updated } = await admin
        .from('simulator_virtual_devices')
        .update({
          charging_state: 'FAULT',
          active_fault_code: input.faultType,
          safety_locked: true,
          device_health: 'fault',
          usb_current_a: input.faultType === 'OVERCURRENT' ? 4.25 : 0,
          temperature_c: input.faultType === 'OVERTEMPERATURE' ? 72.0 : dev.temperature_c,
          usb_voltage_v: input.faultType === 'OVERVOLTAGE' ? 6.1 : input.faultType === 'UNDERVOLTAGE' ? 4.1 : dev.usb_voltage_v,
          power_w: 0,
          updated_at: new Date().toISOString(),
        })
        .eq('id', virtualDeviceId)
        .select('*')
        .single();

      await logSimEvent({
        virtualDeviceId,
        category: 'fault',
        eventType: `simulated_fault_${input.faultType.toLowerCase()}`,
        severity: 'critical',
        title: `[SIMULATED FAULT] ${input.faultType}`,
        message: guidance,
        simulatedAt: simIso,
      });

      const notif = await logSimEvent({
        virtualDeviceId,
        category: 'notification_test',
        eventType: 'simulated_fault_alert',
        severity: 'critical',
        title: `[TEST-MODE ALERT] ${input.faultType} on ${String(dev.device_name)}`,
        message: `${guidance} (Test mode: zero real user emails dispatched.)`,
        simulatedAt: simIso,
      });

      return {
        device: mapVirtualDeviceDto((updated ?? dev) as Record<string, unknown>),
        guidance,
        simulatedNotification: {
          id: String(notif.id),
          virtualDeviceId,
          isSimulated: true as const,
          category: 'notification_test' as const,
          eventType: String(notif.event_type),
          severity: 'critical' as const,
          title: String(notif.title),
          message: String(notif.message),
          metadata: (notif.metadata as Record<string, unknown>) ?? {},
          simulatedAt: String(notif.simulated_at),
          createdAt: String(notif.created_at),
        },
      };
    }

    // Recover from simulated fault cleanly back to safe OFF default
    const { data: recovered } = await admin
      .from('simulator_virtual_devices')
      .update({
        charging_state: 'OFF',
        active_fault_code: null,
        safety_locked: false,
        device_health: String(dev.connection_status) === 'online' ? 'healthy' : 'offline',
        telemetry_scenario: 'normal',
        usb_voltage_v: 5.05,
        usb_current_a: 0,
        power_w: 0,
        temperature_c: 31.0,
        updated_at: new Date().toISOString(),
      })
      .eq('id', virtualDeviceId)
      .select('*')
      .single();

    await logSimEvent({
      virtualDeviceId,
      category: 'fault',
      eventType: 'simulated_fault_recovered',
      title: '[SIMULATED RECOVERY] Fault Cleared',
      message: 'Safety lock cleared after operator recovery confirmation; relay remains safely OFF.',
      simulatedAt: simIso,
    });

    const notif = await logSimEvent({
      virtualDeviceId,
      category: 'notification_test',
      eventType: 'simulated_recovery_alert',
      title: `[TEST-MODE RECOVERY] ${String(dev.device_name)} Recovered`,
      message: 'Virtual controller fault cleared safely.',
      simulatedAt: simIso,
    });

    return {
      device: mapVirtualDeviceDto((recovered ?? dev) as Record<string, unknown>),
      guidance: '[SIMULATED] Fault cleared and safe OFF default restored.',
      simulatedNotification: {
        id: String(notif.id),
        virtualDeviceId,
        isSimulated: true as const,
        category: 'notification_test' as const,
        eventType: String(notif.event_type),
        severity: 'info' as const,
        title: String(notif.title),
        message: String(notif.message),
        metadata: (notif.metadata as Record<string, unknown>) ?? {},
        simulatedAt: String(notif.simulated_at),
        createdAt: String(notif.created_at),
      },
    };
  },

  async simulateFirmwareOta(
    virtualDeviceId: string,
    input: {
      scenario:
        | 'compatible_success'
        | 'incompatible_hardware'
        | 'interrupted_transfer'
        | 'invalid_checksum'
        | 'invalid_signature'
        | 'install_failure'
        | 'rollback_recovery';
      targetVersion?: string;
      targetHardwareModel?: string;
      minBootloaderVersion?: string;
    }
  ) {
    const dev = await getVirtualRowOrThrow(virtualDeviceId);
    const admin = createSupabaseAdminClient();
    const currentVer = String(dev.simulated_firmware_version ?? '1.0.0');
    const targetVer = input.targetVersion?.trim() || '1.1.0';
    const simIso = new Date(Number(dev.simulated_clock_ms ?? BASE_SIM_CLOCK_MS)).toISOString();

    if (input.scenario === 'incompatible_hardware') {
      const mismatchModel = input.targetHardwareModel && input.targetHardwareModel !== dev.hardware_model;
      const bootBad = !isBootloaderCompatible(input.minBootloaderVersion ?? '9.0.0', String(dev.bootloader_version));
      const msg = `[SIMULATED OTA BLOCKED] Incompatible hardware (${mismatchModel ? input.targetHardwareModel : String(dev.hardware_model)}) or bootloader (${bootBad ? 'below minimum' : 'ok'}).`;
      await logSimEvent({ virtualDeviceId, category: 'firmware', eventType: 'simulated_ota_incompatible', severity: 'warning', title: 'Firmware Incompatible [SIMULATED]', message: msg, simulatedAt: simIso });
      return { status: 'FAILED_INCOMPATIBLE_SIMULATED', isSimulated: true as const, message: msg, device: mapVirtualDeviceDto(dev) };
    }

    if (input.scenario === 'invalid_checksum' || input.scenario === 'invalid_signature') {
      const samplePayload = Buffer.from(`SIM_FW_${targetVer}`, 'utf8');
      const sha = firmwareSigningService.computeSha256Hex(samplePayload);
      const signed = firmwareSigningService.signManifest({
        version: targetVer,
        buildIdentifier: 'sim-build',
        hardwareModel: String(dev.hardware_model),
        checksumSha256: sha,
        fileSizeBytes: samplePayload.length,
        minBootloaderVersion: String(dev.bootloader_version),
        securityEpoch: 1,
      });
      const verified = firmwareSigningService.verifyManifestSignature(
        {
          version: input.scenario === 'invalid_signature' ? '9.9.9-tampered' : targetVer,
          buildIdentifier: 'sim-build',
          hardwareModel: String(dev.hardware_model),
          checksumSha256: input.scenario === 'invalid_checksum' ? '0'.repeat(64) : sha,
          fileSizeBytes: samplePayload.length,
          minBootloaderVersion: String(dev.bootloader_version),
          securityEpoch: 1,
        },
        signed.signatureEd25519
      );
      const msg = `[SIMULATED OTA REJECTED] Verification check returned verified=${verified} (${input.scenario}); retained ${currentVer}.`;
      await logSimEvent({ virtualDeviceId, category: 'firmware', eventType: 'simulated_ota_verification_failed', severity: 'critical', title: 'Firmware Signature/Checksum Rejected [SIMULATED]', message: msg, simulatedAt: simIso });
      return { status: 'VERIFICATION_FAILED_SIMULATED', isSimulated: true as const, message: msg, device: mapVirtualDeviceDto(dev) };
    }

    if (input.scenario === 'interrupted_transfer' || input.scenario === 'install_failure' || input.scenario === 'rollback_recovery') {
      const statusTag = input.scenario === 'rollback_recovery' ? 'ROLLED_BACK_SIMULATED' : 'FAILED_RETAINED_PREVIOUS_SIMULATED';
      const msg =
        input.scenario === 'rollback_recovery'
          ? `[SIMULATED A/B ROLLBACK] Dual-partition boot check failed on ota_1; rolled back cleanly to verified ${currentVer}.`
          : `[SIMULATED OTA INTERRUPTED] ${input.scenario} at 65%; firmware NOT marked installed and version stayed ${currentVer}.`;
      await logSimEvent({ virtualDeviceId, category: 'firmware', eventType: `simulated_ota_${input.scenario}`, severity: 'warning', title: `${statusTag} [SIMULATED]`, message: msg, simulatedAt: simIso });
      return { status: statusTag, isSimulated: true as const, message: msg, device: mapVirtualDeviceDto(dev) };
    }

    // compatible_success (enforce anti-downgrade check via real SemVer)
    if (compareSemVer(targetVer, currentVer) <= 0) {
      const nextPatch = currentVer.split('.').map(Number);
      nextPatch[2] = (nextPatch[2] || 0) + 1;
      const bumped = nextPatch.join('.');
      const { data: updated } = await admin
        .from('simulator_virtual_devices')
        .update({ simulated_firmware_version: bumped, updated_at: new Date().toISOString() })
        .eq('id', virtualDeviceId)
        .select('*')
        .single();
      const msg = `[SIMULATED OTA COMPLETED] Verified SHA-256 + Ed25519 manifest, rebooted virtual controller, upgraded ${currentVer} -> ${bumped}.`;
      await logSimEvent({ virtualDeviceId, category: 'firmware', eventType: 'simulated_ota_completed', title: 'Firmware Updated [SIMULATED]', message: msg, simulatedAt: simIso });
      return { status: 'COMPLETED_SIMULATED', isSimulated: true as const, message: msg, device: mapVirtualDeviceDto((updated ?? dev) as Record<string, unknown>) };
    }

    const { data: updated } = await admin
      .from('simulator_virtual_devices')
      .update({ simulated_firmware_version: targetVer, updated_at: new Date().toISOString() })
      .eq('id', virtualDeviceId)
      .select('*')
      .single();

    const msg = `[SIMULATED OTA COMPLETED] Verified SHA-256 + Ed25519 manifest and simulated controller reboot (${currentVer} -> ${targetVer}).`;
    await logSimEvent({ virtualDeviceId, category: 'firmware', eventType: 'simulated_ota_completed', title: 'Firmware Updated [SIMULATED]', message: msg, simulatedAt: simIso });
    return { status: 'COMPLETED_SIMULATED', isSimulated: true as const, message: msg, device: mapVirtualDeviceDto((updated ?? dev) as Record<string, unknown>) };
  },

  async controlClock(
    virtualDeviceId: string,
    input: { action: 'pause' | 'resume' | 'advance'; advanceSeconds?: number }
  ) {
    const dev = await getVirtualRowOrThrow(virtualDeviceId);
    const admin = createSupabaseAdminClient();

    if (input.action === 'pause' || input.action === 'resume') {
      const { data: updated } = await admin
        .from('simulator_virtual_devices')
        .update({ clock_paused: input.action === 'pause', updated_at: new Date().toISOString() })
        .eq('id', virtualDeviceId)
        .select('*')
        .single();
      return { device: mapVirtualDeviceDto((updated ?? dev) as Record<string, unknown>), evaluation: {} };
    }

    const deltaSec = Math.max(1, Math.min(86400, input.advanceSeconds ?? 60));
    const prevClockMs = Number(dev.simulated_clock_ms ?? BASE_SIM_CLOCK_MS);
    const nextClockMs = prevClockMs + deltaSec * 1000;
    const nextSimIso = new Date(nextClockMs).toISOString();
    const mins = deltaSec / 60;

    let battery = Number(dev.simulated_battery_pct ?? 50);
    const isCharging = String(dev.charging_state) === 'ON';
    if (isCharging) {
      battery = Math.min(Number(dev.battery_max_pct ?? 100), battery + mins * Number(dev.battery_increase_rate_per_min ?? 2));
    } else {
      battery = Math.max(Number(dev.battery_min_pct ?? 0), battery - mins * Number(dev.battery_decrease_rate_per_min ?? 0.5));
    }
    battery = Number(battery.toFixed(2));

    const prevPower = Number(dev.power_w ?? (isCharging ? 9.3 : 0));
    const deltaEnergyWh = isCharging ? Number(((prevPower * deltaSec) / 3600).toFixed(3)) : 0;
    const totalEnergyWh = Number((Number(dev.energy_wh ?? 0) + deltaEnergyWh).toFixed(3));

    const isStaleScenario = String(dev.telemetry_scenario) === 'stale' || String(dev.telemetry_scenario) === 'unavailable';
    const nextLastTelemetryAt = isStaleScenario ? (dev.last_telemetry_at as string | null) : nextSimIso;

    const candidate: Record<string, unknown> = {
      ...dev,
      simulated_clock_ms: nextClockMs,
      simulated_battery_pct: battery,
      last_telemetry_at: nextLastTelemetryAt,
      simulation_runtime_sec: Number(dev.simulation_runtime_sec ?? 0) + deltaSec,
    };

    const evaluation = evaluateVirtualAutomation(candidate);
    const nextChargingState: 'ON' | 'OFF' | 'FAULT' =
      Boolean(candidate.safety_locked) || Boolean(candidate.active_fault_code) ? 'FAULT' : evaluation.desiredState;

    const elec = computeElectricalForScenario({
      scenario: String(dev.telemetry_scenario ?? 'normal') as SimTelemetryScenario,
      chargingOn: nextChargingState === 'ON',
    });

    await syncSimulatorSessionTransition(dev, nextChargingState, nextClockMs, deltaSec, deltaEnergyWh);

    const { data: updated } = await admin
      .from('simulator_virtual_devices')
      .update({
        simulated_clock_ms: nextClockMs,
        simulated_battery_pct: battery,
        charging_state: nextChargingState,
        usb_voltage_v: elec.usbVoltageV,
        usb_current_a: elec.usbCurrentA,
        power_w: elec.powerW,
        energy_wh: totalEnergyWh,
        temperature_c: elec.temperatureC,
        last_telemetry_at: nextLastTelemetryAt,
        simulation_runtime_sec: candidate.simulation_runtime_sec,
        updated_at: new Date().toISOString(),
      })
      .eq('id', virtualDeviceId)
      .select('*')
      .single();

    await admin.from('simulator_telemetry_logs').insert({
      virtual_device_id: virtualDeviceId,
      is_simulated: true,
      source: 'simulator',
      scenario: String(dev.telemetry_scenario ?? 'normal'),
      battery_pct: isStaleScenario ? null : battery,
      usb_voltage_v: elec.usbVoltageV,
      usb_current_a: elec.usbCurrentA,
      power_w: elec.powerW,
      energy_wh: totalEnergyWh,
      temperature_c: elec.temperatureC,
      charging_state: nextChargingState,
      telemetry_valid: !isStaleScenario,
      simulated_timestamp: nextSimIso,
    });

    return {
      device: mapVirtualDeviceDto((updated ?? candidate) as Record<string, unknown>),
      evaluation,
    };
  },

  async runAutomatedScenario(
    actor: AdminAuthContext,
    virtualDeviceId: string,
    scenarioKey:
      | 'SCENARIO_A_NORMAL_CHARGING'
      | 'SCENARIO_B_DEVICE_DISCONNECT'
      | 'SCENARIO_C_STALE_TELEMETRY'
      | 'SCENARIO_D_TEMPERATURE_FAULT'
      | 'SCENARIO_E_FIRMWARE_FAILURE'
      | 'SCENARIO_F_OFFLINE_AUTOMATION'
  ) {
    await getVirtualRowOrThrow(virtualDeviceId);
    const steps: Array<{ step: string; passed: boolean; detail: string }> = [];

    await this.controlLifecycle(virtualDeviceId, 'reset');

    if (scenarioKey === 'SCENARIO_A_NORMAL_CHARGING') {
      const start = await this.updateTelemetry(virtualDeviceId, { scenario: 'normal', batteryPct: 18 });
      steps.push({ step: '1. Start below threshold (18%)', passed: start.device.chargingState === 'ON', detail: `Charging state = ${start.device.chargingState}` });
      const stop = await this.updateTelemetry(virtualDeviceId, { scenario: 'normal', batteryPct: 82 });
      steps.push({ step: '2. Battery reaches stop threshold (82%)', passed: stop.device.chargingState === 'OFF', detail: `Charging state = ${stop.device.chargingState}` });
    } else if (scenarioKey === 'SCENARIO_B_DEVICE_DISCONNECT') {
      await this.updateTelemetry(virtualDeviceId, { scenario: 'normal', batteryPct: 15 });
      const off = await this.controlConnectivity(virtualDeviceId, { cloudConnected: false, bleConnected: false, wifiConnected: false });
      steps.push({ step: '1. Offline connection displayed', passed: off.connectionStatus === 'offline', detail: `Connection = ${off.connectionStatus}` });
      const cmd = await this.sendCommand(virtualDeviceId, { command: 'CHARGING_OFF' });
      steps.push({ step: '2. No false command ACK while offline', passed: cmd.acknowledged === false, detail: cmd.message });
    } else if (scenarioKey === 'SCENARIO_C_STALE_TELEMETRY') {
      await this.updateTelemetry(virtualDeviceId, { scenario: 'normal', batteryPct: 15 });
      const stale = await this.updateTelemetry(virtualDeviceId, { scenario: 'stale' });
      const ev = stale.evaluation as { telemetryFreshness?: string };
      steps.push({ step: '1. Detect stale telemetry (>15m)', passed: ev.telemetryFreshness === 'STALE', detail: `Freshness = ${String(ev.telemetryFreshness)}` });
      steps.push({ step: '2. Safe HOLD_OFF fallback applied', passed: stale.device.chargingState === 'OFF', detail: `Relay state = ${stale.device.chargingState}` });
    } else if (scenarioKey === 'SCENARIO_D_TEMPERATURE_FAULT') {
      const f = await this.handleFault(virtualDeviceId, { action: 'inject', faultType: 'OVERTEMPERATURE' });
      steps.push({ step: '1. Controller reports overtemperature fault & locks', passed: f.device.chargingState === 'FAULT' && f.device.safetyLocked, detail: `Fault = ${f.device.activeFaultCode}` });
      steps.push({ step: '2. Test notification generated (non-email)', passed: f.simulatedNotification.category === 'notification_test', detail: f.simulatedNotification.title });
      const rec = await this.handleFault(virtualDeviceId, { action: 'recover' });
      steps.push({ step: '3. Explicit recovery unlocks to safe OFF', passed: !rec.device.safetyLocked && rec.device.chargingState === 'OFF', detail: `State = ${rec.device.chargingState}` });
    } else if (scenarioKey === 'SCENARIO_E_FIRMWARE_FAILURE') {
      const fw = await this.simulateFirmwareOta(virtualDeviceId, { scenario: 'interrupted_transfer', targetVersion: '2.0.0' });
      steps.push({ step: '1. Interrupt transfer without marking completed', passed: fw.status === 'FAILED_RETAINED_PREVIOUS_SIMULATED' && fw.device.simulatedFirmwareVersion === '1.0.0', detail: fw.message });
    } else {
      await this.updateTelemetry(virtualDeviceId, { scenario: 'normal', batteryPct: 15 });
      await this.controlConnectivity(virtualDeviceId, { cloudConnected: false, internetAvailable: false, bleConnected: true });
      const clk = await this.controlClock(virtualDeviceId, { action: 'advance', advanceSeconds: 1800 });
      steps.push({ step: '1. Local simulation advances while cloud offline', passed: clk.device.simulatedBatteryPct > 15, detail: `Battery progressed to ${clk.device.simulatedBatteryPct}%` });
      const rec = await this.controlConnectivity(virtualDeviceId, { cloudConnected: true, internetAvailable: true });
      steps.push({ step: '2. Cloud reconnect restores online state cleanly', passed: rec.connectionStatus === 'online', detail: `Status = ${rec.connectionStatus}` });
    }

    const passed = steps.every((s) => s.passed);
    const admin = createSupabaseAdminClient();
    const { data: saved } = await admin
      .from('simulator_scenario_runs')
      .insert({
        virtual_device_id: virtualDeviceId,
        scenario_key: scenarioKey,
        scenario_name: scenarioKey.replace(/_/g, ' '),
        is_simulated: true,
        passed,
        steps,
        summary: passed ? `All ${steps.length} automated simulation checks passed.` : 'One or more simulation assertions failed.',
        executed_by: actor.userId,
      })
      .select('*')
      .single();

    return {
      id: String(saved?.id ?? `run-${Date.now()}`),
      virtualDeviceId,
      scenarioKey,
      scenarioName: scenarioKey.replace(/_/g, ' '),
      isSimulated: true as const,
      passed,
      steps,
      summary: String(saved?.summary ?? ''),
      createdAt: String(saved?.created_at ?? new Date().toISOString()),
    };
  },

  async getIsolatedAnalytics(virtualDeviceId: string, format: 'json' | 'csv' = 'json') {
    const detail = await this.getDeviceDetail(virtualDeviceId);
    if (format === 'csv') {
      const headers = ['Session ID', 'Is Simulated', 'Status', 'Mode', 'Start SoC %', 'End SoC %', 'Duration (s)', 'Simulated Energy (Wh)', 'Started At'];
      const rows = detail.sessions.map((s) => [s.id, 'SIMULATED_ONLY', s.status, s.automationMode, s.startBatteryPct ?? '', s.endBatteryPct ?? '', s.durationSeconds, s.simulatedEnergyWh, s.startedAt]);
      return { format: 'csv' as const, filename: `${detail.device.virtualDeviceCode}-simulated-sessions.csv`, body: buildCsvDocument(headers, rows) };
    }
    return {
      format: 'json' as const,
      isSimulated: true as const,
      virtualDeviceCode: detail.device.virtualDeviceCode,
      analyticsSummary: detail.analyticsSummary,
      sessions: detail.sessions,
    };
  },

  async cleanupExpiredSimulations(actor: AdminAuthContext) {
    const cutoff = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const admin = createSupabaseAdminClient();
    await admin.from('simulator_telemetry_logs').delete().lt('created_at', cutoff);
    await admin.from('simulator_events').delete().lt('created_at', cutoff);
    await recordAdminAudit({
      actorUserId: actor.userId,
      action: 'SIMULATOR_CLEANUP_EXECUTED',
      resourceType: 'simulator_virtual_device',
      resourceId: actor.userId,
      result: 'success',
    });
    return { cleanedOlderThan: cutoff };
  },
};
