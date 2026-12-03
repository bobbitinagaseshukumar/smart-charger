-- 003_devices.sql
-- Physical SMART SWITCH controllers and separate internal credentials table.
-- Permanent device secrets are strictly isolated from user-readable tables.

CREATE TABLE IF NOT EXISTS public.devices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  device_identifier TEXT NOT NULL UNIQUE
    CHECK (device_identifier ~ '^sw_[a-zA-Z0-9_-]{4,64}$'),
  device_name TEXT NOT NULL CHECK (char_length(trim(device_name)) BETWEEN 1 AND 80),
  device_model TEXT NOT NULL DEFAULT 'SMART-SWITCH-GEN1',
  hardware_revision TEXT,
  firmware_version TEXT,
  device_status TEXT NOT NULL DEFAULT 'unclaimed'
    CHECK (device_status IN ('unclaimed', 'active', 'disabled', 'fault', 'decommissioned')),
  connection_type TEXT NOT NULL DEFAULT 'none'
    CHECK (connection_type IN ('none', 'wifi', 'ble', 'both')),
  connection_status TEXT NOT NULL DEFAULT 'offline'
    CHECK (connection_status IN ('online', 'offline', 'reconnecting')),
  relay_state TEXT NOT NULL DEFAULT 'UNKNOWN'
    CHECK (relay_state IN ('ON', 'OFF', 'FAULT', 'UNKNOWN')),
  last_state_seq BIGINT NOT NULL DEFAULT 0 CHECK (last_state_seq >= 0),
  last_seen_at TIMESTAMPTZ,
  registered_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  CONSTRAINT chk_device_owner_status CHECK (
    (device_status = 'unclaimed' AND owner_id IS NULL)
    OR (device_status <> 'unclaimed' AND owner_id IS NOT NULL)
  )
);

-- Isolated internal credentials table (zero client RLS policies; service_role backend only).
CREATE TABLE IF NOT EXISTS public.device_internal_credentials (
  device_id UUID PRIMARY KEY REFERENCES public.devices(id) ON DELETE CASCADE,
  claim_code_hash TEXT NOT NULL,
  device_auth_hash TEXT,
  ble_session_secret_encrypted TEXT,
  rotated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.devices IS 'Registered SMART SWITCH hardware units owned by authenticated users.';
COMMENT ON TABLE public.device_internal_credentials IS 'Server-only cryptographic credential hashes; never exposed via client RLS.';
