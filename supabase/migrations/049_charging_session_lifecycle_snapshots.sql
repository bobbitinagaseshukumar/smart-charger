-- 049_charging_session_lifecycle_snapshots.sql
-- Additive schema enhancements for hardware-verified charging session lifecycles,
-- immutable target-device identity snapshots, command/fault linkages, and single-active-session integrity.

ALTER TABLE public.charging_sessions
  ADD COLUMN IF NOT EXISTS target_category_snapshot TEXT
    CHECK (target_category_snapshot IS NULL OR target_category_snapshot IN ('smartphone', 'laptop', 'tablet', 'earbuds', 'smartwatch', 'other', 'unverified')),
  ADD COLUMN IF NOT EXISTS target_display_name_snapshot TEXT
    CHECK (target_display_name_snapshot IS NULL OR char_length(target_display_name_snapshot) <= 100),
  ADD COLUMN IF NOT EXISTS start_threshold_percent SMALLINT
    CHECK (start_threshold_percent IS NULL OR start_threshold_percent BETWEEN 0 AND 100),
  ADD COLUMN IF NOT EXISTS stop_threshold_percent SMALLINT
    CHECK (stop_threshold_percent IS NULL OR stop_threshold_percent BETWEEN 0 AND 100),
  ADD COLUMN IF NOT EXISTS requested_power_w NUMERIC(7, 2)
    CHECK (requested_power_w IS NULL OR requested_power_w >= 0),
  ADD COLUMN IF NOT EXISTS negotiated_protocol TEXT,
  ADD COLUMN IF NOT EXISTS negotiated_voltage_v NUMERIC(6, 2),
  ADD COLUMN IF NOT EXISTS negotiated_current_a NUMERIC(6, 2),
  ADD COLUMN IF NOT EXISTS negotiated_power_w NUMERIC(7, 2),
  ADD COLUMN IF NOT EXISTS peak_connector_temperature_c NUMERIC(5, 2)
    CHECK (peak_connector_temperature_c IS NULL OR peak_connector_temperature_c BETWEEN -40 AND 150),
  ADD COLUMN IF NOT EXISTS start_command_id UUID REFERENCES public.device_commands(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS stop_command_id UUID REFERENCES public.device_commands(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS incomplete_telemetry BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS telemetry_sample_count INTEGER NOT NULL DEFAULT 0
    CHECK (telemetry_sample_count >= 0),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

ALTER TABLE public.charging_sessions
  DROP CONSTRAINT IF EXISTS charging_sessions_session_status_check;

ALTER TABLE public.charging_sessions
  ADD CONSTRAINT charging_sessions_session_status_check
  CHECK (session_status IN ('active', 'completed', 'interrupted', 'aborted', 'failed', 'incomplete'));

ALTER TABLE public.charging_sessions
  DROP CONSTRAINT IF EXISTS charging_sessions_stop_reason_check;

ALTER TABLE public.charging_sessions
  ADD CONSTRAINT charging_sessions_stop_reason_check
  CHECK (
    stop_reason IS NULL OR stop_reason IN (
      'target_reached',
      'user_stopped',
      'schedule_ended',
      'duration_elapsed',
      'safety_cutoff',
      'stale_telemetry',
      'device_offline',
      'power_loss',
      'unexpected_off',
      'controller_restart'
    )
  );

CREATE UNIQUE INDEX IF NOT EXISTS uq_one_active_session_per_device
  ON public.charging_sessions (device_id)
  WHERE session_status = 'active';

CREATE INDEX IF NOT EXISTS idx_charging_sessions_owner_time
  ON public.charging_sessions (owner_id, started_at DESC);

CREATE INDEX IF NOT EXISTS idx_charging_sessions_target_profile
  ON public.charging_sessions (target_profile_id, started_at DESC)
  WHERE target_profile_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_charging_sessions_category
  ON public.charging_sessions (owner_id, target_category_snapshot, started_at DESC)
  WHERE target_category_snapshot IS NOT NULL;

COMMENT ON COLUMN public.charging_sessions.target_display_name_snapshot IS
  'Immutable snapshot of active target device name captured when charging started; preserved even if target profile is renamed or archived.';
COMMENT ON COLUMN public.charging_sessions.incomplete_telemetry IS
  'True when session closed or reconciled without complete electrical telemetry or hardware stop telemetry.';

NOTIFY pgrst, 'reload schema';
