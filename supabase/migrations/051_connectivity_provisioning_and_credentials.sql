-- 051_connectivity_provisioning_and_credentials.sql
-- Device Connectivity Monitoring, Credential Lifecycle Hardening, and Provisioning Replay Protection.

-- 1. Extend public.devices with granular connectivity, health, and disconnect diagnostics
ALTER TABLE public.devices
  ADD COLUMN IF NOT EXISTS last_heartbeat_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_telemetry_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_command_ack_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS firmware_health_state TEXT NOT NULL DEFAULT 'UNKNOWN',
  ADD COLUMN IF NOT EXISTS last_disconnect_reason TEXT,
  ADD COLUMN IF NOT EXISTS connection_state TEXT NOT NULL DEFAULT 'UNKNOWN',
  ADD COLUMN IF NOT EXISTS missed_heartbeat_count INT NOT NULL DEFAULT 0;

ALTER TABLE public.devices
  DROP CONSTRAINT IF EXISTS devices_connection_state_check;

ALTER TABLE public.devices
  ADD CONSTRAINT devices_connection_state_check
  CHECK (connection_state IN ('ONLINE', 'CONNECTING', 'DEGRADED', 'OFFLINE', 'UNKNOWN'));

-- 2. Extend public.device_internal_credentials with revocation and credential version tracking
ALTER TABLE public.device_internal_credentials
  ADD COLUMN IF NOT EXISTS revoked_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS revoked_by_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS credential_version INT NOT NULL DEFAULT 1;

-- 3. Extend public.device_pairing_sessions with consumed timestamp & replay-proof provisioning reference
ALTER TABLE public.device_pairing_sessions
  ADD COLUMN IF NOT EXISTS consumed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS provisioning_reference TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS uq_pairing_provisioning_reference
  ON public.device_pairing_sessions (provisioning_reference)
  WHERE provisioning_reference IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_pairing_sessions_token_hash
  ON public.device_pairing_sessions (pairing_token_hash, pairing_status);

-- 4. Allow CREDENTIALS_ROTATED in immutable ownership & credential audit ledger
ALTER TABLE public.device_ownership_history
  DROP CONSTRAINT IF EXISTS device_ownership_history_event_type_check;

ALTER TABLE public.device_ownership_history
  ADD CONSTRAINT device_ownership_history_event_type_check
  CHECK (event_type IN ('REGISTERED', 'TRANSFERRED', 'REVOKED', 'DECOMMISSIONED', 'CREDENTIALS_ROTATED'));

NOTIFY pgrst, 'reload schema';
