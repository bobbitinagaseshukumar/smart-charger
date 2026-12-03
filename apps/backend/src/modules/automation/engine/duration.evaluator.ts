import { DurationStatus } from '../domain/automation.enums.js';
import type { DurationSessionState } from '../domain/automation.types.js';
import { validateDurationRange } from '../domain/automation.validation.js';

export interface DurationEvaluationOutput {
  isActive: boolean;
  expiredNow: boolean;
  remainingSeconds: number;
  reason: string;
}

export function createDurationDeadline(
  durationMinutes: number,
  nowMs: number = Date.now()
): DurationSessionState {
  validateDurationRange(durationMinutes);
  const startedAt = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + durationMinutes * 60 * 1000).toISOString();
  return {
    status: DurationStatus.ACTIVE,
    durationMinutes,
    startedAt,
    expiresAt,
    offDispatchedAt: null,
  };
}

export function evaluateDurationSession(
  duration: DurationSessionState,
  nowMs: number = Date.now()
): DurationEvaluationOutput {
  if (duration.status !== DurationStatus.ACTIVE || !duration.expiresAt) {
    return {
      isActive: false,
      expiredNow: false,
      remainingSeconds: 0,
      reason: `Duration timer is ${duration.status}.`,
    };
  }

  const expiresMs = new Date(duration.expiresAt).getTime();
  if (!Number.isFinite(expiresMs) || nowMs >= expiresMs) {
    return {
      isActive: false,
      expiredNow: true,
      remainingSeconds: 0,
      reason: 'Duration charging timer expired; automatic OFF required.',
    };
  }

  return {
    isActive: true,
    expiredNow: false,
    remainingSeconds: Math.max(1, Math.ceil((expiresMs - nowMs) / 1000)),
    reason: `Duration timer active (${Math.ceil((expiresMs - nowMs) / 60000)}m remaining).`,
  };
}
