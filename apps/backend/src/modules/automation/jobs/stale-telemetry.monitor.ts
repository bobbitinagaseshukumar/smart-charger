import { TelemetryFreshness } from '../domain/automation.enums.js';
import type { BatteryTelemetryInput } from '../domain/automation.types.js';
import { classifyBatteryTelemetry } from '../engine/threshold.evaluator.js';

export function evaluateStaleTelemetrySafety(
  telemetry: BatteryTelemetryInput,
  currentRelayState: string,
  nowMs: number = Date.now()
): { requiresSafetyCutoff: boolean; freshness: TelemetryFreshness; reason: string } {
  const classified = classifyBatteryTelemetry(telemetry, nowMs);
  if (
    currentRelayState === 'ON' &&
    (classified.freshness === TelemetryFreshness.STALE ||
      classified.freshness === TelemetryFreshness.UNAVAILABLE)
  ) {
    return {
      requiresSafetyCutoff: true,
      freshness: classified.freshness,
      reason: `Charging active without fresh phone telemetry (${classified.freshness}); safety fallback requires OFF.`,
    };
  }

  return {
    requiresSafetyCutoff: false,
    freshness: classified.freshness,
    reason: classified.reason,
  };
}
