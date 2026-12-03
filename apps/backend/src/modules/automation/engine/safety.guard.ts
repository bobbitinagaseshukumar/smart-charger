import { WinningRuleCategory } from '../domain/automation.enums.js';
import type { SafetyStatusInput } from '../domain/automation.types.js';

export interface SafetyEvaluationOutput {
  blocked: boolean;
  winningRule:
    | WinningRuleCategory.HARDWARE_SAFETY_LOCK
    | WinningRuleCategory.EXPLICIT_SAFETY_SHUTDOWN
    | null;
  reason: string | null;
}

export function evaluateSafetyGuard(safety: SafetyStatusInput): SafetyEvaluationOutput {
  if (
    safety.hardwareFault ||
    safety.safetyLocked ||
    safety.overCurrentDetected ||
    safety.overTemperatureDetected
  ) {
    return {
      blocked: true,
      winningRule: WinningRuleCategory.HARDWARE_SAFETY_LOCK,
      reason:
        safety.safetyLockReason ||
        'Hardware safety protection or fault lock is active; charging is blocked.',
    };
  }

  if (safety.explicitSafetyShutdown) {
    return {
      blocked: true,
      winningRule: WinningRuleCategory.EXPLICIT_SAFETY_SHUTDOWN,
      reason: 'Explicit safety shutdown is active; charging is disabled.',
    };
  }

  return {
    blocked: false,
    winningRule: null,
    reason: null,
  };
}
