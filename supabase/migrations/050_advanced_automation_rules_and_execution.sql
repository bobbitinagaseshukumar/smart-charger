-- 050_advanced_automation_rules_and_execution.sql
-- Advanced Automation Rules, Target Profile Binding, Execution Audit Log, and Schedule Run Metadata.

-- 1. Extend public.automation_rules for composable rules, target profiles, execution limits, status & archival
ALTER TABLE public.automation_rules
  ADD COLUMN IF NOT EXISTS target_profile_id UUID REFERENCES public.target_device_profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS description TEXT,
  ADD COLUMN IF NOT EXISTS timezone TEXT NOT NULL DEFAULT 'UTC',
  ADD COLUMN IF NOT EXISTS execution_limits JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS last_executed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS next_execution_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_result TEXT,
  ADD COLUMN IF NOT EXISTS failure_reason TEXT,
  ADD COLUMN IF NOT EXISTS retry_count INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;

ALTER TABLE public.automation_rules
  DROP CONSTRAINT IF EXISTS automation_rules_rule_type_check;

ALTER TABLE public.automation_rules
  ADD CONSTRAINT automation_rules_rule_type_check
  CHECK (
    rule_type IN (
      'battery_threshold',
      'time_schedule',
      'charging_duration',
      'manual_override',
      'low_battery_auto_start',
      'high_battery_auto_stop',
      'stale_telemetry_pause',
      'device_offline_fallback',
      'temperature_guard',
      'connectivity_alert',
      'custom_condition',
      'TIME_BASED',
      'DURATION_BASED',
      'BATTERY_THRESHOLD',
      'TEMPERATURE_GUARD',
      'DEVICE_CONNECTION',
      'MANUAL_OVERRIDE'
    )
  );

CREATE INDEX IF NOT EXISTS idx_automation_rules_device_active
  ON public.automation_rules (device_id, archived_at, enabled, priority DESC);

-- 2. Extend public.charging_schedules with target profile, next/last run, and archive tracking
ALTER TABLE public.charging_schedules
  ADD COLUMN IF NOT EXISTS target_profile_id UUID REFERENCES public.target_device_profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS last_executed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS next_run_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_missed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_charging_schedules_device_active
  ON public.charging_schedules (device_id, archived_at, enabled, priority DESC);

-- 3. Persistent automation rule execution audit & atomic claim table
CREATE TABLE IF NOT EXISTS public.automation_rule_executions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  rule_id UUID REFERENCES public.automation_rules(id) ON DELETE SET NULL,
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  device_id UUID NOT NULL REFERENCES public.devices(id) ON DELETE CASCADE,
  target_profile_id UUID REFERENCES public.target_device_profiles(id) ON DELETE SET NULL,
  rule_name TEXT NOT NULL,
  rule_type TEXT NOT NULL,
  triggering_condition JSONB NOT NULL DEFAULT '{}'::jsonb,
  previous_state TEXT,
  selected_action TEXT NOT NULL,
  command_id UUID REFERENCES public.device_commands(id) ON DELETE SET NULL,
  hardware_ack_status TEXT,
  execution_result TEXT NOT NULL CHECK (
    execution_result IN ('CLAIMED', 'EXECUTED', 'SKIPPED', 'BLOCKED', 'FAILED')
  ),
  failure_reason TEXT,
  attempt_number INT NOT NULL DEFAULT 1,
  window_key TEXT,
  executed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_automation_rule_exec_window
  ON public.automation_rule_executions (rule_id, window_key)
  WHERE rule_id IS NOT NULL AND window_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_automation_rule_exec_device_time
  ON public.automation_rule_executions (device_id, executed_at DESC);

CREATE INDEX IF NOT EXISTS idx_automation_rule_exec_rule_time
  ON public.automation_rule_executions (rule_id, executed_at DESC)
  WHERE rule_id IS NOT NULL;

ALTER TABLE public.automation_rule_executions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS automation_rule_exec_owner_select ON public.automation_rule_executions;
CREATE POLICY automation_rule_exec_owner_select ON public.automation_rule_executions
  FOR SELECT
  USING (auth.uid() = owner_id);

DROP POLICY IF EXISTS automation_rule_exec_owner_insert ON public.automation_rule_executions;
CREATE POLICY automation_rule_exec_owner_insert ON public.automation_rule_executions
  FOR INSERT
  WITH CHECK (auth.uid() = owner_id);

-- 4. Extend notifications check constraint for automation blocked & failed execution alerts
ALTER TABLE public.notifications
  DROP CONSTRAINT IF EXISTS notifications_notification_type_check;

ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_notification_type_check
  CHECK (
    notification_type IN (
      'charging_started', 'charging_stopped', 'target_reached', 'duration_expired',
      'charging_interrupted', 'charging_command_failed', 'automation_enabled',
      'automation_disabled', 'automation_paused', 'automation_blocked',
      'automation_execution_failed', 'threshold_updated', 'schedule_started',
      'schedule_ended', 'override_activated', 'override_expired', 'automation_sync_failed',
      'device_connected', 'device_disconnected', 'device_offline', 'device_online',
      'device_reconnected', 'firmware_updated', 'config_synchronized', 'pairing_success',
      'pairing_failure', 'overtemperature_warning', 'controller_fault',
      'safety_lock_activated', 'output_protection_disabled', 'unexpected_switch_state',
      'device_recovery', 'device_error', 'security_alert', 'welcome_email',
      'account_registration_confirmed', 'email_verification', 'registration_otp', 'login_otp',
      'password_reset_requested', 'password_reset_otp', 'password_changed',
      'email_change_requested', 'email_changed', 'new_login_detected',
      'unrecognized_device_login', 'account_security_warning', 'device_ownership_changed',
      'account_deletion_confirmed', 'device_paired', 'pairing_request_received',
      'device_offline_extended', 'device_registered', 'device_removed',
      'device_configuration_changed', 'firmware_update_available', 'firmware_update_failed',
      'min_threshold_reached', 'max_threshold_reached', 'manual_charging_started',
      'manual_charging_stopped', 'scheduled_charging_started', 'scheduled_charging_completed',
      'charging_duration_completed', 'charging_session_summary',
      'battery_telemetry_unavailable', 'battery_telemetry_stale', 'battery_telemetry_sync_failed',
      'device_communication_interrupted', 'bluetooth_disconnected', 'wifi_disconnected',
      'internet_unavailable', 'cloud_sync_failed', 'charging_automation_paused',
      'charging_schedule_missed', 'charging_command_unacknowledged', 'charging_state_unverified',
      'device_config_sync_failed', 'device_time_sync_failed', 'device_resource_warning',
      'overtemperature_detected', 'overcurrent_detected', 'overvoltage_detected',
      'undervoltage_detected', 'short_circuit_protection_activated',
      'hardware_protection_activated', 'relay_fault_detected',
      'abnormal_electrical_measurement', 'controller_safety_shutdown', 'critical_hardware_fault',
      'device_recovery_reconnected', 'communication_restored', 'automation_resumed',
      'warning_resolved', 'safety_fault_cleared', 'firmware_update_completed',
      'scheduled_maintenance_reminder', 'device_health_report', 'monthly_charging_report',
      'test_email',
      'support_ticket_submitted', 'support_ticket_assigned', 'support_ticket_replied',
      'support_ticket_escalated', 'support_ticket_resolved', 'support_ticket_closed',
      'firmware_update_started', 'firmware_recovery_required', 'firmware_security_advisory'
    )
  );

NOTIFY pgrst, 'reload schema';
