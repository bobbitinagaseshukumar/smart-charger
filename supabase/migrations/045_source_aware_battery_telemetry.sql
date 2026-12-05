-- 045_source_aware_battery_telemetry.sql
-- Additive migration for source-aware battery telemetry provenance and explicit phone-target association.
-- Prevents mobile controller phone battery readings from being confused with laptop/earbuds/watch/tablet telemetry.

ALTER TABLE public.devices
  ADD COLUMN IF NOT EXISTS target_device_kind TEXT NOT NULL DEFAULT 'unverified'
    CHECK (target_device_kind IN ('unverified', 'controller_phone', 'laptop', 'tablet', 'earbuds', 'smartwatch', 'other')),
  ADD COLUMN IF NOT EXISTS paired_phone_client_id TEXT;

ALTER TABLE public.device_telemetry
  DROP CONSTRAINT IF EXISTS device_telemetry_source_check;

ALTER TABLE public.device_telemetry
  ADD CONSTRAINT device_telemetry_source_check
  CHECK (
    source IN (
      'phone_os_android',
      'phone_os_ios',
      'phone_shortcut_ios',
      'mobile_local',
      'hardware_sensor',
      'os_integration',
      'cloud_sync'
    )
  );

ALTER TABLE public.device_telemetry
  ADD COLUMN IF NOT EXISTS battery_source_category TEXT
    CHECK (battery_source_category IS NULL OR battery_source_category IN ('DEVICE_HARDWARE', 'MOBILE_LOCAL', 'OS_INTEGRATION', 'UNAVAILABLE')),
  ADD COLUMN IF NOT EXISTS device_association_verified BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS telemetry_client_id TEXT;

CREATE INDEX IF NOT EXISTS idx_device_telemetry_verified_target
  ON public.device_telemetry (device_id, device_association_verified, reported_at DESC)
  WHERE battery_percentage IS NOT NULL;

COMMENT ON COLUMN public.devices.target_device_kind IS
  'Connected load target type for safe battery provenance enforcement; only controller_phone accepts local mobile phone battery when bound.';
COMMENT ON COLUMN public.device_telemetry.battery_source_category IS
  'Canonical provenance: DEVICE_HARDWARE, MOBILE_LOCAL, OS_INTEGRATION, or UNAVAILABLE.';
COMMENT ON COLUMN public.device_telemetry.device_association_verified IS
  'True only when backend verified the reading genuinely belongs to the charger target device.';

NOTIFY pgrst, 'reload schema';
