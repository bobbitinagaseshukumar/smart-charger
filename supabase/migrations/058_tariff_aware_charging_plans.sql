-- 058_tariff_aware_charging_plans.sql
-- Intelligent Tariff-Aware Charging Plans, Evaluated Slot Windows, Immutable State Events,
-- Schedule Linkage, and Tariff-Planner Notifications.

-- 1. Charging optimization plans (never directly flips hardware relays; explicit consent required)
CREATE TABLE IF NOT EXISTS public.charging_optimization_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  device_id UUID NOT NULL REFERENCES public.devices(id) ON DELETE CASCADE,
  target_profile_id UUID REFERENCES public.target_device_profiles(id) ON DELETE SET NULL,
  tariff_profile_id UUID REFERENCES public.energy_tariff_profiles(id) ON DELETE SET NULL,
  tariff_version INTEGER,
  linked_schedule_id UUID REFERENCES public.charging_schedules(id) ON DELETE SET NULL,
  replaced_by_plan_id UUID,
  optimization_objective TEXT NOT NULL CHECK (
    optimization_objective IN (
      'LOWEST_COST',
      'DEPARTURE_READY',
      'BATTERY_LONGEVITY',
      'USER_WINDOW',
      'MANUAL_WITH_TARIFF',
      'BALANCED_COST_AND_DEPARTURE'
    )
  ),
  plan_status TEXT NOT NULL DEFAULT 'PLAN_GENERATED' CHECK (
    plan_status IN (
      'PLAN_GENERATED',
      'PLAN_RECOMMENDED',
      'PLAN_ACCEPTED',
      'PLAN_SCHEDULED',
      'PLAN_EXECUTING',
      'PLAN_COMPLETED',
      'PLAN_CANCELLED',
      'PLAN_EXPIRED',
      'PLAN_FAILED',
      'PLAN_BLOCKED_BY_SAFETY'
    )
  ),
  user_timezone TEXT NOT NULL DEFAULT 'UTC',
  window_start_at TIMESTAMPTZ NOT NULL,
  departure_at TIMESTAMPTZ NOT NULL,
  planned_start_at TIMESTAMPTZ,
  planned_end_at TIMESTAMPTZ,
  target_battery_percent INTEGER CHECK (
    target_battery_percent IS NULL OR (target_battery_percent >= 5 AND target_battery_percent <= 100)
  ),
  estimated_duration_minutes INTEGER CHECK (
    estimated_duration_minutes IS NULL OR estimated_duration_minutes >= 0
  ),
  estimated_energy_wh NUMERIC(12, 4) CHECK (estimated_energy_wh IS NULL OR estimated_energy_wh >= 0),
  measured_energy_wh NUMERIC(12, 4) CHECK (measured_energy_wh IS NULL OR measured_energy_wh >= 0),
  estimated_electricity_cost NUMERIC(12, 4) CHECK (
    estimated_electricity_cost IS NULL OR estimated_electricity_cost >= 0
  ),
  currency TEXT,
  measurement_provenance TEXT NOT NULL DEFAULT 'UNAVAILABLE',
  confidence_level TEXT NOT NULL DEFAULT 'UNAVAILABLE' CHECK (
    confidence_level IN ('HIGH', 'MEDIUM', 'LOW', 'UNAVAILABLE')
  ),
  cost_coverage_status TEXT NOT NULL DEFAULT 'UNKNOWN_COST' CHECK (
    cost_coverage_status IN ('ESTIMATED_FULL', 'INCOMPLETE_COVERAGE', 'UNKNOWN_COST')
  ),
  departure_feasible BOOLEAN NOT NULL DEFAULT true,
  requires_review BOOLEAN NOT NULL DEFAULT false,
  review_reason TEXT,
  assumptions JSONB NOT NULL DEFAULT '[]'::jsonb,
  limitations JSONB NOT NULL DEFAULT '[]'::jsonb,
  alternatives JSONB NOT NULL DEFAULT '[]'::jsonb,
  failure_or_block_reason TEXT,
  idempotency_key TEXT NOT NULL,
  generated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  accepted_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_plan_window_order CHECK (departure_at > window_start_at)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_charging_opt_plans_idem
  ON public.charging_optimization_plans (owner_id, idempotency_key);

CREATE INDEX IF NOT EXISTS idx_charging_opt_plans_device_status
  ON public.charging_optimization_plans (device_id, plan_status, created_at DESC);

ALTER TABLE public.charging_optimization_plans ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owners read charging_optimization_plans" ON public.charging_optimization_plans;
CREATE POLICY "Owners read charging_optimization_plans"
  ON public.charging_optimization_plans FOR SELECT
  TO authenticated
  USING (owner_id = auth.uid());

DROP POLICY IF EXISTS "Owners update charging_optimization_plans" ON public.charging_optimization_plans;
CREATE POLICY "Owners update charging_optimization_plans"
  ON public.charging_optimization_plans FOR UPDATE
  TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid());

-- 2. Evaluated candidate charging windows per plan (selected & rejected explanations)
CREATE TABLE IF NOT EXISTS public.charging_optimization_plan_windows (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id UUID NOT NULL REFERENCES public.charging_optimization_plans(id) ON DELETE CASCADE,
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  window_start TIMESTAMPTZ NOT NULL,
  window_end TIMESTAMPTZ NOT NULL,
  tariff_period_label TEXT NOT NULL,
  tariff_period_type TEXT NOT NULL CHECK (tariff_period_type IN ('PEAK', 'OFF_PEAK', 'STANDARD', 'NONE')),
  rate_per_kwh NUMERIC(12, 6),
  estimated_energy_wh NUMERIC(12, 4),
  estimated_cost NUMERIC(12, 4),
  currency TEXT,
  selection_status TEXT NOT NULL CHECK (selection_status IN ('SELECTED', 'REJECTED', 'ALTERNATIVE')),
  rejection_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_plan_windows_plan_id
  ON public.charging_optimization_plan_windows (plan_id, window_start ASC);

ALTER TABLE public.charging_optimization_plan_windows ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owners read charging_optimization_plan_windows" ON public.charging_optimization_plan_windows;
CREATE POLICY "Owners read charging_optimization_plan_windows"
  ON public.charging_optimization_plan_windows FOR SELECT
  TO authenticated
  USING (owner_id = auth.uid());

-- 3. Immutable plan lifecycle & user consent event audit trail
CREATE TABLE IF NOT EXISTS public.charging_optimization_plan_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id UUID NOT NULL REFERENCES public.charging_optimization_plans(id) ON DELETE CASCADE,
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  previous_state TEXT,
  new_state TEXT NOT NULL,
  explanation TEXT NOT NULL,
  source_event_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_plan_events_source_id
  ON public.charging_optimization_plan_events (plan_id, source_event_id)
  WHERE source_event_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_plan_events_plan_time
  ON public.charging_optimization_plan_events (plan_id, created_at DESC);

ALTER TABLE public.charging_optimization_plan_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owners read charging_optimization_plan_events" ON public.charging_optimization_plan_events;
CREATE POLICY "Owners read charging_optimization_plan_events"
  ON public.charging_optimization_plan_events FOR SELECT
  TO authenticated
  USING (owner_id = auth.uid());

-- 4. Extend notification check constraint cleanly with tariff-planner notifications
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
      'tariff_configuration_expiring', 'off_peak_savings_opportunity',
      'tariff_plan_recommended', 'tariff_plan_accepted', 'tariff_plan_scheduled',
      'tariff_plan_review_required', 'tariff_plan_departure_missed',
      'tariff_plan_blocked_by_safety', 'tariff_plan_window_missed', 'tariff_plan_completed'
    )
  );

NOTIFY pgrst, 'reload schema';
