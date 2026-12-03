-- 013_security_audit_logs.sql
-- Immutable security and ownership audit trail. Never store passwords, tokens, or secrets in metadata.

CREATE TABLE IF NOT EXISTS public.security_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  device_id UUID REFERENCES public.devices(id) ON DELETE SET NULL,
  action TEXT NOT NULL CHECK (char_length(trim(action)) BETWEEN 1 AND 80),
  resource_type TEXT NOT NULL CHECK (char_length(trim(resource_type)) BETWEEN 1 AND 60),
  resource_id TEXT,
  result TEXT NOT NULL CHECK (result IN ('success', 'failure', 'denied')),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(metadata) = 'object'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.security_audit_logs IS 'Security-critical audit trail for pairing, ownership, configuration, and access events.';
