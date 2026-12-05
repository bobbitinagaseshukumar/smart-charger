import type {
  AutomationMachineState,
  AutomationMode,
  DurationStatus,
  OverridePolicy,
  SyncStatus,
  TelemetryFreshness,
  WinningRuleCategory,
} from './automation.enums.js';

export type DesiredChargingState = 'ON' | 'OFF';

export type StaleTelemetryPolicy = 'PAUSE_AUTOMATION' | 'HOLD_OFF' | 'KEEP_LAST_SAFE_STATE';

export interface ThresholdConfig {
  startPercentage: number;
  stopPercentage: number;
}

export interface BatteryTelemetryInput {
  percentage: number | null;
  reportedAt: string | null;
  source: string | null;
  lastAcceptedReportedAt?: string | null;
}

export interface TelemetryClassification {
  freshness: TelemetryFreshness;
  percentage: number | null;
  reportedAt: string | null;
  reason: string;
  source?: string | null;
  sourceCategory?: 'DEVICE_HARDWARE' | 'MOBILE_LOCAL' | 'OS_INTEGRATION' | 'UNAVAILABLE';
}

export interface ScheduleDefinition {
  id: string;
  scheduleName: string;
  startTime: string; // HH:mm or HH:mm:ss
  endTime: string;   // HH:mm or HH:mm:ss
  timezone: string;  // IANA e.g. Asia/Kolkata
  repeatDays: number[]; // 0=Sun..6=Sat
  repeatWeekly: boolean;
  isOneTime: boolean;
  scheduledDate: string | null; // YYYY-MM-DD in schedule timezone
  scheduleAction?: 'CHARGE_WINDOW' | 'START_ONLY' | 'STOP_ONLY';
  priority?: number;
  enabled: boolean;
  lastTriggeredWindowKey?: string | null;
}

export interface ManualOverrideState {
  state: 'ON' | 'OFF';
  policy: OverridePolicy;
  startedAt: string;
  expiresAt: string | null;
  originatingUserId: string;
  reason: string | null;
}

export interface DurationSessionState {
  status: DurationStatus;
  durationMinutes: number;
  startedAt: string | null;
  expiresAt: string | null;
  offDispatchedAt: string | null;
}

export interface SafetyStatusInput {
  hardwareFault: boolean;
  safetyLocked: boolean;
  safetyLockReason: string | null;
  explicitSafetyShutdown: boolean;
  overCurrentDetected?: boolean;
  overTemperatureDetected?: boolean;
}

export interface DeviceAutomationContext {
  deviceId: string;
  deviceIdentifier: string;
  isOnline: boolean;
  confirmedRelayState: 'ON' | 'OFF' | 'FAULT' | 'UNKNOWN';
  lastConfirmedCommandId: string | null;
  mode: AutomationMode;
  thresholds: ThresholdConfig;
  previousDecision: DesiredChargingState;
  telemetry: BatteryTelemetryInput;
  schedules: ScheduleDefinition[];
  manualOverride: ManualOverrideState | null;
  duration: DurationSessionState;
  safety: SafetyStatusInput;
  configurationVersion: number;
  appliedVersion: number;
  syncStatus: SyncStatus;
  staleTelemetryPolicy?: StaleTelemetryPolicy;
  nowMs?: number;
}

export interface EvaluatorDecision {
  authorizesCharging: boolean | null; // true=ON, false=OFF, null=abstain/preserve
  reason: string;
}

export interface AutomationEvaluationResult {
  deviceId: string;
  desiredState: DesiredChargingState;
  machineState: AutomationMachineState;
  winningRule: WinningRuleCategory;
  reason: string;
  telemetryFreshness: TelemetryFreshness;
  overrideExpired: boolean;
  durationExpired: boolean;
  activeScheduleId: string | null;
  activeWindowKey: string | null;
  evaluatedAt: string;
}
