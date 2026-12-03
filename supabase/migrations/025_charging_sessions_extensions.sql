-- 025_charging_sessions_extensions.sql
-- Extends public.charging_sessions with verified hardware trigger & optional estimated energy metadata.

ALTER TABLE public.charging_sessions
  ADD COLUMN IF NOT EXISTS automation_mode TEXT,
  ADD COLUMN IF NOT EXISTS start_trigger TEXT,
  ADD COLUMN IF NOT EXISTS stop_trigger TEXT,
  ADD COLUMN IF NOT EXISTS actual_controller_state TEXT
    CHECK (actual_controller_state IS NULL OR actual_controller_state IN ('ON', 'OFF', 'FAULT', 'UNKNOWN')),
  ADD COLUMN IF NOT EXISTS telemetry_source TEXT,
  ADD COLUMN IF NOT EXISTS source_start_event_id TEXT,
  ADD COLUMN IF NOT EXISTS source_stop_event_id TEXT,
  ADD COLUMN IF NOT EXISTS estimated_energy_wh NUMERIC(10, 4)
    CHECK (estimated_energy_wh IS NULL OR estimated_energy_wh >= 0);

CREATE UNIQUE INDEX IF NOT EXISTS uq_charging_sessions_start_event
  ON public.charging_sessions (device_id, source_start_event_id)
  WHERE source_start_event_id IS NOT NULL;
