-- 030_password_reset_challenges.sql
-- Dedicated table for OTP-based password reset verification challenges.
-- Stores ONLY HMAC-hashed OTPs and SHA-256 hashed challenge/reset tokens; never plaintext OTPs or passwords.

CREATE TABLE IF NOT EXISTS public.password_reset_challenges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  email CITEXT NOT NULL,
  otp_hash TEXT NOT NULL,
  challenge_token_hash TEXT NOT NULL UNIQUE,
  verified_session_token_hash TEXT UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts INTEGER NOT NULL DEFAULT 5 CHECK (max_attempts >= 1),
  resend_count INTEGER NOT NULL DEFAULT 0 CHECK (resend_count >= 0),
  last_resent_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'verified', 'completed', 'expired', 'locked', 'superseded')),
  request_ip TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  verified_at TIMESTAMPTZ,
  consumed_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_pw_reset_email_status_created
  ON public.password_reset_challenges (email, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_pw_reset_user_created
  ON public.password_reset_challenges (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_pw_reset_expires_at
  ON public.password_reset_challenges (expires_at);

ALTER TABLE public.password_reset_challenges ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.password_reset_challenges FROM anon, authenticated;
GRANT ALL ON TABLE public.password_reset_challenges TO service_role;

COMMENT ON TABLE public.password_reset_challenges IS 'Short-lived hashed OTP challenges for password resets; backend service_role only.';

-- Allow dedicated password_reset_otp notification type in public.notifications
ALTER TABLE public.notifications
  DROP CONSTRAINT IF EXISTS notifications_notification_type_check;

ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_notification_type_check
  CHECK (notification_type IN (
    'charging_started', 'charging_stopped', 'target_reached', 'duration_expired',
    'charging_interrupted', 'charging_command_failed', 'automation_enabled',
    'automation_disabled', 'threshold_updated', 'schedule_started', 'schedule_ended',
    'override_activated', 'override_expired', 'automation_sync_failed',
    'device_connected', 'device_disconnected', 'device_offline', 'device_online',
    'device_reconnected', 'firmware_updated', 'config_synchronized', 'pairing_success',
    'pairing_failure', 'overtemperature_warning', 'controller_fault', 'safety_lock_activated',
    'output_protection_disabled', 'unexpected_switch_state', 'device_recovery',
    'device_error', 'security_alert',
    'welcome_email', 'account_registration_confirmed', 'email_verification',
    'password_reset_requested', 'password_reset_otp', 'password_changed',
    'new_login_detected', 'unrecognized_device_login', 'account_security_warning',
    'device_ownership_changed', 'account_deletion_confirmed',
    'device_paired', 'pairing_request_received', 'device_offline_extended',
    'device_registered', 'device_removed', 'device_configuration_changed',
    'firmware_update_available', 'firmware_update_failed',
    'min_threshold_reached', 'max_threshold_reached', 'manual_charging_started',
    'manual_charging_stopped', 'scheduled_charging_started', 'scheduled_charging_completed',
    'charging_duration_completed', 'charging_session_summary',
    'battery_telemetry_unavailable', 'battery_telemetry_stale', 'battery_telemetry_sync_failed',
    'device_communication_interrupted', 'bluetooth_disconnected', 'wifi_disconnected',
    'internet_unavailable', 'cloud_sync_failed', 'charging_automation_paused',
    'charging_schedule_missed', 'charging_command_unacknowledged', 'charging_state_unverified',
    'device_config_sync_failed', 'device_time_sync_failed', 'device_resource_warning',
    'overtemperature_detected', 'overcurrent_detected', 'overvoltage_detected',
    'undervoltage_detected', 'short_circuit_protection_activated', 'hardware_protection_activated',
    'relay_fault_detected', 'abnormal_electrical_measurement', 'controller_safety_shutdown',
    'critical_hardware_fault',
    'device_recovery_reconnected', 'communication_restored', 'automation_resumed',
    'warning_resolved', 'safety_fault_cleared', 'firmware_update_completed',
    'scheduled_maintenance_reminder', 'device_health_report', 'monthly_charging_report',
    'test_email'
  ));

NOTIFY pgrst, 'reload schema';
