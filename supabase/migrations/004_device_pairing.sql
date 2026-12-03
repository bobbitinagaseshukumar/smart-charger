-- 004_device_pairing.sql
-- Ephemeral QR/BLE/Wi-Fi pairing sessions preventing unauthorized claiming or replay.

CREATE TABLE IF NOT EXISTS public.device_pairing_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id UUID NOT NULL REFERENCES public.devices(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  pairing_method TEXT NOT NULL
    CHECK (pairing_method IN ('qr', 'ble', 'manual', 'wifi_provisioning')),
  pairing_status TEXT NOT NULL DEFAULT 'initiated'
    CHECK (pairing_status IN ('initiated', 'ble_verified', 'wifi_provisioning', 'completed', 'expired', 'failed', 'cancelled')),
  pairing_token_hash TEXT NOT NULL,
  wifi_provisioning_ref TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_pairing_expiry CHECK (expires_at > created_at),
  CONSTRAINT chk_pairing_completion CHECK (completed_at IS NULL OR completed_at >= created_at)
);

COMMENT ON TABLE public.device_pairing_sessions IS 'Short-lived hashed pairing sessions for QR, BLE, and Wi-Fi provisioning.';
