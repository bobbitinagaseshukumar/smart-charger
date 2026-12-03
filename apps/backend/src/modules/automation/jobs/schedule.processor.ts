import type { ScheduleDefinition } from '../domain/automation.types.js';
import { evaluateSchedules } from '../engine/schedule.evaluator.js';

/**
 * Restart-safe, idempotent schedule transition check.
 * Uses `lastTriggeredWindowKey` so backend restarts inside the same window
 * never dispatch duplicate POWER_ON commands.
 */
export function detectPendingScheduleActivation(
  schedules: ScheduleDefinition[],
  nowMs: number = Date.now()
): {
  shouldTriggerOn: boolean;
  scheduleId: string | null;
  windowKey: string | null;
} {
  const result = evaluateSchedules(schedules, nowMs);
  if (!result.isActive || !result.activeSchedule || !result.windowKey) {
    return { shouldTriggerOn: false, scheduleId: null, windowKey: null };
  }

  if (result.activeSchedule.lastTriggeredWindowKey === result.windowKey) {
    return { shouldTriggerOn: false, scheduleId: result.activeSchedule.id, windowKey: result.windowKey };
  }

  return {
    shouldTriggerOn: true,
    scheduleId: result.activeSchedule.id,
    windowKey: result.windowKey,
  };
}
