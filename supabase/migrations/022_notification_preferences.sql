-- 022_notification_preferences.sql
-- Dedicated table for per-user notification category & channel preferences.
-- Strictly informational; never alters physical hardware protection behavior.

CREATE TABLE IF NOT EXISTS public.notification_preferences (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  charging_events BOOLEAN NOT NULL DEFAULT true,
  automation_events BOOLEAN NOT NULL DEFAULT true,
  device_connectivity BOOLEAN NOT NULL DEFAULT true,
  safety_warnings BOOLEAN NOT NULL DEFAULT true,
  fault_notifications BOOLEAN NOT NULL DEFAULT true,
  push_enabled BOOLEAN NOT NULL DEFAULT true,
  email_alerts_enabled BOOLEAN NOT NULL DEFAULT false,
  in_app_enabled BOOLEAN NOT NULL DEFAULT true,
  channel_matrix JSONB NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(channel_matrix) = 'object'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.notification_preferences IS 'Per-user category and channel preferences; never affects hardware electrical protection.';
