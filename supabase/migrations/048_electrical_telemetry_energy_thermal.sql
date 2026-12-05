-- 048_electrical_telemetry_energy_thermal.sql
-- Additive schema extensions for hardware electrical telemetry, sequence deduplication,
-- energy accumulation provenance, thermal threshold protection, and retention housekeeping.

ALTER TABLE public.device_telemetry
  ADD COLUMN IF NOT EXISTS target_profile_id UUID REFERENCES public.target_device_profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS charging_session_id UUID REFERENCES public.charging_sessions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS measured_power_w NUMERIC(8, 3) CHECK (measured_power_w IS NULL OR measured_power_w >= 0),
  ADD COLUMN IF NOT EXISTS calculated_power_w NUMERIC(8, 3) CHECK (calculated_power_w IS NULL OR calculated_power_w >= 0),
  ADD COLUMN IF NOT EXISTS energy_wh NUMERIC(12, 4) CHECK (energy_wh IS NULL OR energy_wh >= 0),
  ADD COLUMN IF NOT EXISTS energy_source TEXT CHECK (energy_source IS NULL OR energy_source IN ('hardware_counter', 'calculated_trapezoidal', 'unavailable')),
  ADD COLUMN IF NOT EXISTS connector_temperature_c NUMERIC(5, 2) CHECK (connector_temperature_c IS NULL OR connector_temperature_c BETWEEN -40 AND 150),
  ADD COLUMN IF NOT EXISTS sensor_id TEXT CHECK (sensor_id IS NULL OR char_length(sensor_id) <= 64),
  ADD COLUMN IF NOT EXISTS calibration_status TEXT CHECK (calibration_status IS NULL OR calibration_status IN ('calibrated', 'uncalibrated', 'factory_default', 'fault', 'unknown')),
  ADD COLUMN IF NOT EXISTS measurement_valid BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS telemetry_seq BIGINT CHECK (telemetry_seq IS NULL OR telemetry_seq >= 0),
  ADD COLUMN IF NOT EXISTS negotiated_protocol TEXT,
  ADD COLUMN IF NOT EXISTS negotiated_voltage_v NUMERIC(6, 2),
  ADD COLUMN IF NOT EXISTS negotiated_current_a NUMERIC(6, 2),
  ADD COLUMN IF NOT EXISTS negotiated_power_w NUMERIC(7, 2);

CREATE INDEX IF NOT EXISTS idx_device_telemetry_session_time
  ON public.device_telemetry (charging_session_id, reported_at DESC)
  WHERE charging_session_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_device_telemetry_target_time
  ON public.device_telemetry (target_profile_id, reported_at DESC)
  WHERE target_profile_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_device_telemetry_hw_seq
  ON public.device_telemetry (device_id, telemetry_seq)
  WHERE source = 'hardware_sensor' AND telemetry_seq IS NOT NULL;

ALTER TABLE public.charging_configurations
  ADD COLUMN IF NOT EXISTS thermal_warning_c NUMERIC(5, 2) NOT NULL DEFAULT 55 CHECK (thermal_warning_c BETWEEN 25 AND 120),
  ADD COLUMN IF NOT EXISTS thermal_critical_c NUMERIC(5, 2) NOT NULL DEFAULT 70 CHECK (thermal_critical_c BETWEEN 30 AND 140);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_charging_config_thermal_thresholds'
  ) THEN
    ALTER TABLE public.charging_configurations
      ADD CONSTRAINT chk_charging_config_thermal_thresholds CHECK (thermal_warning_c < thermal_critical_c);
  END IF;
END $$;

ALTER TABLE public.charging_sessions
  ADD COLUMN IF NOT EXISTS energy_method TEXT CHECK (energy_method IS NULL OR energy_method IN ('hardware_counter', 'calculated_trapezoidal', 'unavailable')),
  ADD COLUMN IF NOT EXISTS peak_power_w NUMERIC(8, 3) CHECK (peak_power_w IS NULL OR peak_power_w >= 0),
  ADD COLUMN IF NOT EXISTS average_power_w NUMERIC(8, 3) CHECK (average_power_w IS NULL OR average_power_w >= 0),
  ADD COLUMN IF NOT EXISTS peak_temperature_c NUMERIC(5, 2) CHECK (peak_temperature_c IS NULL OR peak_temperature_c BETWEEN -40 AND 150);

CREATE OR REPLACE FUNCTION public.prune_expired_routine_telemetry(retention_days INT DEFAULT 90)
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  deleted_count INT := 0;
BEGIN
  DELETE FROM public.device_telemetry
  WHERE reported_at < (now() - make_interval(days => GREATEST(7, retention_days)))
    AND measurement_valid = true
    AND charging_state <> 'fault'
    AND power_state <> 'FAULT';
  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RETURN deleted_count;
END;
$$;

REVOKE ALL ON FUNCTION public.prune_expired_routine_telemetry(INT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.prune_expired_routine_telemetry(INT) TO service_role;

COMMENT ON COLUMN public.device_telemetry.calculated_power_w IS 'Server/controller V * I computed power (W); kept distinct from negotiated or theoretical wattage.';
COMMENT ON COLUMN public.device_telemetry.measured_power_w IS 'Power (W) directly reported by a hardware power monitor sensor when present.';
COMMENT ON COLUMN public.device_telemetry.energy_source IS 'Provenance of energy_wh: hardware_counter, calculated_trapezoidal, or unavailable.';
COMMENT ON FUNCTION public.prune_expired_routine_telemetry(INT) IS 'Retention helper pruning routine non-fault telemetry older than retention_days to prevent unbounded table growth.';

NOTIFY pgrst, 'reload schema';
