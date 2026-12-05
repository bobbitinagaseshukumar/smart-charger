-- 056_adaptive_charging_optimization.sql
-- Adaptive Charging Optimization Preferences, Immutable Decision Audit Ledger,
-- Conservative Charging Rate Estimates, Battery Longevity Insights, and Optimization Notifications.

-- 1. User-configured charging optimization preferences (per charger + optional target profile)
CREATE TABLE IF NOT EXISTS public.charging_optimization_preferences (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id UUID NOT NULL REFERENCES public.devices(id) ON DELETE CASCADE,
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  target_profile_id UUID REFERENCES public.target_device_profiles(id) ON DELETE SET NULL,
  enabled BOOLEAN NOT NULL DEFAULT true,
  optimization_mode TEXT NOT NULL DEFAULT 'STANDARD' CHECK (
    optimization_mode IN (
      'STANDARD',
      'BATTERY_LONGEVITY',
      'FULL_CHARGE',
      'OVERNIGHT_OPTIMIZATION',
      'SCHEDULE',
      'MANUAL'
    )
  ),
  start_below_percent INTEGER NOT NULL DEFAULT 25 CHECK (start_below_percent >= 0 AND start_below_percent <= 99),
  stop_at_percent INTEGER NOT NULL DEFAULT 85 CHECK (stop_at_percent >= 5 AND stop_at_percent <= 100),
  min_restart_threshold_percent INTEGER NOT NULL DEFAULT 20 CHECK (
    min_restart_threshold_percent >= 0 AND min_restart_threshold_percent <= 99
  ),
  max_target_percent INTEGER NOT NULL DEFAULT 95 CHECK (max_target_percent >= 10 AND max_target_percent <= 100),
  full_charge_requested BOOLEAN NOT NULL DEFAULT false,
  hysteresis_percent INTEGER NOT NULL DEFAULT 5 CHECK (hysteresis_percent >= 1 AND hysteresis_percent <= 25),
  max_charging_duration_minutes INTEGER NOT NULL DEFAULT 240 CHECK (
    max_charging_duration_minutes >= 5 AND max_charging_duration_minutes <= 1440
  ),
  overnight_departure_time TEXT,
  daily_window_start TEXT,
  daily_window_end TEXT,
  timezone TEXT NOT NULL DEFAULT 'UTC',
  preference_version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_opt_start_lt_stop CHECK (start_below_percent < stop_at_percent),
  CONSTRAINT chk_opt_restart_le_start CHECK (min_restart_threshold_percent <= start_below_percent),
  CONSTRAINT chk_opt_stop_le_max CHECK (stop_at_percent <= max_target_percent OR full_charge_requested = true)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_charging_opt_prefs_device
  ON public.charging_optimization_preferences (device_id);

CREATE INDEX IF NOT EXISTS idx_charging_opt_prefs_owner
  ON public.charging_optimization_preferences (owner_id, device_id);

ALTER TABLE public.charging_optimization_preferences ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owners read charging_optimization_preferences" ON public.charging_optimization_preferences;
CREATE POLICY "Owners read charging_optimization_preferences"
  ON public.charging_optimization_preferences FOR SELECT
  TO authenticated
  USING (owner_id = auth.uid());

DROP POLICY IF EXISTS "Owners insert charging_optimization_preferences" ON public.charging_optimization_preferences;
CREATE POLICY "Owners insert charging_optimization_preferences"
  ON public.charging_optimization_preferences FOR INSERT
  TO authenticated
  WITH CHECK (owner_id = auth.uid());

DROP POLICY IF EXISTS "Owners update charging_optimization_preferences" ON public.charging_optimization_preferences;
CREATE POLICY "Owners update charging_optimization_preferences"
  ON public.charging_optimization_preferences FOR UPDATE
  TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid());

-- 2. Immutable optimization assessment & execution decision ledger (unique decision_key prevents duplicate execution)
CREATE TABLE IF NOT EXISTS public.charging_optimization_decisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id UUID NOT NULL REFERENCES public.devices(id) ON DELETE CASCADE,
  owner_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  target_profile_id UUID REFERENCES public.target_device_profiles(id) ON DELETE SET NULL,
  decision_key TEXT NOT NULL,
  optimization_mode TEXT NOT NULL CHECK (
    optimization_mode IN (
      'STANDARD',
      'BATTERY_LONGEVITY',
      'FULL_CHARGE',
      'OVERNIGHT_OPTIMIZATION',
      'SCHEDULE',
      'MANUAL'
    )
  ),
  decision_status TEXT NOT NULL CHECK (
    decision_status IN (
      'READY',
      'ACTIVE_CHARGING',
      'HOLD_TARGET_REACHED',
      'DELAYED_OVERNIGHT',
      'SCHEDULED_WAIT',
      'BLOCKED_SAFETY',
      'BLOCKED_TELEMETRY',
      'ESTIMATE_UNAVAILABLE',
      'MANUAL_MODE'
    )
  ),
  recommended_action TEXT NOT NULL CHECK (
    recommended_action IN (
      'START_CHARGING',
      'STOP_CHARGING',
      'HOLD_OFF',
      'DELAY_START',
      'MANUAL_PASSTHROUGH',
      'BLOCKED'
    )
  ),
  target_percent INTEGER CHECK (target_percent IS NULL OR (target_percent >= 0 AND target_percent <= 100)),
  current_battery_percent INTEGER CHECK (
    current_battery_percent IS NULL OR (current_battery_percent >= 0 AND current_battery_percent <= 100)
  ),
  telemetry_source TEXT NOT NULL DEFAULT 'UNAVAILABLE',
  telemetry_freshness TEXT NOT NULL DEFAULT 'UNAVAILABLE',
  estimated_duration_minutes INTEGER CHECK (estimated_duration_minutes IS NULL OR estimated_duration_minutes >= 0),
  estimated_completion_at TIMESTAMPTZ,
  recommended_start_at TIMESTAMPTZ,
  confidence_level TEXT NOT NULL DEFAULT 'UNAVAILABLE' CHECK (
    confidence_level IN ('HIGH', 'MEDIUM', 'LOW', 'UNAVAILABLE')
  ),
  data_sources JSONB NOT NULL DEFAULT '[]'::jsonb,
  limitations JSONB NOT NULL DEFAULT '[]'::jsonb,
  blocking_conditions JSONB NOT NULL DEFAULT '[]'::jsonb,
  explanation TEXT NOT NULL,
  command_dispatched BOOLEAN NOT NULL DEFAULT false,
  command_identifier TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_charging_opt_decisions_key
  ON public.charging_optimization_decisions (device_id, decision_key);

CREATE INDEX IF NOT EXISTS idx_charging_opt_decisions_device_time
  ON public.charging_optimization_decisions (device_id, created_at DESC);

ALTER TABLE public.charging_optimization_decisions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owners read charging_optimization_decisions" ON public.charging_optimization_decisions;
CREATE POLICY "Owners read charging_optimization_decisions"
  ON public.charging_optimization_decisions FOR SELECT
  TO authenticated
  USING (owner_id = auth.uid());

-- 3. Historical charging-rate estimates (server-calculated only; never client-writable)
CREATE TABLE IF NOT EXISTS public.charging_rate_estimates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id UUID NOT NULL REFERENCES public.devices(id) ON DELETE CASCADE,
  owner_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  target_profile_id UUID REFERENCES public.target_device_profiles(id) ON DELETE SET NULL,
  status TEXT NOT NULL CHECK (status IN ('AVAILABLE', 'ESTIMATE_UNAVAILABLE')),
  estimated_rate_pct_per_hour NUMERIC(6, 2) CHECK (
    estimated_rate_pct_per_hour IS NULL OR (estimated_rate_pct_per_hour > 0 AND estimated_rate_pct_per_hour <= 300)
  ),
  sample_count INTEGER NOT NULL DEFAULT 0 CHECK (sample_count >= 0),
  confidence_level TEXT NOT NULL CHECK (confidence_level IN ('HIGH', 'MEDIUM', 'LOW', 'UNAVAILABLE')),
  measured_electrical_power_w NUMERIC(7, 2),
  negotiated_power_w NUMERIC(7, 2),
  verified_max_power_w NUMERIC(7, 2),
  assumptions JSONB NOT NULL DEFAULT '[]'::jsonb,
  limitations JSONB NOT NULL DEFAULT '[]'::jsonb,
  computed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_charging_rate_estimates_device_time
  ON public.charging_rate_estimates (device_id, computed_at DESC);

ALTER TABLE public.charging_rate_estimates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owners read charging_rate_estimates" ON public.charging_rate_estimates;
CREATE POLICY "Owners read charging_rate_estimates"
  ON public.charging_rate_estimates FOR SELECT
  TO authenticated
  USING (owner_id = auth.uid());

-- 4. Informational battery longevity insights (never claim unmeasured health/cycles)
CREATE TABLE IF NOT EXISTS public.battery_longevity_insights (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id UUID NOT NULL REFERENCES public.devices(id) ON DELETE CASCADE,
  owner_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  target_profile_id UUID REFERENCES public.target_device_profiles(id) ON DELETE SET NULL,
  insight_code TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('info', 'warning', 'recommendation')),
  title TEXT NOT NULL,
  observation TEXT NOT NULL,
  recommendation TEXT NOT NULL,
  evidence JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_informational_only BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_battery_longevity_insights_device_time
  ON public.battery_longevity_insights (device_id, created_at DESC);

ALTER TABLE public.battery_longevity_insights ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owners read battery_longevity_insights" ON public.battery_longevity_insights;
CREATE POLICY "Owners read battery_longevity_insights"
  ON public.battery_longevity_insights FOR SELECT
  TO authenticated
  USING (owner_id = auth.uid());

-- 5. Extend notification type constraint with adaptive optimization notification events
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
      'optimization_blocked_by_safety', 'overnight_target_at_risk'
    )
  );

NOTIFY pgrst, 'reload schema';
