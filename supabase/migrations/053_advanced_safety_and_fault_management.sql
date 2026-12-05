-- 053_advanced_safety_and_fault_management.sql
-- Centralized Safety Policy Engine, Fault Classification, Recovery Audit & Immutable Safety Records.
-- Safe, idempotent, additive migration preserving existing device_faults rows.

-- 1. Extend public.device_faults with domain classification, policy thresholds, ack/investigation & recovery metadata
ALTER TABLE public.device_faults
  ADD COLUMN IF NOT EXISTS fault_domain TEXT NOT NULL DEFAULT 'SYSTEM',
  ADD COLUMN IF NOT EXISTS session_id UUID REFERENCES public.charging_sessions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS measured_values JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS threshold_values JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS policy_version TEXT,
  ADD COLUMN IF NOT EXISTS automatic_action_taken TEXT,
  ADD COLUMN IF NOT EXISTS shutdown_ack_status TEXT NOT NULL DEFAULT 'NOT_REQUIRED',
  ADD COLUMN IF NOT EXISTS shutdown_command_id TEXT,
  ADD COLUMN IF NOT EXISTS investigation_status TEXT NOT NULL DEFAULT 'OPEN',
  ADD COLUMN IF NOT EXISTS recovery_eligibility TEXT NOT NULL DEFAULT 'OWNER_VERIFIED',
  ADD COLUMN IF NOT EXISTS requires_physical_inspection BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS latest_occurrence_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS occurrence_count INT NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS acknowledged_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS acknowledged_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS resolution_notes TEXT;

UPDATE public.device_faults
SET latest_occurrence_at = COALESCE(latest_occurrence_at, detected_at)
WHERE latest_occurrence_at IS NULL;

DO $$
DECLARE
  c_row RECORD;
BEGIN
  FOR c_row IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.device_faults'::regclass
      AND contype = 'c'
      AND (
        pg_get_constraintdef(oid) ILIKE '%category%'
        OR pg_get_constraintdef(oid) ILIKE '%source%'
      )
  LOOP
    EXECUTE format('ALTER TABLE public.device_faults DROP CONSTRAINT %I', c_row.conname);
  END LOOP;
END $$;

ALTER TABLE public.device_faults
  DROP CONSTRAINT IF EXISTS device_faults_domain_check,
  DROP CONSTRAINT IF EXISTS device_faults_shutdown_ack_status_check,
  DROP CONSTRAINT IF EXISTS device_faults_investigation_status_check,
  DROP CONSTRAINT IF EXISTS device_faults_recovery_eligibility_check,
  DROP CONSTRAINT IF EXISTS device_faults_category_check,
  DROP CONSTRAINT IF EXISTS device_faults_source_check;

ALTER TABLE public.device_faults
  ADD CONSTRAINT device_faults_domain_check
    CHECK (fault_domain IN ('ELECTRICAL', 'THERMAL', 'CONTROLLER_COMM', 'SYSTEM')),
  ADD CONSTRAINT device_faults_shutdown_ack_status_check
    CHECK (shutdown_ack_status IN ('NOT_REQUIRED', 'REQUESTED', 'CONFIRMED', 'TIMED_OUT')),
  ADD CONSTRAINT device_faults_investigation_status_check
    CHECK (investigation_status IN ('OPEN', 'ACKNOWLEDGED', 'INVESTIGATING', 'RECOVERY_REQUESTED', 'RESOLVED')),
  ADD CONSTRAINT device_faults_recovery_eligibility_check
    CHECK (recovery_eligibility IN ('AUTOMATIC', 'OWNER_VERIFIED', 'PHYSICAL_INSPECTION_REQUIRED')),
  ADD CONSTRAINT device_faults_category_check
    CHECK (category IN (
      'overtemperature', 'overcurrent', 'overvoltage', 'undervoltage', 'short_circuit',
      'communication_failure', 'unexpected_output_state', 'sensor_failure', 'watchdog_reset',
      'internal_error', 'electrical', 'thermal', 'controller_communication', 'system',
      'power_limit', 'protocol', 'ota_recovery', 'security'
    )),
  ADD CONSTRAINT device_faults_source_check
    CHECK (source IN ('hardware', 'ble', 'cloud_gateway', 'backend_monitor', 'telemetry_validator', 'command_watchdog', 'safety_engine'));

CREATE INDEX IF NOT EXISTS idx_device_faults_device_status_detected
  ON public.device_faults (device_id, status, detected_at DESC);

CREATE INDEX IF NOT EXISTS idx_device_faults_owner_detected
  ON public.device_faults (owner_id, detected_at DESC);

-- 2. Configurable & versioned safety threshold policies (admin-controlled, DB-enforced sanity constraints)
CREATE TABLE IF NOT EXISTS public.safety_policies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  policy_version TEXT NOT NULL UNIQUE,
  is_active BOOLEAN NOT NULL DEFAULT false,
  max_power_envelope_w NUMERIC(8,2) NOT NULL DEFAULT 240.00 CHECK (max_power_envelope_w > 0 AND max_power_envelope_w <= 240),
  thermal_warning_c NUMERIC(6,2) NOT NULL DEFAULT 55.00,
  thermal_critical_c NUMERIC(6,2) NOT NULL DEFAULT 70.00,
  voltage_warning_pct NUMERIC(6,2) NOT NULL DEFAULT 108.00,
  voltage_critical_pct NUMERIC(6,2) NOT NULL DEFAULT 115.00,
  undervoltage_critical_pct NUMERIC(6,2) NOT NULL DEFAULT 80.00,
  current_warning_pct NUMERIC(6,2) NOT NULL DEFAULT 90.00,
  current_critical_pct NUMERIC(6,2) NOT NULL DEFAULT 105.00,
  power_warning_pct NUMERIC(6,2) NOT NULL DEFAULT 92.00,
  power_critical_pct NUMERIC(6,2) NOT NULL DEFAULT 105.00,
  stale_sensor_timeout_seconds INT NOT NULL DEFAULT 90 CHECK (stale_sensor_timeout_seconds BETWEEN 10 AND 3600),
  stale_sensor_action TEXT NOT NULL DEFAULT 'BLOCK_AND_SHUTDOWN' CHECK (stale_sensor_action IN ('BLOCK_ON_ONLY', 'BLOCK_AND_SHUTDOWN')),
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_safety_policy_thresholds CHECK (
    thermal_warning_c < thermal_critical_c
    AND voltage_warning_pct < voltage_critical_pct
    AND undervoltage_critical_pct > 0 AND undervoltage_critical_pct < 100
    AND current_warning_pct < current_critical_pct
    AND power_warning_pct < power_critical_pct
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_safety_policies_single_active
  ON public.safety_policies (is_active)
  WHERE is_active = true;

INSERT INTO public.safety_policies (
  policy_version, is_active, max_power_envelope_w, thermal_warning_c, thermal_critical_c,
  voltage_warning_pct, voltage_critical_pct, undervoltage_critical_pct,
  current_warning_pct, current_critical_pct, power_warning_pct, power_critical_pct,
  stale_sensor_timeout_seconds, stale_sensor_action
)
VALUES (
  'v1.0.0', true, 240.00, 55.00, 70.00,
  108.00, 115.00, 80.00,
  90.00, 105.00, 92.00, 105.00,
  90, 'BLOCK_AND_SHUTDOWN'
)
ON CONFLICT (policy_version) DO NOTHING;

ALTER TABLE public.safety_policies ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated read safety_policies" ON public.safety_policies;
CREATE POLICY "Authenticated read safety_policies"
  ON public.safety_policies FOR SELECT
  TO authenticated
  USING (true);

-- 3. Immutable per-fault event audit trail
CREATE TABLE IF NOT EXISTS public.device_fault_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  fault_id UUID NOT NULL REFERENCES public.device_faults(id) ON DELETE CASCADE,
  device_id UUID NOT NULL REFERENCES public.devices(id) ON DELETE CASCADE,
  owner_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL CHECK (event_type IN (
    'DETECTED', 'REPEATED', 'SHUTDOWN_REQUESTED', 'SHUTDOWN_CONFIRMED', 'SHUTDOWN_TIMEOUT',
    'ACKNOWLEDGED', 'INVESTIGATION_UPDATED', 'RECOVERY_DENIED', 'RECOVERY_APPROVED', 'RESOLVED'
  )),
  actor_type TEXT NOT NULL CHECK (actor_type IN ('hardware', 'backend_safety', 'owner', 'admin', 'system')),
  actor_id UUID,
  summary TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_fault_events_fault_created
  ON public.device_fault_events (fault_id, created_at ASC);

ALTER TABLE public.device_fault_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owners read device_fault_events" ON public.device_fault_events;
CREATE POLICY "Owners read device_fault_events"
  ON public.device_fault_events FOR SELECT
  TO authenticated
  USING (owner_id = auth.uid());

-- 4. Safety evaluation decisions audit log
CREATE TABLE IF NOT EXISTS public.safety_evaluations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id UUID NOT NULL REFERENCES public.devices(id) ON DELETE CASCADE,
  owner_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  trigger_source TEXT NOT NULL CHECK (trigger_source IN (
    'manual_command', 'automation', 'schedule', 'telemetry', 'reconnect', 'ota', 'overview', 'recovery'
  )),
  overall_state TEXT NOT NULL CHECK (overall_state IN ('SAFE', 'WARNING', 'CRITICAL', 'LOCKED', 'UNAVAILABLE')),
  charging_allowed BOOLEAN NOT NULL,
  block_reasons JSONB NOT NULL DEFAULT '[]'::jsonb,
  policy_version TEXT,
  evaluated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_safety_evaluations_device_eval
  ON public.safety_evaluations (device_id, evaluated_at DESC);

ALTER TABLE public.safety_evaluations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owners read safety_evaluations" ON public.safety_evaluations;
CREATE POLICY "Owners read safety_evaluations"
  ON public.safety_evaluations FOR SELECT
  TO authenticated
  USING (owner_id = auth.uid());

-- 5. Controlled recovery attempts log (immutable)
CREATE TABLE IF NOT EXISTS public.safety_recovery_attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id UUID NOT NULL REFERENCES public.devices(id) ON DELETE CASCADE,
  owner_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  requested_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  eligible BOOLEAN NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('APPROVED', 'REJECTED')),
  physical_inspection_confirmed BOOLEAN NOT NULL DEFAULT false,
  blocking_reasons JSONB NOT NULL DEFAULT '[]'::jsonb,
  checks_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_safety_recovery_device_created
  ON public.safety_recovery_attempts (device_id, created_at DESC);

ALTER TABLE public.safety_recovery_attempts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owners read safety_recovery_attempts" ON public.safety_recovery_attempts;
CREATE POLICY "Owners read safety_recovery_attempts"
  ON public.safety_recovery_attempts FOR SELECT
  TO authenticated
  USING (owner_id = auth.uid());

-- Tighten device_faults RLS so owners can read/acknowledge cleanly without directly forcing recovery/unlock
ALTER TABLE public.device_faults ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owners read device_faults" ON public.device_faults;
CREATE POLICY "Owners read device_faults"
  ON public.device_faults FOR SELECT
  TO authenticated
  USING (owner_id = auth.uid());

NOTIFY pgrst, 'reload schema';
