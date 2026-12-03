-- 028_supabase_role_grants.sql
-- Ensures Supabase API roles (service_role, authenticated) hold required PostgreSQL schema/table grants
-- when migrations are applied via direct pooler connections, while preserving strict RLS isolation.

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

-- Trusted backend service_role access across all application tables, sequences, and functions
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT ALL ON ALL FUNCTIONS IN SCHEMA public TO service_role;

-- Authenticated user access (strictly gated by Row Level Security policies on every table)
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated;

-- Defense-in-depth: revoke client access to internal credential & migration tables completely
REVOKE ALL ON TABLE public.device_internal_credentials FROM anon, authenticated;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = '_smart_switch_migrations'
  ) THEN
    REVOKE ALL ON TABLE public._smart_switch_migrations FROM anon, authenticated;
    ALTER TABLE public._smart_switch_migrations ENABLE ROW LEVEL SECURITY;
  END IF;
END
$$;

-- Default grants for any future migrations executed via pooler
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO authenticated;

NOTIFY pgrst, 'reload schema';
