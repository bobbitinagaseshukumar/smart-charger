-- 019_device_lifecycle_and_ownership.sql
-- Additive migration for physical device manufacturing metadata, registration lifecycle states,
-- ownership transfer/revocation tracking, and credential rotation timestamps.

ALTER TABLE public.devices
  ADD COLUMN IF NOT EXISTS serial_number TEXT UNIQUE,
  ADD COLUMN IF NOT EXISTS manufacturing_identifier TEXT,
  ADD COLUMN IF NOT EXISTS provisioning_status TEXT NOT NULL DEFAULT 'UNREGISTERED'
    CHECK (provisioning_status IN (
      'UNREGISTERED',
      'PROVISIONING',
      'PAIRING',
      'REGISTERED',
      'OWNERSHIP_REVOKED',
      'DECOMMISSIONED'
    )),
  ADD COLUMN IF NOT EXISTS ownership_transferred_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS public.device_ownership_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id UUID NOT NULL REFERENCES public.devices(id) ON DELETE CASCADE,
  previous_owner_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  new_owner_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL
    CHECK (event_type IN ('REGISTERED', 'TRANSFERRED', 'REVOKED', 'DECOMMISSIONED')),
  authorized_by_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_devices_provisioning_status
  ON public.devices (owner_id, provisioning_status)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_ownership_history_device
  ON public.device_ownership_history (device_id, created_at DESC);

ALTER TABLE public.device_ownership_history ENABLE ROW LEVEL SECURITY;

CREATE POLICY ownership_history_select_related ON public.device_ownership_history
  FOR SELECT TO authenticated
  USING (
    auth.uid() = new_owner_id
    OR auth.uid() = previous_owner_id
    OR EXISTS (SELECT 1 FROM public.devices d WHERE d.id = device_id AND d.owner_id = auth.uid())
  );

COMMENT ON TABLE public.device_ownership_history IS 'Immutable ledger of device ownership registrations, transfers, and revocations.';
