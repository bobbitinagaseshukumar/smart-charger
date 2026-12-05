import { computeVerifiedMaxPowerW, type DeviceSafetyOverviewDto, type OverallSafetyState, type SafetyPolicyDto, type SafetyRecoveryEligibilityDto } from '@smart-switch/shared-types';
import { createSupabaseAdminClient } from '../../../config/supabase.js';
import { ApiError } from '../../../utils/ApiError.js';
import type { AuthenticatedUserContext } from '../../../types/express.js';
import { evaluateChargingPowerLimits } from '../../device-cloud/services/power-validation.service.js';
import { notificationDispatcherService } from '../../notifications/services/notification-dispatcher.service.js';
import { faultMonitorService, type RecordFaultInput } from './fault-monitor.service.js';

export const USB_PD_EPR_MAX_POWER_W = 240;
export const BASELINE_UNVERIFIED_POWER_W = 15;
export const HARDWARE_CERTIFICATION_DISCLAIMER =
  'Software safety monitoring is supplementary protection only and cannot certify physical electrical, thermal, fuse, or hardware interlock safety.';

export const DEFAULT_SAFETY_POLICY: SafetyPolicyDto = {
  policyVersion: 'v1.0.0',
  isActive: true,
  maxPowerEnvelopeW: 240,
  thermalWarningC: 55,
  thermalCriticalC: 70,
  voltageWarningPct: 108,
  voltageCriticalPct: 115,
  undervoltageCriticalPct: 80,
  currentWarningPct: 90,
  currentCriticalPct: 105,
  powerWarningPct: 92,
  powerCriticalPct: 105,
  staleSensorTimeoutSeconds: 90,
  staleSensorAction: 'BLOCK_AND_SHUTDOWN',
};

function mapPolicyRow(row: Record<string, unknown>): SafetyPolicyDto {
  return {
    id: row.id ? String(row.id) : undefined,
    policyVersion: String(row.policy_version ?? 'v1.0.0'),
    isActive: Boolean(row.is_active),
    maxPowerEnvelopeW: Number(row.max_power_envelope_w ?? 240),
    thermalWarningC: Number(row.thermal_warning_c ?? 55),
    thermalCriticalC: Number(row.thermal_critical_c ?? 70),
    voltageWarningPct: Number(row.voltage_warning_pct ?? 108),
    voltageCriticalPct: Number(row.voltage_critical_pct ?? 115),
    undervoltageCriticalPct: Number(row.undervoltage_critical_pct ?? 80),
    currentWarningPct: Number(row.current_warning_pct ?? 90),
    currentCriticalPct: Number(row.current_critical_pct ?? 105),
    powerWarningPct: Number(row.power_warning_pct ?? 92),
    powerCriticalPct: Number(row.power_critical_pct ?? 105),
    staleSensorTimeoutSeconds: Number(row.stale_sensor_timeout_seconds ?? 90),
    staleSensorAction:
      row.stale_sensor_action === 'BLOCK_ON_ONLY' ? 'BLOCK_ON_ONLY' : 'BLOCK_AND_SHUTDOWN',
    createdAt: row.created_at ? String(row.created_at) : undefined,
  };
}

export function validateSafetyPolicyInput(input: Omit<SafetyPolicyDto, 'id' | 'createdAt'>): void {
  const numericFields = [
    input.maxPowerEnvelopeW,
    input.thermalWarningC,
    input.thermalCriticalC,
    input.voltageWarningPct,
    input.voltageCriticalPct,
    input.undervoltageCriticalPct,
    input.currentWarningPct,
    input.currentCriticalPct,
    input.powerWarningPct,
    input.powerCriticalPct,
    input.staleSensorTimeoutSeconds,
  ];
  if (numericFields.some((n) => typeof n !== 'number' || !Number.isFinite(n))) {
    throw new ApiError(400, 'INVALID_SAFETY_POLICY', 'All safety policy thresholds must be finite numbers.');
  }
  if (input.maxPowerEnvelopeW <= 0 || input.maxPowerEnvelopeW > USB_PD_EPR_MAX_POWER_W) {
    throw new ApiError(
      400,
      'INVALID_SAFETY_POLICY',
      `maxPowerEnvelopeW must be between 1W and ${USB_PD_EPR_MAX_POWER_W}W (USB-C PD 3.1 EPR ceiling).`
    );
  }
  if (input.thermalWarningC >= input.thermalCriticalC) {
    throw new ApiError(
      400,
      'INVALID_SAFETY_POLICY',
      'thermalWarningC must be strictly lower than thermalCriticalC.'
    );
  }
  if (input.voltageWarningPct <= 100 || input.voltageWarningPct >= input.voltageCriticalPct) {
    throw new ApiError(
      400,
      'INVALID_SAFETY_POLICY',
      'voltageWarningPct must be > 100% and strictly below voltageCriticalPct.'
    );
  }
  if (input.undervoltageCriticalPct <= 0 || input.undervoltageCriticalPct >= 100) {
    throw new ApiError(
      400,
      'INVALID_SAFETY_POLICY',
      'undervoltageCriticalPct must be strictly between 0% and 100%.'
    );
  }
  if (input.currentWarningPct <= 0 || input.currentWarningPct >= input.currentCriticalPct) {
    throw new ApiError(
      400,
      'INVALID_SAFETY_POLICY',
      'currentWarningPct must be strictly below currentCriticalPct.'
    );
  }
  if (input.powerWarningPct <= 0 || input.powerWarningPct >= input.powerCriticalPct) {
    throw new ApiError(
      400,
      'INVALID_SAFETY_POLICY',
      'powerWarningPct must be strictly below powerCriticalPct.'
    );
  }
  if (input.staleSensorTimeoutSeconds < 10 || input.staleSensorTimeoutSeconds > 3600) {
    throw new ApiError(
      400,
      'INVALID_SAFETY_POLICY',
      'staleSensorTimeoutSeconds must be between 10 and 3600 seconds.'
    );
  }
}

export interface TelemetrySafetyFinding {
  faultCode: string;
  severity: 'warning' | 'critical';
  description: string;
  requiresShutdown: boolean;
  requiresSafetyLock: boolean;
  measuredValues: Record<string, unknown>;
  thresholdValues: Record<string, unknown>;
}

/**
 * Evaluates a validated telemetry frame against component-specific verified USB-PD / power limits,
 * thermal thresholds (charger + connector), and unexpected output state.
 */
export function evaluateTelemetrySafetyRules(input: {
  voltageV: number | null;
  currentA: number | null;
  measuredPowerW: number | null;
  chargerTempC: number | null;
  connectorTempC: number | null;
  actualSwitchState: string;
  desiredChargingState?: string | null;
  safetyLocked?: boolean;
  detectedProtocol?: string | null;
  negotiatedVoltageV?: number | null;
  negotiatedCurrentA?: number | null;
  maxVerifiedPowerW?: number | null;
  thermalWarningC?: number | null;
  thermalCriticalC?: number | null;
  calibrationStatus?: string | null;
  policy?: SafetyPolicyDto;
}): TelemetrySafetyFinding[] {
  const policy = input.policy ?? DEFAULT_SAFETY_POLICY;
  const findings: TelemetrySafetyFinding[] = [];

  const warnTempC = input.thermalWarningC ?? policy.thermalWarningC;
  const critTempC = input.thermalCriticalC ?? policy.thermalCriticalC;
  const temps = [input.chargerTempC, input.connectorTempC].filter(
    (v): v is number => typeof v === 'number' && Number.isFinite(v)
  );
  if (temps.length > 0) {
    const peakTemp = Math.max(...temps);
    if (peakTemp >= critTempC) {
      findings.push({
        faultCode: 'CRITICAL_TEMPERATURE',
        severity: 'critical',
        description: `Critical temperature ${peakTemp}°C reached threshold (${critTempC}°C). Immediate shutdown required.`,
        requiresShutdown: true,
        requiresSafetyLock: true,
        measuredValues: { peakTempC: peakTemp, chargerTempC: input.chargerTempC, connectorTempC: input.connectorTempC },
        thresholdValues: { thermalCriticalC: critTempC },
      });
    } else if (peakTemp >= warnTempC) {
      findings.push({
        faultCode: 'OVER_TEMPERATURE',
        severity: 'warning',
        description: `Elevated temperature ${peakTemp}°C exceeded warning threshold (${warnTempC}°C).`,
        requiresShutdown: false,
        requiresSafetyLock: false,
        measuredValues: { peakTempC: peakTemp, chargerTempC: input.chargerTempC, connectorTempC: input.connectorTempC },
        thresholdValues: { thermalWarningC: warnTempC, thermalCriticalC: critTempC },
      });
    }
  }

  // Voltage thresholds relative to negotiated USB-PD rail when known (no hardcoded one-size-fits-all limit)
  if (input.voltageV !== null && Number.isFinite(input.voltageV)) {
    const refV =
      input.negotiatedVoltageV && input.negotiatedVoltageV > 0 ? input.negotiatedVoltageV : null;
    if (refV !== null) {
      const warnHighV = Number(((refV * policy.voltageWarningPct) / 100).toFixed(2));
      const critHighV = Number(((refV * policy.voltageCriticalPct) / 100).toFixed(2));
      const critLowV = Number(((refV * policy.undervoltageCriticalPct) / 100).toFixed(2));

      if (input.voltageV >= critHighV || input.voltageV > 52) {
        findings.push({
          faultCode: 'OVER_VOLTAGE',
          severity: 'critical',
          description: `Measured output voltage ${input.voltageV}V exceeded critical ceiling (${critHighV}V for ${refV}V rail).`,
          requiresShutdown: true,
          requiresSafetyLock: true,
          measuredValues: { voltageV: input.voltageV },
          thresholdValues: { maxSafeVoltageV: critHighV, negotiatedVoltageV: refV },
        });
      } else if (input.voltageV >= warnHighV) {
        findings.push({
          faultCode: 'OVER_VOLTAGE',
          severity: 'warning',
          description: `Measured output voltage ${input.voltageV}V exceeded warning threshold (${warnHighV}V).`,
          requiresShutdown: false,
          requiresSafetyLock: false,
          measuredValues: { voltageV: input.voltageV },
          thresholdValues: { warningVoltageV: warnHighV, criticalVoltageV: critHighV },
        });
      }

      if (input.actualSwitchState === 'ON' && input.voltageV > 0.5 && input.voltageV < critLowV) {
        findings.push({
          faultCode: 'UNDER_VOLTAGE',
          severity: 'warning',
          description: `Under-voltage condition while output ON (${input.voltageV}V < ${critLowV}V expected).`,
          requiresShutdown: input.voltageV < 4.2,
          requiresSafetyLock: input.voltageV < 4.2,
          measuredValues: { voltageV: input.voltageV },
          thresholdValues: { minSafeVoltageV: critLowV, negotiatedVoltageV: refV },
        });
      }
    } else if (input.voltageV > 52) {
      findings.push({
        faultCode: 'OVER_VOLTAGE',
        severity: 'critical',
        description: `Measured voltage ${input.voltageV}V exceeds physical USB-C PD 3.1 EPR envelope ceiling (52V).`,
        requiresShutdown: true,
        requiresSafetyLock: true,
        measuredValues: { voltageV: input.voltageV },
        thresholdValues: { eprCeilingV: 52 },
      });
    }
  }

  // Current thresholds relative to negotiated contract or component ceiling (max 5A EPR)
  if (input.currentA !== null && Number.isFinite(input.currentA)) {
    const inferredCurrentCap =
      input.negotiatedCurrentA && input.negotiatedCurrentA > 0
        ? Math.min(input.negotiatedCurrentA, 5.5)
        : input.maxVerifiedPowerW && input.voltageV && input.voltageV >= 4.5
        ? Math.min(input.maxVerifiedPowerW / input.voltageV, 5.5)
        : null;

    if (inferredCurrentCap !== null) {
      const warnA = Number(((inferredCurrentCap * policy.currentWarningPct) / 100).toFixed(2));
      const critA = Number(((inferredCurrentCap * policy.currentCriticalPct) / 100).toFixed(2));
      if (input.currentA >= critA || input.currentA > 5.5) {
        findings.push({
          faultCode: 'OVER_CURRENT',
          severity: 'critical',
          description: `Measured current ${input.currentA}A exceeded critical limit (${critA}A).`,
          requiresShutdown: true,
          requiresSafetyLock: true,
          measuredValues: { currentA: input.currentA },
          thresholdValues: { criticalCurrentA: critA, warningCurrentA: warnA },
        });
      } else if (input.currentA >= warnA) {
        findings.push({
          faultCode: 'OVER_CURRENT',
          severity: 'warning',
          description: `Measured current ${input.currentA}A approached limit (${warnA}A warning / ${critA}A shutdown).`,
          requiresShutdown: false,
          requiresSafetyLock: false,
          measuredValues: { currentA: input.currentA },
          thresholdValues: { warningCurrentA: warnA, criticalCurrentA: critA },
        });
      }
    } else if (input.currentA > 5.5) {
      findings.push({
        faultCode: 'OVER_CURRENT',
        severity: 'critical',
        description: `Measured current ${input.currentA}A exceeds maximum 5.5A USB-C cable/EPR limit.`,
        requiresShutdown: true,
        requiresSafetyLock: true,
        measuredValues: { currentA: input.currentA },
        thresholdValues: { maxEprCurrentA: 5.5 },
      });
    }
  }

  // Power thresholds against verified component cap (or 15W baseline when protocol unsupported/unverified)
  if (input.measuredPowerW !== null && Number.isFinite(input.measuredPowerW)) {
    const effectiveCapW =
      input.maxVerifiedPowerW && input.maxVerifiedPowerW > 0
        ? Math.min(input.maxVerifiedPowerW, policy.maxPowerEnvelopeW)
        : input.detectedProtocol === 'UNSUPPORTED'
        ? BASELINE_UNVERIFIED_POWER_W
        : policy.maxPowerEnvelopeW;

    const warnPowerW = Number(((effectiveCapW * policy.powerWarningPct) / 100).toFixed(2));
    const critPowerW = Number(((effectiveCapW * policy.powerCriticalPct) / 100).toFixed(2));

    if (
      input.measuredPowerW >= critPowerW ||
      input.measuredPowerW > policy.maxPowerEnvelopeW * 1.05
    ) {
      findings.push({
        faultCode: 'OVER_POWER',
        severity: 'critical',
        description: `Measured output power ${input.measuredPowerW}W exceeded critical safe ceiling (${critPowerW}W).`,
        requiresShutdown: true,
        requiresSafetyLock: true,
        measuredValues: { powerW: input.measuredPowerW },
        thresholdValues: { criticalPowerW: critPowerW, verifiedCapW: effectiveCapW },
      });
    } else if (input.measuredPowerW >= warnPowerW) {
      findings.push({
        faultCode: 'POWER_LIMIT_EXCEEDED',
        severity: 'warning',
        description: `Measured output power ${input.measuredPowerW}W exceeded warning threshold (${warnPowerW}W of ${effectiveCapW}W cap).`,
        requiresShutdown: false,
        requiresSafetyLock: false,
        measuredValues: { powerW: input.measuredPowerW },
        thresholdValues: { warningPowerW: warnPowerW, verifiedCapW: effectiveCapW },
      });
    }
  }

  // Invalid USB-PD negotiation guard for high-power attempt
  if (
    String(input.detectedProtocol ?? '').toUpperCase() === 'UNSUPPORTED' &&
    input.measuredPowerW !== null &&
    input.measuredPowerW > BASELINE_UNVERIFIED_POWER_W
  ) {
    findings.push({
      faultCode: 'USB_PD_NEGOTIATION_FAILURE',
      severity: 'critical',
      description: `Unsupported protocol supplied ${input.measuredPowerW}W above ${BASELINE_UNVERIFIED_POWER_W}W safe baseline.`,
      requiresShutdown: true,
      requiresSafetyLock: true,
      measuredValues: { powerW: input.measuredPowerW, protocol: input.detectedProtocol },
      thresholdValues: { safeBaselineW: BASELINE_UNVERIFIED_POWER_W },
    });
  }

  // Unexpected relay ON while safety lock or OFF policy is enforced
  if (
    input.actualSwitchState === 'ON' &&
    (input.safetyLocked || String(input.desiredChargingState ?? '').toUpperCase() === 'OFF')
  ) {
    findings.push({
      faultCode: 'UNEXPECTED_OUTPUT_STATE',
      severity: 'critical',
      description: 'Controller reported output ON while safety lock or OFF state was required.',
      requiresShutdown: true,
      requiresSafetyLock: true,
      measuredValues: { actualSwitchState: input.actualSwitchState },
      thresholdValues: { desiredChargingState: input.desiredChargingState ?? 'OFF', safetyLocked: Boolean(input.safetyLocked) },
    });
  }

  return findings;
}

export async function bestEffortRecordSafetyEvaluation(input: {
  deviceId: string;
  ownerId: string | null;
  triggerSource:
    | 'manual_command'
    | 'automation'
    | 'schedule'
    | 'telemetry'
    | 'reconnect'
    | 'ota'
    | 'overview'
    | 'recovery';
  overallState: OverallSafetyState;
  chargingAllowed: boolean;
  blockReasons: string[];
  policyVersion: string;
}): Promise<void> {
  try {
    const admin = createSupabaseAdminClient();
    await admin.from('safety_evaluations').insert({
      device_id: input.deviceId,
      owner_id: input.ownerId,
      trigger_source: input.triggerSource,
      overall_state: input.overallState,
      charging_allowed: input.chargingAllowed,
      block_reasons: input.blockReasons,
      policy_version: input.policyVersion,
    });
  } catch {
    // Non-blocking audit persistence
  }
}

export const safetyPolicyService = {
  async getActivePolicy(): Promise<SafetyPolicyDto> {
    try {
      const admin = createSupabaseAdminClient();
      const { data } = await admin
        .from('safety_policies')
        .select('*')
        .eq('is_active', true)
        .limit(1)
        .maybeSingle();
      if (data) return mapPolicyRow(data as Record<string, unknown>);
    } catch {
      // Fallback to immutable default policy if table is absent in minimal test mocks
    }
    return { ...DEFAULT_SAFETY_POLICY };
  },

  async listPolicies(): Promise<SafetyPolicyDto[]> {
    const admin = createSupabaseAdminClient();
    const { data, error } = await admin
      .from('safety_policies')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(25);
    if (error) return [{ ...DEFAULT_SAFETY_POLICY }];
    if (!data || data.length === 0) return [{ ...DEFAULT_SAFETY_POLICY }];
    return data.map((r) => mapPolicyRow(r as Record<string, unknown>));
  },

  async createPolicy(
    actorUserId: string,
    input: Omit<SafetyPolicyDto, 'id' | 'createdAt'>
  ): Promise<SafetyPolicyDto> {
    validateSafetyPolicyInput(input);
    const admin = createSupabaseAdminClient();

    if (input.isActive) {
      await admin.from('safety_policies').update({ is_active: false }).eq('is_active', true);
    }

    const { data, error } = await admin
      .from('safety_policies')
      .insert({
        policy_version: input.policyVersion.trim(),
        is_active: Boolean(input.isActive),
        max_power_envelope_w: input.maxPowerEnvelopeW,
        thermal_warning_c: input.thermalWarningC,
        thermal_critical_c: input.thermalCriticalC,
        voltage_warning_pct: input.voltageWarningPct,
        voltage_critical_pct: input.voltageCriticalPct,
        undervoltage_critical_pct: input.undervoltageCriticalPct,
        current_warning_pct: input.currentWarningPct,
        current_critical_pct: input.currentCriticalPct,
        power_warning_pct: input.powerWarningPct,
        power_critical_pct: input.powerCriticalPct,
        stale_sensor_timeout_seconds: input.staleSensorTimeoutSeconds,
        stale_sensor_action: input.staleSensorAction,
        created_by: actorUserId,
      })
      .select('*')
      .single();

    if (error || !data) {
      throw new ApiError(409, 'POLICY_CONFLICT', 'Unable to create safety policy version.');
    }

    return mapPolicyRow(data as Record<string, unknown>);
  },

  /**
   * Authoritative centralized gate evaluated before ANY POWER_ON command (manual, automation, schedule, reconnect)
   * and reused cleanly by the Safety Overview & Recovery workflow.
   */
  async evaluateDeviceSafetyGate(input: {
    deviceId: string;
    deviceRow: Record<string, unknown>;
    triggerSource:
      | 'manual_command'
      | 'automation'
      | 'schedule'
      | 'telemetry'
      | 'reconnect'
      | 'ota'
      | 'overview'
      | 'recovery';
    commandType?: string;
    payload?: Record<string, unknown>;
    nowMs?: number;
  }): Promise<{
    overallState: OverallSafetyState;
    chargingAllowed: boolean;
    blockReasons: string[];
    warningReasons: string[];
    policy: SafetyPolicyDto;
    sensorsAvailable: boolean;
    sensorsFresh: boolean;
    activeFaults: Array<Record<string, unknown>>;
    latestTel: Record<string, unknown> | null;
    configRow: Record<string, unknown> | null;
    otaRecoveryRequired: boolean;
  }> {
    const nowMs = input.nowMs ?? Date.now();
    const policy = await this.getActivePolicy();
    const admin = createSupabaseAdminClient();

    const safeQuery = async <T>(fn: () => Promise<T>, fallback: T): Promise<T> => {
      try {
        return await fn();
      } catch {
        return fallback;
      }
    };

    const [cfgRes, faultRes, telRes, otaRes] = await Promise.all([
      safeQuery(async () => {
        const r = await admin
          .from('charging_configurations')
          .select('safety_locked, safety_lock_reason, desired_charging_state, thermal_warning_c, thermal_critical_c')
          .eq('device_id', input.deviceId)
          .eq('enabled', true)
          .maybeSingle();
        return (r?.data as Record<string, unknown> | null) ?? null;
      }, null),
      safeQuery(async () => {
        const r = await admin
          .from('device_faults')
          .select('*')
          .eq('device_id', input.deviceId)
          .eq('status', 'ACTIVE')
          .order('detected_at', { ascending: false });
        return (r?.data as Array<Record<string, unknown>> | null) ?? [];
      }, []),
      safeQuery(async () => {
        const r = await admin
          .from('device_telemetry')
          .select('*')
          .eq('device_id', input.deviceId)
          .eq('source', 'hardware_sensor')
          .order('reported_at', { ascending: false })
          .limit(1);
        return ((r?.data as Array<Record<string, unknown>> | null)?.[0] ?? null);
      }, null),
      safeQuery(async () => {
        const r = await admin
          .from('firmware_update_jobs')
          .select('id, status')
          .eq('device_id', input.deviceId)
          .eq('status', 'recovery_required')
          .limit(1);
        return (r?.data as Array<Record<string, unknown>> | null) ?? [];
      }, []),
    ]);

    const blockReasons: string[] = [];
    const warningReasons: string[] = [];

    if (input.deviceRow.relay_state === 'FAULT' || input.deviceRow.device_status === 'fault') {
      blockReasons.push('Controller hardware is currently in a FAULT state.');
    }

    if (cfgRes?.safety_locked === true) {
      const reason =
        typeof cfgRes.safety_lock_reason === 'string' && cfgRes.safety_lock_reason.trim()
          ? cfgRes.safety_lock_reason.trim()
          : 'Hardware safety lock is engaged.';
      blockReasons.push(reason);
    }

    const activeCriticalFaults = faultRes.filter((f) => f.severity === 'critical' || f.safety_lock_activated === true || f.charging_disabled === true);
    const activeWarningFaults = faultRes.filter((f) => f.severity === 'warning' && !f.safety_lock_activated && !f.charging_disabled);

    for (const f of activeCriticalFaults) {
      blockReasons.push(`Active fault ${String(f.fault_code)}: ${String(f.description)}`);
    }
    for (const f of activeWarningFaults) {
      warningReasons.push(`Warning fault ${String(f.fault_code)}: ${String(f.description)}`);
    }

    const otaRecoveryRequired = otaRes.length > 0;
    if (otaRecoveryRequired) {
      blockReasons.push('Firmware OTA recovery_required state is active; charging blocked until hardware health is revalidated.');
    }

    if (String(input.deviceRow.firmware_health_state ?? '').toUpperCase() === 'FAULT') {
      blockReasons.push('Controller firmware health reported FAULT.');
    }

    // Sensor availability, validity & freshness
    // Ignore battery-percentage-only telemetry rows that carry no electrical/thermal sensor fields
    const hasElectricalOrThermalSample = Boolean(
      telRes &&
        (telRes.voltage !== undefined ||
          telRes.current !== undefined ||
          telRes.temperature !== undefined ||
          telRes.measurement_valid !== undefined ||
          telRes.calibration_status !== undefined)
    );
    const elecTel = hasElectricalOrThermalSample ? telRes : null;
    const staleLimitMs = policy.staleSensorTimeoutSeconds * 1000;
    const telReportedMs = elecTel?.reported_at ? new Date(String(elecTel.reported_at)).getTime() : NaN;
    const sensorsAvailable = Boolean(
      elecTel &&
        elecTel.measurement_valid !== false &&
        (elecTel.voltage !== null && elecTel.voltage !== undefined) &&
        (elecTel.temperature !== null && elecTel.temperature !== undefined)
    );
    const sensorsFresh =
      sensorsAvailable && Number.isFinite(telReportedMs) && nowMs - telReportedMs <= staleLimitMs;

    if (elecTel) {
      if (elecTel.measurement_valid === false || elecTel.calibration_status === 'fault') {
        blockReasons.push('Critical hardware sensor reported invalid/faulted measurements.');
      } else if (!sensorsAvailable) {
        blockReasons.push('Critical electrical or thermal sensor measurements are missing.');
      } else if (!sensorsFresh) {
        if (policy.staleSensorAction === 'BLOCK_AND_SHUTDOWN' || input.triggerSource !== 'overview') {
          blockReasons.push(
            `Hardware sensor telemetry is stale (older than ${policy.staleSensorTimeoutSeconds}s); conservative safety policy blocks POWER_ON.`
          );
        } else {
          warningReasons.push('Hardware sensor telemetry is stale.');
        }
      }
    }

    // Check current verified power limits if POWER_ON command or explicit power request
    const requestedPowerRaw =
      input.payload?.requested_power_w ?? input.payload?.requestedPowerW ?? input.payload?.target_power_w;
    const requestedPowerW =
      typeof requestedPowerRaw === 'number'
        ? requestedPowerRaw
        : typeof requestedPowerRaw === 'string' && requestedPowerRaw.trim() !== ''
        ? Number(requestedPowerRaw)
        : undefined;
    const numOrNull = (v: unknown): number | null =>
      typeof v === 'number' && Number.isFinite(v) ? v : null;

    if (input.commandType === 'POWER_ON' || requestedPowerW !== undefined) {
      const powerEval = evaluateChargingPowerLimits({
        chargerMaxPowerW: numOrNull(input.deviceRow.charger_max_power_w),
        cableMaxPowerW: numOrNull(input.deviceRow.cable_max_power_w),
        deviceMaxPowerW: numOrNull(input.deviceRow.device_max_power_w),
        negotiatedVoltageV: numOrNull(input.deviceRow.negotiated_voltage_v),
        negotiatedCurrentA: numOrNull(input.deviceRow.negotiated_current_a),
        negotiatedPowerW: numOrNull(input.deviceRow.negotiated_power_w),
        requestedPowerW,
        detectedProtocol:
          typeof input.deviceRow.detected_protocol === 'string'
            ? input.deviceRow.detected_protocol
            : null,
        connectorType:
          typeof input.deviceRow.connector_type === 'string'
            ? input.deviceRow.connector_type
            : null,
      });

      if (!powerEval.allowed) {
        blockReasons.push(powerEval.reason);
      }
    }

    let overallState: OverallSafetyState = 'SAFE';
    if (cfgRes?.safety_locked === true || input.deviceRow.relay_state === 'FAULT') {
      overallState = activeCriticalFaults.length > 0 ? 'CRITICAL' : 'LOCKED';
    } else if (activeCriticalFaults.length > 0 || otaRecoveryRequired) {
      overallState = 'CRITICAL';
    } else if (!sensorsAvailable || !sensorsFresh || String(input.deviceRow.connection_status ?? '') !== 'online') {
      // Never show green SAFE when critical telemetry is missing, stale, or controller offline
      overallState = blockReasons.length > 0 ? 'CRITICAL' : 'UNAVAILABLE';
    } else if (warningReasons.length > 0) {
      overallState = 'WARNING';
    }

    const chargingAllowed = blockReasons.length === 0;

    if (!chargingAllowed || input.triggerSource === 'recovery') {
      await bestEffortRecordSafetyEvaluation({
        deviceId: input.deviceId,
        ownerId: input.deviceRow.owner_id ? String(input.deviceRow.owner_id) : null,
        triggerSource: input.triggerSource,
        overallState,
        chargingAllowed,
        blockReasons,
        policyVersion: policy.policyVersion,
      });
    }

    return {
      overallState,
      chargingAllowed,
      blockReasons,
      warningReasons,
      policy,
      sensorsAvailable,
      sensorsFresh,
      activeFaults: faultRes,
      latestTel: telRes,
      configRow: cfgRes,
      otaRecoveryRequired,
    };
  },

  async evaluateRecoveryEligibility(
    deviceId: string,
    nowMs = Date.now()
  ): Promise<SafetyRecoveryEligibilityDto> {
    const admin = createSupabaseAdminClient();
    const { data: dev } = await admin
      .from('devices')
      .select('*')
      .eq('id', deviceId)
      .is('deleted_at', null)
      .maybeSingle();

    if (!dev) {
      throw new ApiError(404, 'NOT_FOUND', 'Device not found.');
    }

    const evalOut = await this.evaluateDeviceSafetyGate({
      deviceId,
      deviceRow: dev as Record<string, unknown>,
      triggerSource: 'recovery',
      nowMs,
    });

    const latestVoltage =
      typeof evalOut.latestTel?.voltage === 'number' ? Number(evalOut.latestTel.voltage) : null;
    const latestCurrent =
      typeof evalOut.latestTel?.current === 'number' ? Number(evalOut.latestTel.current) : null;
    const latestPower =
      latestVoltage !== null && latestCurrent !== null
        ? Number((latestVoltage * latestCurrent).toFixed(3))
        : null;
    const latestTemp =
      typeof evalOut.latestTel?.temperature === 'number' ? Number(evalOut.latestTel.temperature) : null;
    const latestConnTemp =
      typeof evalOut.latestTel?.connector_temperature_c === 'number'
        ? Number(evalOut.latestTel.connector_temperature_c)
        : null;

    const liveFindings =
      evalOut.sensorsAvailable && evalOut.sensorsFresh
        ? evaluateTelemetrySafetyRules({
            voltageV: latestVoltage,
            currentA: latestCurrent,
            measuredPowerW: latestPower,
            chargerTempC: latestTemp,
            connectorTempC: latestConnTemp,
            actualSwitchState: String(dev.relay_state ?? 'OFF'),
            desiredChargingState: 'OFF',
            safetyLocked: false,
            detectedProtocol: typeof dev.detected_protocol === 'string' ? dev.detected_protocol : null,
            negotiatedVoltageV: typeof dev.negotiated_voltage_v === 'number' ? dev.negotiated_voltage_v : null,
            negotiatedCurrentA: typeof dev.negotiated_current_a === 'number' ? dev.negotiated_current_a : null,
            maxVerifiedPowerW: typeof dev.max_verified_power_w === 'number' ? dev.max_verified_power_w : null,
            policy: evalOut.policy,
          }).filter((f) => f.severity === 'critical')
        : [];

    const faultConditionCleared = liveFindings.length === 0;
    const sensorsValidAndFresh = evalOut.sensorsAvailable && evalOut.sensorsFresh;
    const controllerCommunicationHealthy = String(dev.connection_status ?? '') === 'online';
    const hardwareSafetyStatusHealthy =
      dev.relay_state !== 'FAULT' &&
      String(dev.device_status ?? 'active') !== 'fault' &&
      String(dev.firmware_health_state ?? 'OK').toUpperCase() !== 'FAULT';
    const firmwareAndConfigCompatible = !evalOut.otaRecoveryRequired;
    const hasUnresolvedHardwareFault = evalOut.activeFaults.some(
      (f) => String(f.fault_code) === 'SHORT_CIRCUIT_REPORTED' && !sensorsValidAndFresh
    );
    const noBlockingCriticalFaults = !hasUnresolvedHardwareFault && hardwareSafetyStatusHealthy;

    const requiresPhysicalInspection = evalOut.activeFaults.some(
      (f) =>
        Boolean(f.requires_physical_inspection) ||
        f.recovery_eligibility === 'PHYSICAL_INSPECTION_REQUIRED'
    );

    const blockingReasons: string[] = [];
    if (!faultConditionCleared) {
      blockingReasons.push(
        ...liveFindings.map((f) => `Hazardous condition persists: ${f.description}`)
      );
    }
    if (!sensorsValidAndFresh) {
      blockingReasons.push(
        'Fresh valid electrical and thermal sensor readings must arrive before safety lock release.'
      );
    }
    if (!controllerCommunicationHealthy) {
      blockingReasons.push('Controller communication must be online and healthy before recovery.');
    }
    if (!hardwareSafetyStatusHealthy) {
      blockingReasons.push('Controller still reports hardware FAULT state.');
    }
    if (!firmwareAndConfigCompatible) {
      blockingReasons.push('Device has unresolved firmware OTA recovery_required status.');
    }

    const eligible =
      faultConditionCleared &&
      sensorsValidAndFresh &&
      controllerCommunicationHealthy &&
      hardwareSafetyStatusHealthy &&
      firmwareAndConfigCompatible &&
      noBlockingCriticalFaults;

    return {
      deviceId,
      eligible,
      requiresPhysicalInspection,
      hardwareCertificationDisclaimer: HARDWARE_CERTIFICATION_DISCLAIMER,
      blockingReasons,
      checks: {
        faultConditionCleared,
        sensorsValidAndFresh,
        controllerCommunicationHealthy,
        hardwareSafetyStatusHealthy,
        noBlockingCriticalFaults,
        firmwareAndConfigCompatible,
      },
    };
  },

  async getDeviceSafetyOverview(
    auth: AuthenticatedUserContext,
    deviceId: string,
    nowMs = Date.now()
  ): Promise<DeviceSafetyOverviewDto> {
    const { data: dev, error } = await auth.supabase
      .from('devices')
      .select('*')
      .eq('id', deviceId)
      .eq('owner_id', auth.userId)
      .is('deleted_at', null)
      .maybeSingle();

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to inspect device safety state.');
    }
    if (!dev) {
      throw new ApiError(404, 'NOT_FOUND', 'Device not found for your account.');
    }

    const gate = await this.evaluateDeviceSafetyGate({
      deviceId,
      deviceRow: dev as Record<string, unknown>,
      triggerSource: 'overview',
      nowMs,
    });
    const eligibility = await this.evaluateRecoveryEligibility(deviceId, nowMs);

    const numOrNull = (v: unknown): number | null =>
      v !== null && v !== undefined && Number.isFinite(Number(v)) ? Number(v) : null;
    const maxVerifiedPowerW = computeVerifiedMaxPowerW({
      chargerMaxPowerW: numOrNull(dev.charger_max_power_w),
      cableMaxPowerW: numOrNull(dev.cable_max_power_w),
      deviceMaxPowerW: numOrNull(dev.device_max_power_w),
    });

    let limitingComponent: string | null = null;
    if (maxVerifiedPowerW !== null) {
      if (numOrNull(dev.device_max_power_w) === maxVerifiedPowerW) limitingComponent = 'device';
      else if (numOrNull(dev.cable_max_power_w) === maxVerifiedPowerW) limitingComponent = 'cable';
      else limitingComponent = 'charger';
    } else {
      limitingComponent = 'baseline_usb';
    }

    const v = numOrNull(gate.latestTel?.voltage);
    const i = numOrNull(gate.latestTel?.current);
    const p = v !== null && i !== null ? Number((v * i).toFixed(3)) : null;

    return {
      deviceId,
      deviceName: String(dev.device_name),
      overallState: gate.overallState,
      chargingAllowed: gate.chargingAllowed,
      hardwareSafetyLocked: Boolean(gate.configRow?.safety_locked),
      safetyLockReason:
        typeof gate.configRow?.safety_lock_reason === 'string'
          ? gate.configRow.safety_lock_reason
          : null,
      controllerHealth: String(dev.firmware_health_state ?? 'UNKNOWN'),
      communicationHealthy: String(dev.connection_status ?? '') === 'online',
      sensorsAvailable: gate.sensorsAvailable,
      sensorsFresh: gate.sensorsFresh,
      lastSafetyEvaluationAt: new Date(nowMs).toISOString(),
      policyVersion: gate.policy.policyVersion,
      blockReasons: gate.blockReasons,
      warningReasons: gate.warningReasons,
      verifiedLimits: {
        maxVerifiedPowerW,
        limitingComponent,
        negotiatedVoltageV: numOrNull(dev.negotiated_voltage_v),
        negotiatedCurrentA: numOrNull(dev.negotiated_current_a),
        negotiatedPowerW: numOrNull(dev.negotiated_power_w),
        detectedProtocol: typeof dev.detected_protocol === 'string' ? dev.detected_protocol : null,
        thermalWarningC:
          numOrNull(gate.configRow?.thermal_warning_c) ?? gate.policy.thermalWarningC,
        thermalCriticalC:
          numOrNull(gate.configRow?.thermal_critical_c) ?? gate.policy.thermalCriticalC,
        usbPdEprMaxW: gate.policy.maxPowerEnvelopeW,
      },
      latestTelemetry: {
        reportedAt: gate.latestTel?.reported_at ? String(gate.latestTel.reported_at) : null,
        voltageV: v,
        currentA: i,
        powerW: p,
        chargerTempC: numOrNull(gate.latestTel?.temperature),
        connectorTempC: numOrNull(gate.latestTel?.connector_temperature_c),
        measurementValid:
          gate.latestTel?.measurement_valid === undefined || gate.latestTel?.measurement_valid === null
            ? null
            : Boolean(gate.latestTel.measurement_valid),
        isStale: !gate.sensorsFresh,
      },
      activeFaults: gate.activeFaults as unknown as DeviceSafetyOverviewDto['activeFaults'],
      recoveryEligibility: eligibility,
      safetyDisclaimer: HARDWARE_CERTIFICATION_DISCLAIMER,
    };
  },

  async requestSafetyRecovery(
    auth: AuthenticatedUserContext,
    deviceId: string,
    input: { physicalInspectionConfirmed?: boolean; notes?: string },
    nowMs = Date.now()
  ) {
    const admin = createSupabaseAdminClient();
    const { data: dev } = await admin
      .from('devices')
      .select('*')
      .eq('id', deviceId)
      .eq('owner_id', auth.userId)
      .is('deleted_at', null)
      .maybeSingle();

    if (!dev) {
      throw new ApiError(403, 'FORBIDDEN', 'You are not authorized to recover this device.');
    }

    const eligibility = await this.evaluateRecoveryEligibility(deviceId, nowMs);
    const blockingReasons = [...eligibility.blockingReasons];

    if (eligibility.requiresPhysicalInspection && input.physicalInspectionConfirmed !== true) {
      blockingReasons.push(
        'Physical inspection confirmation is required before releasing lock on critical electrical, thermal, or sensor faults.'
      );
    }

    const approved = eligibility.eligible && blockingReasons.length === 0;
    const nowIso = new Date(nowMs).toISOString();

    try {
      await admin.from('safety_recovery_attempts').insert({
        device_id: deviceId,
        owner_id: auth.userId,
        requested_by: auth.userId,
        eligible: eligibility.eligible,
        outcome: approved ? 'APPROVED' : 'REJECTED',
        physical_inspection_confirmed: Boolean(input.physicalInspectionConfirmed),
        blocking_reasons: blockingReasons,
        checks_snapshot: eligibility.checks,
        notes: input.notes?.trim() ?? null,
        created_at: nowIso,
      });
    } catch {
      // Non-blocking audit insert
    }

    if (!approved) {
      const { data: activeFaults } = await admin
        .from('device_faults')
        .select('id')
        .eq('device_id', deviceId)
        .eq('status', 'ACTIVE');
      for (const f of activeFaults ?? []) {
        await faultMonitorService.recordFaultEvent({
          faultId: String(f.id),
          deviceId,
          ownerId: auth.userId,
          eventType: 'RECOVERY_DENIED',
          actorType: 'owner',
          actorId: auth.userId,
          summary: `Recovery blocked: ${blockingReasons.join(' ')}`,
          metadata: { blockingReasons },
        });
      }
      throw new ApiError(409, 'RECOVERY_PRECONDITION_FAILED', blockingReasons.join(' '));
    }

    // Atomically recover active faults and release software safety lock (keeping desired_charging_state=OFF!)
    const { data: activeFaults } = await admin
      .from('device_faults')
      .select('id, fault_code')
      .eq('device_id', deviceId)
      .eq('status', 'ACTIVE');

    const resolvedFaultIds: string[] = [];
    for (const f of activeFaults ?? []) {
      const fid = String(f.id);
      const { data: claimed } = await admin
        .from('device_faults')
        .update({
          status: 'RECOVERED',
          recovered_at: nowIso,
          investigation_status: 'RESOLVED',
          resolution_notes: input.notes?.trim() ?? 'Owner completed verified safety recovery checks.',
        })
        .eq('id', fid)
        .eq('status', 'ACTIVE')
        .select('id')
        .maybeSingle();

      if (claimed) {
        resolvedFaultIds.push(fid);
        await faultMonitorService.recordFaultEvent({
          faultId: fid,
          deviceId,
          ownerId: auth.userId,
          eventType: 'RESOLVED',
          actorType: 'owner',
          actorId: auth.userId,
          summary: 'Verified safety recovery completed; charging remains OFF until a new validated request.',
        });
      }
    }

    await admin
      .from('charging_configurations')
      .update({
        safety_locked: false,
        safety_lock_reason: null,
        desired_charging_state: 'OFF',
      })
      .eq('device_id', deviceId)
      .eq('enabled', true);

    try {
      await admin.from('security_audit_logs').insert({
        actor_user_id: auth.userId,
        action: 'DEVICE_SAFETY_LOCK_RELEASED',
        resource_type: 'device',
        resource_id: deviceId,
        result: 'success',
        metadata: {
          resolvedFaultIds,
          physicalInspectionConfirmed: Boolean(input.physicalInspectionConfirmed),
        },
      });
    } catch {
      // Optional audit table in unit mocks
    }

    await notificationDispatcherService
      .dispatch({
        userId: auth.userId,
        deviceId,
        deviceName: String(dev.device_name),
        eventType: 'device_recovery',
        sourceEventId: `safety_recover_${deviceId}_${nowIso}`,
        metadata: {
          resolvedFaultCount: resolvedFaultIds.length,
          recoveredAt: nowIso,
        },
      })
      .catch(() => undefined);

    return {
      recovered: true,
      resolvedFaultIds,
      eligibility,
    };
  },

  async activateManualSafetyLock(
    auth: AuthenticatedUserContext,
    deviceId: string,
    reason: string
  ) {
    const admin = createSupabaseAdminClient();
    const { data: dev } = await admin
      .from('devices')
      .select('id, owner_id, device_name')
      .eq('id', deviceId)
      .eq('owner_id', auth.userId)
      .is('deleted_at', null)
      .maybeSingle();

    if (!dev) {
      throw new ApiError(404, 'NOT_FOUND', 'Device not found for your account.');
    }

    const cleanReason = reason.trim();
    await faultMonitorService.activateSafetyLock(deviceId, cleanReason);

    const faultPayload: RecordFaultInput = {
      deviceId,
      ownerId: auth.userId,
      deviceName: String(dev.device_name),
      faultCode: 'MANUAL_SAFETY_LOCK',
      faultDomain: 'SYSTEM',
      category: 'system',
      severity: 'critical',
      source: 'safety_engine',
      description: `Manual safety lock engaged by owner: ${cleanReason}`,
      chargingDisabled: true,
      safetyLockActivated: true,
      sourceEventId: `manual_lock_${deviceId}_${Date.now()}`,
      automaticActionTaken: 'Locked device safety state and disabled POWER_ON commands',
      recoveryEligibility: 'OWNER_VERIFIED',
      requiresPhysicalInspection: false,
    };
    await faultMonitorService.reportFault(faultPayload);

    return { locked: true, reason: cleanReason };
  },
};
