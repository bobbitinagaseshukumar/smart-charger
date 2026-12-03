-- 012_device_events.sql
-- Operational lifecycle and diagnostic events emitted by devices or cloud gateway.

CREATE TABLE IF NOT EXISTS public.device_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id UUID NOT NULL REFERENCES public.devices(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL CHECK (char_length(trim(event_type)) BETWEEN 1 AND 80),
  event_payload JSONB NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(event_payload) = 'object'),
  event_source TEXT NOT NULL
    CHECK (event_source IN ('hardware', 'ble', 'cloud_gateway', 'backend_rule_engine')),
  occurred_at TIMESTAMPTZ NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.device_events IS 'Append-only device lifecycle, fault, and diagnostic event stream.';
