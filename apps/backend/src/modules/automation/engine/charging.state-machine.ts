import {
  AutomationMachineState,
  AutomationMode,
  TelemetryFreshness,
  WinningRuleCategory,
} from '../domain/automation.enums.js';
import type { DesiredChargingState } from '../domain/automation.types.js';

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
