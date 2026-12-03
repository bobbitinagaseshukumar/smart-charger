-- 026_device_faults.sql
-- Dedicated table tracking structured hardware faults, safety lock state, and recovery timestamps.

CREATE TABLE IF NOT EXISTS public.device_faults (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id UUID NOT NULL REFERENCES public.devices(id) ON DELETE CASCADE,
  owner_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  fault_code TEXT NOT NULL CHECK (char_length(trim(fault_code)) BETWEEN 2 AND 64),
  category TEXT NOT NULL CHECK (category IN (
    'overtemperature',
    'overcurrent',
    'overvoltage',
    'undervoltage',
    'short_circuit',
    'communication_failure',
    'unexpected_output_state',
    'sensor_failure',
    'watchdog_reset',
    'internal_error'
  )),
  severity TEXT NOT NULL CHECK (severity IN ('info', 'warning', 'critical')),
  source TEXT NOT NULL CHECK (source IN ('hardware', 'ble', 'cloud_gateway', 'backend_monitor')),
  description TEXT NOT NULL CHECK (char_length(trim(description)) BETWEEN 1 AND 500),
  charging_disabled BOOLEAN NOT NULL DEFAULT true,
  safety_lock_activated BOOLEAN NOT NULL DEFAULT false,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'RECOVERED')),
  detected_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  recovered_at TIMESTAMPTZ,
  source_event_id TEXT,
  CONSTRAINT chk_fault_recovery_time CHECK (recovered_at IS NULL OR recovered_at >= detected_at)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_device_faults_active_code
  ON public.device_faults (device_id, fault_code)
  WHERE status = 'ACTIVE';

COMMENT ON TABLE public.device_faults IS 'Hardware/cloud fault lifecycle with active fault deduplication and recovery tracking.';
