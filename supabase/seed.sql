-- supabase/seed.sql
-- DEVELOPMENT-ONLY SEED DATA. Never run against production databases.
-- Uses deterministic UUIDs for local verification of devices, configurations, schedules, and notifications.

DO $$
DECLARE
  dev_user_1 UUID := '11111111-1111-1111-1111-111111111111';
  dev_user_2 UUID := '22222222-2222-2222-2222-222222222222';
  dev_device_1 UUID := 'aaaa1111-1111-1111-1111-111111111111';
  dev_device_2 UUID := 'aaaa2222-2222-2222-2222-222222222222';
BEGIN
  -- Create local development auth stubs (no usable password; local testing context only)
  INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
  VALUES
    (dev_user_1, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'dev-alice@example.local', '', now(), '{"full_name":"Alice Dev","timezone":"Asia/Kolkata"}'::jsonb, now(), now()),
    (dev_user_2, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'dev-bob@example.local', '', now(), '{"full_name":"Bob Dev","timezone":"UTC"}'::jsonb, now(), now())
  ON CONFLICT (id) DO NOTHING;

  -- Profiles are auto-created by trigger, ensure idempotency
  INSERT INTO public.devices (
    id, owner_id, device_identifier, device_name, device_model, hardware_revision,
    firmware_version, device_status, connection_type, connection_status, relay_state, last_seen_at
  ) VALUES
    (dev_device_1, dev_user_1, 'sw_dev_desk_01', 'Desk Phone Charger', 'SMART-SWITCH-GEN1', 'revA', '1.0.0-dev', 'active', 'both', 'online', 'OFF', now()),
    (dev_device_2, dev_user_2, 'sw_dev_bed_02', 'Bedside Charger', 'SMART-SWITCH-GEN1', 'revA', '1.0.0-dev', 'active', 'wifi', 'offline', 'OFF', now() - interval '1 hour')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.device_internal_credentials (device_id, claim_code_hash)
  VALUES
    (dev_device_1, encode(digest('dev-claim-01', 'sha256'), 'hex')),
    (dev_device_2, encode(digest('dev-claim-02', 'sha256'), 'hex'))
  ON CONFLICT (device_id) DO NOTHING;

  INSERT INTO public.charging_configurations (
    device_id, owner_id, start_percentage, stop_percentage, charging_mode, duration_minutes, enabled
  ) VALUES
    (dev_device_1, dev_user_1, 20, 85, 'AUTO_SOC', 60, true),
    (dev_device_2, dev_user_2, 25, 80, 'SCHEDULE', 90, true)
  ON CONFLICT DO NOTHING;

  INSERT INTO public.charging_schedules (
    device_id, owner_id, schedule_name, start_time, end_time, timezone, repeat_days, enabled
  ) VALUES
    (dev_device_1, dev_user_1, 'Overnight Maintenance', '22:30', '06:00', 'Asia/Kolkata', ARRAY[1,2,3,4,5]::SMALLINT[], true)
  ON CONFLICT DO NOTHING;

  INSERT INTO public.notifications (
    user_id, device_id, notification_type, title, message, is_read
  ) VALUES
    (dev_user_1, dev_device_1, 'pairing_success', 'Device Paired', 'Desk Phone Charger (sw_dev_desk_01) is ready.', false)
  ON CONFLICT DO NOTHING;
END;
$$;
