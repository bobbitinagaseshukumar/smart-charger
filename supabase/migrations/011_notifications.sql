-- 011_notifications.sql
-- User-scoped charging, connectivity, pairing, and security notifications.

CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  device_id UUID REFERENCES public.devices(id) ON DELETE SET NULL,
  notification_type TEXT NOT NULL
    CHECK (notification_type IN (
      'charging_started',
      'charging_stopped',
      'target_reached',
      'device_offline',
      'device_online',
      'pairing_success',
      'pairing_failure',
      'device_error',
      'security_alert'
    )),
  title TEXT NOT NULL CHECK (char_length(trim(title)) BETWEEN 1 AND 160),
  message TEXT NOT NULL CHECK (char_length(trim(message)) BETWEEN 1 AND 1000),
  is_read BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  read_at TIMESTAMPTZ,
  CONSTRAINT chk_notification_read_at CHECK (read_at IS NULL OR read_at >= created_at)
);

COMMENT ON TABLE public.notifications IS 'User alerts and notification inbox entries isolated per user_id.';
