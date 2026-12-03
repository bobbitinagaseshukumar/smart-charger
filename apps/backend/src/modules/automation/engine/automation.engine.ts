import type {
  AutomationEvaluationResult,
  DeviceAutomationContext,
} from '../domain/automation.types.js';
import { evaluateSafetyGuard } from './safety.guard.js';
import { evaluateManualOverride } from './manual-override.manager.js';
import { evaluateSchedules } from './schedule.evaluator.js';
import { evaluateDurationSession } from './duration.evaluator.js';
import { evaluateBatteryThreshold } from './threshold.evaluator.js';
import { resolveChargingPriority } from './priority.resolver.js';
import { deriveMachineState } from './charging.state-machine.js';

export function evaluateDeviceAutomation(
  ctx: DeviceAutomationContext
): AutomationEvaluationResult {
  const nowMs = ctx.nowMs ?? Date.now();

  const safetyOut = evaluateSafetyGuard(ctx.safety);
  const overrideOut = evaluateManualOverride(ctx.manualOverride, nowMs);
  const scheduleOut = evaluateSchedules(ctx.schedules, nowMs);
  const durationOut = evaluateDurationSession(ctx.duration, nowMs);
  const thresholdOut = evaluateBatteryThreshold({
    thresholds: ctx.thresholds,
    previousDecision: ctx.previousDecision,
    telemetry: ctx.telemetry,
    staleTelemetryPolicy: ctx.staleTelemetryPolicy,
    nowMs,
  });

  const resolution = resolveChargingPriority({
    mode: ctx.mode,
    safety: safetyOut,
    override: overrideOut,
    schedule: scheduleOut,
    duration: durationOut,
    threshold: thresholdOut,
  });

  const machineState = deriveMachineState({
    isOnline: ctx.isOnline,
    hardwareFault: ctx.safety.hardwareFault,
    mode: ctx.mode,
    desiredState: resolution.desiredState,
    winningRule: resolution.winningRule,
    telemetryFreshness: thresholdOut.telemetry.freshness,
  });

  return {
    deviceId: ctx.deviceId,
    desiredState: resolution.desiredState,
    machineState,
    winningRule: resolution.winningRule,
    reason: resolution.reason,
    telemetryFreshness: thresholdOut.telemetry.freshness,
    overrideExpired: overrideOut.expiredNow,
    durationExpired: durationOut.expiredNow,
    activeScheduleId: scheduleOut.activeSchedule?.id ?? null,
    activeWindowKey: scheduleOut.windowKey,
    evaluatedAt: new Date(nowMs).toISOString(),
  };
}
