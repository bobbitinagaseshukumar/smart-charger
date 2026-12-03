-- 021_notifications_extensions.sql
-- Extends public.notifications with categories, severity levels, idempotent source deduplication,
-- deep-link targets, and structured metadata without modifying other tables.

ALTER TABLE public.notifications
  DROP CONSTRAINT IF EXISTS notifications_notification_type_check;

ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'DEVICE'
    CHECK (category IN ('CHARGING', 'AUTOMATION', 'DEVICE', 'SAFETY_FAULT', 'SECURITY')),
  ADD COLUMN IF NOT EXISTS severity TEXT NOT NULL DEFAULT 'info'
    CHECK (severity IN ('info', 'warning', 'critical')),
  ADD COLUMN IF NOT EXISTS source_event_id TEXT,
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT,
  ADD COLUMN IF NOT EXISTS deep_link TEXT,
  ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(metadata) = 'object');

ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_notification_type_check
  CHECK (notification_type IN (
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
    'security_alert'
  ));

CREATE UNIQUE INDEX IF NOT EXISTS uq_notifications_idempotency_key
  ON public.notifications (idempotency_key)
  WHERE idempotency_key IS NOT NULL;
