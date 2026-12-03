-- 007_charging_schedules.sql
-- Recurring and overnight time-window schedules synced to hardware.

CREATE TABLE IF NOT EXISTS public.charging_schedules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id UUID NOT NULL REFERENCES public.devices(id) ON DELETE CASCADE,
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  schedule_name TEXT NOT NULL CHECK (char_length(trim(schedule_name)) BETWEEN 1 AND 100),
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'UTC' CHECK (char_length(trim(timezone)) BETWEEN 1 AND 64),
  repeat_days SMALLINT[] NOT NULL,
  repeat_weekly BOOLEAN NOT NULL DEFAULT true,
  enabled BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_schedule_non_zero_window CHECK (start_time <> end_time),
  CONSTRAINT chk_schedule_repeat_days CHECK (
    array_length(repeat_days, 1) >= 1
    AND repeat_days <@ ARRAY[0, 1, 2, 3, 4, 5, 6]::SMALLINT[]
  )
);

COMMENT ON TABLE public.charging_schedules IS 'Timezone-aware recurring charging windows; start_time > end_time represents overnight spans.';
