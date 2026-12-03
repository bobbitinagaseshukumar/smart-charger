-- 037_admin_portal_support_and_settings.sql
-- Production-ready Admin Portal tables, Support Ticketing with internal note isolation,
-- System Settings, Account Suspension columns, and Audit Log Immutability Guards.

-- 1. Controlled Admin Role Registry (never self-assignable by ordinary users)
CREATE TABLE IF NOT EXISTS public.admin_roles (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  role TEXT NOT NULL
    CHECK (role IN ('super_admin', 'admin', 'support_admin', 'read_only_admin')),
  permissions JSONB NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(permissions) = 'array'),
  is_active BOOLEAN NOT NULL DEFAULT true,
  granted_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  grant_reason TEXT CHECK (grant_reason IS NULL OR char_length(grant_reason) <= 400),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_roles_active_role
  ON public.admin_roles (role, is_active);

ALTER TABLE public.admin_roles ENABLE ROW LEVEL SECURITY;

-- Users may read ONLY their own active admin assignment; inserts/updates/deletes are strictly service_role/SQL only.
DROP POLICY IF EXISTS admin_roles_select_self ON public.admin_roles;
CREATE POLICY admin_roles_select_self ON public.admin_roles
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

REVOKE INSERT, UPDATE, DELETE ON TABLE public.admin_roles FROM anon, authenticated;
GRANT SELECT ON TABLE public.admin_roles TO authenticated;
GRANT ALL ON TABLE public.admin_roles TO service_role;

-- 2. Extend profiles with suspension audit metadata (never store secrets)
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS suspended_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS suspended_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS suspension_reason TEXT;

-- Prevent ordinary users from tampering with their own account_status or suspension fields via RLS UPDATE
CREATE OR REPLACE FUNCTION public.guard_profile_status_self_update()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF current_setting('role', true) = 'authenticated' THEN
    IF NEW.account_status IS DISTINCT FROM OLD.account_status
       OR NEW.suspended_at IS DISTINCT FROM OLD.suspended_at
       OR NEW.suspended_by IS DISTINCT FROM OLD.suspended_by
       OR NEW.suspension_reason IS DISTINCT FROM OLD.suspension_reason THEN
      RAISE EXCEPTION 'Account status and suspension fields can only be modified by authorized administrators.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_profile_status_self_update ON public.profiles;
CREATE TRIGGER trg_guard_profile_status_self_update
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_profile_status_self_update();

-- 3. Support Request & Internal Admin Notes System
CREATE TABLE IF NOT EXISTS public.support_tickets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_number TEXT UNIQUE NOT NULL,
  user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  requester_name TEXT NOT NULL CHECK (char_length(trim(requester_name)) BETWEEN 1 AND 120),
  requester_email CITEXT NOT NULL,
  device_id UUID REFERENCES public.devices(id) ON DELETE SET NULL,
  subject TEXT NOT NULL CHECK (char_length(trim(subject)) BETWEEN 3 AND 200),
  category TEXT NOT NULL DEFAULT 'general'
    CHECK (category IN ('general', 'pairing', 'connectivity', 'charging', 'safety_fault', 'account', 'firmware', 'billing')),
  priority TEXT NOT NULL DEFAULT 'normal'
    CHECK (priority IN ('low', 'normal', 'high', 'critical')),
  status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'in_progress', 'waiting_user', 'escalated', 'resolved', 'closed')),
  assigned_admin_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  escalated_safety BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.support_ticket_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id UUID NOT NULL REFERENCES public.support_tickets(id) ON DELETE CASCADE,
  author_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  author_role TEXT NOT NULL CHECK (author_role IN ('user', 'admin', 'system')),
  is_internal_note BOOLEAN NOT NULL DEFAULT false,
  message TEXT NOT NULL CHECK (char_length(trim(message)) BETWEEN 1 AND 4000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_support_tickets_status_priority
  ON public.support_tickets (status, priority, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_support_tickets_user_created
  ON public.support_tickets (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_support_messages_ticket_created
  ON public.support_ticket_messages (ticket_id, created_at ASC);

ALTER TABLE public.support_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_ticket_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS support_tickets_select_own ON public.support_tickets;
CREATE POLICY support_tickets_select_own ON public.support_tickets
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS support_tickets_insert_own ON public.support_tickets;
CREATE POLICY support_tickets_insert_own ON public.support_tickets
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

-- Strict user isolation: ordinary users can NEVER read or write internal admin notes via RLS
DROP POLICY IF EXISTS support_messages_select_public_own ON public.support_ticket_messages;
CREATE POLICY support_messages_select_public_own ON public.support_ticket_messages
  FOR SELECT TO authenticated
  USING (
    is_internal_note = false
    AND EXISTS (
      SELECT 1 FROM public.support_tickets t
      WHERE t.id = ticket_id AND t.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS support_messages_insert_public_own ON public.support_ticket_messages;
CREATE POLICY support_messages_insert_public_own ON public.support_ticket_messages
  FOR INSERT TO authenticated
  WITH CHECK (
    is_internal_note = false
    AND author_role = 'user'
    AND auth.uid() = author_user_id
    AND EXISTS (
      SELECT 1 FROM public.support_tickets t
      WHERE t.id = ticket_id AND t.user_id = auth.uid()
    )
  );

GRANT SELECT, INSERT ON TABLE public.support_tickets TO authenticated;
GRANT SELECT, INSERT ON TABLE public.support_ticket_messages TO authenticated;
GRANT ALL ON TABLE public.support_tickets TO service_role;
GRANT ALL ON TABLE public.support_ticket_messages TO service_role;

-- 4. Platform Settings & Firmware Release Advisories (non-secret administrative config only)
CREATE TABLE IF NOT EXISTS public.system_settings (
  key TEXT PRIMARY KEY CHECK (char_length(trim(key)) BETWEEN 1 AND 80),
  value JSONB NOT NULL,
  description TEXT,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.system_settings (key, value, description)
VALUES
  ('allow_public_registration', 'true'::jsonb, 'Allow new customer account self-registration on Web and Mobile'),
  ('maintenance_banner', '{"enabled":false,"message":""}'::jsonb, 'Optional platform-wide maintenance notice for dashboards'),
  ('recommended_firmware_version', '"2.3.0"'::jsonb, 'Latest recommended SMART SWITCH controller firmware version'),
  ('telemetry_retention_days', '90'::jsonb, 'Recorded telemetry retention target in days'),
  ('emergency_off_enabled', 'true'::jsonb, 'Allow authorized Super Admin/Admin emergency POWER_OFF dispatch with controller ack')
ON CONFLICT (key) DO NOTHING;

ALTER TABLE public.system_settings ENABLE ROW LEVEL SECURITY;
-- Safe read-only visibility via backend admin API; zero client insert/update/delete policies
REVOKE ALL ON TABLE public.system_settings FROM anon, authenticated;
GRANT ALL ON TABLE public.system_settings TO service_role;

-- 5. Security Audit Logs Immutability & Indexing
CREATE INDEX IF NOT EXISTS idx_security_audit_logs_created_desc
  ON public.security_audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_security_audit_logs_action_created
  ON public.security_audit_logs (action, created_at DESC);

-- Prevent modification or deletion of historical audit entries
REVOKE INSERT, UPDATE, DELETE ON TABLE public.security_audit_logs FROM anon, authenticated;
GRANT SELECT ON TABLE public.security_audit_logs TO authenticated;
GRANT ALL ON TABLE public.security_audit_logs TO service_role;

CREATE OR REPLACE FUNCTION public.guard_immutable_audit_logs()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'security_audit_logs records are immutable and cannot be deleted.';
  END IF;

  -- Allow cascading ON DELETE SET NULL for foreign key cleanup without touching content
  IF TG_OP = 'UPDATE' THEN
    IF NEW.action IS DISTINCT FROM OLD.action
       OR NEW.resource_type IS DISTINCT FROM OLD.resource_type
       OR NEW.resource_id IS DISTINCT FROM OLD.resource_id
       OR NEW.result IS DISTINCT FROM OLD.result
       OR NEW.metadata IS DISTINCT FROM OLD.metadata
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'security_audit_logs entries are append-only and cannot be modified.';
    END IF;
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_immutable_audit_logs ON public.security_audit_logs;
CREATE TRIGGER trg_guard_immutable_audit_logs
  BEFORE UPDATE OR DELETE ON public.security_audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_immutable_audit_logs();

NOTIFY pgrst, 'reload schema';
