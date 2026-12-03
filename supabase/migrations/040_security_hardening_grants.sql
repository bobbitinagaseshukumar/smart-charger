-- 040_security_hardening_grants.sql
-- Defense-in-depth privilege hardening, sensitive column mutation guards, and server-only table revocations.

-- 1. Ensure strictly server-managed operational tables cannot be queried or mutated by anon/authenticated roles
REVOKE ALL ON TABLE public.password_reset_challenges FROM anon, authenticated;
REVOKE ALL ON TABLE public.notification_delivery_attempts FROM anon, authenticated;
REVOKE ALL ON TABLE public.email_webhook_events FROM anon, authenticated;
REVOKE ALL ON TABLE public.notification_cooldown_state FROM anon, authenticated;
REVOKE ALL ON TABLE public.admin_roles FROM anon, authenticated;

-- 2. Prevent privilege/status self-tampering on profiles via direct client PostgREST calls
CREATE OR REPLACE FUNCTION public.guard_profile_sensitive_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF COALESCE(current_setting('request.jwt.claim.role', true), '') = 'authenticated' THEN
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

DROP TRIGGER IF EXISTS trg_guard_profile_sensitive_columns ON public.profiles;
CREATE TRIGGER trg_guard_profile_sensitive_columns
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_profile_sensitive_columns();

-- 3. Prevent direct client manipulation of hardware-verified firmware/OTA/safety status columns via PostgREST
CREATE OR REPLACE FUNCTION public.guard_device_hardware_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF COALESCE(current_setting('request.jwt.claim.role', true), '') = 'authenticated' THEN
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

DROP TRIGGER IF EXISTS trg_guard_device_hardware_columns ON public.devices;
CREATE TRIGGER trg_guard_device_hardware_columns
  BEFORE UPDATE ON public.devices
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_device_hardware_columns();

NOTIFY pgrst, 'reload schema';
