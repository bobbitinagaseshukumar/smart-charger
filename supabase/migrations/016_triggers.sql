-- 016_triggers.sql
-- Attaches lifecycle, validation, and audit triggers across SMART SWITCH tables.

-- Auth signup -> profile creation
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_auth_user();

-- Automatic updated_at triggers
DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_devices_updated_at ON public.devices;
CREATE TRIGGER trg_devices_updated_at
  BEFORE UPDATE ON public.devices
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_charging_configurations_updated_at ON public.charging_configurations;
CREATE TRIGGER trg_charging_configurations_updated_at
  BEFORE UPDATE ON public.charging_configurations
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_automation_rules_updated_at ON public.automation_rules;
CREATE TRIGGER trg_automation_rules_updated_at
  BEFORE UPDATE ON public.automation_rules
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_charging_schedules_updated_at ON public.charging_schedules;
CREATE TRIGGER trg_charging_schedules_updated_at
  BEFORE UPDATE ON public.charging_schedules
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- Ownership & validation triggers
DROP TRIGGER IF EXISTS trg_devices_owner_immutability ON public.devices;
CREATE TRIGGER trg_devices_owner_immutability
  BEFORE UPDATE ON public.devices
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_device_owner_immutability();

DROP TRIGGER IF EXISTS trg_devices_ownership_audit ON public.devices;
CREATE TRIGGER trg_devices_ownership_audit
  AFTER UPDATE ON public.devices
  FOR EACH ROW
  EXECUTE FUNCTION public.audit_device_ownership_change();

DROP TRIGGER IF EXISTS trg_validate_charging_configuration ON public.charging_configurations;
CREATE TRIGGER trg_validate_charging_configuration
  BEFORE INSERT OR UPDATE ON public.charging_configurations
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_charging_configuration();

DROP TRIGGER IF EXISTS trg_audit_charging_configuration ON public.charging_configurations;
CREATE TRIGGER trg_audit_charging_configuration
  AFTER INSERT OR UPDATE ON public.charging_configurations
  FOR EACH ROW
  EXECUTE FUNCTION public.audit_configuration_change();
