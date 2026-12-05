import { z } from 'zod';
import type {
  AdaptiveChargingDecisionDto,
  BatterySourceCategory,
  ChargingOptimizationMode,
  ChargingOptimizationOverviewDto,
  ChargingOptimizationPreferenceDto,
  OptimizationDecisionStatus,
  OptimizationRecommendedAction,
  OptimizationTemperatureSummaryDto,
} from '@smart-switch/shared-types';
import { createSupabaseAdminClient } from '../../../config/supabase.js';
import { ApiError } from '../../../utils/ApiError.js';
import type { AuthenticatedUserContext } from '../../../types/express.js';
import { parsePagination } from '../../../utils/pagination.js';
import {
  isSourceAllowedForTargetKind,
  resolveBatterySourceCategory,
} from '../../../services/telemetry.service.js';
import {
  buildBatteryLongevityInsights,
  computeChargingRateEstimate,
  computeOptimizationAnalyticsSummary,
  HEALTH_AND_CYCLE_DISCLAIMER,
  type SessionForOptimizationAnalytics,
  type TelemetrySampleForRate,
} from '../../analytics/services/battery-longevity-insights.service.js';
import { deviceCommandDeliveryService } from '../../device-cloud/services/device-command-delivery.service.js';
import { usbPdNegotiationService } from '../../device-cloud/services/usb-pd-negotiation.service.js';
import { chargingProtocolCompatibilityService } from '../../device-cloud/services/charging-protocol-compatibility.service.js';
import {
  DEFAULT_SAFETY_POLICY,
  safetyPolicyService,
} from '../../monitoring/services/safety-policy.service.js';
import { notificationDispatcherService } from '../../notifications/services/notification-dispatcher.service.js';
import { AutomationMode, OverridePolicy, TelemetryFreshness } from '../domain/automation.enums.js';
import { validateIanaTimezone } from '../domain/automation.validation.js';
import { evaluateManualOverride } from '../engine/manual-override.manager.js';
import { evaluateSchedules, getNextScheduleRunIso, getZonedWallClock } from '../engine/schedule.evaluator.js';
import { classifyBatteryTelemetry } from '../engine/threshold.evaluator.js';
import { automationRepository } from '../repositories/automation.repository.js';

const HHMM_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;

export const updateOptimizationPreferenceSchema = z.object({
  targetProfileId: z.string().uuid().nullable().optional(),
  enabled: z.boolean().optional(),
  optimizationMode: z
    .enum([
      'STANDARD',
      'BATTERY_LONGEVITY',
      'FULL_CHARGE',
      'OVERNIGHT_OPTIMIZATION',
      'SCHEDULE',
      'MANUAL',
    ])
    .optional(),
  startBelowPercent: z.coerce.number().int().min(0).max(99).optional(),
  stopAtPercent: z.coerce.number().int().min(5).max(100).optional(),
  minRestartThresholdPercent: z.coerce.number().int().min(0).max(99).optional(),
  maxTargetPercent: z.coerce.number().int().min(10).max(100).optional(),
  fullChargeRequested: z.boolean().optional(),
  hysteresisPercent: z.coerce.number().int().min(1).max(25).optional(),
  maxChargingDurationMinutes: z.coerce.number().int().min(5).max(1440).optional(),
  overnightDepartureTime: z.string().regex(HHMM_REGEX, 'Use HH:MM 24h format.').nullable().optional(),
  dailyWindowStart: z.string().regex(HHMM_REGEX, 'Use HH:MM 24h format.').nullable().optional(),
  dailyWindowEnd: z.string().regex(HHMM_REGEX, 'Use HH:MM 24h format.').nullable().optional(),
  timezone: z.string().trim().min(1).max(64).optional(),
  syncAutomationMode: z.boolean().optional(),
});

function numOrNull(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function parseHhmmMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

function isWithinDailyWindow(
  startHhmm: string | null,
  endHhmm: string | null,
  timezone: string,
  nowMs: number
): boolean {
  if (!startHhmm || !endHhmm) return true;
  const clock = getZonedWallClock(nowMs, timezone);
  const start = parseHhmmMinutes(startHhmm);
  const end = parseHhmmMinutes(endHhmm);
  if (start === end) return true;
  if (start < end) {
    return clock.minutesSinceMidnight >= start && clock.minutesSinceMidnight < end;
  }
  return clock.minutesSinceMidnight >= start || clock.minutesSinceMidnight < end;
}

/**
 * Resolves the next occurrence of a wall-clock HH:MM target in the user's IANA timezone,
 * respecting DST offsets accurately via Intl wall-clock probing.
 */
export function resolveNextDepartureIso(
  departureHhmm: string,
  timezone: string,
  nowMs: number
): string {
  const safeTz = (() => {
    try {
      validateIanaTimezone(timezone);
      return timezone;
    } catch {
      return 'UTC';
    }
  })();

  const targetMin = parseHhmmMinutes(departureHhmm);
  const clock = getZonedWallClock(nowMs, safeTz);
  let deltaMin = targetMin - clock.minutesSinceMidnight;
  if (deltaMin <= 0) {
    deltaMin += 1440;
  }
  // Probe minute-level offset adjustment in case DST transition shifts UTC offset
  let candidateMs = nowMs + deltaMin * 60_000;
  const candidateClock = getZonedWallClock(candidateMs, safeTz);
  const driftMin = candidateClock.minutesSinceMidnight - targetMin;
  if (Math.abs(driftMin) > 0 && Math.abs(driftMin) <= 120) {
    candidateMs -= driftMin * 60_000;
  }
  return new Date(candidateMs).toISOString();
}

function mapPreferenceRow(
  deviceId: string,
  row: Record<string, unknown> | null
): ChargingOptimizationPreferenceDto {
  return {
    id: row?.id ? String(row.id) : `default-${deviceId}`,
    deviceId,
    targetProfileId: (row?.target_profile_id as string | null) ?? null,
    enabled: row ? Boolean(row.enabled) : true,
    optimizationMode:
      ((row?.optimization_mode as ChargingOptimizationMode | undefined) ?? 'STANDARD'),
    startBelowPercent: Number(row?.start_below_percent ?? 25),
    stopAtPercent: Number(row?.stop_at_percent ?? 85),
    minRestartThresholdPercent: Number(row?.min_restart_threshold_percent ?? 20),
    maxTargetPercent: Number(row?.max_target_percent ?? 95),
    fullChargeRequested: Boolean(row?.full_charge_requested),
    hysteresisPercent: Number(row?.hysteresis_percent ?? 5),
    maxChargingDurationMinutes: Number(row?.max_charging_duration_minutes ?? 240),
    overnightDepartureTime: (row?.overnight_departure_time as string | null) ?? '07:00',
    dailyWindowStart: (row?.daily_window_start as string | null) ?? null,
    dailyWindowEnd: (row?.daily_window_end as string | null) ?? null,
    timezone: String(row?.timezone ?? 'UTC'),
    preferenceVersion: Number(row?.preference_version ?? 1),
    updatedAt: row?.updated_at ? String(row.updated_at) : new Date().toISOString(),
  };
}

export function validatePreferenceConstraints(prefs: ChargingOptimizationPreferenceDto): void {
  validateIanaTimezone(prefs.timezone);

  if (prefs.startBelowPercent < 0 || prefs.startBelowPercent >= prefs.stopAtPercent) {
    throw new ApiError(
      400,
      'INVALID_OPTIMIZATION_PREFERENCES',
      'startBelowPercent must be strictly lower than stopAtPercent.'
    );
  }
  if (prefs.stopAtPercent > 100 || prefs.stopAtPercent < 5) {
    throw new ApiError(
      400,
      'INVALID_OPTIMIZATION_PREFERENCES',
      'stopAtPercent must be between 5% and 100%.'
    );
  }
  if (prefs.minRestartThresholdPercent > prefs.startBelowPercent) {
    throw new ApiError(
      400,
      'INVALID_OPTIMIZATION_PREFERENCES',
      'minRestartThresholdPercent must be less than or equal to startBelowPercent.'
    );
  }
  if (prefs.maxTargetPercent > 100 || prefs.maxTargetPercent < 10) {
    throw new ApiError(
      400,
      'INVALID_OPTIMIZATION_PREFERENCES',
      'maxTargetPercent must be between 10% and 100%.'
    );
  }
  if (!prefs.fullChargeRequested && prefs.stopAtPercent > prefs.maxTargetPercent) {
    throw new ApiError(
      400,
      'INVALID_OPTIMIZATION_PREFERENCES',
      'stopAtPercent cannot exceed maxTargetPercent unless fullChargeRequested is enabled.'
    );
  }
  if ((prefs.dailyWindowStart && !prefs.dailyWindowEnd) || (!prefs.dailyWindowStart && prefs.dailyWindowEnd)) {
    throw new ApiError(
      400,
      'INVALID_OPTIMIZATION_PREFERENCES',
      'Both dailyWindowStart and dailyWindowEnd are required when setting a daily window.'
    );
  }
}

export const adaptiveChargingOptimizationService = {
  /**
   * Evaluates battery telemetry trust, safety gate, power limits, historical charging rate,
   * schedules, and active preferences to produce an explainable, non-fabricated decision.
   */
  async evaluateOptimizationForDevice(input: {
    deviceId: string;
    ownerId: string;
    forceMode?: ChargingOptimizationMode;
    executeDecision?: boolean;
    persistArtifacts?: boolean;
    nowMs?: number;
  }): Promise<{
    overview: ChargingOptimizationOverviewDto;
  }> {
    const nowMs = input.nowMs ?? Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const admin = createSupabaseAdminClient();

    const { data: dev, error: devErr } = await admin
      .from('devices')
      .select('*')
      .eq('id', input.deviceId)
      .eq('owner_id', input.ownerId)
      .is('deleted_at', null)
      .maybeSingle();

    if (devErr) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to query device.');
    }
    if (!dev) {
      throw new ApiError(404, 'DEVICE_NOT_FOUND', 'Device not found for your account.');
    }

    const safeQ = async <T>(fn: () => Promise<T>, fallback: T): Promise<T> => {
      try {
        return await fn();
      } catch {
        return fallback;
      }
    };

    const [
      prefRow,
      cfgRow,
      activeProfileRow,
      telemetryRows,
      sessionsRows,
      schedules,
      activeSessionRow,
      pdEval,
      protocolOv,
    ] = await Promise.all([
      safeQ(async () => {
        const r = await admin
          .from('charging_optimization_preferences')
          .select('*')
          .eq('device_id', input.deviceId)
          .maybeSingle();
        return (r?.data as Record<string, unknown> | null) ?? null;
      }, null),
      safeQ(async () => automationRepository.getActiveConfiguration(admin, input.deviceId), null),
      safeQ(async () => {
        const r = await admin
          .from('target_device_profiles')
          .select('*')
          .eq('charger_device_id', input.deviceId)
          .eq('is_active', true)
          .limit(1);
        return (r?.data as Array<Record<string, unknown>> | null)?.[0] ?? null;
      }, null),
      safeQ(async () => {
        const r = await admin
          .from('device_telemetry')
          .select('*')
          .eq('device_id', input.deviceId)
          .order('reported_at', { ascending: false })
          .limit(200);
        return (r?.data as Array<Record<string, unknown>> | null) ?? [];
      }, []),
      safeQ(async () => {
        const r = await admin
          .from('charging_sessions')
          .select('*')
          .eq('device_id', input.deviceId)
          .order('started_at', { ascending: false })
          .limit(120);
        return (r?.data as Array<Record<string, unknown>> | null) ?? [];
      }, []),
      safeQ(async () => automationRepository.listSchedules(admin, input.deviceId), []),
      safeQ(async () => {
        const r = await admin
          .from('charging_sessions')
          .select('id, started_at, session_status')
          .eq('device_id', input.deviceId)
          .eq('session_status', 'active')
          .maybeSingle();
        return (r?.data as Record<string, unknown> | null) ?? null;
      }, null),
      safeQ(async () => usbPdNegotiationService.evaluateDeviceCapabilities(input.deviceId), null),
      safeQ(
        async () =>
          chargingProtocolCompatibilityService.evaluateCompatibility({
            deviceId: input.deviceId,
            persistSnapshot: false,
          }),
        null
      ),
    ]);

    const prefs = mapPreferenceRow(input.deviceId, prefRow);
    if (input.forceMode) {
      prefs.optimizationMode = input.forceMode;
    }

    const activeProfileId =
      prefs.targetProfileId ??
      (activeProfileRow?.id ? String(activeProfileRow.id) : null);
    const targetKind = activeProfileRow
      ? activeProfileRow.is_controller_phone
        ? 'controller_phone'
        : String(activeProfileRow.category ?? 'other')
      : String(dev.target_device_kind ?? 'unverified');
    const targetDeviceName = activeProfileRow?.display_name
      ? String(activeProfileRow.display_name)
      : dev.target_detected_identity
      ? String(dev.target_detected_identity)
      : 'UNKNOWN_DEVICE';
    const targetIsUnknown = targetDeviceName === 'UNKNOWN_DEVICE' || targetKind === 'unverified';

    // Select latest hardware/thermal sample for temperature reporting cleanly separate from battery SoC
    const latestThermalRow =
      telemetryRows.find((r) => r.source === 'hardware_sensor') ??
      telemetryRows.find(
        (r) =>
          r.temperature !== undefined ||
          r.connector_temperature_c !== undefined
      );
    const chargerTemperatureC = numOrNull(latestThermalRow?.temperature);
    const powerStageTemperatureC = numOrNull(latestThermalRow?.power_stage_temperature_c);
    const connectorTemperatureC = numOrNull(latestThermalRow?.connector_temperature_c);
    const targetBatteryTemperatureC = numOrNull(latestThermalRow?.target_battery_temperature_c);

    // Evaluate safety gate (delegates strictly to authoritative safetyPolicyService)
    const safetyGate = await safetyPolicyService.evaluateDeviceSafetyGate({
      deviceId: input.deviceId,
      deviceRow: dev as Record<string, unknown>,
      triggerSource: 'automation',
      nowMs,
    });

    const thermalCritical =
      (chargerTemperatureC !== null && chargerTemperatureC >= DEFAULT_SAFETY_POLICY.thermalCriticalC) ||
      (connectorTemperatureC !== null && connectorTemperatureC >= DEFAULT_SAFETY_POLICY.thermalCriticalC);
    const thermalWarning =
      !thermalCritical &&
      ((chargerTemperatureC !== null && chargerTemperatureC >= DEFAULT_SAFETY_POLICY.thermalWarningC) ||
        (connectorTemperatureC !== null && connectorTemperatureC >= DEFAULT_SAFETY_POLICY.thermalWarningC));

    const temperatureSummary: OptimizationTemperatureSummaryDto = {
      chargerTemperatureC,
      powerStageTemperatureC,
      connectorTemperatureC,
      targetBatteryTemperatureC,
      thermalStatus: thermalCritical
        ? 'CRITICAL'
        : thermalWarning
        ? 'WARNING'
        : chargerTemperatureC !== null || connectorTemperatureC !== null
        ? 'NORMAL'
        : 'UNAVAILABLE',
      thermalRestrictionReason: thermalCritical
        ? `Critical charger hardware temperature (${chargerTemperatureC ?? connectorTemperatureC}°C >= ${DEFAULT_SAFETY_POLICY.thermalCriticalC}°C); charging blocked.`
        : thermalWarning
        ? `Elevated charger hardware temperature (${chargerTemperatureC ?? connectorTemperatureC}°C >= ${DEFAULT_SAFETY_POLICY.thermalWarningC}°C); conservative power caution active (target battery temperature unknown unless separately reported).`
        : null,
    };

    // Inspect battery telemetry trust carefully (rejecting wrong target profile, association mismatch, MOBILE_LOCAL for non-phone, out-of-order, stale)
    let telemetrySourceCategory: BatterySourceCategory = 'UNAVAILABLE';
    let trustedBatteryInput: { percentage: number | null; reportedAt: string | null; source: string | null; lastAcceptedReportedAt?: string | null } = {
      percentage: null,
      reportedAt: null,
      source: null,
    };
    const trustIssues: string[] = [];

    const batteryRows = telemetryRows.filter(
      (r) => r.battery_percentage !== null && r.battery_percentage !== undefined
    );

    if (batteryRows.length > 0) {
      const latest = batteryRows[0];
      const latestSource = latest.source ? String(latest.source) : null;
      const latestCat = resolveBatterySourceCategory(latestSource);
      const rowTargetProf = latest.target_profile_id ? String(latest.target_profile_id) : null;

      if (latest.device_association_verified === false) {
        trustIssues.push('Latest battery telemetry failed charger-device association verification.');
      } else if (activeProfileId && rowTargetProf && rowTargetProf !== activeProfileId) {
        trustIssues.push('Latest battery telemetry belongs to a different target device profile.');
      } else if (latestCat === 'MOBILE_LOCAL' && targetKind !== 'controller_phone') {
        trustIssues.push(
          `Rejected MOBILE_LOCAL battery reading because active target device category is "${targetKind}", not the controller phone.`
        );
      } else if (!isSourceAllowedForTargetKind(latestSource, targetKind)) {
        trustIssues.push(`Telemetry source "${latestSource ?? 'unknown'}" is incompatible with target "${targetKind}".`);
      } else {
        // Check monotonic sequence order if multiple readings include telemetry_seq
        const latestSeq = numOrNull(latest.telemetry_seq);
        const maxSeenSeq = batteryRows.reduce<number | null>((mx, r) => {
          const s = numOrNull(r.telemetry_seq);
          if (s === null) return mx;
          return mx === null ? s : Math.max(mx, s);
        }, null);
        if (latestSeq !== null && maxSeenSeq !== null && latestSeq < maxSeenSeq) {
          trustIssues.push('Rejected out-of-order telemetry sequence number.');
        }

        const prevAccepted = batteryRows.find(
          (r, idx) => idx > 0 && isSourceAllowedForTargetKind(r.source ? String(r.source) : null, targetKind)
        );
        telemetrySourceCategory = latestCat;
        trustedBatteryInput = {
          percentage: Number(latest.battery_percentage),
          reportedAt: String(latest.reported_at),
          source: latestSource,
          lastAcceptedReportedAt: prevAccepted?.reported_at ? String(prevAccepted.reported_at) : null,
        };
      }
    } else {
      trustIssues.push('No target-device battery telemetry readings have been recorded.');
    }

    const classified = classifyBatteryTelemetry(trustedBatteryInput, nowMs);
    if (trustIssues.length > 0 && classified.freshness === TelemetryFreshness.UNAVAILABLE) {
      telemetrySourceCategory = 'UNAVAILABLE';
    }

    // Power limit & rate estimation
    const measuredElectricalPowerW = pdEval?.latestMeasuredPowerW ?? null;
    const negotiatedPowerW = pdEval?.activeContract?.powerW ?? null;
    const verifiedMaxPowerW =
      protocolOv?.conservativeAllowedPowerW ??
      (pdEval?.limitExplanation.isVerifiedCeiling ? pdEval.limitExplanation.allowedPowerW : null);

    const mappedTelForRate: TelemetrySampleForRate[] = telemetryRows.map((r) => ({
      battery_percentage: numOrNull(r.battery_percentage),
      reported_at: String(r.reported_at ?? nowIso),
      source: r.source ? String(r.source) : null,
      device_association_verified: r.device_association_verified as boolean | null,
      target_profile_id: r.target_profile_id ? String(r.target_profile_id) : null,
      charging_state: r.charging_state ? String(r.charging_state) : null,
      power_state: r.power_state ? String(r.power_state) : null,
      calculated_power_w: numOrNull(r.calculated_power_w),
      measured_power_w: numOrNull(r.measured_power_w),
      temperature: numOrNull(r.temperature),
      connector_temperature_c: numOrNull(r.connector_temperature_c),
    }));

    const rateEstimate = computeChargingRateEstimate({
      deviceId: input.deviceId,
      targetProfileId: activeProfileId,
      targetDeviceKind: targetKind,
      telemetryRows: mappedTelForRate,
      measuredElectricalPowerW,
      negotiatedPowerW,
      verifiedMaxPowerW,
      nowMs,
    });

    const mappedSessions: SessionForOptimizationAnalytics[] = sessionsRows.map((s) => ({
      id: String(s.id),
      started_at: String(s.started_at),
      stopped_at: s.stopped_at ? String(s.stopped_at) : null,
      duration_seconds: numOrNull(s.duration_seconds),
      starting_battery_percentage: numOrNull(s.starting_battery_percentage),
      ending_battery_percentage: numOrNull(s.ending_battery_percentage),
      battery_source_category: s.battery_source_category ? String(s.battery_source_category) : null,
      stop_reason: s.stop_reason ? String(s.stop_reason) : null,
      automation_mode: s.automation_mode ? String(s.automation_mode) : null,
      trigger_mode: s.trigger_mode ? String(s.trigger_mode) : null,
      session_status: String(s.session_status ?? 'completed'),
      measured_energy_wh: numOrNull(s.measured_energy_wh),
      estimated_energy_wh: numOrNull(s.estimated_energy_wh),
      disconnected_at: s.disconnected_at ? String(s.disconnected_at) : null,
      target_profile_id: s.target_profile_id ? String(s.target_profile_id) : null,
    }));

    const insights = buildBatteryLongevityInsights({
      deviceId: input.deviceId,
      targetProfileId: activeProfileId,
      sessions: mappedSessions,
      telemetryRows: mappedTelForRate,
      configuredStopPercent: prefs.stopAtPercent,
      maxTargetPercent: prefs.maxTargetPercent,
      nowMs,
    });

    const analytics = computeOptimizationAnalyticsSummary({
      sessions: mappedSessions,
      telemetryRows: mappedTelForRate,
      modePreference: prefs.optimizationMode,
      nowMs,
    });

    // Determine effective target percentage by optimization mode
    const effectiveTargetPct =
      prefs.optimizationMode === 'FULL_CHARGE' || prefs.fullChargeRequested
        ? 100
        : prefs.optimizationMode === 'BATTERY_LONGEVITY'
        ? Math.min(prefs.stopAtPercent, prefs.maxTargetPercent)
        : prefs.stopAtPercent;

    const blockingConditions: string[] = [];
    const limitations: string[] = [...rateEstimate.limitations];
    const dataSources: string[] = [];
    if (telemetrySourceCategory !== 'UNAVAILABLE') {
      dataSources.push(`Battery telemetry (${telemetrySourceCategory})`);
    }
    if (chargerTemperatureC !== null) dataSources.push('Hardware thermal sensor');
    if (verifiedMaxPowerW !== null) dataSources.push(`Verified power envelope (${verifiedMaxPowerW}W)`);
    if (rateEstimate.status === 'AVAILABLE') {
      dataSources.push(`Historical charging rate (${rateEstimate.sampleCount} intervals)`);
    }

    const isConnected = dev.connection_status === 'online';
    const targetDisconnected = protocolOv?.negotiationState === 'DISCONNECTED';
    const overrideEval = evaluateManualOverride(
      cfgRow?.override_state
        ? {
            state: cfgRow.override_state,
            policy: (cfgRow.override_policy as OverridePolicy) ?? OverridePolicy.UNTIL_CANCELLED,
            startedAt: cfgRow.override_started_at ?? nowIso,
            expiresAt: cfgRow.override_expires_at ?? null,
            originatingUserId: input.ownerId,
            reason: cfgRow.override_reason ?? null,
          }
        : null,
      nowMs
    );

    if (!safetyGate.chargingAllowed || Boolean(cfgRow?.safety_locked) || thermalCritical) {
      blockingConditions.push(
        ...(safetyGate.blockReasons.length > 0
          ? safetyGate.blockReasons
          : [cfgRow?.safety_lock_reason || temperatureSummary.thermalRestrictionReason || 'Safety restriction active.'])
      );
    }
    if (!isConnected) {
      blockingConditions.push('Charger controller is currently offline.');
    }
    if (targetDisconnected) {
      blockingConditions.push('Target device appears disconnected from USB-C output.');
    }
    if (targetIsUnknown) {
      limitations.push(
        'Connected target device identity is unverified (UNKNOWN_DEVICE); conservative charger power limits apply.'
      );
    }
    if (trustIssues.length > 0) {
      limitations.push(...trustIssues);
    }
    if (classified.freshness !== TelemetryFreshness.FRESH) {
      limitations.push(classified.reason);
    }

    let decisionStatus: OptimizationDecisionStatus = 'READY';
    let recommendedAction: OptimizationRecommendedAction = 'HOLD_OFF';
    let estimatedDurationMinutes: number | null = null;
    let estimatedCompletionAt: string | null = null;
    let recommendedStartAt: string | null = null;
    let confidenceLevel: AdaptiveChargingDecisionDto['confidenceLevel'] =
      rateEstimate.confidenceLevel;
    let explanation = '';
    let notifyEvent:
      | 'charging_target_reached'
      | 'adaptive_charging_unavailable'
      | 'charging_delayed_by_schedule'
      | 'battery_telemetry_stale_alert'
      | 'optimization_blocked_by_safety'
      | 'overnight_target_at_risk'
      | 'optimization_plan_created'
      | null = null;

    const currentSoc =
      classified.freshness === TelemetryFreshness.FRESH ? classified.percentage : null;

    // Decision hierarchy
    if (blockingConditions.length > 0 && prefs.optimizationMode !== 'MANUAL') {
      decisionStatus = 'BLOCKED_SAFETY';
      recommendedAction = 'BLOCKED';
      confidenceLevel = 'UNAVAILABLE';
      explanation = `Charging optimization blocked: ${blockingConditions.join(' ')}`;
      notifyEvent = 'optimization_blocked_by_safety';
    } else if (prefs.optimizationMode === 'MANUAL') {
      decisionStatus = !safetyGate.chargingAllowed || thermalCritical ? 'BLOCKED_SAFETY' : 'MANUAL_MODE';
      recommendedAction =
        !safetyGate.chargingAllowed || thermalCritical ? 'BLOCKED' : 'MANUAL_PASSTHROUGH';
      explanation =
        decisionStatus === 'BLOCKED_SAFETY'
          ? `Manual charging blocked by safety protection: ${blockingConditions.join(' ')}`
          : 'Manual mode preserves direct owner ON/OFF control without requiring battery telemetry (safety protections remain active).';
      if (decisionStatus === 'BLOCKED_SAFETY') notifyEvent = 'optimization_blocked_by_safety';
    } else if (overrideEval.activeOverride && cfgRow?.override_state) {
      decisionStatus = cfgRow.override_state === 'ON' ? 'ACTIVE_CHARGING' : 'HOLD_OFF' as OptimizationDecisionStatus;
      if (decisionStatus !== 'ACTIVE_CHARGING') decisionStatus = 'READY';
      recommendedAction = cfgRow.override_state === 'ON' ? 'START_CHARGING' : 'HOLD_OFF';
      explanation = `Manual override (${cfgRow.override_state}) is active and takes priority over automatic optimization until expired or cancelled.`;
    } else if (!prefs.enabled) {
      decisionStatus = 'READY';
      recommendedAction = 'HOLD_OFF';
      explanation = 'Adaptive optimization is paused for this charger.';
    } else if (prefs.optimizationMode === 'SCHEDULE') {
      const schedOut = evaluateSchedules(schedules, nowMs);
      const nextIso = schedules
        .filter((s) => s.enabled)
        .map((s) => {
          try {
            return getNextScheduleRunIso(s, nowMs);
          } catch {
            return null;
          }
        })
        .filter((v): v is string => Boolean(v))
        .sort()[0] ?? null;

      if (schedOut.isActive) {
        decisionStatus = 'ACTIVE_CHARGING';
        recommendedAction = 'START_CHARGING';
        explanation = `Active timezone schedule "${schedOut.activeSchedule?.scheduleName ?? 'Window'}" allows charging now.`;
      } else {
        decisionStatus = 'SCHEDULED_WAIT';
        recommendedAction = 'DELAY_START';
        recommendedStartAt = nextIso;
        explanation = nextIso
          ? `Waiting for next configured schedule window at ${nextIso}.`
          : 'No enabled charging schedules are currently active.';
        notifyEvent = 'charging_delayed_by_schedule';
      }
    } else {
      // Telemetry-dependent SoC modes: STANDARD, BATTERY_LONGEVITY, FULL_CHARGE, OVERNIGHT_OPTIMIZATION
      const hasValidFreshSoc =
        currentSoc !== null &&
        telemetrySourceCategory !== 'UNAVAILABLE' &&
        (telemetrySourceCategory !== 'MOBILE_LOCAL' || targetKind === 'controller_phone');

      if (!hasValidFreshSoc) {
        decisionStatus = 'BLOCKED_TELEMETRY';
        recommendedAction = 'BLOCKED';
        confidenceLevel = 'UNAVAILABLE';
        const staleDetected = classified.freshness === TelemetryFreshness.STALE;
        explanation = staleDetected
          ? 'Battery telemetry is stale (>15 min). Target-percentage automation is paused safely; manual and duration/schedule modes remain available.'
          : 'Trustworthy target-device battery telemetry is unavailable. Automatic target-percentage decisions cannot run safely; use Manual or timer-based schedules.';
        notifyEvent = staleDetected ? 'battery_telemetry_stale_alert' : 'adaptive_charging_unavailable';
      } else {
        // Compute deterministic charging duration if rate is available
        const deltaPct = Math.max(0, effectiveTargetPct - currentSoc);
        if (rateEstimate.status === 'AVAILABLE' && rateEstimate.estimatedRatePctPerHour && deltaPct > 0) {
          estimatedDurationMinutes = Math.max(
            1,
            Math.ceil((deltaPct / rateEstimate.estimatedRatePctPerHour) * 60)
          );
          estimatedCompletionAt = new Date(
            nowMs + estimatedDurationMinutes * 60_000
          ).toISOString();
        } else if (deltaPct === 0) {
          estimatedDurationMinutes = 0;
          estimatedCompletionAt = nowIso;
        }

        // Check daily charging window restriction
        if (!isWithinDailyWindow(prefs.dailyWindowStart, prefs.dailyWindowEnd, prefs.timezone, nowMs)) {
          decisionStatus = 'SCHEDULED_WAIT';
          recommendedAction = 'DELAY_START';
          explanation = `Charging paused outside configured daily window (${prefs.dailyWindowStart}–${prefs.dailyWindowEnd} ${prefs.timezone}).`;
          notifyEvent = 'charging_delayed_by_schedule';
        } else if (currentSoc >= effectiveTargetPct) {
          decisionStatus = 'HOLD_TARGET_REACHED';
          recommendedAction = dev.relay_state === 'ON' ? 'STOP_CHARGING' : 'HOLD_OFF';
          explanation = `Verified target battery (${currentSoc}%) reached configured ${prefs.optimizationMode} target (${effectiveTargetPct}%).`;
          notifyEvent = 'charging_target_reached';
        } else if (prefs.optimizationMode === 'OVERNIGHT_OPTIMIZATION') {
          const departureHhmm = prefs.overnightDepartureTime ?? '07:00';
          const departureIso = resolveNextDepartureIso(departureHhmm, prefs.timezone, nowMs);
          const departureMs = new Date(departureIso).getTime();

          if (rateEstimate.status === 'ESTIMATE_UNAVAILABLE' || estimatedDurationMinutes === null) {
            // Section 3D: Never delay charging if reliable estimation is unavailable!
            decisionStatus = 'ESTIMATE_UNAVAILABLE';
            recommendedAction = 'START_CHARGING';
            confidenceLevel = 'UNAVAILABLE';
            explanation =
              'ESTIMATE_UNAVAILABLE: Insufficient verified historical charging-rate samples to delay overnight start safely; charging immediately so target readiness is protected.';
            limitations.push('Adaptive overnight delay disabled until >= 2 valid charging-rate intervals are observed.');
            notifyEvent = 'adaptive_charging_unavailable';
          } else {
            const bufferMinutes = 15;
            const recStartMs = departureMs - (estimatedDurationMinutes + bufferMinutes) * 60_000;
            recommendedStartAt = new Date(Math.max(nowMs, recStartMs)).toISOString();
            const remainingMin = Math.floor((departureMs - nowMs) / 60_000);

            if (remainingMin < estimatedDurationMinutes) {
              decisionStatus = 'ACTIVE_CHARGING';
              recommendedAction = 'START_CHARGING';
              explanation = `Starting immediately: estimated ${estimatedDurationMinutes}m needed for ${effectiveTargetPct}%, with ${remainingMin}m remaining until ${departureHhmm} departure.`;
              notifyEvent = 'overnight_target_at_risk';
            } else if (nowMs < recStartMs) {
              decisionStatus = 'DELAYED_OVERNIGHT';
              recommendedAction = 'DELAY_START';
              estimatedCompletionAt = new Date(
                recStartMs + estimatedDurationMinutes * 60_000
              ).toISOString();
              explanation = `Overnight plan created: deferring start until ${recommendedStartAt} (~${estimatedDurationMinutes}m needed to reach ${effectiveTargetPct}% before ${departureHhmm} ${prefs.timezone}).`;
              notifyEvent = 'optimization_plan_created';
            } else {
              decisionStatus = 'ACTIVE_CHARGING';
              recommendedAction = 'START_CHARGING';
              explanation = `Overnight charge window active now to reach ${effectiveTargetPct}% before ${departureHhmm}.`;
            }
          }
        } else {
          // STANDARD, BATTERY_LONGEVITY, FULL_CHARGE hysteresis logic
          const startTrigger = Math.min(
            prefs.startBelowPercent,
            Math.max(0, effectiveTargetPct - prefs.hysteresisPercent)
          );
          if (dev.relay_state === 'ON') {
            decisionStatus = 'ACTIVE_CHARGING';
            recommendedAction = 'START_CHARGING';
            explanation = `Charging continues cleanly toward ${effectiveTargetPct}% (currently ${currentSoc}%, hysteresis band active).`;
          } else if (currentSoc <= startTrigger) {
            decisionStatus = 'ACTIVE_CHARGING';
            recommendedAction = 'START_CHARGING';
            explanation = `Battery (${currentSoc}%) is at or below hysteresis restart trigger (${startTrigger}%); starting charge toward ${effectiveTargetPct}%.`;
          } else {
            decisionStatus = 'HOLD_TARGET_REACHED';
            recommendedAction = 'HOLD_OFF';
            explanation = `Hysteresis hold: battery (${currentSoc}%) is above restart threshold (${prefs.startBelowPercent}%) and below target (${effectiveTargetPct}%).`;
          }
        }
      }
    }

    const decisionBucket = Math.floor(nowMs / 300_000);
    const decisionKey = `${prefs.optimizationMode}:${decisionStatus}:${recommendedAction}:${decisionBucket}`;
    const decision: AdaptiveChargingDecisionDto = {
      deviceId: input.deviceId,
      targetDeviceName,
      targetProfileId: activeProfileId,
      optimizationMode: prefs.optimizationMode,
      decisionStatus,
      recommendedAction,
      targetPercent: effectiveTargetPct,
      currentBatteryPercent: currentSoc,
      telemetrySource: telemetrySourceCategory,
      telemetryFreshness: classified.freshness,
      estimatedDurationMinutes,
      estimatedCompletionAt,
      recommendedStartAt,
      confidenceLevel,
      dataSources,
      limitations: Array.from(new Set(limitations)),
      blockingConditions,
      explanation,
      commandDispatched: false,
      decisionTimestamp: nowIso,
    };

    // Execute safely through existing command-delivery pipeline if requested (never direct relay write!)
    let commandIdentifier: string | null = null;
    if (input.executeDecision && !overrideEval.activeOverride) {
      const cmdType =
        recommendedAction === 'START_CHARGING' && dev.relay_state !== 'ON'
          ? 'POWER_ON'
          : (recommendedAction === 'STOP_CHARGING' || recommendedAction === 'HOLD_OFF' || recommendedAction === 'DELAY_START') &&
            dev.relay_state === 'ON'
          ? 'POWER_OFF'
          : null;

      if (cmdType && safetyGate.chargingAllowed && !thermalCritical && isConnected) {
        // Check idempotent decision claim first
        const existingClaim = await safeQ(async () => {
          const r = await admin
            .from('charging_optimization_decisions')
            .select('id, command_dispatched')
            .eq('device_id', input.deviceId)
            .eq('decision_key', decisionKey)
            .maybeSingle();
          return (r?.data as Record<string, unknown> | null) ?? null;
        }, null);

        if (!existingClaim) {
          commandIdentifier = `opt_${input.deviceId.slice(0, 8)}_${decisionBucket}`;
          await deviceCommandDeliveryService.dispatchRemoteCommand(
            {
              deviceId: input.deviceId,
              ownerId: input.ownerId,
              commandType: cmdType,
              payload: {
                source: 'adaptive_optimization',
                optimizationMode: prefs.optimizationMode,
                targetPercent: effectiveTargetPct,
                decisionStatus,
              },
              commandIdentifier,
              onDuplicate: 'return_existing',
            },
            nowMs
          );
          decision.commandDispatched = true;
        }
      }
    }

    // Persist assessment & audit records best-effort
    if (input.persistArtifacts !== false) {
      try {
        await admin.from('charging_optimization_decisions').insert({
          device_id: input.deviceId,
          owner_id: input.ownerId,
          target_profile_id: activeProfileId,
          decision_key: decisionKey,
          optimization_mode: prefs.optimizationMode,
          decision_status: decisionStatus,
          recommended_action: recommendedAction,
          target_percent: effectiveTargetPct,
          current_battery_percent: currentSoc,
          telemetry_source: telemetrySourceCategory,
          telemetry_freshness: classified.freshness,
          estimated_duration_minutes: estimatedDurationMinutes,
          estimated_completion_at: estimatedCompletionAt,
          recommended_start_at: recommendedStartAt,
          confidence_level: confidenceLevel,
          data_sources: dataSources,
          limitations: decision.limitations,
          blocking_conditions: blockingConditions,
          explanation,
          command_dispatched: Boolean(decision.commandDispatched),
          command_identifier: commandIdentifier,
        });
      } catch {
        // Duplicate decision_key or mock DB skip cleanly
      }

      try {
        await admin.from('charging_rate_estimates').insert({
          device_id: input.deviceId,
          owner_id: input.ownerId,
          target_profile_id: activeProfileId,
          status: rateEstimate.status,
          estimated_rate_pct_per_hour: rateEstimate.estimatedRatePctPerHour,
          sample_count: rateEstimate.sampleCount,
          confidence_level: rateEstimate.confidenceLevel,
          measured_electrical_power_w: rateEstimate.measuredElectricalPowerW,
          negotiated_power_w: rateEstimate.negotiatedPowerW,
          verified_max_power_w: rateEstimate.verifiedMaxPowerW,
          assumptions: rateEstimate.assumptions,
          limitations: rateEstimate.limitations,
          computed_at: nowIso,
        });
      } catch {
        // Non-blocking audit
      }

      if (insights.length > 0) {
        try {
          await admin.from('battery_longevity_insights').insert(
            insights.map((i) => ({
              device_id: input.deviceId,
              owner_id: input.ownerId,
              target_profile_id: activeProfileId,
              insight_code: i.insightCode,
              severity: i.severity,
              title: i.title,
              observation: i.observation,
              recommendation: i.recommendation,
              is_informational_only: true,
            }))
          );
        } catch {
          // Non-blocking audit
        }
      }
    }

    // Dispatch deduplicated notification if state warranting notification occurred
    if (notifyEvent) {
      await notificationDispatcherService
        .dispatch({
          userId: input.ownerId,
          deviceId: input.deviceId,
          deviceName: String(dev.device_name),
          eventType: notifyEvent,
          sourceEventId: `opt_evt_${input.deviceId}_${notifyEvent}_${decisionStatus}_${effectiveTargetPct}`,
          message: explanation,
          metadata: {
            optimizationMode: prefs.optimizationMode,
            decisionStatus,
            targetPercent: effectiveTargetPct,
            currentBatteryPercent: currentSoc,
          },
        })
        .catch(() => undefined);
    }

    const overview: ChargingOptimizationOverviewDto = {
      deviceId: input.deviceId,
      deviceName: String(dev.device_name),
      isOnline: isConnected,
      relayState: String(dev.relay_state ?? 'UNKNOWN'),
      activeSessionId: activeSessionRow?.id ? String(activeSessionRow.id) : null,
      preferences: prefs,
      decision,
      rateEstimate,
      temperature: temperatureSummary,
      insights,
      analytics,
      healthAndCycleDisclaimer: HEALTH_AND_CYCLE_DISCLAIMER,
    };

    return { overview };
  },

  async getOverview(auth: AuthenticatedUserContext, deviceId: string) {
    const res = await this.evaluateOptimizationForDevice({
      deviceId,
      ownerId: auth.userId,
      persistArtifacts: false,
    });
    return res.overview;
  },

  async updatePreferences(
    auth: AuthenticatedUserContext,
    deviceId: string,
    rawBody: Record<string, unknown>,
    nowMs = Date.now()
  ) {
    const parsed = updateOptimizationPreferenceSchema.parse(rawBody);
    const admin = createSupabaseAdminClient();

    const { data: dev } = await admin
      .from('devices')
      .select('id, owner_id, target_device_kind')
      .eq('id', deviceId)
      .eq('owner_id', auth.userId)
      .is('deleted_at', null)
      .maybeSingle();

    if (!dev) {
      throw new ApiError(404, 'DEVICE_NOT_FOUND', 'Device not found for your account.');
    }

    if (parsed.targetProfileId) {
      const { data: prof } = await admin
        .from('target_device_profiles')
        .select('id')
        .eq('id', parsed.targetProfileId)
        .eq('owner_id', auth.userId)
        .maybeSingle();
      if (!prof) {
        throw new ApiError(403, 'FORBIDDEN', 'Target profile does not belong to your account.');
      }
    }

    const { data: existingRow } = await admin
      .from('charging_optimization_preferences')
      .select('*')
      .eq('device_id', deviceId)
      .maybeSingle();

    const current = mapPreferenceRow(deviceId, existingRow as Record<string, unknown> | null);
    const nextPrefs: ChargingOptimizationPreferenceDto = {
      ...current,
      targetProfileId:
        parsed.targetProfileId !== undefined ? parsed.targetProfileId : current.targetProfileId,
      enabled: parsed.enabled !== undefined ? parsed.enabled : current.enabled,
      optimizationMode:
        parsed.optimizationMode !== undefined ? parsed.optimizationMode : current.optimizationMode,
      startBelowPercent:
        parsed.startBelowPercent !== undefined
          ? parsed.startBelowPercent
          : current.startBelowPercent,
      stopAtPercent:
        parsed.stopAtPercent !== undefined ? parsed.stopAtPercent : current.stopAtPercent,
      minRestartThresholdPercent:
        parsed.minRestartThresholdPercent !== undefined
          ? parsed.minRestartThresholdPercent
          : current.minRestartThresholdPercent,
      maxTargetPercent:
        parsed.maxTargetPercent !== undefined
          ? parsed.maxTargetPercent
          : current.maxTargetPercent,
      fullChargeRequested:
        parsed.fullChargeRequested !== undefined
          ? parsed.fullChargeRequested
          : current.fullChargeRequested,
      hysteresisPercent:
        parsed.hysteresisPercent !== undefined
          ? parsed.hysteresisPercent
          : current.hysteresisPercent,
      maxChargingDurationMinutes:
        parsed.maxChargingDurationMinutes !== undefined
          ? parsed.maxChargingDurationMinutes
          : current.maxChargingDurationMinutes,
      overnightDepartureTime:
        parsed.overnightDepartureTime !== undefined
          ? parsed.overnightDepartureTime
          : current.overnightDepartureTime,
      dailyWindowStart:
        parsed.dailyWindowStart !== undefined
          ? parsed.dailyWindowStart
          : current.dailyWindowStart,
      dailyWindowEnd:
        parsed.dailyWindowEnd !== undefined ? parsed.dailyWindowEnd : current.dailyWindowEnd,
      timezone: parsed.timezone !== undefined ? parsed.timezone : current.timezone,
      preferenceVersion: current.preferenceVersion + 1,
      updatedAt: new Date(nowMs).toISOString(),
    };

    validatePreferenceConstraints(nextPrefs);

    // Reject syncing AUTO_SOC automation if trustworthy target-device battery telemetry is unavailable
    if (
      parsed.syncAutomationMode &&
      nextPrefs.optimizationMode !== 'MANUAL' &&
      nextPrefs.optimizationMode !== 'SCHEDULE'
    ) {
      const telemetrySvc = new (await import('./battery-telemetry.service.js')).SupabaseBatteryTelemetryService(
        admin
      );
      const reading = await telemetrySvc.getLatestReading(
        deviceId,
        (dev as { target_device_kind?: string | null }).target_device_kind
      );
      const cls = telemetrySvc.classifyReading(reading, nowMs);
      if (cls.freshness !== TelemetryFreshness.FRESH || cls.sourceCategory === 'UNAVAILABLE') {
        throw new ApiError(
          422,
          'TARGET_TELEMETRY_UNAVAILABLE',
          'AUTO_SOC / battery-target automation cannot be activated while verified target-device battery telemetry is unavailable or stale.'
        );
      }
    }

    const dbPayload = {
      device_id: deviceId,
      owner_id: auth.userId,
      target_profile_id: nextPrefs.targetProfileId,
      enabled: nextPrefs.enabled,
      optimization_mode: nextPrefs.optimizationMode,
      start_below_percent: nextPrefs.startBelowPercent,
      stop_at_percent: nextPrefs.stopAtPercent,
      min_restart_threshold_percent: nextPrefs.minRestartThresholdPercent,
      max_target_percent: nextPrefs.maxTargetPercent,
      full_charge_requested: nextPrefs.fullChargeRequested,
      hysteresis_percent: nextPrefs.hysteresisPercent,
      max_charging_duration_minutes: nextPrefs.maxChargingDurationMinutes,
      overnight_departure_time: nextPrefs.overnightDepartureTime,
      daily_window_start: nextPrefs.dailyWindowStart,
      daily_window_end: nextPrefs.dailyWindowEnd,
      timezone: nextPrefs.timezone,
      preference_version: nextPrefs.preferenceVersion,
      updated_at: nextPrefs.updatedAt,
    };

    if (existingRow) {
      await admin
        .from('charging_optimization_preferences')
        .update(dbPayload)
        .eq('device_id', deviceId);
    } else {
      await admin.from('charging_optimization_preferences').insert(dbPayload);
    }

    // Keep base automation config synchronized cleanly when requested
    if (parsed.syncAutomationMode) {
      const targetMode =
        nextPrefs.optimizationMode === 'MANUAL'
          ? AutomationMode.MANUAL_OFF
          : nextPrefs.optimizationMode === 'SCHEDULE'
          ? AutomationMode.SCHEDULE
          : AutomationMode.AUTO_SOC;
      await admin
        .from('charging_configurations')
        .update({
          charging_mode: targetMode,
          start_percentage: nextPrefs.startBelowPercent,
          stop_percentage:
            nextPrefs.optimizationMode === 'FULL_CHARGE' || nextPrefs.fullChargeRequested
              ? 100
              : Math.min(nextPrefs.stopAtPercent, nextPrefs.maxTargetPercent),
          duration_minutes: nextPrefs.maxChargingDurationMinutes,
          updated_at: nextPrefs.updatedAt,
        })
        .eq('device_id', deviceId)
        .eq('enabled', true);
    }

    const evaluated = await this.evaluateOptimizationForDevice({
      deviceId,
      ownerId: auth.userId,
      persistArtifacts: true,
      nowMs,
    });

    return {
      preferences: evaluated.overview.preferences,
      decision: evaluated.overview.decision,
    };
  },

  async listDecisions(
    auth: AuthenticatedUserContext,
    deviceId: string,
    query: Record<string, unknown>
  ) {
    const { limit, from, to } = parsePagination(query);
    const { data, count, error } = await auth.supabase
      .from('charging_optimization_decisions')
      .select('*', { count: 'exact' })
      .eq('device_id', deviceId)
      .order('created_at', { ascending: false })
      .range(from, to);

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to list optimization decisions.');
    }

    return {
      items: (data ?? []).slice(0, limit).map((row) => ({
        id: String(row.id),
        deviceId: String(row.device_id),
        targetDeviceName: 'Connected Target',
        targetProfileId: (row.target_profile_id as string | null) ?? null,
        optimizationMode: String(row.optimization_mode) as ChargingOptimizationMode,
        decisionStatus: String(row.decision_status) as OptimizationDecisionStatus,
        recommendedAction: String(row.recommended_action) as OptimizationRecommendedAction,
        targetPercent: numOrNull(row.target_percent),
        currentBatteryPercent: numOrNull(row.current_battery_percent),
        telemetrySource: (row.telemetry_source as BatterySourceCategory) ?? 'UNAVAILABLE',
        telemetryFreshness: String(row.telemetry_freshness ?? 'UNAVAILABLE'),
        estimatedDurationMinutes: numOrNull(row.estimated_duration_minutes),
        estimatedCompletionAt: (row.estimated_completion_at as string | null) ?? null,
        recommendedStartAt: (row.recommended_start_at as string | null) ?? null,
        confidenceLevel:
          (row.confidence_level as AdaptiveChargingDecisionDto['confidenceLevel']) ??
          'UNAVAILABLE',
        dataSources: Array.isArray(row.data_sources) ? row.data_sources.map(String) : [],
        limitations: Array.isArray(row.limitations) ? row.limitations.map(String) : [],
        blockingConditions: Array.isArray(row.blocking_conditions)
          ? row.blocking_conditions.map(String)
          : [],
        explanation: String(row.explanation ?? ''),
        commandDispatched: Boolean(row.command_dispatched),
        decisionTimestamp: String(row.created_at),
      })),
      total: count ?? null,
    };
  },

  async setProfileOptimizationEnabled(
    auth: AuthenticatedUserContext,
    deviceId: string,
    input: { targetProfileId: string | null; enabled: boolean }
  ) {
    const res = await this.updatePreferences(auth, deviceId, {
      targetProfileId: input.targetProfileId,
      enabled: input.enabled,
    });
    return {
      enabled: res.preferences.enabled,
      targetProfileId: res.preferences.targetProfileId,
      preferences: res.preferences,
    };
  },
};
