-- 023_push_device_tokens.sql
-- Dedicated table storing user-associated Expo / FCM / APNs push notification tokens.

CREATE TABLE IF NOT EXISTS public.push_device_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  token TEXT NOT NULL CHECK (char_length(trim(token)) BETWEEN 16 AND 512),
  platform TEXT NOT NULL CHECK (platform IN ('android', 'ios', 'web')),
  provider TEXT NOT NULL DEFAULT 'expo' CHECK (provider IN ('expo', 'fcm', 'apns')),
  device_label TEXT,
  active BOOLEAN NOT NULL DEFAULT true,
  last_refreshed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_push_user_token UNIQUE (user_id, token)
);

COMMENT ON TABLE public.push_device_tokens IS 'Active mobile/web push tokens scoped by user_id and deactivated on logout or revocation.';
