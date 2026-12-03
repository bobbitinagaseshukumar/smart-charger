-- 029_email_notification_system.sql
-- Extends SMART SWITCH notifications, preferences, and delivery ledger for full Brevo email lifecycle tracking,
-- cooldown suppression, webhook deduplication, and per-device notification preferences.

-- 1. Extend public.notifications categories, priority, template metadata, and full A-F event catalog
ALTER TABLE public.notifications
  DROP CONSTRAINT IF EXISTS notifications_category_check,
  DROP CONSTRAINT IF EXISTS notifications_notification_type_check;

ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS priority TEXT NOT NULL DEFAULT 'INFO',
  ADD COLUMN IF NOT EXISTS template_id TEXT,
  ADD COLUMN IF NOT EXISTS template_version TEXT;

ALTER TABLE public.notifications
  DROP CONSTRAINT IF EXISTS notifications_priority_check;

ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_priority_check
  CHECK (priority IN ('CRITICAL', 'WARNING', 'IMPORTANT', 'INFO', 'SUMMARY'));

ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_category_check
  CHECK (category IN ('ACCOUNT', 'CHARGING', 'AUTOMATION', 'DEVICE', 'SAFETY_FAULT', 'SECURITY', 'MAINTENANCE'));

ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_notification_type_check
  CHECK (notification_type IN (
    -- Existing core types
    'charging_started',
    'charging_stopped',
    'target_reached',
    'duration_expired',
    'charging_interrupted',
    'charging_command_failed',
    'automation_enabled',
    'automation_disabled',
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
    -- A. Account and Security Emails
    'welcome_email',
    'account_registration_confirmed',
    'email_verification',
    'password_reset_requested',
    'password_changed',
    'new_login_detected',
    'unrecognized_device_login',
    'account_security_warning',
    'device_ownership_changed',
    'account_deletion_confirmed',
    -- B. Device and Pairing Emails
    'device_paired',
    'pairing_request_received',
    'device_offline_extended',
    'device_registered',
    'device_removed',
    'device_configuration_changed',
    'firmware_update_available',
    'firmware_update_failed',
    -- C. Charging Notifications
    'min_threshold_reached',
    'max_threshold_reached',
    'manual_charging_started',
    'manual_charging_stopped',
    'scheduled_charging_started',
    'scheduled_charging_completed',
    'charging_duration_completed',
    'charging_session_summary',
    -- D. Warning Emails
    'battery_telemetry_unavailable',
    'battery_telemetry_stale',
    'battery_telemetry_sync_failed',
    'device_communication_interrupted',
    'bluetooth_disconnected',
    'wifi_disconnected',
    'internet_unavailable',
    'cloud_sync_failed',
    'charging_automation_paused',
    'charging_schedule_missed',
    'charging_command_unacknowledged',
    'charging_state_unverified',
    'device_config_sync_failed',
    'device_time_sync_failed',
    'device_resource_warning',
    -- E. Critical Safety Alerts
    'overtemperature_detected',
    'overcurrent_detected',
    'overvoltage_detected',
    'undervoltage_detected',
    'short_circuit_protection_activated',
    'hardware_protection_activated',
    'relay_fault_detected',
    'abnormal_electrical_measurement',
    'controller_safety_shutdown',
    'critical_hardware_fault',
    -- F. Recovery and Maintenance Emails
    'device_recovery_reconnected',
    'communication_restored',
    'automation_resumed',
    'warning_resolved',
    'safety_fault_cleared',
    'firmware_update_completed',
    'scheduled_maintenance_reminder',
    'device_health_report',
    'monthly_charging_report',
    'test_email'
  ));

-- 2. Extend public.notification_preferences for granular email & per-device controls
ALTER TABLE public.notification_preferences
  ADD COLUMN IF NOT EXISTS informational_emails BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS account_security_emails BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS warning_emails BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS daily_summary_enabled BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS monthly_summary_enabled BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS device_preferences JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.notification_preferences
  DROP CONSTRAINT IF EXISTS notification_preferences_device_preferences_check;

ALTER TABLE public.notification_preferences
  ADD CONSTRAINT notification_preferences_device_preferences_check
  CHECK (jsonb_typeof(device_preferences) = 'object');

-- 3. Extend public.notification_delivery_attempts for complete Brevo delivery & webhook lifecycle
ALTER TABLE public.notification_delivery_attempts
  ALTER COLUMN notification_id DROP NOT NULL;

ALTER TABLE public.notification_delivery_attempts
  DROP CONSTRAINT IF EXISTS notification_delivery_attempts_status_check;

ALTER TABLE public.notification_delivery_attempts
  ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS recipient_email TEXT,
  ADD COLUMN IF NOT EXISTS subject TEXT,
  ADD COLUMN IF NOT EXISTS template_id TEXT,
  ADD COLUMN IF NOT EXISTS template_version TEXT,
  ADD COLUMN IF NOT EXISTS priority TEXT,
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT,
  ADD COLUMN IF NOT EXISTS provider_name TEXT NOT NULL DEFAULT 'brevo',
  ADD COLUMN IF NOT EXISTS provider_status TEXT,
  ADD COLUMN IF NOT EXISTS accepted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS delivered_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS bounced_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.notification_delivery_attempts
  ADD CONSTRAINT notification_delivery_attempts_status_check
  CHECK (status IN (
    'PENDING',
    'SENT',
    'ACCEPTED_BY_BREVO',
    'DELIVERED',
    'BOUNCED',
    'REJECTED',
    'FAILED',
    'SKIPPED_UNCONFIGURED',
    'SKIPPED_PREFERENCE',
    'SUPPRESSED_COOLDOWN',
    'RETRY_EXHAUSTED'
  ));

CREATE UNIQUE INDEX IF NOT EXISTS uq_delivery_attempts_idempotency_key
  ON public.notification_delivery_attempts (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_delivery_attempts_provider_msg_id
  ON public.notification_delivery_attempts (provider_message_id)
  WHERE provider_message_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_delivery_attempts_user_created
  ON public.notification_delivery_attempts (user_id, created_at DESC)
  WHERE user_id IS NOT NULL;

DROP POLICY IF EXISTS delivery_attempts_select_own ON public.notification_delivery_attempts;
CREATE POLICY delivery_attempts_select_own ON public.notification_delivery_attempts
  FOR SELECT TO authenticated
  USING (
    auth.uid() = user_id
    OR (
      notification_id IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public.notifications n
        WHERE n.id = notification_id AND n.user_id = auth.uid()
      )
    )
  );

-- 4. Brevo delivery webhook event deduplication ledger (backend service_role only)
CREATE TABLE IF NOT EXISTS public.email_webhook_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider TEXT NOT NULL DEFAULT 'brevo',
  provider_event_id TEXT NOT NULL UNIQUE,
  provider_message_id TEXT,
  event_type TEXT NOT NULL,
  recipient_email TEXT,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  processed BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.email_webhook_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.email_webhook_events FROM anon, authenticated;
GRANT ALL ON TABLE public.email_webhook_events TO service_role;

-- 5. Cooldown and grouped suppression tracker for repeated non-critical alerts (backend service_role only)
CREATE TABLE IF NOT EXISTS public.notification_cooldown_state (
  cooldown_key TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  device_id UUID REFERENCES public.devices(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  last_sent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  suppressed_count INTEGER NOT NULL DEFAULT 0 CHECK (suppressed_count >= 0),
  last_suppressed_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.notification_cooldown_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.notification_cooldown_state FROM anon, authenticated;
GRANT ALL ON TABLE public.notification_cooldown_state TO service_role;

NOTIFY pgrst, 'reload schema';
