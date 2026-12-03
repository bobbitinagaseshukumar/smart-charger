-- 041_fix_device_hardware_column_guard.sql
-- Fix PostgreSQL role check (current_setting('role', true) = 'authenticated') so PostgREST client role mutations
-- on sensitive profile and hardware/firmware columns are blocked reliably at database trigger level.

CREATE OR REPLACE FUNCTION public.guard_profile_sensitive_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF current_setting('role', true) IN ('authenticated', 'anon')
     OR current_user IN ('authenticated', 'anon') THEN
    IF NEW.account_status IS DISTINCT FROM OLD.account_status THEN
      RAISE EXCEPTION 'Modifying account_status directly is prohibited.';
    END IF;
    IF NEW.email IS DISTINCT FROM OLD.email THEN
      RAISE EXCEPTION 'Profile email may only change after Auth verification.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.guard_device_hardware_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF current_setting('role', true) IN ('authenticated', 'anon')
     OR current_user IN ('authenticated', 'anon') THEN
    IF NEW.owner_id IS DISTINCT FROM OLD.owner_id
       OR NEW.device_identifier IS DISTINCT FROM OLD.device_identifier
       OR NEW.firmware_version IS DISTINCT FROM OLD.firmware_version
       OR NEW.bootloader_version IS DISTINCT FROM OLD.bootloader_version
       OR NEW.ota_supported IS DISTINCT FROM OLD.ota_supported
       OR NEW.rollback_supported IS DISTINCT FROM OLD.rollback_supported
       OR NEW.active_ota_partition IS DISTINCT FROM OLD.active_ota_partition THEN
      RAISE EXCEPTION 'Hardware identity, ownership, and firmware state are controller/server-controlled.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

NOTIFY pgrst, 'reload schema';
