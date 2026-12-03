-- 009_device_commands.sql
-- Auditable, idempotent device command lifecycle with expiration and duplicate prevention.

CREATE TABLE IF NOT EXISTS public.device_commands (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id UUID NOT NULL REFERENCES public.devices(id) ON DELETE CASCADE,
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  command_type TEXT NOT NULL
    CHECK (command_type IN (
      'POWER_ON',
      'POWER_OFF',
      'SET_AUTO_MODE',
      'SET_CHARGING_RULE',
      'SET_SCHEDULE',
      'REQUEST_STATUS',
      'UPDATE_CONFIGURATION'
    )),
  command_payload JSONB NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(command_payload) = 'object'),
  command_status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (command_status IN ('PENDING', 'SENT', 'ACKNOWLEDGED', 'EXECUTED', 'EXPIRED', 'FAILED', 'REJECTED')),
  command_identifier TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  sent_at TIMESTAMPTZ,
  acknowledged_at TIMESTAMPTZ,
  executed_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL,
  error_message TEXT,
  CONSTRAINT chk_command_expiry CHECK (expires_at > created_at),
  CONSTRAINT chk_command_ack_order CHECK (acknowledged_at IS NULL OR acknowledged_at >= created_at),
  CONSTRAINT chk_command_exec_order CHECK (executed_at IS NULL OR executed_at >= created_at)
);

COMMENT ON TABLE public.device_commands IS 'Idempotent command queue and acknowledgement ledger for physical SMART SWITCH units.';
