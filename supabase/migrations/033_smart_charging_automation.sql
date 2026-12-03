-- 033_smart_charging_automation.sql
-- Extends charging configurations (PAUSED mode, stale-telemetry fallback policy),
-- schedule action metadata, expanded automation rule types, and notification checks.

-- 1. Support PAUSED mode and safe stale-telemetry fallback policy on charging_configurations
ALTER TABLE public.charging_configurations
  DROP CONSTRAINT IF EXISTS charging_configurations_charging_mode_check;

ALTER TABLE public.charging_configurations
  ADD CONSTRAINT charging_configurations_charging_mode_check
  CHECK (charging_mode IN ('MANUAL_ON', 'MANUAL_OFF', 'AUTO_SOC', 'SCHEDULE', 'DURATION', 'PAUSED'));

ALTER TABLE public.charging_configurations
  DROP CONSTRAINT IF EXISTS charging_configurations_automation_state_check;

ALTER TABLE public.charging_configurations
  ADD CONSTRAINT charging_configurations_automation_state_check
  CHECK (automation_state IN (
    'OFF',
    'ON',
    'WAITING_FOR_BATTERY_DATA',
    'WAITING_FOR_SCHEDULE',
    'DURATION_ACTIVE',
    'MANUAL_OVERRIDE',
    'PAUSED',
    'SAFETY_LOCKED',
    'DEVICE_OFFLINE',
    'FAULT'
  ));

ALTER TABLE public.charging_configurations
  ADD COLUMN IF NOT EXISTS stale_telemetry_policy TEXT NOT NULL DEFAULT 'PAUSE_AUTOMATION'
    CHECK (stale_telemetry_policy IN ('PAUSE_AUTOMATION', 'HOLD_OFF', 'KEEP_LAST_SAFE_STATE'));

-- 2. Extend charging_schedules for explicit action mode and priority ordering
ALTER TABLE public.charging_schedules
  ADD COLUMN IF NOT EXISTS schedule_action TEXT NOT NULL DEFAULT 'CHARGE_WINDOW'
    CHECK (schedule_action IN ('CHARGE_WINDOW', 'START_ONLY', 'STOP_ONLY')),
  ADD COLUMN IF NOT EXISTS priority SMALLINT NOT NULL DEFAULT 10
    CHECK (priority BETWEEN 1 AND 100);

-- 3. Expand automation_rules types for genuine connectivity, temperature, and telemetry guards
ALTER TABLE public.automation_rules
  DROP CONSTRAINT IF EXISTS automation_rules_rule_type_check;

ALTER TABLE public.automation_rules
  ADD CONSTRAINT automation_rules_rule_type_check
  CHECK (rule_type IN (
    'battery_threshold',
    'time_schedule',
    'charging_duration',
    'manual_override',
    'connectivity_alert',
    'stale_telemetry_pause',
    'temperature_guard',
    'custom_condition'
  ));

-- 4. Allow automation_paused in public.notifications
ALTER TABLE public.notifications
  DROP CONSTRAINT IF EXISTS notifications_notification_type_check;

ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_notification_type_check
  CHECK (
    notification_type IN (
      'charging_started',
      'charging_stopped',
      'target_reached',
      'duration_expired',
      'charging_interrupted',
      'charging_command_failed',
      'automation_enabled',
      'automation_disabled',
      'automation_paused',
      'threshold_updated',
      'schedule_started',
      'schedule_ended',
      'override_activated',
      'override_expired',
      'automation_sync_failed',
      'device_connected',
      'device_disconnected',
      'device_offline',
      'device_online',
      'device_reconnected',
      'firmware_updated',
      'config_synchronized',
      'pairing_success',
      'pairing_failure',
      'overtemperature_warning',
      'controller_fault',
      'safety_lock_activated',
      'output_protection_disabled',
      'unexpected_switch_state',
      'device_recovery',
      'device_error',
      'security_alert',
      'welcome_email',
      'account_registration_confirmed',
      'email_verification',
      'password_reset_requested',
      'password_reset_otp',
      'password_changed',
      'email_change_requested',
      'email_changed',
      'new_login_detected',
      'unrecognized_device_login',
      'account_security_warning',
      'device_ownership_changed',
      'account_deletion_confirmed',
      'device_paired',
      'pairing_request_received',
      'device_offline_extended',
      'device_registered',
      'device_removed',
      'device_configuration_changed',
      'firmware_update_available',
      'firmware_update_failed',
      'min_threshold_reached',
      'max_threshold_reached',
      'manual_charging_started',
      'manual_charging_stopped',
      'scheduled_charging_started',
      'scheduled_charging_completed',
      'charging_duration_completed',
      'charging_session_summary',
      'battery_telemetry_unavailable',
      'battery_telemetry_stale',
      'battery_telemetry_sync_failed',
      'device_safety_cutoff',
      'overvoltage_warning',
      'undervoltage_warning',
      'high_current_warning',
      'daily_charging_summary',
      'monthly_charging_report'
    )
  );

NOTIFY pgrst, 'reload schema';
