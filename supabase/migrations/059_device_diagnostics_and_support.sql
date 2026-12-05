-- 059_device_diagnostics_and_support.sql
-- Advanced Device Diagnostics Runs, Findings, Troubleshooting Action Events,
-- and Diagnostic Support Notifications.

-- 1. Diagnostic runs (created only on explicit run / scheduled check / support export — never on UI screen loads)
CREATE TABLE IF NOT EXISTS public.device_diagnostic_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  device_id UUID NOT NULL REFERENCES public.devices(id) ON DELETE CASCADE,
  run_type TEXT NOT NULL DEFAULT 'MANUAL' CHECK (run_type IN ('MANUAL', 'AUTOMATED', 'SUPPORT_EXPORT')),
  overall_status TEXT NOT NULL CHECK (
    overall_status IN ('HEALTHY', 'INFORMATIONAL', 'WARNING', 'DEGRADED', 'CRITICAL', 'UNKNOWN', 'NOT_SUPPORTED')
  ),
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  diagnostic_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  diagnostic_version TEXT NOT NULL DEFAULT '1.0.0',
  idempotency_key TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_diag_runs_owner_idem
  ON public.device_diagnostic_runs (owner_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_diag_runs_device_completed
  ON public.device_diagnostic_runs (device_id, completed_at DESC);

ALTER TABLE public.device_diagnostic_runs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owners read device_diagnostic_runs" ON public.device_diagnostic_runs;
CREATE POLICY "Owners read device_diagnostic_runs"
  ON public.device_diagnostic_runs FOR SELECT
  TO authenticated
  USING (owner_id = auth.uid());

-- 2. Normalized findings per diagnostic run
CREATE TABLE IF NOT EXISTS public.device_diagnostic_findings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  diagnostic_run_id UUID NOT NULL REFERENCES public.device_diagnostic_runs(id) ON DELETE CASCADE,
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK (
    category IN (
      'CONNECTIVITY',
      'TELEMETRY',
      'CHARGING_OPERATION',
      'SAFETY_FAULT',
      'USB_PD_COMPATIBILITY',
      'FIRMWARE_OTA',
      'AUTHENTICATION'
    )
  ),
  status TEXT NOT NULL CHECK (
    status IN ('HEALTHY', 'INFORMATIONAL', 'WARNING', 'DEGRADED', 'CRITICAL', 'UNKNOWN', 'NOT_SUPPORTED')
  ),
  finding_code TEXT NOT NULL,
  title TEXT NOT NULL,
  explanation TEXT NOT NULL,
  source_service TEXT NOT NULL,
  source_event_reference TEXT,
  data_freshness TEXT NOT NULL DEFAULT 'FRESH' CHECK (
    data_freshness IN ('FRESH', 'STALE', 'UNAVAILABLE', 'NOT_APPLICABLE')
  ),
  recommended_action TEXT NOT NULL,
  user_action_permitted BOOLEAN NOT NULL DEFAULT true,
  professional_inspection_required BOOLEAN NOT NULL DEFAULT false,
  last_checked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_diag_findings_run
  ON public.device_diagnostic_findings (diagnostic_run_id, status);

ALTER TABLE public.device_diagnostic_findings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owners read device_diagnostic_findings" ON public.device_diagnostic_findings;
CREATE POLICY "Owners read device_diagnostic_findings"
  ON public.device_diagnostic_findings FOR SELECT
  TO authenticated
  USING (owner_id = auth.uid());

-- 3. Safe troubleshooting audit trail (never bypasses safety locks or energizes relays)
CREATE TABLE IF NOT EXISTS public.device_troubleshooting_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  device_id UUID NOT NULL REFERENCES public.devices(id) ON DELETE CASCADE,
  diagnostic_run_id UUID REFERENCES public.device_diagnostic_runs(id) ON DELETE SET NULL,
  finding_code TEXT NOT NULL,
  action_key TEXT NOT NULL,
  selected_recommendation TEXT NOT NULL,
  user_confirmed BOOLEAN NOT NULL DEFAULT false,
  action_result TEXT NOT NULL CHECK (
    action_result IN ('INITIATED', 'COMPLETED', 'GUIDANCE_VIEWED', 'BLOCKED_BY_SAFETY', 'NOT_PERMITTED', 'FAILED')
  ),
  result_detail TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_troubleshoot_events_device_time
  ON public.device_troubleshooting_events (device_id, created_at DESC);

ALTER TABLE public.device_troubleshooting_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owners read device_troubleshooting_events" ON public.device_troubleshooting_events;
CREATE POLICY "Owners read device_troubleshooting_events"
  ON public.device_troubleshooting_events FOR SELECT
  TO authenticated
  USING (owner_id = auth.uid());

-- 4. Extend notification check constraint cleanly with device diagnostics notifications
ALTER TABLE public.notifications
  DROP CONSTRAINT IF EXISTS notifications_notification_type_check;

ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_notification_type_check CHECK (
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
      'firmware_update_started', 'firmware_recovery_required', 'firmware_security_advisory',
      'protocol_negotiation_failed', 'proprietary_protocol_unavailable',
      'cable_incompatibility_detected', 'unsupported_target_device',
      'safe_fallback_activated', 'high_power_protocol_blocked', 'protocol_capability_lost',
      'optimization_plan_created', 'charging_target_reached', 'adaptive_charging_unavailable',
      'charging_delayed_by_schedule', 'battery_telemetry_stale_alert',
      'optimization_blocked_by_safety', 'overnight_target_at_risk',
      'monthly_estimated_cost_summary', 'unusual_energy_consumption',
      'energy_measurement_unavailable', 'energy_telemetry_inconsistency',
      'tariff_configuration_expiring', 'off_peak_savings_opportunity',
      'tariff_plan_recommended', 'tariff_plan_accepted', 'tariff_plan_scheduled',
      'tariff_plan_review_required', 'tariff_plan_departure_missed',
      'tariff_plan_blocked_by_safety', 'tariff_plan_window_missed', 'tariff_plan_completed',
      'diagnostic_critical_fault', 'diagnostic_telemetry_unavailable',
      'diagnostic_command_failures_repeated', 'diagnostic_inspection_required',
      'diagnostic_recovery_ready'
    )
  );

GRANT SELECT ON TABLE public.device_diagnostic_runs TO authenticated;
GRANT ALL ON TABLE public.device_diagnostic_runs TO service_role;
GRANT SELECT ON TABLE public.device_diagnostic_findings TO authenticated;
GRANT ALL ON TABLE public.device_diagnostic_findings TO service_role;
GRANT SELECT ON TABLE public.device_troubleshooting_events TO authenticated;
GRANT ALL ON TABLE public.device_troubleshooting_events TO service_role;

NOTIFY pgrst, 'reload schema';
