-- 044_login_otp_and_isolation_perf.sql
-- Adds server-enforced Login OTP challenges (for both email/password & Google sign-in),
-- server-verifiable session OTP flags on user_auth_sessions, and performance indexes.

CREATE TABLE IF NOT EXISTS public.login_otp_challenges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  email CITEXT NOT NULL,
  login_method TEXT NOT NULL CHECK (login_method IN ('password', 'google')),
  otp_hash TEXT NOT NULL,
  challenge_token_hash TEXT NOT NULL UNIQUE,
  auth_session_id TEXT,
  encrypted_session_payload TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts INTEGER NOT NULL DEFAULT 5 CHECK (max_attempts >= 1),
  resend_count INTEGER NOT NULL DEFAULT 0 CHECK (resend_count >= 0),
  last_resent_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'completed', 'expired', 'locked', 'superseded')),
  request_ip TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  consumed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_login_otp_user_email_status
  ON public.login_otp_challenges (user_id, email, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_login_otp_expires_at
  ON public.login_otp_challenges (expires_at);

ALTER TABLE public.login_otp_challenges ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.login_otp_challenges FROM anon, authenticated;
GRANT ALL ON TABLE public.login_otp_challenges TO service_role;

COMMENT ON TABLE public.login_otp_challenges IS 'Short-lived hashed OTP login verification challenges for password and Google sign-in; backend service_role only.';

-- Server-verifiable OTP verification state on user_auth_sessions
ALTER TABLE public.user_auth_sessions
  ADD COLUMN IF NOT EXISTS otp_verified BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS otp_verified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS otp_challenge_id UUID REFERENCES public.login_otp_challenges(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_user_auth_sessions_sid_lookup
  ON public.user_auth_sessions (user_id, auth_session_id, revoked_at, otp_verified)
  WHERE auth_session_id IS NOT NULL;

-- Performance indexes for high-frequency user-scoped dashboard & history queries
CREATE INDEX IF NOT EXISTS idx_charging_sessions_owner_device_started
  ON public.charging_sessions (owner_id, device_id, started_at DESC);

CREATE INDEX IF NOT EXISTS idx_automation_rules_owner_device
  ON public.automation_rules (owner_id, device_id, enabled);

CREATE INDEX IF NOT EXISTS idx_charging_schedules_owner_device
  ON public.charging_schedules (owner_id, device_id, enabled);

CREATE INDEX IF NOT EXISTS idx_device_telemetry_battery_latest
  ON public.device_telemetry (device_id, reported_at DESC)
  WHERE battery_percentage IS NOT NULL;

-- Extend notifications check constraint to include login_otp alongside all existing types
ALTER TABLE public.notifications
  DROP CONSTRAINT IF EXISTS notifications_notification_type_check;

ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_notification_type_check
  CHECK (
    notification_type IN (
      'charging_started', 'charging_stopped', 'target_reached', 'duration_expired',
      'charging_interrupted', 'charging_command_failed', 'automation_enabled',
      'automation_disabled', 'automation_paused', 'threshold_updated', 'schedule_started',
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
