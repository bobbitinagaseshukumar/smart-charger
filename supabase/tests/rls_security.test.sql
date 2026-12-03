-- supabase/tests/rls_security.test.sql
-- Comprehensive cross-user RLS verification across devices, configs, telemetry, commands, and internal credentials.

BEGIN;

DO $$
DECLARE
  u1 UUID := gen_random_uuid();
  u2 UUID := gen_random_uuid();
  d1 UUID;
  cnt INTEGER;
  denied BOOLEAN;
BEGIN
  INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
  VALUES
    (u1, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rls1@smartswitch.local', '', now(), now()),
    (u2, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rls2@smartswitch.local', '', now(), now());

  INSERT INTO public.devices (owner_id, device_identifier, device_name, device_status)
  VALUES (u1, 'sw_rls_01', 'Private Switch', 'active')
  RETURNING id INTO d1;

  INSERT INTO public.device_internal_credentials (device_id, claim_code_hash)
  VALUES (d1, 'sha256_secret_hash');

  INSERT INTO public.charging_configurations (device_id, owner_id, start_percentage, stop_percentage, charging_mode)
  VALUES (d1, u1, 20, 85, 'AUTO_SOC');

  INSERT INTO public.device_telemetry (device_id, battery_percentage, charging_state, power_state, connection_type, source, reported_at)
  VALUES (d1, 55, 'charging', 'ON', 'wifi', 'phone_os_android', now());

  INSERT INTO public.device_commands (device_id, owner_id, command_type, command_identifier, expires_at)
  VALUES (d1, u1, 'POWER_ON', 'cmd_rls_test_01', now() + interval '1 minute');

  -- Authenticate as User 2
  PERFORM set_config('request.jwt.claim.sub', u2::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  SET LOCAL ROLE authenticated;

  SELECT COUNT(*) INTO cnt FROM public.devices;
  IF cnt <> 0 THEN RAISE EXCEPTION 'User 2 read User 1 device.'; END IF;

  SELECT COUNT(*) INTO cnt FROM public.charging_configurations;
  IF cnt <> 0 THEN RAISE EXCEPTION 'User 2 read User 1 charging configuration.'; END IF;

  SELECT COUNT(*) INTO cnt FROM public.device_telemetry;
  IF cnt <> 0 THEN RAISE EXCEPTION 'User 2 read User 1 telemetry.'; END IF;

  SELECT COUNT(*) INTO cnt FROM public.device_commands;
  IF cnt <> 0 THEN RAISE EXCEPTION 'User 2 read User 1 commands.'; END IF;

  -- Even as Owner (User 1), device_internal_credentials must never be readable from client RLS
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', u1::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  SET LOCAL ROLE authenticated;

  denied := false;
  BEGIN
    SELECT COUNT(*) INTO cnt FROM public.device_internal_credentials;
    IF cnt <> 0 THEN
      RAISE EXCEPTION 'Authenticated user read internal device credentials.';
    END IF;
  EXCEPTION WHEN insufficient_privilege THEN
    denied := true;
  END;
END;
$$;

ROLLBACK;
