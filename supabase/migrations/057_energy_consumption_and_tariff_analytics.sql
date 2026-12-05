-- 057_energy_consumption_and_tariff_analytics.sql
-- Smart Energy Consumption, Configurable Electricity Tariffs (Flat & Time-of-Use),
-- Immutable Cost Audit Records, Aggregations, Energy Insights, and Energy Notifications.

-- 1. User-configured electricity tariff profiles (historical versions preserved via effective dates & archived_at)
CREATE TABLE IF NOT EXISTS public.energy_tariff_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  tariff_name TEXT NOT NULL,
  currency TEXT NOT NULL CHECK (
    currency IN ('USD', 'EUR', 'GBP', 'INR', 'CAD', 'AUD', 'JPY', 'SGD', 'CHF', 'CNY', 'AED', 'NZD', 'SEK', 'NOK', 'DKK')
  ),
  pricing_type TEXT NOT NULL DEFAULT 'FLAT' CHECK (pricing_type IN ('FLAT', 'TIME_OF_USE')),
  price_per_kwh NUMERIC(12, 6) NOT NULL CHECK (price_per_kwh >= 0),
  peak_price_per_kwh NUMERIC(12, 6) CHECK (peak_price_per_kwh IS NULL OR peak_price_per_kwh >= 0),
  off_peak_price_per_kwh NUMERIC(12, 6) CHECK (off_peak_price_per_kwh IS NULL OR off_peak_price_per_kwh >= 0),
  fixed_daily_charge NUMERIC(12, 4) NOT NULL DEFAULT 0 CHECK (fixed_daily_charge >= 0),
  effective_start_date DATE NOT NULL,
  effective_end_date DATE CHECK (effective_end_date IS NULL OR effective_end_date >= effective_start_date),
  timezone TEXT NOT NULL DEFAULT 'UTC',
  is_active BOOLEAN NOT NULL DEFAULT true,
  version INTEGER NOT NULL DEFAULT 1,
  archived_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_energy_tariff_profiles_owner_dates
  ON public.energy_tariff_profiles (owner_id, is_active, effective_start_date DESC);

ALTER TABLE public.energy_tariff_profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owners read energy_tariff_profiles" ON public.energy_tariff_profiles;
CREATE POLICY "Owners read energy_tariff_profiles"
  ON public.energy_tariff_profiles FOR SELECT
  TO authenticated
  USING (owner_id = auth.uid());

DROP POLICY IF EXISTS "Owners insert energy_tariff_profiles" ON public.energy_tariff_profiles;
CREATE POLICY "Owners insert energy_tariff_profiles"
  ON public.energy_tariff_profiles FOR INSERT
  TO authenticated
  WITH CHECK (owner_id = auth.uid());

DROP POLICY IF EXISTS "Owners update energy_tariff_profiles" ON public.energy_tariff_profiles;
CREATE POLICY "Owners update energy_tariff_profiles"
  ON public.energy_tariff_profiles FOR UPDATE
  TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid());

-- 2. Time-of-Use (TOU) schedule blocks attached to tariff profiles
CREATE TABLE IF NOT EXISTS public.energy_tariff_periods (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tariff_profile_id UUID NOT NULL REFERENCES public.energy_tariff_profiles(id) ON DELETE CASCADE,
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  period_label TEXT NOT NULL,
  period_type TEXT NOT NULL CHECK (period_type IN ('PEAK', 'OFF_PEAK', 'STANDARD')),
  start_time_local TEXT NOT NULL CHECK (start_time_local ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  end_time_local TEXT NOT NULL CHECK (end_time_local ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  days_of_week INTEGER[] NOT NULL DEFAULT '{0,1,2,3,4,5,6}',
  price_per_kwh NUMERIC(12, 6) NOT NULL CHECK (price_per_kwh >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_energy_tariff_periods_tariff
  ON public.energy_tariff_periods (tariff_profile_id);

ALTER TABLE public.energy_tariff_periods ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owners read energy_tariff_periods" ON public.energy_tariff_periods;
CREATE POLICY "Owners read energy_tariff_periods"
  ON public.energy_tariff_periods FOR SELECT
  TO authenticated
  USING (owner_id = auth.uid());

DROP POLICY IF EXISTS "Owners insert energy_tariff_periods" ON public.energy_tariff_periods;
CREATE POLICY "Owners insert energy_tariff_periods"
  ON public.energy_tariff_periods FOR INSERT
  TO authenticated
  WITH CHECK (owner_id = auth.uid());

DROP POLICY IF EXISTS "Owners update energy_tariff_periods" ON public.energy_tariff_periods;
CREATE POLICY "Owners update energy_tariff_periods"
  ON public.energy_tariff_periods FOR UPDATE
  TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid());

-- 3. Immutable server-calculated energy & estimated cost audit ledger (never client-writable)
CREATE TABLE IF NOT EXISTS public.energy_cost_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  device_id UUID REFERENCES public.devices(id) ON DELETE CASCADE,
  session_id UUID REFERENCES public.charging_sessions(id) ON DELETE CASCADE,
  target_profile_id UUID REFERENCES public.target_device_profiles(id) ON DELETE SET NULL,
  tariff_profile_id UUID REFERENCES public.energy_tariff_profiles(id) ON DELETE SET NULL,
  idempotency_key TEXT NOT NULL,
  measurement_source TEXT NOT NULL CHECK (
    measurement_source IN (
      'HARDWARE_ENERGY_COUNTER',
      'INTEGRATED_ELECTRICAL_TELEMETRY',
      'ESTIMATED_ENERGY',
      'UNAVAILABLE'
    )
  ),
  measured_energy_wh NUMERIC(12, 4) CHECK (measured_energy_wh IS NULL OR measured_energy_wh >= 0),
  estimated_energy_wh NUMERIC(12, 4) CHECK (estimated_energy_wh IS NULL OR estimated_energy_wh >= 0),
  energy_kwh NUMERIC(12, 6) CHECK (energy_kwh IS NULL OR energy_kwh >= 0),
  currency TEXT,
  variable_cost_amount NUMERIC(12, 4) CHECK (variable_cost_amount IS NULL OR variable_cost_amount >= 0),
  fixed_cost_amount NUMERIC(12, 4) CHECK (fixed_cost_amount IS NULL OR fixed_cost_amount >= 0),
  total_estimated_cost_amount NUMERIC(12, 4) CHECK (
    total_estimated_cost_amount IS NULL OR total_estimated_cost_amount >= 0
  ),
  actual_utility_bill_amount NUMERIC(12, 4) CHECK (
    actual_utility_bill_amount IS NULL OR actual_utility_bill_amount >= 0
  ),
  peak_energy_wh NUMERIC(12, 4) CHECK (peak_energy_wh IS NULL OR peak_energy_wh >= 0),
  off_peak_energy_wh NUMERIC(12, 4) CHECK (off_peak_energy_wh IS NULL OR off_peak_energy_wh >= 0),
  peak_cost_amount NUMERIC(12, 4) CHECK (peak_cost_amount IS NULL OR peak_cost_amount >= 0),
  off_peak_cost_amount NUMERIC(12, 4) CHECK (off_peak_cost_amount IS NULL OR off_peak_cost_amount >= 0),
  data_coverage_percent NUMERIC(5, 2) CHECK (
    data_coverage_percent IS NULL OR (data_coverage_percent >= 0 AND data_coverage_percent <= 100)
  ),
  confidence_level TEXT NOT NULL DEFAULT 'UNAVAILABLE' CHECK (
    confidence_level IN ('HIGH', 'MEDIUM', 'LOW', 'UNAVAILABLE')
  ),
  calculation_method TEXT NOT NULL,
  limitations JSONB NOT NULL DEFAULT '[]'::jsonb,
  period_start TIMESTAMPTZ NOT NULL,
  period_end TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_energy_cost_period_order CHECK (period_end >= period_start)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_energy_cost_records_idem
  ON public.energy_cost_records (owner_id, idempotency_key);

CREATE INDEX IF NOT EXISTS idx_energy_cost_records_owner_time
  ON public.energy_cost_records (owner_id, period_start DESC);

ALTER TABLE public.energy_cost_records ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owners read energy_cost_records" ON public.energy_cost_records;
CREATE POLICY "Owners read energy_cost_records"
  ON public.energy_cost_records FOR SELECT
  TO authenticated
  USING (owner_id = auth.uid());

-- 4. Time-bucketed energy consumption aggregates (server-written, owner SELECT-only)
CREATE TABLE IF NOT EXISTS public.energy_consumption_aggregates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  device_id UUID REFERENCES public.devices(id) ON DELETE CASCADE,
  granularity TEXT NOT NULL CHECK (granularity IN ('daily', 'weekly', 'monthly', 'yearly')),
  bucket_key TEXT NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'UTC',
  measured_energy_wh NUMERIC(12, 4) NOT NULL DEFAULT 0 CHECK (measured_energy_wh >= 0),
  estimated_energy_wh NUMERIC(12, 4) NOT NULL DEFAULT 0 CHECK (estimated_energy_wh >= 0),
  session_count INTEGER NOT NULL DEFAULT 0 CHECK (session_count >= 0),
  data_coverage_percent NUMERIC(5, 2) CHECK (
    data_coverage_percent IS NULL OR (data_coverage_percent >= 0 AND data_coverage_percent <= 100)
  ),
  estimated_cost_amount NUMERIC(12, 4),
  currency TEXT,
  computed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_energy_aggregates_bucket
  ON public.energy_consumption_aggregates (owner_id, COALESCE(device_id, '00000000-0000-0000-0000-000000000000'::uuid), granularity, bucket_key, timezone);

ALTER TABLE public.energy_consumption_aggregates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owners read energy_consumption_aggregates" ON public.energy_consumption_aggregates;
CREATE POLICY "Owners read energy_consumption_aggregates"
  ON public.energy_consumption_aggregates FOR SELECT
  TO authenticated
  USING (owner_id = auth.uid());

-- 5. Informational energy efficiency & saving insights (server-written, owner SELECT-only)
CREATE TABLE IF NOT EXISTS public.energy_saving_insights (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  device_id UUID REFERENCES public.devices(id) ON DELETE CASCADE,
  insight_code TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('info', 'warning', 'recommendation')),
  title TEXT NOT NULL,
  observation TEXT NOT NULL,
  recommendation TEXT NOT NULL,
  comparison_period TEXT,
  estimated_savings_amount NUMERIC(12, 4),
  currency TEXT,
  assumptions JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_informational_only BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_energy_saving_insights_owner
  ON public.energy_saving_insights (owner_id, created_at DESC);

ALTER TABLE public.energy_saving_insights ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owners read energy_saving_insights" ON public.energy_saving_insights;
CREATE POLICY "Owners read energy_saving_insights"
  ON public.energy_saving_insights FOR SELECT
  TO authenticated
  USING (owner_id = auth.uid());

-- 6. Extend notifications check constraint with energy & tariff notification types
ALTER TABLE public.notifications
  DROP CONSTRAINT IF EXISTS notifications_notification_type_check;

ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_notification_type_check CHECK (
    notification_type IN (
      'charging_started', 'charging_stopped', 'target_reached', 'duration_expired',
      'charging_interrupted', 'charging_command_failed', 'automation_enabled',
      'automation_disabled', 'automation_paused', 'automation_blocked',
      'automation_execution_failed', 'threshold_updated', 'schedule_started',
      'schedule_ended', 'override_activated', 'override_expired', 'automation_sync_failed',
      'device_connected', 'device_disconnected', 'device_offline', 'device_online',
      'device_reconnected', 'firmware_updated', 'config_synchronized', 'pairing_success',
      'pairing_failure', 'overtemperature_warning', 'controller_fault',
      'safety_lock_activated', 'output_protection_disabled', 'unexpected_switch_state',
      'device_recovery', 'device_error', 'security_alert', 'welcome_email',
      'account_registration_confirmed', 'email_verification', 'registration_otp', 'login_otp',
      'password_reset_requested', 'password_reset_otp', 'password_changed',
      'email_change_requested', 'email_changed', 'new_login_detected',
      'unrecognized_device_login', 'account_security_warning', 'device_ownership_changed',
      'account_deletion_confirmed', 'device_paired', 'pairing_request_received',
      'device_offline_extended', 'device_registered', 'device_removed',
      'device_configuration_changed', 'firmware_update_available', 'firmware_update_failed',
      'min_threshold_reached', 'max_threshold_reached', 'manual_charging_started',
      'manual_charging_stopped', 'scheduled_charging_started', 'scheduled_charging_completed',
      'charging_duration_completed', 'charging_session_summary',
      'battery_telemetry_unavailable', 'battery_telemetry_stale', 'battery_telemetry_sync_failed',
      'device_communication_interrupted', 'bluetooth_disconnected', 'wifi_disconnected',
      'internet_unavailable', 'cloud_sync_failed', 'charging_automation_paused',
      'charging_schedule_missed', 'charging_command_unacknowledged', 'charging_state_unverified',
      'device_config_sync_failed', 'device_time_sync_failed', 'device_resource_warning',
      'overtemperature_detected', 'overcurrent_detected', 'overvoltage_detected',
      'undervoltage_detected', 'short_circuit_protection_activated',
      'hardware_protection_activated', 'relay_fault_detected',
      'abnormal_electrical_measurement', 'controller_safety_shutdown', 'critical_hardware_fault',
      'device_recovery_reconnected', 'communication_restored', 'automation_resumed',
      'warning_resolved', 'safety_fault_cleared', 'firmware_update_completed',
      'scheduled_maintenance_reminder', 'device_health_report', 'monthly_charging_report',
      'test_email',
      'support_ticket_submitted', 'support_ticket_assigned', 'support_ticket_replied',
      'support_ticket_escalated', 'support_ticket_resolved', 'support_ticket_closed',
      'firmware_update_started', 'firmware_recovery_required', 'firmware_security_advisory',
      'protocol_negotiation_failed', 'proprietary_protocol_unavailable',
      'cable_incompatibility_detected', 'unsupported_target_device',
      'safe_fallback_activated', 'high_power_protocol_blocked', 'protocol_capability_lost',
      'optimization_plan_created', 'charging_target_reached', 'adaptive_charging_unavailable',
      'charging_delayed_by_schedule', 'battery_telemetry_stale_alert',
      'optimization_blocked_by_safety', 'overnight_target_at_risk',
      'monthly_estimated_cost_summary', 'unusual_energy_consumption',
      'energy_measurement_unavailable', 'energy_telemetry_inconsistency',
      'tariff_configuration_expiring', 'off_peak_savings_opportunity'
    )
  );

NOTIFY pgrst, 'reload schema';
