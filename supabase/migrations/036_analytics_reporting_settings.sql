-- 036_analytics_reporting_settings.sql
-- Extends charging_sessions with failed/unknown states & measured energy columns,
-- extends notification_preferences with scheduled report frequency & electricity cost rate,
-- and adds analytics timestamp/device indexes.

-- 1. Extend public.charging_sessions status values and measured electrical energy summary columns
ALTER TABLE public.charging_sessions
  DROP CONSTRAINT IF EXISTS charging_sessions_session_status_check;

ALTER TABLE public.charging_sessions
  ADD CONSTRAINT charging_sessions_session_status_check
  CHECK (session_status IN ('active', 'completed', 'interrupted', 'failed', 'aborted', 'unknown'));

ALTER TABLE public.charging_sessions
  ADD COLUMN IF NOT EXISTS measured_energy_wh NUMERIC(10, 4)
    CHECK (measured_energy_wh IS NULL OR measured_energy_wh >= 0),
  ADD COLUMN IF NOT EXISTS average_power_w NUMERIC(10, 3)
    CHECK (average_power_w IS NULL OR average_power_w >= 0),
  ADD COLUMN IF NOT EXISTS peak_power_w NUMERIC(10, 3)
    CHECK (peak_power_w IS NULL OR peak_power_w >= 0),
  ADD COLUMN IF NOT EXISTS battery_telemetry_recorded_at TIMESTAMPTZ;

-- 2. Extend public.notification_preferences for scheduled reports & optional electricity cost estimation
ALTER TABLE public.notification_preferences
  ADD COLUMN IF NOT EXISTS weekly_summary_enabled BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS report_frequency TEXT NOT NULL DEFAULT 'monthly'
    CHECK (report_frequency IN ('none', 'daily', 'weekly', 'monthly')),
  ADD COLUMN IF NOT EXISTS report_delivery_email TEXT,
  ADD COLUMN IF NOT EXISTS report_timezone TEXT NOT NULL DEFAULT 'UTC',
  ADD COLUMN IF NOT EXISTS report_device_id UUID REFERENCES public.devices(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS electricity_rate_per_kwh NUMERIC(10, 4)
    CHECK (electricity_rate_per_kwh IS NULL OR electricity_rate_per_kwh >= 0),
  ADD COLUMN IF NOT EXISTS electricity_currency TEXT NOT NULL DEFAULT 'USD'
    CHECK (char_length(trim(electricity_currency)) BETWEEN 3 AND 8),
  ADD COLUMN IF NOT EXISTS last_daily_report_key TEXT,
  ADD COLUMN IF NOT EXISTS last_weekly_report_key TEXT,
  ADD COLUMN IF NOT EXISTS last_monthly_report_key TEXT;

-- 3. Performance indexes for backend analytics aggregation and telemetry integration
CREATE INDEX IF NOT EXISTS idx_charging_sessions_owner_started
  ON public.charging_sessions (owner_id, started_at DESC);

CREATE INDEX IF NOT EXISTS idx_charging_sessions_device_started
  ON public.charging_sessions (device_id, started_at DESC);

CREATE INDEX IF NOT EXISTS idx_device_telemetry_device_source_reported
  ON public.device_telemetry (device_id, source, reported_at ASC);

NOTIFY pgrst, 'reload schema';
