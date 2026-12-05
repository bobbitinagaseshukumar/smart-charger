import { AUTOMATION_CONSTANTS } from '../domain/automation.rules.js';
import { TelemetryFreshness } from '../domain/automation.enums.js';
import type {
  BatteryTelemetryInput,
  DesiredChargingState,
  StaleTelemetryPolicy,
  TelemetryClassification,
  ThresholdConfig,
} from '../domain/automation.types.js';
import { validateThresholdPair } from '../domain/automation.validation.js';
import { resolveBatterySourceCategory } from '../../../services/telemetry.service.js';

export function classifyBatteryTelemetry(
  telemetry: BatteryTelemetryInput,
  nowMs: number
): TelemetryClassification {
  const sourceCategory = telemetry.source ? resolveBatterySourceCategory(telemetry.source) : 'UNAVAILABLE';
  if (telemetry.percentage === null || telemetry.percentage === undefined || !telemetry.reportedAt) {
    return {
      freshness: TelemetryFreshness.UNAVAILABLE,
      percentage: null,
      reportedAt: null,
      reason: 'No verified battery percentage reading is available for this device.',
      source: telemetry.source ?? null,
      sourceCategory: 'UNAVAILABLE',
    };
  }

  if (
    typeof telemetry.percentage !== 'number' ||
    !Number.isFinite(telemetry.percentage) ||
    telemetry.percentage < 0 ||
    telemetry.percentage > 100
  ) {
    return {
      freshness: TelemetryFreshness.INVALID,
      percentage: null,
      reportedAt: telemetry.reportedAt,
      reason: `Rejected invalid battery percentage (${String(telemetry.percentage)}).`,
      source: telemetry.source ?? null,
      sourceCategory,
    };
  }

  const reportedMs = new Date(telemetry.reportedAt).getTime();
  if (!Number.isFinite(reportedMs)) {
    return {
      freshness: TelemetryFreshness.INVALID,
      percentage: null,
      reportedAt: telemetry.reportedAt,
      reason: 'Battery telemetry timestamp is not a valid ISO-8601 date.',
      source: telemetry.source ?? null,
      sourceCategory,
    };
  }

  if (reportedMs > nowMs + AUTOMATION_CONSTANTS.MAX_FUTURE_CLOCK_SKEW_MS) {
    return {
      freshness: TelemetryFreshness.INVALID,
      percentage: null,
      reportedAt: telemetry.reportedAt,
      reason: 'Battery telemetry timestamp is ahead of server clock beyond allowed skew.',
      source: telemetry.source ?? null,
      sourceCategory,
    };
  }

  if (telemetry.lastAcceptedReportedAt) {
    const lastMs = new Date(telemetry.lastAcceptedReportedAt).getTime();
    if (Number.isFinite(lastMs) && reportedMs < lastMs) {
      return {
        freshness: TelemetryFreshness.OUT_OF_ORDER,
        percentage: telemetry.percentage,
        reportedAt: telemetry.reportedAt,
        reason: 'Ignored out-of-order battery reading older than latest accepted reading.',
        source: telemetry.source ?? null,
        sourceCategory,
      };
    }
  }

  if (nowMs - reportedMs > AUTOMATION_CONSTANTS.TELEMETRY_FRESH_WINDOW_MS) {
    return {
      freshness: TelemetryFreshness.STALE,
      percentage: telemetry.percentage,
      reportedAt: telemetry.reportedAt,
      reason: 'Device battery telemetry has exceeded the 15-minute freshness window.',
      source: telemetry.source ?? null,
      sourceCategory,
    };
  }

  return {
    freshness: TelemetryFreshness.FRESH,
    percentage: Math.round(telemetry.percentage),
    reportedAt: telemetry.reportedAt,
    reason: 'Fresh verified device battery reading available.',
    source: telemetry.source ?? null,
    sourceCategory,
  };
}

export interface ThresholdEvaluationOutput {
  desiredState: DesiredChargingState;
  canDecide: boolean;
  telemetry: TelemetryClassification;
  reason: string;
}

export function evaluateBatteryThreshold(input: {
  thresholds: ThresholdConfig;
  previousDecision: DesiredChargingState;
  telemetry: BatteryTelemetryInput;
  staleTelemetryPolicy?: StaleTelemetryPolicy;
  nowMs?: number;
}): ThresholdEvaluationOutput {
  validateThresholdPair(input.thresholds.startPercentage, input.thresholds.stopPercentage);
  const nowMs = input.nowMs ?? Date.now();
  const classification = classifyBatteryTelemetry(input.telemetry, nowMs);

  if (classification.freshness !== TelemetryFreshness.FRESH || classification.percentage === null) {
    if (
      classification.freshness === TelemetryFreshness.STALE &&
      input.staleTelemetryPolicy === 'KEEP_LAST_SAFE_STATE'
    ) {
      return {
        desiredState: input.previousDecision,
        canDecide: true,
        telemetry: classification,
        reason: `Phone telemetry is stale; preserving last safe state (${input.previousDecision}) per fallback policy.`,
      };
    }

    return {
      desiredState: 'OFF',
      canDecide: false,
      telemetry: classification,
      reason: `Threshold automation cannot authorize charging (${input.staleTelemetryPolicy ?? 'PAUSE_AUTOMATION'}): ${classification.reason}`,
    };
  }

  const soc = classification.percentage;
  if (soc <= input.thresholds.startPercentage) {
    return {
      desiredState: 'ON',
      canDecide: true,
      telemetry: classification,
      reason: `Battery at ${soc}% is at or below start threshold (${input.thresholds.startPercentage}%).`,
    };
  }

  if (soc >= input.thresholds.stopPercentage) {
    return {
      desiredState: 'OFF',
      canDecide: true,
      telemetry: classification,
      reason: `Battery at ${soc}% has reached or exceeded stop threshold (${input.thresholds.stopPercentage}%).`,
    };
  }

  return {
    desiredState: input.previousDecision,
    canDecide: true,
    telemetry: classification,
    reason: `Battery at ${soc}% is between ${input.thresholds.startPercentage}% and ${input.thresholds.stopPercentage}%; preserving previous decision (${input.previousDecision}).`,
  };
}
