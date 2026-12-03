import { AutomationMode } from './automation.enums.js';
import { AutomationValidationError } from './automation.errors.js';

const ALLOWED_MODE_TRANSITIONS: Record<AutomationMode, AutomationMode[]> = {
  [AutomationMode.AUTO_SOC]: [
    AutomationMode.AUTO_SOC,
    AutomationMode.MANUAL_ON,
    AutomationMode.MANUAL_OFF,
    AutomationMode.SCHEDULE,
    AutomationMode.DURATION,
    AutomationMode.PAUSED,
  ],
  [AutomationMode.MANUAL_ON]: [
    AutomationMode.AUTO_SOC,
    AutomationMode.MANUAL_ON,
    AutomationMode.MANUAL_OFF,
    AutomationMode.SCHEDULE,
    AutomationMode.DURATION,
    AutomationMode.PAUSED,
  ],
  [AutomationMode.MANUAL_OFF]: [
    AutomationMode.AUTO_SOC,
    AutomationMode.MANUAL_ON,
    AutomationMode.MANUAL_OFF,
    AutomationMode.SCHEDULE,
    AutomationMode.DURATION,
    AutomationMode.PAUSED,
  ],
  [AutomationMode.SCHEDULE]: [
    AutomationMode.AUTO_SOC,
    AutomationMode.MANUAL_ON,
    AutomationMode.MANUAL_OFF,
    AutomationMode.SCHEDULE,
    AutomationMode.DURATION,
    AutomationMode.PAUSED,
  ],
  [AutomationMode.DURATION]: [
    AutomationMode.AUTO_SOC,
    AutomationMode.MANUAL_ON,
    AutomationMode.MANUAL_OFF,
    AutomationMode.SCHEDULE,
    AutomationMode.DURATION,
    AutomationMode.PAUSED,
  ],
  [AutomationMode.PAUSED]: [
    AutomationMode.AUTO_SOC,
    AutomationMode.MANUAL_ON,
    AutomationMode.MANUAL_OFF,
    AutomationMode.SCHEDULE,
    AutomationMode.DURATION,
    AutomationMode.PAUSED,
  ],
};

export function validateModeTransition(fromMode: AutomationMode, toMode: AutomationMode): void {
  const allowed = ALLOWED_MODE_TRANSITIONS[fromMode];
  if (!allowed || !allowed.includes(toMode)) {
    throw new AutomationValidationError(`Unsupported mode transition from ${fromMode} to ${toMode}.`);
  }
}

export function validateThresholdPair(startPercentage: number, stopPercentage: number): void {
  if (!Number.isInteger(startPercentage) || startPercentage < 0 || startPercentage > 100) {
    throw new AutomationValidationError('start_percentage must be an integer between 0 and 100.');
  }
  if (!Number.isInteger(stopPercentage) || stopPercentage < 0 || stopPercentage > 100) {
    throw new AutomationValidationError('stop_percentage must be an integer between 0 and 100.');
  }
  if (startPercentage >= stopPercentage) {
    throw new AutomationValidationError('start_percentage must be strictly lower than stop_percentage.');
  }
}

export function validateIanaTimezone(timezone: string): void {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: timezone });
  } catch {
    throw new AutomationValidationError(`Invalid IANA timezone identifier: ${timezone}`);
  }
}

export function validateDurationRange(minutes: number): void {
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 720) {
    throw new AutomationValidationError('Duration must be between 1 and 720 minutes.');
  }
}
