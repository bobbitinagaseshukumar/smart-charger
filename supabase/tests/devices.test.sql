-- supabase/tests/devices.test.sql
-- Verifies device registration, ownership constraints, pairing expiration, and command uniqueness.

BEGIN;

DO $$
DECLARE
  u1 UUID := gen_random_uuid();
  dev_id UUID;
  failed BOOLEAN := false;
BEGIN
  INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
  VALUES (u1, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'devtest@smartswitch.local', '', now(), now());

  -- 1. Device registration requires valid owner when active
  BEGIN
    INSERT INTO public.devices (owner_id, device_identifier, device_name, device_status)
    VALUES (NULL, 'sw_bad_owner_01', 'Invalid Active', 'active');
  EXCEPTION WHEN check_violation THEN
    failed := true;
  END;
  IF NOT failed THEN
    RAISE EXCEPTION 'Expected active device without owner_id to fail CHECK constraint.';
  END IF;

  -- 2. Valid device registration
  INSERT INTO public.devices (owner_id, device_identifier, device_name, device_status)
  VALUES (u1, 'sw_valid_dev_01', 'Office Switch', 'active')
  RETURNING id INTO dev_id;

  -- 3. Pairing expiration constraint (expires_at <= created_at rejected)
  failed := false;
  BEGIN
    INSERT INTO public.device_pairing_sessions (
      device_id, user_id, pairing_method, pairing_token_hash, created_at, expires_at
    ) VALUES (
      dev_id, u1, 'qr', 'hash_abc', now(), now() - interval '1 minute'
    );
  EXCEPTION WHEN check_violation THEN
    failed := true;
  END;
  IF NOT failed THEN
    RAISE EXCEPTION 'Expected expired pairing session (expires_at < created_at) to fail.';
  END IF;

  -- 4. Command uniqueness constraint
  INSERT INTO public.device_commands (
    device_id, owner_id, command_type, command_identifier, expires_at
  ) VALUES (
    dev_id, u1, 'POWER_ON', 'cmd_unique_001', now() + interval '30 seconds'
  );

  failed := false;
  BEGIN
    INSERT INTO public.device_commands (
      device_id, owner_id, command_type, command_identifier, expires_at
    ) VALUES (
      dev_id, u1, 'POWER_OFF', 'cmd_unique_001', now() + interval '30 seconds'
    );
  EXCEPTION WHEN unique_violation THEN
    failed := true;
  END;
  IF NOT failed THEN
    RAISE EXCEPTION 'Expected duplicate command_identifier to fail unique constraint.';
  END IF;
END;
$$;

ROLLBACK;
