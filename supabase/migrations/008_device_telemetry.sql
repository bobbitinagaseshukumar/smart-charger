-- 008_device_telemetry.sql
-- Stores real phone OS battery readings and hardware sensor telemetry separately by source.
-- Invalid percentages and wildly future-dated readings are rejected at DB level.

CREATE TABLE IF NOT EXISTS public.device_telemetry (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id UUID NOT NULL REFERENCES public.devices(id) ON DELETE CASCADE,
  battery_percentage SMALLINT
    CHECK (battery_percentage IS NULL OR battery_percentage BETWEEN 0 AND 100),
  charging_state TEXT NOT NULL
    CHECK (charging_state IN ('charging', 'not_charging', 'idle', 'fault', 'unknown')),
  power_state TEXT NOT NULL
    CHECK (power_state IN ('ON', 'OFF', 'FAULT', 'UNKNOWN')),
  voltage NUMERIC(6, 3) CHECK (voltage IS NULL OR voltage >= 0),
  current NUMERIC(6, 3) CHECK (current IS NULL OR current >= 0),
  temperature NUMERIC(5, 2) CHECK (temperature IS NULL OR temperature BETWEEN -40 AND 150),
  connection_type TEXT NOT NULL
    CHECK (connection_type IN ('wifi', 'ble', 'cloud', 'unknown')),
  source TEXT NOT NULL
    CHECK (source IN ('phone_os_android', 'phone_os_ios', 'phone_shortcut_ios', 'hardware_sensor', 'cloud_sync')),
  reported_at TIMESTAMPTZ NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_telemetry_clock_skew CHECK (reported_at <= received_at + interval '5 minutes')
);

COMMENT ON TABLE public.device_telemetry IS 'Time-series telemetry distinguishing phone OS SoC readings from hardware sensor readings.';
