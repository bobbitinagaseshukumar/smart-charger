import type { AutomationMode, OverridePolicy } from '../domain/automation.enums.js';
import type { ScheduleDefinition } from '../domain/automation.types.js';

export const CONTROLLER_CONTRACT_VERSION = 1 as const;

/**
 * Versioned payload transmitted to physical SMART SWITCH controllers for local execution.
 * Controllers persist this validated snapshot in non-volatile storage so schedules,
 * duration deadlines, and safety ceilings continue operating when offline.
 */
export interface ControllerAutomationConfigPayload {
  contract_version: typeof CONTROLLER_CONTRACT_VERSION;
  device_identifier: string;
  configuration_version: number;
  mode: AutomationMode;
  thresholds: {
    start_percentage: number;
    stop_percentage: number;
  };
  schedules: Array<
    Pick<
      ScheduleDefinition,
      'id' | 'startTime' | 'endTime' | 'timezone' | 'repeatDays' | 'isOneTime' | 'scheduledDate' | 'enabled'
    >
  >;
  duration_deadline_iso: string | null;
  manual_override: {
    state: 'ON' | 'OFF';
    policy: OverridePolicy;
    expires_at_iso: string | null;
  } | null;
  validity_expires_at_iso: string;
  safety_constraints: {
    max_continuous_on_sec: number;
    stale_telemetry_cutoff_sec: number;
    power_restore_default_state: 'OFF';
    watchdog_required: true;
  };
  issued_at_iso: string;
  signature: string;
}

/**
 * Versioned status & acknowledgement payload returned by the physical controller.
 * Only this hardware confirmation establishes physical relay state and applied_version.
 */
export interface ControllerAutomationAckPayload {
  contract_version: typeof CONTROLLER_CONTRACT_VERSION;
  device_identifier: string;
  applied_configuration_version: number;
  actual_relay_state: 'ON' | 'OFF' | 'FAULT';
  command_id: string | null;
  execution_status: 'ACKNOWLEDGED' | 'EXECUTED' | 'REJECTED' | 'FAULT';
  timestamp_iso: string;
  battery_telemetry_status?: 'FRESH' | 'STALE' | 'UNAVAILABLE';
  electrical_telemetry?: {
    output_voltage_v: number | null;
    output_current_a: number | null;
    temperature_c: number | null;
  };
  safety_lock: {
    locked: boolean;
    fault_code: string | null;
    reason: string | null;
  };
}
