-- 046_push_token_installations.sql
-- Adds installation tracking and active-token indexing for push notifications across multiple user installations.

ALTER TABLE public.push_device_tokens
  ADD COLUMN IF NOT EXISTS installation_id TEXT;

CREATE INDEX IF NOT EXISTS idx_push_device_tokens_user_active
  ON public.push_device_tokens (user_id, active)
  WHERE active = true;

CREATE INDEX IF NOT EXISTS idx_push_device_tokens_user_installation
  ON public.push_device_tokens (user_id, installation_id)
  WHERE installation_id IS NOT NULL;

COMMENT ON COLUMN public.push_device_tokens.installation_id IS
  'Per-app-installation identifier enabling multiple distinct mobile devices per user account and safe token rotation.';

NOTIFY pgrst, 'reload schema';
