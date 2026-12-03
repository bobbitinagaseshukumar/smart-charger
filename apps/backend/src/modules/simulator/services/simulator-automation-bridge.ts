import { AutomationMode, DurationStatus, OverridePolicy, SyncStatus } from '../../automation/domain/automation.enums.js';
import type { DeviceAutomationContext, ManualOverrideState, ScheduleDefinition } from '../../automation/domain/automation.types.js';
import { evaluateDeviceAutomation } from '../../automation/engine/automation.engine.js';

export type SimTelemetryScenario =
  | 'normal'
  | 'increasing'
  | 'decreasing'
  | 'at_threshold'
  | 'unavailable'
  | 'stale'
  | 'sudden_change'
  | 'invalid'
  | 'interrupted'
  | 'spike'
  | 'high_temp'
  | 'overcurrent'
  | 'missing_electrical';

export const FAULT_GUIDANCE: Record<string, string> = {
  OVERCURRENT:
    '[SIMULATED] Controller detected excessive current (>3.5 A). Unplug defective load and inspect cable before clearing fault lock.',
  OVERTEMPERATURE:
    '[SIMULATED] Enclosure/USB temperature exceeded safety threshold (>65 °C). Allow controller thermal dissipation before resetting lock.',
  OVERVOLTAGE:
    '[SIMULATED] Input voltage exceeded safe operating band (>5.75 V). Verify power adapter regulation.',
  UNDERVOLTAGE:
    '[SIMULATED] Input supply sagged below safe threshold (<4.4 V). Replace underpowered adapter or cable.',
  SENSOR_FAILURE:
    '[SIMULATED] INA219/ADC electrical telemetry bus timed out. Relay forced OFF cleanly as safe fallback.',
  RELAY_FAILURE:
    '[SIMULATED] Relay state feedback mismatched commanded coil output. Hardware inspection required before re-energizing.',
  CONTROLLER_RESTART:
    '[SIMULATED] Controller experienced unexpected brownout/soft reset and restored safe OFF default state.',
  WATCHDOG_EVENT:
    '[SIMULATED] Firmware hardware watchdog timer triggered during control loop; device reset safely to OFF.',
  FIRMWARE_VERIFICATION_FAILURE:
    '[SIMULATED] Bootloader rejected firmware SHA-256 or Ed25519 signature; retained previous image safely.',
};

export function mapVirtualDeviceToAutomationContext(row: Record<string, unknown>): DeviceAutomationContext {
  const clockMs = Number(row.simulated_clock_ms ?? Date.now());
  const autoCfg = (row.automation_config as Record<string, unknown> | null) ?? {};
  const lastTelAt = (row.last_telemetry_at as string | null) ?? new Date(clockMs).toISOString();
  const scenario = String(row.telemetry_scenario ?? 'normal');

  let batteryPct: number | null = Number(row.simulated_battery_pct ?? 50);
  let reportedAt: string | null = lastTelAt;

  if (scenario === 'unavailable' || scenario === 'interrupted') {
    batteryPct = null;
    reportedAt = null;
  } else if (scenario === 'invalid') {
    batteryPct = 145;
  } else if (scenario === 'stale') {
    reportedAt = new Date(clockMs - 25 * 60 * 1000).toISOString();
  }

  const rawOverride = autoCfg.manualOverride as ManualOverrideState | null | undefined;
  const rawSchedules = Array.isArray(autoCfg.schedules) ? (autoCfg.schedules as ScheduleDefinition[]) : [];
  const rawDuration = autoCfg.duration as { durationMinutes?: number; startedAt?: string | null; expiresAt?: string | null; status?: string } | undefined;

  const isFaulted = Boolean(row.active_fault_code) || String(row.charging_state) === 'FAULT';
  const modeStr = String(row.automation_mode ?? 'AUTO_SOC') as AutomationMode;

  return {
    deviceId: String(row.id),
    deviceIdentifier: String(row.virtual_device_code),
    isOnline: String(row.connection_status) === 'online',
    confirmedRelayState: String(row.charging_state ?? 'OFF') as 'ON' | 'OFF' | 'FAULT',
    lastConfirmedCommandId: null,
    mode: Object.values(AutomationMode).includes(modeStr) ? modeStr : AutomationMode.AUTO_SOC,
    thresholds: {
      startPercentage: Number(row.start_percentage ?? 20),
      stopPercentage: Number(row.stop_percentage ?? 80),
    },
    previousDecision: String(row.charging_state) === 'ON' ? 'ON' : 'OFF',
    telemetry: {
      percentage: batteryPct,
      reportedAt,
      source: 'simulator',
      lastAcceptedReportedAt: null,
    },
    schedules: rawSchedules,
    manualOverride: rawOverride ?? null,
    duration: {
      status: (rawDuration?.status as DurationStatus) ?? DurationStatus.IDLE,
      durationMinutes: Number(rawDuration?.durationMinutes ?? 60),
      startedAt: rawDuration?.startedAt ?? null,
      expiresAt: rawDuration?.expiresAt ?? null,
      offDispatchedAt: null,
    },
    safety: {
      hardwareFault: isFaulted,
      safetyLocked: Boolean(row.safety_locked),
      safetyLockReason: row.active_fault_code ? `Simulated fault: ${String(row.active_fault_code)}` : null,
      explicitSafetyShutdown: Boolean(row.safety_locked),
      overCurrentDetected: String(row.active_fault_code) === 'OVERCURRENT',
      overTemperatureDetected: String(row.active_fault_code) === 'OVERTEMPERATURE',
    },
    configurationVersion: 1,
    appliedVersion: 1,
    syncStatus: SyncStatus.SYNCHRONIZED,
    staleTelemetryPolicy: (autoCfg.staleTelemetryPolicy as 'PAUSE_AUTOMATION' | 'HOLD_OFF' | 'KEEP_LAST_SAFE_STATE') ?? 'HOLD_OFF',
    nowMs: clockMs,
  };
}

export function evaluateVirtualAutomation(row: Record<string, unknown>) {
  const ctx = mapVirtualDeviceToAutomationContext(row);
  return evaluateDeviceAutomation(ctx);
}

export function computeElectricalForScenario(input: {
  scenario: SimTelemetryScenario;
  chargingOn: boolean;
  usbVoltageV?: number | null;
  usbCurrentA?: number | null;
  temperatureC?: number | null;
}): {
  usbVoltageV: number | null;
  usbCurrentA: number | null;
  powerW: number | null;
  temperatureC: number | null;
  valid: boolean;
  autoFault: 'OVERCURRENT' | 'OVERTEMPERATURE' | null;
} {
  let v: number | null = input.usbVoltageV ?? 5.05;
  let a: number | null = input.usbCurrentA ?? (input.chargingOn ? 1.85 : 0.02);
  let t: number | null = input.temperatureC ?? (input.chargingOn ? 34.5 : 29.0);
  let valid = true;
  let autoFault: 'OVERCURRENT' | 'OVERTEMPERATURE' | null = null;

  switch (input.scenario) {
    case 'missing_electrical':
    case 'interrupted':
      return { usbVoltageV: null, usbCurrentA: null, powerW: null, temperatureC: null, valid: false, autoFault: null };
    case 'invalid':
      v = -1.2;
      a = 99.9;
      valid = false;
      break;
    case 'spike':
      v = 5.45;
      a = input.chargingOn ? 2.85 : 0.05;
      t = 42.0;
      break;
    case 'high_temp':
      t = Math.max(68.5, input.temperatureC ?? 68.5);
      autoFault = 'OVERTEMPERATURE';
      a = 0;
      break;
    case 'overcurrent':
      a = Math.max(4.1, input.usbCurrentA ?? 4.1);
      autoFault = 'OVERCURRENT';
      break;
    default:
      break;
  }

  const p = v !== null && a !== null ? Number((Math.max(0, v) * Math.max(0, a)).toFixed(2)) : null;
  return { usbVoltageV: v, usbCurrentA: a, powerW: p, temperatureC: t, valid, autoFault };
}

export function mapVirtualDeviceDto(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    virtualDeviceCode: String(row.virtual_device_code),
    deviceName: String(row.device_name),
    hardwareModel: String(row.hardware_model),
    hardwareRevision: String(row.hardware_revision),
    simulatedFirmwareVersion: String(row.simulated_firmware_version),
    bootloaderVersion: String(row.bootloader_version),
    otaSupported: Boolean(row.ota_supported),
    rollbackSupported: Boolean(row.rollback_supported),
    isSimulated: true as const,
    simulationStatus: row.simulation_status as 'running' | 'paused' | 'stopped',
    connectionStatus: row.connection_status as 'online' | 'offline' | 'reconnecting',
    bleConnected: Boolean(row.ble_connected),
    wifiConnected: Boolean(row.wifi_connected),
    cloudConnected: Boolean(row.cloud_connected),
    internetAvailable: Boolean(row.internet_available),
    backendAvailable: Boolean(row.backend_available),
    websocketConnected: Boolean(row.websocket_connected),
    chargingState: row.charging_state as 'ON' | 'OFF' | 'FAULT',
    automationMode: row.automation_mode as 'AUTO_SOC' | 'MANUAL_ON' | 'MANUAL_OFF' | 'SCHEDULE' | 'DURATION' | 'PAUSED',
    startPercentage: Number(row.start_percentage),
    stopPercentage: Number(row.stop_percentage),
    simulatedBatteryPct: Number(row.simulated_battery_pct),
    batteryMinPct: Number(row.battery_min_pct),
    batteryMaxPct: Number(row.battery_max_pct),
    batteryIncreaseRatePerMin: Number(row.battery_increase_rate_per_min),
    batteryDecreaseRatePerMin: Number(row.battery_decrease_rate_per_min),
    telemetryIntervalSec: Number(row.telemetry_interval_sec),
    telemetryScenario: row.telemetry_scenario as SimTelemetryScenario,
    usbVoltageV: row.usb_voltage_v === null || row.usb_voltage_v === undefined ? null : Number(row.usb_voltage_v),
    usbCurrentA: row.usb_current_a === null || row.usb_current_a === undefined ? null : Number(row.usb_current_a),
    powerW: row.power_w === null || row.power_w === undefined ? null : Number(row.power_w),
    energyWh: Number(row.energy_wh ?? 0),
    temperatureC: row.temperature_c === null || row.temperature_c === undefined ? null : Number(row.temperature_c),
    deviceHealth: row.device_health as 'healthy' | 'degraded' | 'fault' | 'offline',
    activeFaultCode: (row.active_fault_code as string | null) ?? null,
    safetyLocked: Boolean(row.safety_locked),
    automationConfig: (row.automation_config as Record<string, unknown>) ?? {},
    connectivityConfig: (row.connectivity_config as Record<string, unknown>) ?? {},
    simulatedClockMs: Number(row.simulated_clock_ms),
    clockPaused: Boolean(row.clock_paused),
    simulationRuntimeSec: Number(row.simulation_runtime_sec ?? 0),
    lastTelemetryAt: (row.last_telemetry_at as string | null) ?? null,
    lastCommunicationAt: (row.last_communication_at as string | null) ?? null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export { OverridePolicy };
