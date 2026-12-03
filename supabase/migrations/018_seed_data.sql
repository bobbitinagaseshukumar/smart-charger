-- 018_seed_data.sql
-- Safe production-compatible migration marker.
-- IMPORTANT: Production migrations must NEVER create hardcoded users or passwords.
-- Development-only sample records are defined in supabase/seed.sql and executed only in local dev.

DO $$
BEGIN
  IF current_setting('app.environment', true) = 'development' THEN
    RAISE NOTICE 'Development environment detected; apply supabase/seed.sql for sample data.';
  END IF;
END;
$$;
