import { AutomationMode, WinningRuleCategory } from '../domain/automation.enums.js';
import type { DesiredChargingState } from '../domain/automation.types.js';
import type { SafetyEvaluationOutput } from './safety.guard.js';
import type { OverrideEvaluationOutput } from './manual-override.manager.js';
import type { ScheduleEvaluationOutput } from './schedule.evaluator.js';
import type { DurationEvaluationOutput } from './duration.evaluator.js';
import type { ThresholdEvaluationOutput } from './threshold.evaluator.js';

export interface PriorityResolutionOutput {
  desiredState: DesiredChargingState;
  winningRule: WinningRuleCategory;
  reason: string;
}

/**
 * Centralized 7-level conflict resolution policy (v1):
 * 1. Hardware safety protection & controller fault lock
 * 2. Explicit safety shutdown
 * 3. Active user MANUAL_OFF override
 * 4. Active user MANUAL_ON override (if safety permits)
 * 5. Active scheduled window / active duration session
 * 6. Automatic battery threshold decision
 * 7. Default safe state (OFF)
 */
export function resolveChargingPriority(input: {
  mode: AutomationMode;
  safety: SafetyEvaluationOutput;
  override: OverrideEvaluationOutput;
  schedule: ScheduleEvaluationOutput;
  duration: DurationEvaluationOutput;
  threshold: ThresholdEvaluationOutput;
}): PriorityResolutionOutput {
  // 1 & 2. Safety & explicit shutdown always win
  if (input.safety.blocked && input.safety.winningRule) {
    return {
      desiredState: 'OFF',
      winningRule: input.safety.winningRule,
      reason: input.safety.reason ?? 'Safety protection enforced.',
    };
  }

  // 3. Active MANUAL_OFF override (blocks schedule & auto)
  if (input.override.activeOverride?.state === 'OFF') {
    return {
      desiredState: 'OFF',
      winningRule: WinningRuleCategory.MANUAL_OFF_OVERRIDE,
      reason: input.override.reason,
    };
  }

  // Also honor explicit MANUAL_OFF mode when no override record was created separately
  if (input.mode === AutomationMode.MANUAL_OFF && !input.override.activeOverride) {
    return {
      desiredState: 'OFF',
      winningRule: WinningRuleCategory.MANUAL_OFF_OVERRIDE,
      reason: 'Device mode is set to MANUAL_OFF.',
    };
  }

  // 4. Active MANUAL_ON override
  if (input.override.activeOverride?.state === 'ON') {
    return {
      desiredState: 'ON',
      winningRule: WinningRuleCategory.MANUAL_ON_OVERRIDE,
      reason: input.override.reason,
    };
  }

  if (input.mode === AutomationMode.MANUAL_ON) {
    return {
      desiredState: 'ON',
      winningRule: WinningRuleCategory.MANUAL_ON_OVERRIDE,
      reason: 'Device mode is set to MANUAL_ON.',
    };
  }

  // Paused mode suspends automatic scheduling and threshold decisions while safety limits stay armed
  if (input.mode === AutomationMode.PAUSED) {
    return {
      desiredState: 'OFF',
      winningRule: WinningRuleCategory.SAFE_DEFAULT_OFF,
      reason: 'Automation is paused; automatic charging suspended while hardware safety limits stay active.',
    };
  }

  // 5a. Duration charging mode
  if (input.mode === AutomationMode.DURATION) {
    if (input.duration.isActive) {
      return {
        desiredState: 'ON',
        winningRule: WinningRuleCategory.ACTIVE_DURATION,
        reason: input.duration.reason,
      };
    }
    return {
      desiredState: 'OFF',
      winningRule: WinningRuleCategory.SAFE_DEFAULT_OFF,
      reason: input.duration.reason,
    };
  }

  // 5b. Scheduled charging mode (or active schedule window)
  if (input.mode === AutomationMode.SCHEDULE) {
    if (input.schedule.isActive) {
      return {
        desiredState: 'ON',
        winningRule: WinningRuleCategory.ACTIVE_SCHEDULE,
        reason: input.schedule.reason,
      };
    }
    return {
      desiredState: 'OFF',
      winningRule: WinningRuleCategory.SAFE_DEFAULT_OFF,
      reason: input.schedule.reason,
    };
  }

  // 6. Automatic battery threshold mode
  if (input.mode === AutomationMode.AUTO_SOC) {
    if (input.threshold.canDecide) {
      return {
        desiredState: input.threshold.desiredState,
        winningRule: WinningRuleCategory.AUTO_THRESHOLD,
        reason: input.threshold.reason,
      };
    }
    return {
      desiredState: 'OFF',
      winningRule: WinningRuleCategory.SAFE_DEFAULT_OFF,
      reason: input.threshold.reason,
    };
  }

  // 7. Safe default OFF
  return {
    desiredState: 'OFF',
    winningRule: WinningRuleCategory.SAFE_DEFAULT_OFF,
    reason: 'No valid rule authorizes charging; defaulting to OFF.',
  };
}
