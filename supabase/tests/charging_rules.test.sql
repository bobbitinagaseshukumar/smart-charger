-- supabase/tests/charging_rules.test.sql
-- Verifies charging percentage validation, invalid configurations, schedules, and telemetry constraints.

BEGIN;

DO $$
DECLARE
  u1 UUID := gen_random_uuid();
  dev_id UUID;
  failed BOOLEAN;
BEGIN
  INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
  VALUES (u1, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ruletest@smartswitch.local', '', now(), now());

  INSERT INTO public.devices (owner_id, device_identifier, device_name, device_status)
  VALUES (u1, 'sw_rule_dev_01', 'Rule Switch', 'active')
  RETURNING id INTO dev_id;

  -- 1. Reject start_percentage >= stop_percentage
  failed := false;
  BEGIN
    INSERT INTO public.charging_configurations (device_id, owner_id, start_percentage, stop_percentage, charging_mode)
    VALUES (dev_id, u1, 85, 85, 'AUTO_SOC');
  EXCEPTION WHEN check_violation OR raise_exception THEN
    failed := true;
  END;
  IF NOT failed THEN
    RAISE EXCEPTION 'Expected equal start/stop percentage to fail.';
  END IF;

  -- 2. Reject out-of-range percentage (> 100)
  failed := false;
  BEGIN
    INSERT INTO public.charging_configurations (device_id, owner_id, start_percentage, stop_percentage, charging_mode)
    VALUES (dev_id, u1, 20, 105, 'AUTO_SOC');
  EXCEPTION WHEN check_violation THEN
    failed := true;
  END;
  IF NOT failed THEN
    RAISE EXCEPTION 'Expected stop_percentage > 100 to fail.';
  END IF;

  -- 3. Reject invalid telemetry battery percentage
  failed := false;
  BEGIN
    INSERT INTO public.device_telemetry (
      device_id, battery_percentage, charging_state, power_state, connection_type, source, reported_at
    ) VALUES (
      dev_id, 120, 'charging', 'ON', 'wifi', 'phone_os_android', now()
    );
  EXCEPTION WHEN check_violation THEN
    failed := true;
  END;
  IF NOT failed THEN
    RAISE EXCEPTION 'Expected telemetry battery_percentage > 100 to fail.';
  END IF;

  -- 4. Allow valid overnight schedule (22:00 -> 06:00) and valid configuration (20 -> 85)
  INSERT INTO public.charging_configurations (device_id, owner_id, start_percentage, stop_percentage, charging_mode)
  VALUES (dev_id, u1, 20, 85, 'AUTO_SOC');

  INSERT INTO public.charging_schedules (device_id, owner_id, schedule_name, start_time, end_time, timezone, repeat_days)
  VALUES (dev_id, u1, 'Overnight', '22:00', '06:00', 'UTC', ARRAY[1,2,3,4,5]::SMALLINT[]);
END;
$$;

ROLLBACK;
