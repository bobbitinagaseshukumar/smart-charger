import { ApiError } from '../../../utils/ApiError.js';

export class AutomationValidationError extends ApiError {
  constructor(message: string, details?: Record<string, string>) {
    super(400, 'AUTOMATION_VALIDATION_ERROR', message, details);
  }
}

export class ConfigurationVersionConflictError extends ApiError {
  constructor(expectedVersion: number, currentVersion: number) {
    super(
      409,
      'CONFIGURATION_VERSION_CONFLICT',
      `Configuration version conflict: expected v${expectedVersion}, but server is at v${currentVersion}.`
    );
  }
}

export class StaleConfigurationError extends ApiError {
  constructor(incomingVersion: number, appliedVersion: number) {
    super(
      409,
      'STALE_CONFIGURATION_REJECTED',
      `Rejected stale configuration v${incomingVersion}; controller already applied v${appliedVersion}.`
    );
  }
}
