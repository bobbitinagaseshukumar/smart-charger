import { OverridePolicy } from '../domain/automation.enums.js';
import type { ManualOverrideState } from '../domain/automation.types.js';
import { AutomationValidationError } from '../domain/automation.errors.js';

export interface OverrideEvaluationOutput {
  activeOverride: ManualOverrideState | null;
  expiredNow: boolean;
  reason: string;
}

export function buildManualOverride(input: {
  state: 'ON' | 'OFF';
  policy: OverridePolicy;
  originatingUserId: string;
  durationMinutes?: number;
  nextTransitionAtIso?: string;
  reason?: string;
  nowMs?: number;
}): ManualOverrideState {
  const nowMs = input.nowMs ?? Date.now();
  const startedAt = new Date(nowMs).toISOString();
  let expiresAt: string | null = null;

  if (input.policy === OverridePolicy.DURATION) {
    if (!input.durationMinutes || input.durationMinutes < 1 || input.durationMinutes > 1440) {
      throw new AutomationValidationError('Override duration must be between 1 and 1440 minutes.');
    }
    expiresAt = new Date(nowMs + input.durationMinutes * 60 * 1000).toISOString();
  } else if (input.policy === OverridePolicy.NEXT_SCHEDULE_TRANSITION) {
    if (!input.nextTransitionAtIso) {
      throw new AutomationValidationError(
        'nextTransitionAtIso is required for NEXT_SCHEDULE_TRANSITION override policy.'
      );
    }
    const nextMs = new Date(input.nextTransitionAtIso).getTime();
    if (!Number.isFinite(nextMs) || nextMs <= nowMs) {
      throw new AutomationValidationError('Override expiry timestamp must be in the future.');
    }
    expiresAt = new Date(nextMs).toISOString();
  }

  return {
    state: input.state,
    policy: input.policy,
    startedAt,
    expiresAt,
    originatingUserId: input.originatingUserId,
    reason: input.reason ?? null,
  };
}

export function evaluateManualOverride(
  override: ManualOverrideState | null,
  nowMs: number = Date.now()
): OverrideEvaluationOutput {
  if (!override) {
    return {
      activeOverride: null,
      expiredNow: false,
      reason: 'No manual override active.',
    };
  }

  if (override.policy !== OverridePolicy.UNTIL_CANCELLED && override.expiresAt) {
    const expMs = new Date(override.expiresAt).getTime();
    if (!Number.isFinite(expMs) || nowMs >= expMs) {
      return {
        activeOverride: null,
        expiredNow: true,
        reason: `Manual ${override.state} override expired at ${override.expiresAt}.`,
      };
    }
  }

  return {
    activeOverride: override,
    expiredNow: false,
    reason: `Active manual ${override.state} override (${override.policy}).`,
  };
}
