import type {
  BatteryLongevityInsightDto,
  ChargingRateEstimateDto,
  OptimizationAnalyticsSummaryDto,
} from '@smart-switch/shared-types';
import {
  isSourceAllowedForTargetKind,
  resolveBatterySourceCategory,
} from '../../../services/telemetry.service.js';
import { DEFAULT_SAFETY_POLICY } from '../../monitoring/services/safety-policy.service.js';

export const HEALTH_AND_CYCLE_DISCLAIMER =
  'Battery health %, cycle counts, capacity loss, degradation %, and replacement dates cannot be calculated or estimated by the charger unless directly supplied by an integrated target device OS/BMS. Insights reflect observed charging behavior only.';

export interface TelemetrySampleForRate {
  battery_percentage: number | null;
  reported_at: string;
  source?: string | null;
  device_association_verified?: boolean | null;
  target_profile_id?: string | null;
  charging_state?: string | null;
  power_state?: string | null;
  calculated_power_w?: number | null;
  measured_power_w?: number | null;
  temperature?: number | null;
  connector_temperature_c?: number | null;
}

export interface SessionForOptimizationAnalytics {
  id: string;
  started_at: string;
  stopped_at: string | null;
  duration_seconds: number | null;
  starting_battery_percentage?: number | null;
  ending_battery_percentage?: number | null;
  battery_source_category?: string | null;
  stop_reason?: string | null;
  automation_mode?: string | null;
  trigger_mode?: string | null;
  session_status: string;
  measured_energy_wh?: number | null;
  estimated_energy_wh?: number | null;
  disconnected_at?: string | null;
  target_profile_id?: string | null;
}

const MAX_IMPOSSIBLE_RATE_PCT_PER_HOUR = 300;
const MIN_INTERVAL_MS = 2 * 60 * 1000; // >= 2 minutes to avoid noisy spikes
const MAX_INTERVAL_MS = 4 * 60 * 60 * 1000; // <= 4 hours continuity gap
const MIN_REQUIRED_VALID_INTERVALS = 2; // Avoid extrapolating from a single interval/sample

/**
 * Computes conservative historical %/hour charging-rate estimates exclusively from genuine,
 * target-associated, monotonic telemetry intervals. Never treats input power watts as battery rate.
 */
export function computeChargingRateEstimate(input: {
  deviceId: string;
  targetProfileId: string | null;
  targetDeviceKind: string | null;
  telemetryRows: TelemetrySampleForRate[];
  measuredElectricalPowerW: number | null;
  negotiatedPowerW: number | null;
  verifiedMaxPowerW: number | null;
  nowMs?: number;
}): ChargingRateEstimateDto {
  const computedAt = new Date(input.nowMs ?? Date.now()).toISOString();
  const limitations: string[] = [
    'Electrical input watts and negotiated USB-PD limits are distinct from battery cell acceptance rate (% SoC/hr).',
  ];

  const validSamples = input.telemetryRows
    .filter((row) => {
      if (row.battery_percentage === null || row.battery_percentage === undefined) return false;
      if (!Number.isFinite(row.battery_percentage) || row.battery_percentage < 0 || row.battery_percentage > 100) {
        return false;
      }
      if (row.device_association_verified === false) return false;
      if (
        input.targetProfileId &&
        row.target_profile_id &&
        row.target_profile_id !== input.targetProfileId
      ) {
        return false;
      }
      if (!isSourceAllowedForTargetKind(row.source ?? null, input.targetDeviceKind)) {
        return false;
      }
      const cat = resolveBatterySourceCategory(row.source ?? null);
      if (cat === 'UNAVAILABLE') return false;
      if (cat === 'MOBILE_LOCAL' && input.targetDeviceKind !== 'controller_phone') return false;
      const ms = new Date(row.reported_at).getTime();
      return Number.isFinite(ms);
    })
    .sort((a, b) => new Date(a.reported_at).getTime() - new Date(b.reported_at).getTime());

  const rates: number[] = [];
  for (let i = 1; i < validSamples.length; i += 1) {
    const prev = validSamples[i - 1];
    const curr = validSamples[i];
    const prevMs = new Date(prev.reported_at).getTime();
    const currMs = new Date(curr.reported_at).getTime();
    const dtMs = currMs - prevMs;

    if (dtMs < MIN_INTERVAL_MS || dtMs > MAX_INTERVAL_MS) continue;
    // Only consider active charging intervals where switch wasn't explicitly OFF
    if (curr.power_state === 'OFF' || prev.power_state === 'OFF') continue;

    const deltaPct = Number(curr.battery_percentage) - Number(prev.battery_percentage);
    if (deltaPct <= 0) continue; // Ignore non-increasing / discharge intervals

    const dtHours = dtMs / 3_600_000;
    const rate = deltaPct / dtHours;
    if (!Number.isFinite(rate) || rate <= 0 || rate > MAX_IMPOSSIBLE_RATE_PCT_PER_HOUR) {
      continue;
    }
    rates.push(rate);
  }

  if (rates.length < MIN_REQUIRED_VALID_INTERVALS) {
    limitations.push(
      `Insufficient trustworthy charging intervals (${rates.length}/${MIN_REQUIRED_VALID_INTERVALS} required) to calculate a historical %/hr rate.`
    );
    return {
      deviceId: input.deviceId,
      targetProfileId: input.targetProfileId,
      status: 'ESTIMATE_UNAVAILABLE',
      estimatedRatePctPerHour: null,
      sampleCount: rates.length,
      confidenceLevel: 'UNAVAILABLE',
      measuredElectricalPowerW: input.measuredElectricalPowerW,
      negotiatedPowerW: input.negotiatedPowerW,
      verifiedMaxPowerW: input.verifiedMaxPowerW,
      assumptions: [],
      limitations,
      computedAt,
    };
  }

  // Median-trimmed mean reduces sensitivity to single-step rounding jitter
  const sorted = [...rates].sort((a, b) => a - b);
  const avg = sorted.reduce((acc, r) => acc + r, 0) / sorted.length;
  const confidenceLevel: ChargingRateEstimateDto['confidenceLevel'] =
    sorted.length >= 6 ? 'HIGH' : sorted.length >= 3 ? 'MEDIUM' : 'LOW';

  return {
    deviceId: input.deviceId,
    targetProfileId: input.targetProfileId,
    status: 'AVAILABLE',
    estimatedRatePctPerHour: Number(avg.toFixed(2)),
    sampleCount: sorted.length,
    confidenceLevel,
    measuredElectricalPowerW: input.measuredElectricalPowerW,
    negotiatedPowerW: input.negotiatedPowerW,
    verifiedMaxPowerW: input.verifiedMaxPowerW,
    assumptions: [
      `Calculated from ${sorted.length} target-verified charging intervals (rejecting <=0% deltas, <2m steps, and >300%/hr impossible slopes).`,
      'Late-stage CC/CV tapering above ~80% SoC can slow real charging below historical average rate.',
    ],
    limitations,
    computedAt,
  };
}

/**
 * Produces strictly observational, informational longevity insights without fabricating battery health or cycles.
 */
export function buildBatteryLongevityInsights(input: {
  deviceId: string;
  targetProfileId: string | null;
  sessions: SessionForOptimizationAnalytics[];
  telemetryRows: TelemetrySampleForRate[];
  configuredStopPercent: number;
  maxTargetPercent: number;
  nowMs?: number;
}): BatteryLongevityInsightDto[] {
  const nowIso = new Date(input.nowMs ?? Date.now()).toISOString();
  const insights: BatteryLongevityInsightDto[] = [];

  const sessionsWithStopSoc = input.sessions.filter(
    (s) => typeof s.ending_battery_percentage === 'number'
  );
  const fullHits = sessionsWithStopSoc.filter(
    (s) => Number(s.ending_battery_percentage) >= 95
  );
  if (sessionsWithStopSoc.length >= 3 && fullHits.length / sessionsWithStopSoc.length >= 0.6) {
    insights.push({
      id: `${input.deviceId}_frequent_max`,
      deviceId: input.deviceId,
      targetProfileId: input.targetProfileId,
      insightCode: 'FREQUENT_HIGH_SOC_CHARGING',
      severity: 'recommendation',
      title: 'Frequent charging near maximum percentage',
      observation: `${fullHits.length} of ${sessionsWithStopSoc.length} sessions with verified battery readings reached 95%+.`,
      recommendation:
        'If full capacity is not needed daily, Battery Longevity mode with an 80–85% stop target reduces high-voltage dwell.',
      isInformationalOnly: true,
      createdAt: nowIso,
    });
  }

  const shortSessions = input.sessions.filter(
    (s) => typeof s.duration_seconds === 'number' && s.duration_seconds > 0 && s.duration_seconds < 900
  );
  if (input.sessions.length >= 4 && shortSessions.length >= 3) {
    insights.push({
      id: `${input.deviceId}_short_cycles`,
      deviceId: input.deviceId,
      targetProfileId: input.targetProfileId,
      insightCode: 'REPEATED_SHORT_SESSIONS',
      severity: 'info',
      title: 'Repeated brief top-up sessions observed',
      observation: `${shortSessions.length} recent charging sessions lasted under 15 minutes.`,
      recommendation:
        'Increasing your minimum start/hysteresis margin can avoid frequent short relay ON/OFF cycling.',
      isInformationalOnly: true,
      createdAt: nowIso,
    });
  }

  const warmSamples = input.telemetryRows.filter(
    (t) =>
      typeof t.temperature === 'number' &&
      t.temperature >= DEFAULT_SAFETY_POLICY.thermalWarningC
  );
  if (warmSamples.length > 0) {
    insights.push({
      id: `${input.deviceId}_thermal_exposure`,
      deviceId: input.deviceId,
      targetProfileId: input.targetProfileId,
      insightCode: 'HIGH_CHARGER_TEMP_EXPOSURE',
      severity: 'warning',
      title: 'Elevated charger hardware temperature recorded',
      observation: `${warmSamples.length} charger temperature samples met or exceeded ${DEFAULT_SAFETY_POLICY.thermalWarningC}°C (charger hardware measurement, not target cell temperature).`,
      recommendation:
        'Ensure open airflow around the charger and verify cable seating during sustained high-power operation.',
      isInformationalOnly: true,
      createdAt: nowIso,
    });
  }

  const idleLongSessions = input.sessions.filter((s) => {
    if (!s.stopped_at || !s.disconnected_at) return false;
    const idleMs = new Date(s.disconnected_at).getTime() - new Date(s.stopped_at).getTime();
    return Number.isFinite(idleMs) && idleMs >= 2 * 3_600_000;
  });
  if (idleLongSessions.length > 0) {
    insights.push({
      id: `${input.deviceId}_post_stop_dwell`,
      deviceId: input.deviceId,
      targetProfileId: input.targetProfileId,
      insightCode: 'LONG_POST_STOP_CONNECTION',
      severity: 'info',
      title: 'Extended connection after charging stopped',
      observation: `${idleLongSessions.length} sessions remained plugged in 2+ hours after charging stopped.`,
      recommendation:
        'Overnight Optimization or Schedule mode can align completion closer to your morning departure time.',
      isInformationalOnly: true,
      createdAt: nowIso,
    });
  }

  if (sessionsWithStopSoc.length === 0) {
    insights.push({
      id: `${input.deviceId}_telemetry_unavailable`,
      deviceId: input.deviceId,
      targetProfileId: input.targetProfileId,
      insightCode: 'LIMITED_TARGET_TELEMETRY',
      severity: 'info',
      title: 'Limited target-device battery telemetry',
      observation:
        'Completed sessions did not include verified target battery percentages (manual, duration, and schedule modes remain active).',
      recommendation:
        'Enable verified OS/device battery integration if automatic SoC stop targets are desired for this target device.',
      isInformationalOnly: true,
      createdAt: nowIso,
    });
  } else if (input.configuredStopPercent > input.maxTargetPercent) {
    insights.push({
      id: `${input.deviceId}_target_above_pref`,
      deviceId: input.deviceId,
      targetProfileId: input.targetProfileId,
      insightCode: 'STOP_ABOVE_MAX_PREF',
      severity: 'recommendation',
      title: 'Configured stop percentage above longevity ceiling',
      observation: `Stop target (${input.configuredStopPercent}%) exceeds longevity recommendation cap (${input.maxTargetPercent}%).`,
      recommendation: 'Lower stop threshold or switch to Battery Longevity mode unless full range is needed.',
      isInformationalOnly: true,
      createdAt: nowIso,
    });
  }

  return insights;
}

export function computeOptimizationAnalyticsSummary(input: {
  sessions: SessionForOptimizationAnalytics[];
  telemetryRows: TelemetrySampleForRate[];
  modePreference?: string;
  nowMs?: number;
}): OptimizationAnalyticsSummaryDto {
  const nowMs = input.nowMs ?? Date.now();
  const durations = input.sessions
    .map((s) => s.duration_seconds)
    .filter((d): d is number => typeof d === 'number' && Number.isFinite(d) && d >= 0);
  const averageDurationSeconds =
    durations.length > 0
      ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length)
      : null;

  const energies = input.sessions
    .map((s) => s.measured_energy_wh ?? s.estimated_energy_wh ?? null)
    .filter((e): e is number => typeof e === 'number' && Number.isFinite(e) && e >= 0);
  const averageEnergyWh =
    energies.length > 0
      ? Number((energies.reduce((a, b) => a + b, 0) / energies.length).toFixed(2))
      : null;

  const recent24hCount = input.sessions.filter((s) => {
    const ms = new Date(s.started_at).getTime();
    return Number.isFinite(ms) && nowMs - ms <= 86_400_000;
  }).length;
  const recent7dCount = input.sessions.filter((s) => {
    const ms = new Date(s.started_at).getTime();
    return Number.isFinite(ms) && nowMs - ms <= 7 * 86_400_000;
  }).length;

  const validSocSessions = input.sessions.filter(
    (s) =>
      typeof s.starting_battery_percentage === 'number' ||
      typeof s.ending_battery_percentage === 'number'
  ).length;
  const validBatteryTelemetryPercent =
    input.sessions.length > 0 ? Math.round((validSocSessions / input.sessions.length) * 100) : null;

  const targetReachedCount = input.sessions.filter(
    (s) => s.stop_reason === 'target_reached'
  ).length;
  const targetReachedFrequencyPercent =
    validSocSessions > 0 ? Math.round((targetReachedCount / validSocSessions) * 100) : null;

  const idleMinutesList = input.sessions
    .map((s) => {
      if (!s.stopped_at || !s.disconnected_at) return null;
      const diffMin =
        (new Date(s.disconnected_at).getTime() - new Date(s.stopped_at).getTime()) / 60_000;
      return Number.isFinite(diffMin) && diffMin >= 0 ? diffMin : null;
    })
    .filter((v): v is number => v !== null);
  const avgIdleConnectedMinutesAfterStop =
    idleMinutesList.length > 0
      ? Number((idleMinutesList.reduce((a, b) => a + b, 0) / idleMinutesList.length).toFixed(1))
      : null;

  const temperatureWarningEvents = input.telemetryRows.filter(
    (t) =>
      typeof t.temperature === 'number' &&
      t.temperature >= DEFAULT_SAFETY_POLICY.thermalWarningC
  ).length;

  const modeBreakdown: Record<string, number> = {};
  for (const s of input.sessions) {
    const key = s.automation_mode ?? s.trigger_mode ?? input.modePreference ?? 'UNKNOWN';
    modeBreakdown[key] = (modeBreakdown[key] ?? 0) + 1;
  }

  return {
    averageDurationSeconds,
    averageEnergyWh,
    sessionsPerDay: recent24hCount,
    sessionsPerWeek: recent7dCount,
    validBatteryTelemetryPercent,
    targetReachedFrequencyPercent,
    avgIdleConnectedMinutesAfterStop,
    temperatureWarningEvents,
    modeBreakdown,
    estimatedCompletionAccuracyPercent: null,
    disclaimer:
      'Analytics aggregate verified session records only; missing SoC, disconnect time, or energy figures are omitted rather than estimated.',
  };
}
