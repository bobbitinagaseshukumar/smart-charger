-- 006_automation_rules.sql
-- Structured automation rules (threshold, schedule, duration, manual override).
-- No executable SQL or code permitted inside JSONB definitions.

CREATE TABLE IF NOT EXISTS public.automation_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id UUID NOT NULL REFERENCES public.devices(id) ON DELETE CASCADE,
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  rule_name TEXT NOT NULL CHECK (char_length(trim(rule_name)) BETWEEN 1 AND 100),
  rule_type TEXT NOT NULL
    CHECK (rule_type IN ('battery_threshold', 'time_schedule', 'charging_duration', 'manual_override')),
  trigger_condition JSONB NOT NULL
    CHECK (jsonb_typeof(trigger_condition) = 'object'),
  action JSONB NOT NULL
    CHECK (jsonb_typeof(action) = 'object'),
  priority SMALLINT NOT NULL DEFAULT 10 CHECK (priority BETWEEN 1 AND 100),
  enabled BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.automation_rules IS 'Structured declarative automation rules evaluated safely by backend/hardware.';
