-- 054_usb_pd_capability_and_negotiation.sql
-- USB-C Power Delivery Capability Discovery, Verification Trust, 7-Component Power Limit Engine,
-- Deterministic Negotiation State Machine, and Immutable Session PD Snapshots.

-- 1. Extend public.devices with granular component limits, e-marker cable flags, and PD negotiation state
ALTER TABLE public.devices
  ADD COLUMN IF NOT EXISTS supply_max_power_w NUMERIC(7, 2),
  ADD COLUMN IF NOT EXISTS controller_max_power_w NUMERIC(7, 2),
  ADD COLUMN IF NOT EXISTS power_stage_max_power_w NUMERIC(7, 2),
  ADD COLUMN IF NOT EXISTS connector_max_power_w NUMERIC(7, 2),
  ADD COLUMN IF NOT EXISTS firmware_max_power_w NUMERIC(7, 2),
  ADD COLUMN IF NOT EXISTS cable_emarker_verified BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS cable_max_voltage_v NUMERIC(6, 2),
  ADD COLUMN IF NOT EXISTS cable_max_current_a NUMERIC(6, 2),
  ADD COLUMN IF NOT EXISTS usb_pd_generation TEXT NOT NULL DEFAULT 'UNKNOWN',
  ADD COLUMN IF NOT EXISTS negotiation_state TEXT NOT NULL DEFAULT 'DISCONNECTED',
  ADD COLUMN IF NOT EXISTS active_contract_id UUID,
  ADD COLUMN IF NOT EXISTS epr_active BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS pps_active BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE public.devices
  DROP CONSTRAINT IF EXISTS devices_usb_pd_generation_check,
  DROP CONSTRAINT IF EXISTS devices_negotiation_state_check;

ALTER TABLE public.devices
  ADD CONSTRAINT devices_usb_pd_generation_check
    CHECK (usb_pd_generation IN ('UNKNOWN', 'USB_DEFAULT', 'PD_2_0', 'PD_3_0', 'PD_3_1', 'PD_3_1_EPR')),
  ADD CONSTRAINT devices_negotiation_state_check
    CHECK (negotiation_state IN (
      'DISCONNECTED', 'DISCOVERING_CAPABILITIES', 'CAPABILITIES_VALIDATED',
      'NEGOTIATING', 'CONTRACT_ESTABLISHED', 'PPS_ADJUSTING', 'EPR_ENTERING',
      'EPR_ACTIVE', 'NEGOTIATION_FAILED', 'CONTRACT_LOST', 'SAFETY_RESTRICTED'
    ));

-- 2. Structured per-device power capabilities (separates reported vs verified capabilities)
CREATE TABLE IF NOT EXISTS public.device_power_capabilities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id UUID NOT NULL REFERENCES public.devices(id) ON DELETE CASCADE,
  owner_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  usb_pd_generation TEXT NOT NULL DEFAULT 'UNKNOWN'
    CHECK (usb_pd_generation IN ('UNKNOWN', 'USB_DEFAULT', 'PD_2_0', 'PD_3_0', 'PD_3_1', 'PD_3_1_EPR')),
  supported_modes TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  supply_max_power_w NUMERIC(7, 2),
  controller_max_power_w NUMERIC(7, 2),
  power_stage_max_power_w NUMERIC(7, 2),
  connector_max_power_w NUMERIC(7, 2),
  firmware_max_power_w NUMERIC(7, 2),
  target_max_power_w NUMERIC(7, 2),
  source_pdos JSONB NOT NULL DEFAULT '[]'::jsonb,
  sink_pdos JSONB NOT NULL DEFAULT '[]'::jsonb,
  trust_source TEXT NOT NULL DEFAULT 'unknown'
    CHECK (trust_source IN ('hardware_measured', 'controller_reported', 'database_configured', 'unknown')),
  verification_status TEXT NOT NULL DEFAULT 'UNVERIFIED'
    CHECK (verification_status IN ('UNVERIFIED', 'VERIFIED', 'REJECTED')),
  verified_max_power_w NUMERIC(7, 2),
  verification_notes TEXT,
  raw_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_device_power_capabilities_device
  ON public.device_power_capabilities (device_id);

ALTER TABLE public.device_power_capabilities ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owners read device_power_capabilities" ON public.device_power_capabilities;
CREATE POLICY "Owners read device_power_capabilities"
  ON public.device_power_capabilities FOR SELECT
  TO authenticated
  USING (owner_id = auth.uid());

-- 3. Cable & E-Marker observations (never assumes 5A without valid e-marker evidence)
CREATE TABLE IF NOT EXISTS public.cable_capability_observations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id UUID NOT NULL REFERENCES public.devices(id) ON DELETE CASCADE,
  owner_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  cable_identity TEXT,
  emarker_present BOOLEAN NOT NULL DEFAULT false,
  emarker_verified BOOLEAN NOT NULL DEFAULT false,
  epr_capable BOOLEAN NOT NULL DEFAULT false,
  max_voltage_v NUMERIC(6, 2),
  max_current_a NUMERIC(6, 2),
  max_power_w NUMERIC(7, 2),
  trust_source TEXT NOT NULL DEFAULT 'unknown'
    CHECK (trust_source IN ('hardware_measured', 'controller_reported', 'database_configured', 'unknown')),
  verification_status TEXT NOT NULL DEFAULT 'UNVERIFIED'
    CHECK (verification_status IN ('UNVERIFIED', 'VERIFIED', 'REJECTED')),
  raw_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  observed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cable_observations_device_time
  ON public.cable_capability_observations (device_id, observed_at DESC);

ALTER TABLE public.cable_capability_observations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owners read cable_capability_observations" ON public.cable_capability_observations;
CREATE POLICY "Owners read cable_capability_observations"
  ON public.cable_capability_observations FOR SELECT
  TO authenticated
  USING (owner_id = auth.uid());

-- 4. USB-PD Negotiated Contracts (active & historical snapshots)
CREATE TABLE IF NOT EXISTS public.usb_pd_negotiated_contracts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id UUID NOT NULL REFERENCES public.devices(id) ON DELETE CASCADE,
  owner_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  target_profile_id UUID REFERENCES public.target_device_profiles(id) ON DELETE SET NULL,
  pd_generation TEXT NOT NULL
    CHECK (pd_generation IN ('UNKNOWN', 'USB_DEFAULT', 'PD_2_0', 'PD_3_0', 'PD_3_1', 'PD_3_1_EPR')),
  power_mode TEXT NOT NULL
    CHECK (power_mode IN ('FIXED_PDO', 'PPS_APDO', 'EPR_FIXED_PDO', 'EPR_AVS', 'OTHER')),
  pdo_index INT,
  selected_pdo JSONB NOT NULL DEFAULT '{}'::jsonb,
  voltage_v NUMERIC(6, 2) NOT NULL CHECK (voltage_v >= 0 AND voltage_v <= 55),
  current_a NUMERIC(6, 2) NOT NULL CHECK (current_a >= 0 AND current_a <= 6),
  power_w NUMERIC(7, 2) NOT NULL CHECK (power_w >= 0 AND power_w <= 240),
  requested_power_w NUMERIC(7, 2),
  allowed_max_power_w NUMERIC(7, 2),
  pps_active BOOLEAN NOT NULL DEFAULT false,
  epr_active BOOLEAN NOT NULL DEFAULT false,
  is_active BOOLEAN NOT NULL DEFAULT true,
  contract_state TEXT NOT NULL,
  negotiation_seq BIGINT NOT NULL DEFAULT 1,
  source_cap_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  sink_cap_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  cable_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  limit_explanation TEXT NOT NULL,
  established_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expired_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_active_usb_pd_contract_per_device
  ON public.usb_pd_negotiated_contracts (device_id)
  WHERE is_active = true;

CREATE INDEX IF NOT EXISTS idx_usb_pd_contracts_device_time
  ON public.usb_pd_negotiated_contracts (device_id, established_at DESC);

ALTER TABLE public.usb_pd_negotiated_contracts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owners read usb_pd_negotiated_contracts" ON public.usb_pd_negotiated_contracts;
CREATE POLICY "Owners read usb_pd_negotiated_contracts"
  ON public.usb_pd_negotiated_contracts FOR SELECT
  TO authenticated
  USING (owner_id = auth.uid());

-- 5. USB-PD Negotiation Events & Audit Trail (immutable)
CREATE TABLE IF NOT EXISTS public.usb_pd_negotiation_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id UUID NOT NULL REFERENCES public.devices(id) ON DELETE CASCADE,
  owner_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  contract_id UUID REFERENCES public.usb_pd_negotiated_contracts(id) ON DELETE SET NULL,
  from_state TEXT NOT NULL,
  to_state TEXT NOT NULL,
  event_type TEXT NOT NULL,
  negotiation_seq BIGINT,
  requested_power_w NUMERIC(7, 2),
  approved_power_w NUMERIC(7, 2),
  error_code TEXT,
  error_message TEXT,
  actor_type TEXT NOT NULL DEFAULT 'controller'
    CHECK (actor_type IN ('controller', 'backend_pd_engine', 'owner', 'safety_engine')),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_usb_pd_events_device_time
  ON public.usb_pd_negotiation_events (device_id, created_at DESC);

ALTER TABLE public.usb_pd_negotiation_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owners read usb_pd_negotiation_events" ON public.usb_pd_negotiation_events;
CREATE POLICY "Owners read usb_pd_negotiation_events"
  ON public.usb_pd_negotiation_events FOR SELECT
  TO authenticated
  USING (owner_id = auth.uid());

-- 6. Capability Verification & Change Audit Records (immutable)
CREATE TABLE IF NOT EXISTS public.capability_verification_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id UUID NOT NULL REFERENCES public.devices(id) ON DELETE CASCADE,
  owner_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  component_name TEXT NOT NULL CHECK (component_name IN (
    'supply', 'controller', 'power_stage', 'connector', 'cable', 'target', 'firmware', 'overall'
  )),
  reported_power_w NUMERIC(7, 2),
  verified_power_w NUMERIC(7, 2),
  trust_source TEXT NOT NULL,
  verification_status TEXT NOT NULL CHECK (verification_status IN ('UNVERIFIED', 'VERIFIED', 'REJECTED')),
  reason TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cap_verification_device_time
  ON public.capability_verification_records (device_id, created_at DESC);

ALTER TABLE public.capability_verification_records ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owners read capability_verification_records" ON public.capability_verification_records;
CREATE POLICY "Owners read capability_verification_records"
  ON public.capability_verification_records FOR SELECT
  TO authenticated
  USING (owner_id = auth.uid());

-- 7. Extend charging_sessions with immutable USB-PD capability & contract snapshots
ALTER TABLE public.charging_sessions
  ADD COLUMN IF NOT EXISTS source_capability_snapshot JSONB,
  ADD COLUMN IF NOT EXISTS sink_capability_snapshot JSONB,
  ADD COLUMN IF NOT EXISTS cable_capability_snapshot JSONB,
  ADD COLUMN IF NOT EXISTS negotiated_pdo_snapshot JSONB,
  ADD COLUMN IF NOT EXISTS epr_state_snapshot TEXT,
  ADD COLUMN IF NOT EXISTS pps_state_snapshot TEXT,
  ADD COLUMN IF NOT EXISTS capability_verification_source TEXT,
  ADD COLUMN IF NOT EXISTS power_limit_explanation TEXT,
  ADD COLUMN IF NOT EXISTS max_allowed_power_w NUMERIC(7, 2);

NOTIFY pgrst, 'reload schema';
