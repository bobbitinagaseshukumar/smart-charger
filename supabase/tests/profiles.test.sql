-- supabase/tests/profiles.test.sql
-- Verifies automatic profile creation on auth.users insert and profile RLS isolation.

BEGIN;

DO $$
DECLARE
  u1 UUID := gen_random_uuid();
  u2 UUID := gen_random_uuid();
  row_count INTEGER;
BEGIN
  INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, raw_user_meta_data, created_at, updated_at)
  VALUES
    (u1, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'test1@smartswitch.local', '', '{"full_name":"Test User One"}'::jsonb, now(), now()),
    (u2, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'test2@smartswitch.local', '', '{"full_name":"Test User Two"}'::jsonb, now(), now());

  -- 1. Profile auto-created by trigger
  SELECT COUNT(*) INTO row_count FROM public.profiles WHERE id IN (u1, u2);
  IF row_count <> 2 THEN
    RAISE EXCEPTION 'Expected 2 auto-created profiles, got %', row_count;
  END IF;

  -- 2. Authenticated user 1 sees only own profile under RLS
  PERFORM set_config('request.jwt.claim.sub', u1::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  SET LOCAL ROLE authenticated;

  SELECT COUNT(*) INTO row_count FROM public.profiles WHERE id IN (u1, u2);
  IF row_count <> 1 THEN
    RAISE EXCEPTION 'RLS failure: user 1 saw % profiles instead of 1', row_count;
  END IF;

  UPDATE public.profiles SET full_name = 'Updated U1' WHERE id = u1;
  UPDATE public.profiles SET full_name = 'Hijacked U2' WHERE id = u2;
  GET DIAGNOSTICS row_count = ROW_COUNT;
  IF row_count <> 0 THEN
    RAISE EXCEPTION 'RLS failure: user 1 modified user 2 profile';
  END IF;
END;
$$;

ROLLBACK;
