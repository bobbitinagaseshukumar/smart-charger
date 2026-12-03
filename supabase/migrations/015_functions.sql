-- 015_functions.sql
-- Database functions for profile provisioning, timestamps, safety validation, and auditing.

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- Automatically creates a profile when a new Supabase Auth user signs up.
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  derived_name TEXT;
BEGIN
  derived_name := COALESCE(
    NULLIF(trim(NEW.raw_user_meta_data ->> 'full_name'), ''),
    NULLIF(split_part(COALESCE(NEW.email, ''), '@', 1), ''),
    'SMART SWITCH User'
  );

  INSERT INTO public.profiles (id, full_name, email, timezone, account_status)
  VALUES (
    NEW.id,
    left(derived_name, 120),
    NEW.email,
    COALESCE(NULLIF(trim(NEW.raw_user_meta_data ->> 'timezone'), ''), 'UTC'),
    'active'
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

-- Validates charging configuration ownership and monotonic versioning.
CREATE OR REPLACE FUNCTION public.validate_charging_configuration()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  actual_owner UUID;
  max_ver INTEGER;
BEGIN
  SELECT owner_id INTO actual_owner
  FROM public.devices
  WHERE id = NEW.device_id AND deleted_at IS NULL;

  IF actual_owner IS NULL THEN
    RAISE EXCEPTION 'Device % is unclaimed or does not exist.', NEW.device_id;
  END IF;

  IF actual_owner <> NEW.owner_id THEN
    RAISE EXCEPTION 'Configuration owner_id must match device owner_id.';
  END IF;

  IF NEW.start_percentage >= NEW.stop_percentage THEN
    RAISE EXCEPTION 'start_percentage (%) must be strictly lower than stop_percentage (%).',
      NEW.start_percentage, NEW.stop_percentage;
  END IF;

  IF TG_OP = 'INSERT' THEN
    SELECT COALESCE(MAX(configuration_version), 0) INTO max_ver
    FROM public.charging_configurations
    WHERE device_id = NEW.device_id;
    NEW.configuration_version := max_ver + 1;
  END IF;

  RETURN NEW;
END;
$$;

-- Prevents client sessions from reassigning device ownership directly.
CREATE OR REPLACE FUNCTION public.enforce_device_owner_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF auth.role() = 'authenticated' AND OLD.owner_id IS DISTINCT FROM NEW.owner_id THEN
    RAISE EXCEPTION 'Direct ownership reassignment is forbidden; use authorized pairing/unbind flows.';
  END IF;
  RETURN NEW;
END;
$$;

-- Records configuration changes in security_audit_logs.
CREATE OR REPLACE FUNCTION public.audit_configuration_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.security_audit_logs (
    user_id,
    device_id,
    action,
    resource_type,
    resource_id,
    result,
    metadata
  ) VALUES (
    NEW.owner_id,
    NEW.device_id,
    CASE WHEN TG_OP = 'INSERT' THEN 'CHARGING_CONFIG_CREATED' ELSE 'CHARGING_CONFIG_UPDATED' END,
    'charging_configuration',
    NEW.id::TEXT,
    'success',
    jsonb_build_object(
      'charging_mode', NEW.charging_mode,
      'start_percentage', NEW.start_percentage,
      'stop_percentage', NEW.stop_percentage,
      'configuration_version', NEW.configuration_version
    )
  );
  RETURN NEW;
END;
$$;

-- Records device ownership transitions without leaking secrets.
CREATE OR REPLACE FUNCTION public.audit_device_ownership_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.owner_id IS DISTINCT FROM NEW.owner_id THEN
    INSERT INTO public.security_audit_logs (
      user_id,
      device_id,
      action,
      resource_type,
      resource_id,
      result,
      metadata
    ) VALUES (
      COALESCE(NEW.owner_id, OLD.owner_id),
      NEW.id,
      CASE
        WHEN OLD.owner_id IS NULL AND NEW.owner_id IS NOT NULL THEN 'DEVICE_CLAIMED'
        WHEN OLD.owner_id IS NOT NULL AND NEW.owner_id IS NULL THEN 'DEVICE_UNBOUND'
        ELSE 'DEVICE_OWNERSHIP_TRANSFERRED'
      END,
      'device',
      NEW.id::TEXT,
      'success',
      jsonb_build_object('device_identifier', NEW.device_identifier)
    );
  END IF;
  RETURN NEW;
END;
$$;

-- Retention pruning function for high-volume telemetry.
CREATE OR REPLACE FUNCTION public.prune_expired_telemetry(retention_days INTEGER DEFAULT 90)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  deleted_count INTEGER;
BEGIN
  IF retention_days < 7 THEN
    RAISE EXCEPTION 'Minimum telemetry retention is 7 days.';
  END IF;

  DELETE FROM public.device_telemetry
  WHERE received_at < now() - make_interval(days => retention_days);

  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RETURN deleted_count;
END;
$$;
