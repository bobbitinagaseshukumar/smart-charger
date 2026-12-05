import type {
  ElectricalCalibrationStatus,
  EnergyMeasurementMethod,
  LiveElectricalSnapshot,
  ThermalSeverityState,
} from '@smart-switch/shared-types';
import { TELEMETRY_BOUNDS } from './telemetry-monitor.service.js';

export const DEFAULT_THERMAL_WARNING_C = 55;
export const DEFAULT_THERMAL_CRITICAL_C = 70;
const MAX_ENERGY_INTEGRATION_GAP_SECONDS = 300;

export interface ElectricalWatermarkState {
  lastReportedAt: string;
  lastReportedMs: number;
  lastSeq: number | null;
  lastPowerW: number | null;
  lastHardwareEnergyWh: number | null;
}

export interface ElectricalValidationInput {
  voltageV: number | null;
  currentA: number | null;
  reportedPowerW?: number | null;
  energyWh?: number | null;
  chargerTempC: number | null;
  connectorTempC?: number | null;
  reportedAt: string;
  telemetrySeq?: number | null;
  measurementValid?: boolean;
  sensorFault?: boolean;
  calibrationStatus?: ElectricalCalibrationStatus;
}

export interface ElectricalValidationOutcome {
  accepted: boolean;
  rejectCode?:
    | 'INVALID_TIMESTAMP'
    | 'OUT_OF_RANGE'
    | 'DUPLICATE_TELEMETRY'
    | 'OUT_OF_ORDER_SEQUENCE'
    | 'OUT_OF_ORDER_TIMESTAMP'
    | 'SENSOR_FAULT'
    | 'INVALID_MEASUREMENT';
  rejectReason?: string;
  calculatedPowerW: number | null;
  reportedPowerW: number | null;
  powerConsistencyMismatch: boolean;
  calibrationStatus: ElectricalCalibrationStatus;
}

export interface ThermalEvaluationResult {
  state: ThermalSeverityState;
  peakTempC: number | null;
  warningThresholdC: number;
  criticalThresholdC: number;
  reason: string;
}

export interface IncrementalEnergyResult {
  deltaWh: number;
  cumulativeSessionWh: number | null;
  method: EnergyMeasurementMethod;
  skippedGapOrReset: boolean;
  note: string;
}

/**
 * Computes controller output power (W) strictly from finite, non-negative V and I readings.
 * Never fabricates wattage or substitutes negotiated/theoretical power.
 */
export function computeMeasuredOutputPowerW(
  voltageV: number | null,
  currentA: number | null
): number | null {
  if (voltageV === null || currentA === null) return null;
  if (!Number.isFinite(voltageV) || !Number.isFinite(currentA)) return null;
  if (voltageV < 0 || currentA < 0) return null;
  return Number((voltageV * currentA).toFixed(3));
}

/**
 * Validates electrical/thermal telemetry ranges, calibration/validity flags, timestamp skew,
 * sequence monotonicity, duplicate frames, and consistency of hardware-reported power.
 */
export function validateElectricalMeasurement(
  input: ElectricalValidationInput,
  previous?: ElectricalWatermarkState | null,
  nowMs = Date.now()
): ElectricalValidationOutcome {
  const reportedMs = new Date(input.reportedAt).getTime();
  const calibrationStatus: ElectricalCalibrationStatus = input.calibrationStatus ?? 'unknown';

  if (!Number.isFinite(reportedMs) || reportedMs > nowMs + TELEMETRY_BOUNDS.maxFutureSkewMs) {
    return {
      accepted: false,
      rejectCode: 'INVALID_TIMESTAMP',
      rejectReason: 'Telemetry timestamp is invalid or outside permitted 5-minute clock skew.',
      calculatedPowerW: null,
      reportedPowerW: input.reportedPowerW ?? null,
      powerConsistencyMismatch: false,
      calibrationStatus,
    };
  }

  if (previous) {
    if (
      input.telemetrySeq !== undefined &&
      input.telemetrySeq !== null &&
      previous.lastSeq !== null
    ) {
      if (input.telemetrySeq === previous.lastSeq && reportedMs === previous.lastReportedMs) {
        return {
          accepted: false,
          rejectCode: 'DUPLICATE_TELEMETRY',
          rejectReason: `Duplicate telemetry frame ignored (seq ${input.telemetrySeq}).`,
          calculatedPowerW: null,
          reportedPowerW: null,
          powerConsistencyMismatch: false,
          calibrationStatus,
        };
      }
      if (input.telemetrySeq <= previous.lastSeq) {
        return {
          accepted: false,
          rejectCode: 'OUT_OF_ORDER_SEQUENCE',
          rejectReason: `Out-of-order telemetry sequence (${input.telemetrySeq} <= ${previous.lastSeq}).`,
          calculatedPowerW: null,
          reportedPowerW: null,
          powerConsistencyMismatch: false,
          calibrationStatus,
        };
      }
    } else if (reportedMs === previous.lastReportedMs) {
      return {
        accepted: false,
        rejectCode: 'DUPLICATE_TELEMETRY',
        rejectReason: `Duplicate telemetry timestamp ignored (${input.reportedAt}).`,
        calculatedPowerW: null,
        reportedPowerW: null,
        powerConsistencyMismatch: false,
        calibrationStatus,
      };
    }

    if (reportedMs < previous.lastReportedMs) {
      return {
        accepted: false,
        rejectCode: 'OUT_OF_ORDER_TIMESTAMP',
        rejectReason: `Out-of-order telemetry timestamp (${input.reportedAt} < ${previous.lastReportedAt}).`,
        calculatedPowerW: null,
        reportedPowerW: null,
        powerConsistencyMismatch: false,
        calibrationStatus,
      };
    }
  }

  if (input.sensorFault === true || calibrationStatus === 'fault') {
    return {
      accepted: false,
      rejectCode: 'SENSOR_FAULT',
      rejectReason: 'Hardware telemetry indicates an active sensor fault.',
      calculatedPowerW: null,
      reportedPowerW: null,
      powerConsistencyMismatch: false,
      calibrationStatus: 'fault',
    };
  }

  if (input.measurementValid === false) {
    return {
      accepted: false,
      rejectCode: 'INVALID_MEASUREMENT',
      rejectReason: 'Measurement explicitly flagged as invalid by controller.',
      calculatedPowerW: null,
      reportedPowerW: null,
      powerConsistencyMismatch: false,
      calibrationStatus,
    };
  }

  const checkRange = (val: number | null | undefined, min: number, max: number, label: string): string | null => {
    if (val === undefined || val === null) return null;
    if (!Number.isFinite(val) || val < min || val > max) {
      return `${label} (${String(val)}) outside valid range [${min}..${max}].`;
    }
    return null;
  };

  const rangeErr =
    checkRange(input.voltageV, TELEMETRY_BOUNDS.voltageV.min, TELEMETRY_BOUNDS.voltageV.max, 'Voltage V') ??
    checkRange(input.currentA, TELEMETRY_BOUNDS.currentA.min, TELEMETRY_BOUNDS.currentA.max, 'Current A') ??
    checkRange(input.chargerTempC, TELEMETRY_BOUNDS.temperatureC.min, TELEMETRY_BOUNDS.temperatureC.max, 'Charger temp C') ??
    checkRange(input.connectorTempC, TELEMETRY_BOUNDS.temperatureC.min, TELEMETRY_BOUNDS.temperatureC.max, 'Connector temp C') ??
    checkRange(input.reportedPowerW, 0, 500, 'Reported power W') ??
    checkRange(input.energyWh, 0, 1_000_000, 'Energy Wh');

  if (rangeErr) {
    return {
      accepted: false,
      rejectCode: 'OUT_OF_RANGE',
      rejectReason: rangeErr,
      calculatedPowerW: null,
      reportedPowerW: null,
      powerConsistencyMismatch: false,
      calibrationStatus,
    };
  }

  const calculatedPowerW = computeMeasuredOutputPowerW(input.voltageV, input.currentA);
  const reportedPowerW =
    input.reportedPowerW !== undefined && input.reportedPowerW !== null
      ? Number(input.reportedPowerW.toFixed(3))
      : null;

  let powerConsistencyMismatch = false;
  if (calculatedPowerW !== null && reportedPowerW !== null) {
    const toleranceW = Math.max(2, calculatedPowerW * 0.12);
    if (Math.abs(reportedPowerW - calculatedPowerW) > toleranceW) {
      powerConsistencyMismatch = true;
    }
  }

  return {
    accepted: true,
    calculatedPowerW,
    reportedPowerW,
    powerConsistencyMismatch,
    calibrationStatus,
  };
}

/**
 * Safely accumulates session energy without double-counting, inventing missing intervals,
 * or resetting historical totals across controller restarts or telemetry dropouts.
 */
export function accumulateIncrementalEnergy(input: {
  previousWatermark: ElectricalWatermarkState | null;
  currentReportedAt: string;
  currentPowerW: number | null;
  hardwareEnergyWh: number | null;
  existingSessionEnergyWh: number | null;
}): IncrementalEnergyResult {
  const baselineSessionWh =
    typeof input.existingSessionEnergyWh === 'number' && Number.isFinite(input.existingSessionEnergyWh)
      ? Math.max(0, input.existingSessionEnergyWh)
      : 0;

  if (
    input.hardwareEnergyWh !== null &&
    Number.isFinite(input.hardwareEnergyWh) &&
    input.hardwareEnergyWh >= 0
  ) {
    const prevHw = input.previousWatermark?.lastHardwareEnergyWh ?? null;
    if (prevHw === null) {
      // First reading or fresh controller link: preserve baseline if higher, else treat sample delta cautiously at 0 to avoid instant jump
      return {
        deltaWh: 0,
        cumulativeSessionWh: Number(baselineSessionWh.toFixed(4)),
        method: 'hardware_counter',
        skippedGapOrReset: false,
        note: 'Hardware energy counter baseline initialized without inventing prior interval.',
      };
    }

    if (input.hardwareEnergyWh >= prevHw) {
      const deltaWh = Number((input.hardwareEnergyWh - prevHw).toFixed(4));
      return {
        deltaWh,
        cumulativeSessionWh: Number((baselineSessionWh + deltaWh).toFixed(4)),
        method: 'hardware_counter',
        skippedGapOrReset: false,
        note: 'Accumulated from monotonic hardware energy counter delta.',
      };
    }

    // Controller restarted and counter reset below previous reading: never reset session total!
    const deltaWh = Number(input.hardwareEnergyWh.toFixed(4));
    return {
      deltaWh,
      cumulativeSessionWh: Number((baselineSessionWh + deltaWh).toFixed(4)),
      method: 'hardware_counter',
      skippedGapOrReset: true,
      note: 'Controller hardware energy counter restarted; preserved prior session total cleanly.',
    };
  }

  if (
    input.currentPowerW === null ||
    !input.previousWatermark ||
    input.previousWatermark.lastPowerW === null
  ) {
    return {
      deltaWh: 0,
      cumulativeSessionWh: baselineSessionWh > 0 ? Number(baselineSessionWh.toFixed(4)) : null,
      method: baselineSessionWh > 0 ? 'calculated_trapezoidal' : 'unavailable',
      skippedGapOrReset: false,
      note: 'Awaiting adjacent valid V*I samples before calculating trapezoidal energy.',
    };
  }

  const currMs = new Date(input.currentReportedAt).getTime();
  const dtSec = (currMs - input.previousWatermark.lastReportedMs) / 1000;
  if (!Number.isFinite(dtSec) || dtSec <= 0) {
    return {
      deltaWh: 0,
      cumulativeSessionWh: baselineSessionWh > 0 ? Number(baselineSessionWh.toFixed(4)) : null,
      method: baselineSessionWh > 0 ? 'calculated_trapezoidal' : 'unavailable',
      skippedGapOrReset: true,
      note: 'Non-positive time delta excluded from energy accumulation.',
    };
  }

  if (dtSec > MAX_ENERGY_INTEGRATION_GAP_SECONDS) {
    return {
      deltaWh: 0,
      cumulativeSessionWh: Number(baselineSessionWh.toFixed(4)),
      method: 'calculated_trapezoidal',
      skippedGapOrReset: true,
      note: `Telemetry gap (${Math.round(dtSec)}s > 300s) skipped cleanly without extrapolating energy.`,
    };
  }

  const avgPowerW = (input.previousWatermark.lastPowerW + input.currentPowerW) / 2;
  const deltaWh = Number(((avgPowerW * dtSec) / 3600).toFixed(4));
  return {
    deltaWh,
    cumulativeSessionWh: Number((baselineSessionWh + deltaWh).toFixed(4)),
    method: 'calculated_trapezoidal',
    skippedGapOrReset: false,
    note: 'Calculated energy via trapezoidal integration of measured V*I samples across actual elapsed time.',
  };
}

/**
 * Evaluates thermal safety condition from real charger/connector sensor temperatures
 * without fabricating readings when sensors are absent.
 */
export function evaluateThermalCondition(input: {
  chargerTempC: number | null;
  connectorTempC?: number | null;
  sensorFault?: boolean;
  reportedAt: string | null;
  warningThresholdC?: number | null;
  criticalThresholdC?: number | null;
  staleThresholdMs?: number;
  nowMs?: number;
}): ThermalEvaluationResult {
  const warningThresholdC =
    typeof input.warningThresholdC === 'number' && Number.isFinite(input.warningThresholdC)
      ? input.warningThresholdC
      : DEFAULT_THERMAL_WARNING_C;
  const criticalThresholdC =
    typeof input.criticalThresholdC === 'number' && Number.isFinite(input.criticalThresholdC)
      ? input.criticalThresholdC
      : DEFAULT_THERMAL_CRITICAL_C;
  const nowMs = input.nowMs ?? Date.now();
  const staleThresholdMs = input.staleThresholdMs ?? TELEMETRY_BOUNDS.staleThresholdMs;

  if (input.sensorFault) {
    return {
      state: 'SENSOR_FAULT',
      peakTempC: null,
      warningThresholdC,
      criticalThresholdC,
      reason: 'Temperature sensor reported an active hardware fault.',
    };
  }

  const temps = [input.chargerTempC, input.connectorTempC].filter(
    (v): v is number => typeof v === 'number' && Number.isFinite(v)
  );
  if (temps.length === 0) {
    return {
      state: 'UNAVAILABLE',
      peakTempC: null,
      warningThresholdC,
      criticalThresholdC,
      reason: 'Hardware temperature sensor measurement is unavailable.',
    };
  }

  const peakTempC = Math.max(...temps);
  const reportedMs = input.reportedAt ? new Date(input.reportedAt).getTime() : NaN;
  if (!Number.isFinite(reportedMs) || nowMs - reportedMs > staleThresholdMs) {
    return {
      state: 'STALE',
      peakTempC,
      warningThresholdC,
      criticalThresholdC,
      reason: `Temperature reading (${peakTempC}°C) is stale.`,
    };
  }

  if (peakTempC >= criticalThresholdC) {
    return {
      state: 'CRITICAL',
      peakTempC,
      warningThresholdC,
      criticalThresholdC,
      reason: `Critical temperature ${peakTempC}°C reached/exceeded threshold (${criticalThresholdC}°C); immediate safety lock and cutoff required.`,
    };
  }

  if (peakTempC >= warningThresholdC) {
    return {
      state: 'WARNING',
      peakTempC,
      warningThresholdC,
      criticalThresholdC,
      reason: `Elevated temperature warning: ${peakTempC}°C exceeded warning threshold (${warningThresholdC}°C).`,
    };
  }

  return {
    state: 'NORMAL',
    peakTempC,
    warningThresholdC,
    criticalThresholdC,
    reason: `Temperature ${peakTempC}°C within safe range.`,
  };
}

/**
 * Maps a persisted hardware telemetry row + optional thermal config thresholds into a shared
 * LiveElectricalSnapshot without fabricating unavailable sensor values.
 */
export function buildLiveElectricalSnapshot(input: {
  telemetryRow: Record<string, unknown> | null | undefined;
  isOnline: boolean;
  warningThresholdC?: number | null;
  criticalThresholdC?: number | null;
  nowMs?: number;
}): LiveElectricalSnapshot | null {
  const row = input.telemetryRow;
  if (!row) return null;

  const nowMs = input.nowMs ?? Date.now();
  const toNum = (v: unknown): number | null => {
    if (v === null || v === undefined) return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };

  const ts = typeof row.reported_at === 'string' ? row.reported_at : null;
  const reportedMs = ts ? new Date(ts).getTime() : NaN;
  const isStale =
    !input.isOnline ||
    !ts ||
    !Number.isFinite(reportedMs) ||
    nowMs - reportedMs > TELEMETRY_BOUNDS.staleThresholdMs;

  const voltageV = toNum(row.voltage);
  const currentA = toNum(row.current);
  const calculatedPowerW = toNum(row.calculated_power_w) ?? computeMeasuredOutputPowerW(voltageV, currentA);
  const reportedPowerW = toNum(row.measured_power_w);
  const chargerTempC = toNum(row.temperature);
  const connectorTempC = toNum(row.connector_temperature_c);
  const energyWh = toNum(row.energy_wh);
  const energyMethod: EnergyMeasurementMethod =
    (row.energy_source as EnergyMeasurementMethod | undefined) ??
    (energyWh !== null ? 'calculated_trapezoidal' : 'unavailable');
  const calibrationStatus: ElectricalCalibrationStatus =
    (row.calibration_status as ElectricalCalibrationStatus | undefined) ?? 'unknown';

  const thermal = evaluateThermalCondition({
    chargerTempC,
    connectorTempC,
    sensorFault: calibrationStatus === 'fault',
    reportedAt: ts,
    warningThresholdC: input.warningThresholdC ?? null,
    criticalThresholdC: input.criticalThresholdC ?? null,
    nowMs,
  });

  return {
    voltageV,
    currentA,
    calculatedPowerW,
    reportedPowerW,
    energyWh,
    energyMethod,
    chargerTempC,
    connectorTempC,
    thermalState: thermal.state,
    sensorId: typeof row.sensor_id === 'string' ? row.sensor_id : null,
    calibrationStatus,
    measurementValid: row.measurement_valid !== false,
    telemetrySeq: toNum(row.telemetry_seq),
    targetProfileId: typeof row.target_profile_id === 'string' ? row.target_profile_id : null,
    chargingSessionId: typeof row.charging_session_id === 'string' ? row.charging_session_id : null,
    lastTelemetryAt: ts,
    isStale,
  };
}

