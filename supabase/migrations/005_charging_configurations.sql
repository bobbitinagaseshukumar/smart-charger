-- 005_charging_configurations.sql
-- Versioned charging threshold and mode configurations per device.

CREATE TABLE IF NOT EXISTS public.charging_configurations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id UUID NOT NULL REFERENCES public.devices(id) ON DELETE CASCADE,
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  start_percentage SMALLINT NOT NULL CHECK (start_percentage BETWEEN 0 AND 100),
  stop_percentage SMALLINT NOT NULL CHECK (stop_percentage BETWEEN 0 AND 100),
  charging_mode TEXT NOT NULL DEFAULT 'AUTO_SOC'
    CHECK (charging_mode IN ('MANUAL_ON', 'MANUAL_OFF', 'AUTO_SOC', 'SCHEDULE', 'DURATION')),
  duration_minutes INTEGER NOT NULL DEFAULT 60 CHECK (duration_minutes BETWEEN 1 AND 720),
  auto_revert_to_auto BOOLEAN NOT NULL DEFAULT true,
  enabled BOOLEAN NOT NULL DEFAULT true,
  configuration_version INTEGER NOT NULL DEFAULT 1 CHECK (configuration_version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_charging_thresholds CHECK (start_percentage < stop_percentage)
);

COMMENT ON TABLE public.charging_configurations IS 'Validated per-device charging mode and SoC% thresholds with version history.';
