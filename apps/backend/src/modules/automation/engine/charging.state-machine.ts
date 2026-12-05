import {
  isValidChargingLifecycleTransition,
  type ChargingLifecycleState,
} from '@smart-switch/shared-types';
import { AutomationValidationError } from '../domain/automation.errors.js';
import {
  AutomationMachineState,
  AutomationMode,
  DurationStatus,
  TelemetryFreshness,
  WinningRuleCategory,
} from '../domain/automation.enums.js';
import type { DesiredChargingState } from '../domain/automation.types.js';

/**
 * Validates an explicit charging lifecycle state transition and throws
 * AutomationValidationError when an unsafe transition (such as SAFETY_LOCKED -> CHARGING) is attempted.
 */
export function validateChargingStateTransition(
  from: ChargingLifecycleState,
  to: ChargingLifecycleState
): void {
  if (!isValidChargingLifecycleTransition(from, to)) {
    throw new AutomationValidationError(
      `Invalid charging lifecycle transition from ${from} to ${to}.`
    );
  }
}

/**
 * Performs a validated lifecycle transition and returns the new authoritative state.
 */
export function transitionChargingLifecycleState(
  from: ChargingLifecycleState,
  to: ChargingLifecycleState
): ChargingLifecycleState {
  validateChargingStateTransition(from, to);
  return to;
}

/**
 * Derives the authoritative hardware-backed ChargingLifecycleState without prematurely
 * claiming CHARGING or COMPLETED prior to controller acknowledgement.
 */
export function deriveChargingLifecycleState(input: {
  isOnline: boolean;
  relayState: string | null | undefined;
  safetyLocked?: boolean;
  pendingCommandType?: string | null;
  pendingCommandStatus?: string | null;
  lastCommandStatus?: string | null;
  durationStatus?: string | null;
  hasActiveTargetProfile?: boolean;
}): ChargingLifecycleState {
  if (input.safetyLocked || input.relayState === 'FAULT') {
    if (
      input.pendingCommandType === 'POWER_OFF' &&
      (input.pendingCommandStatus === 'PENDING' ||
        input.pendingCommandStatus === 'SENT' ||
        input.pendingCommandStatus === 'ACKNOWLEDGED')
    ) {
      return 'STOPPING';
    }
    return 'SAFETY_LOCKED';
  }

  if (!input.isOnline) {
    return 'DISCONNECTED';
  }

  const pendingStatus = input.pendingCommandStatus ?? null;
  const isPendingActive =
    pendingStatus === 'PENDING' || pendingStatus === 'SENT' || pendingStatus === 'ACKNOWLEDGED';

  if (input.relayState === 'ON') {
    if (input.pendingCommandType === 'POWER_OFF' && isPendingActive) {
      return 'STOPPING';
    }
    return 'CHARGING';
  }

  if (isPendingActive) {
    if (input.pendingCommandType === 'POWER_ON') {
      return pendingStatus === 'ACKNOWLEDGED' ? 'AWAITING_HARDWARE_ACK' : 'STARTING';
    }
    if (input.pendingCommandType === 'POWER_OFF') {
      return 'STOPPING';
    }
    return 'AWAITING_HARDWARE_ACK';
  }

  if (input.lastCommandStatus === 'FAILED' || input.lastCommandStatus === 'EXPIRED') {
    return 'FAILED';
  }

  if (
    input.durationStatus === DurationStatus.EXPIRED ||
    input.durationStatus === 'EXPIRED'
  ) {
    return 'COMPLETED';
  }

  if (input.hasActiveTargetProfile) {
    return 'READY';
  }

  return 'IDLE';
}

/**
 * Recovers charging lifecycle state cleanly after a backend restart using persisted hardware
 * relay state, pending command expiry, and safety lock status.
 */
export function recoverLifecycleAfterRestart(input: {
  isOnline: boolean;
  relayState: string | null | undefined;
  safetyLocked?: boolean;
  latestCommand?: {
    commandType: string;
    commandStatus: string;
    expiresAt: string | null;
  } | null;
  durationStatus?: string | null;
  hasActiveTargetProfile?: boolean;
  nowMs?: number;
}): {
  lifecycleState: ChargingLifecycleState;
  expiredInFlightCommand: boolean;
} {
  const nowMs = input.nowMs ?? Date.now();
  const cmd = input.latestCommand ?? null;
  const isInFlight =
    cmd !== null &&
    (cmd.commandStatus === 'PENDING' ||
      cmd.commandStatus === 'SENT' ||
      cmd.commandStatus === 'ACKNOWLEDGED');
  const isExpiredByTime =
    isInFlight &&
    typeof cmd?.expiresAt === 'string' &&
    Number.isFinite(new Date(cmd.expiresAt).getTime()) &&
    new Date(cmd.expiresAt).getTime() <= nowMs;

  if (isExpiredByTime) {
    return {
      lifecycleState: deriveChargingLifecycleState({
        isOnline: input.isOnline,
        relayState: input.relayState,
        safetyLocked: input.safetyLocked,
        lastCommandStatus: 'EXPIRED',
        durationStatus: input.durationStatus,
        hasActiveTargetProfile: input.hasActiveTargetProfile,
      }),
      expiredInFlightCommand: true,
    };
  }

  return {
    lifecycleState: deriveChargingLifecycleState({
      isOnline: input.isOnline,
      relayState: input.relayState,
      safetyLocked: input.safetyLocked,
      pendingCommandType: isInFlight ? cmd?.commandType ?? null : null,
      pendingCommandStatus: isInFlight ? cmd?.commandStatus ?? null : null,
      lastCommandStatus: cmd?.commandStatus ?? null,
      durationStatus: input.durationStatus,
      hasActiveTargetProfile: input.hasActiveTargetProfile,
    }),
    expiredInFlightCommand: false,
  };
}

export function deriveMachineState(input: {
  isOnline: boolean;
  hardwareFault: boolean;
  mode: AutomationMode;
  desiredState: DesiredChargingState;
  winningRule: WinningRuleCategory;
  telemetryFreshness: TelemetryFreshness;
}): AutomationMachineState {
  if (input.hardwareFault) {
    return AutomationMachineState.FAULT;
  }
  if (
    input.winningRule === WinningRuleCategory.HARDWARE_SAFETY_LOCK ||
    input.winningRule === WinningRuleCategory.EXPLICIT_SAFETY_SHUTDOWN
  ) {
    return AutomationMachineState.SAFETY_LOCKED;
  }
  if (!input.isOnline) {
    return AutomationMachineState.DEVICE_OFFLINE;
  }
  if (
    input.winningRule === WinningRuleCategory.MANUAL_ON_OVERRIDE ||
    input.winningRule === WinningRuleCategory.MANUAL_OFF_OVERRIDE
  ) {
    return AutomationMachineState.MANUAL_OVERRIDE;
  }
  if (
    input.mode === AutomationMode.DURATION &&
    input.winningRule === WinningRuleCategory.ACTIVE_DURATION
  ) {
    return AutomationMachineState.DURATION_ACTIVE;
  }
  if (input.mode === AutomationMode.PAUSED) {
    return AutomationMachineState.PAUSED;
  }
  if (input.mode === AutomationMode.SCHEDULE && input.desiredState === 'OFF') {
    return AutomationMachineState.WAITING_FOR_SCHEDULE;
  }
  if (
    input.mode === AutomationMode.AUTO_SOC &&
    input.telemetryFreshness !== TelemetryFreshness.FRESH
  ) {
    return AutomationMachineState.WAITING_FOR_BATTERY_DATA;
  }
  return input.desiredState === 'ON' ? AutomationMachineState.ON : AutomationMachineState.OFF;
}
