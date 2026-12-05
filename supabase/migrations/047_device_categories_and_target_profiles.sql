-- 047_device_categories_and_target_profiles.sql
-- Additive migration introducing independent target-device profiles, single-active-target enforcement,
-- and verified USB charging capability/protocol telemetry columns without altering existing device secrets or sessions.

ALTER TABLE public.devices
  ADD COLUMN IF NOT EXISTS connector_type TEXT NOT NULL DEFAULT 'UNKNOWN'
    CHECK (connector_type IN ('USB_C', 'USB_A', 'UNKNOWN')),
  ADD COLUMN IF NOT EXISTS detected_protocol TEXT NOT NULL DEFAULT 'UNKNOWN'
    CHECK (detected_protocol IN ('UNKNOWN', 'USB_DEFAULT_5V', 'USB_PD', 'USB_PD_3_0', 'USB_PD_3_1_EPR', 'UNSUPPORTED')),
  ADD COLUMN IF NOT EXISTS negotiated_voltage_v NUMERIC(6, 2),
  ADD COLUMN IF NOT EXISTS negotiated_current_a NUMERIC(6, 2),
  ADD COLUMN IF NOT EXISTS negotiated_power_w NUMERIC(7, 2),
  ADD COLUMN IF NOT EXISTS charger_max_power_w NUMERIC(7, 2),
  ADD COLUMN IF NOT EXISTS cable_max_power_w NUMERIC(7, 2),
  ADD COLUMN IF NOT EXISTS device_max_power_w NUMERIC(7, 2),
  ADD COLUMN IF NOT EXISTS max_verified_power_w NUMERIC(7, 2);

CREATE TABLE IF NOT EXISTS public.target_device_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  charger_device_id UUID NOT NULL REFERENCES public.devices(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK (category IN ('smartphone', 'laptop', 'tablet', 'earbuds', 'smartwatch', 'other')),
  display_name TEXT NOT NULL CHECK (char_length(trim(display_name)) BETWEEN 1 AND 80),
  manufacturer TEXT CHECK (manufacturer IS NULL OR char_length(trim(manufacturer)) <= 80),
  model TEXT CHECK (model IS NULL OR char_length(trim(model)) <= 80),
  is_controller_phone BOOLEAN NOT NULL DEFAULT false,
  paired_phone_client_id TEXT,
  is_active BOOLEAN NOT NULL DEFAULT false,
  connection_status TEXT NOT NULL DEFAULT 'unknown'
    CHECK (connection_status IN ('connected', 'disconnected', 'unknown')),
  connector_type TEXT NOT NULL DEFAULT 'UNKNOWN'
    CHECK (connector_type IN ('USB_C', 'USB_A', 'UNKNOWN')),
  detected_protocol TEXT NOT NULL DEFAULT 'UNKNOWN'
    CHECK (detected_protocol IN ('UNKNOWN', 'USB_DEFAULT_5V', 'USB_PD', 'USB_PD_3_0', 'USB_PD_3_1_EPR', 'UNSUPPORTED')),
  supported_protocols TEXT[] NOT NULL DEFAULT ARRAY['UNKNOWN']::TEXT[],
  negotiated_voltage_v NUMERIC(6, 2),
  negotiated_current_a NUMERIC(6, 2),
  negotiated_power_w NUMERIC(7, 2),
  charger_max_power_w NUMERIC(7, 2),
  cable_max_power_w NUMERIC(7, 2),
  device_max_power_w NUMERIC(7, 2),
  max_verified_power_w NUMERIC(7, 2),
  preferred_mode TEXT NOT NULL DEFAULT 'DURATION'
    CHECK (preferred_mode IN ('MANUAL_ON', 'MANUAL_OFF', 'AUTO_SOC', 'SCHEDULE', 'DURATION', 'PAUSED')),
  start_percent INT NOT NULL DEFAULT 20 CHECK (start_percent BETWEEN 0 AND 99),
  stop_percent INT NOT NULL DEFAULT 85 CHECK (stop_percent BETWEEN 1 AND 100),
  duration_minutes INT NOT NULL DEFAULT 60 CHECK (duration_minutes BETWEEN 1 AND 720),
  notifications_enabled BOOLEAN NOT NULL DEFAULT true,
  automation_preferences JSONB NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(automation_preferences) = 'object'),
  last_connected_at TIMESTAMPTZ,
  last_communication_at TIMESTAMPTZ,
  archived_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_target_profile_thresholds CHECK (start_percent < stop_percent)
);

-- Enforce strictly one active non-archived target device per physical SMART SWITCH charger at a time
CREATE UNIQUE INDEX IF NOT EXISTS uq_one_active_target_per_charger
  ON public.target_device_profiles (charger_device_id)
  WHERE is_active = true AND archived_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_target_profiles_owner_charger
  ON public.target_device_profiles (owner_id, charger_device_id, created_at DESC);

ALTER TABLE public.charging_sessions
  ADD COLUMN IF NOT EXISTS target_profile_id UUID REFERENCES public.target_device_profiles(id) ON DELETE SET NULL;

ALTER TABLE public.target_device_profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS target_profiles_owner_all ON public.target_device_profiles;
CREATE POLICY target_profiles_owner_all
  ON public.target_device_profiles
  FOR ALL
  TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid());

GRANT SELECT, INSERT, UPDATE, DELETE ON public.target_device_profiles TO authenticated;

COMMENT ON TABLE public.target_device_profiles IS
  'Connected target USB devices and independent per-device charging profiles; enforces one active target per charger.';

NOTIFY pgrst, 'reload schema';
