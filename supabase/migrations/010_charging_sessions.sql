-- 010_charging_sessions.sql
-- Records actual charging intervals and verified start/stop battery readings when available.

CREATE TABLE IF NOT EXISTS public.charging_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id UUID NOT NULL REFERENCES public.devices(id) ON DELETE CASCADE,
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  stopped_at TIMESTAMPTZ,
  starting_battery_percentage SMALLINT
    CHECK (starting_battery_percentage IS NULL OR starting_battery_percentage BETWEEN 0 AND 100),
  ending_battery_percentage SMALLINT
    CHECK (ending_battery_percentage IS NULL OR ending_battery_percentage BETWEEN 0 AND 100),
  trigger_mode TEXT NOT NULL DEFAULT 'automatic'
    CHECK (trigger_mode IN ('automatic', 'manual', 'scheduled', 'duration', 'target_percentage')),
  stop_reason TEXT
    CHECK (stop_reason IS NULL OR stop_reason IN (
      'target_reached',
      'user_stopped',
      'schedule_ended',
      'duration_elapsed',
      'safety_cutoff',
      'stale_telemetry',
      'device_offline',
      'power_loss'
    )),
  duration_seconds INTEGER CHECK (duration_seconds IS NULL OR duration_seconds >= 0),
  session_status TEXT NOT NULL DEFAULT 'active'
    CHECK (session_status IN ('active', 'completed', 'interrupted', 'aborted')),
  CONSTRAINT chk_session_times CHECK (stopped_at IS NULL OR stopped_at >= started_at)
);

COMMENT ON TABLE public.charging_sessions IS 'Historical charging sessions; nullable SoC fields avoid inventing missing telemetry.';
