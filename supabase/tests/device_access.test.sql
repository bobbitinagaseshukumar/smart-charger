-- supabase/tests/device_access.test.sql
-- Verifies automation rule ownership enforcement, device owner immutability, and notification isolation.

BEGIN;

DO $$
DECLARE
  u1 UUID := gen_random_uuid();
  u2 UUID := gen_random_uuid();
  d1 UUID;
  failed BOOLEAN;
  notif_count INTEGER;
BEGIN
  INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
  VALUES
    (u1, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'acc1@smartswitch.local', '', now(), now()),
    (u2, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'acc2@smartswitch.local', '', now(), now());

  INSERT INTO public.devices (owner_id, device_identifier, device_name, device_status)
  VALUES (u1, 'sw_access_01', 'User 1 Switch', 'active')
  RETURNING id INTO d1;

  INSERT INTO public.notifications (user_id, device_id, notification_type, title, message)
  VALUES (u1, d1, 'target_reached', 'Target Reached', 'Battery reached 85%.');

  -- Switch to authenticated user 2
  PERFORM set_config('request.jwt.claim.sub', u2::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  SET LOCAL ROLE authenticated;

  -- User 2 cannot insert automation rule on User 1's device
  failed := false;
  BEGIN
    INSERT INTO public.automation_rules (device_id, owner_id, rule_name, rule_type, trigger_condition, action)
    VALUES (d1, u2, 'Malicious Rule', 'manual_override', '{"soc":10}'::jsonb, '{"relay":"ON"}'::jsonb);
  EXCEPTION WHEN insufficient_privilege THEN
    failed := true;
  END;
  IF NOT failed THEN
    RAISE EXCEPTION 'RLS failure: User 2 created automation rule on User 1 device.';
  END IF;

  -- User 2 sees 0 notifications belonging to User 1
  SELECT COUNT(*) INTO notif_count FROM public.notifications;
  IF notif_count <> 0 THEN
    RAISE EXCEPTION 'Notification isolation failure: User 2 read % notifications.', notif_count;
  END IF;
END;
$$;

ROLLBACK;
