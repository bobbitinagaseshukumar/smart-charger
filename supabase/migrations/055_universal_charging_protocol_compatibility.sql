-- 055_universal_charging_protocol_compatibility.sql
-- Universal Charging Protocol Registry, Compatibility Matrix, Controller Observations,
-- Safe Fallback Audit History, and Protocol Notifications.

-- 1. Extend public.devices with active/selected protocol tracking and monotonic protocol event sequence
ALTER TABLE public.devices
  ADD COLUMN IF NOT EXISTS selected_protocol_id TEXT,
  ADD COLUMN IF NOT EXISTS active_protocol_id TEXT,
  ADD COLUMN IF NOT EXISTS last_protocol_event_seq BIGINT,
  ADD COLUMN IF NOT EXISTS target_detected_identity TEXT;

-- 2. Per-device protocol capability state (never directly verified by clients)
CREATE TABLE IF NOT EXISTS public.device_protocol_capabilities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id UUID NOT NULL REFERENCES public.devices(id) ON DELETE CASCADE,
  owner_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  protocol_id TEXT NOT NULL,
  protocol_family TEXT NOT NULL CHECK (protocol_family IN ('USB_PD', 'USB_LEGACY', 'PROPRIETARY')),
  protocol_version TEXT NOT NULL,
  vendor_or_org TEXT NOT NULL,
  protocol_category TEXT NOT NULL CHECK (protocol_category IN ('standard', 'programmable', 'legacy', 'proprietary')),
  detection_supported BOOLEAN NOT NULL DEFAULT false,
  negotiation_supported BOOLEAN NOT NULL DEFAULT false,
  requires_hardware_ic TEXT,
  requires_firmware_feature TEXT,
  min_voltage_v NUMERIC(6, 2) CHECK (min_voltage_v IS NULL OR (min_voltage_v >= 0 AND min_voltage_v <= 55)),
  max_voltage_v NUMERIC(6, 2) CHECK (max_voltage_v IS NULL OR (max_voltage_v >= 0 AND max_voltage_v <= 55)),
  min_current_a NUMERIC(6, 2) CHECK (min_current_a IS NULL OR (min_current_a >= 0 AND min_current_a <= 15)),
  max_current_a NUMERIC(6, 2) CHECK (max_current_a IS NULL OR (max_current_a >= 0 AND max_current_a <= 15)),
  min_power_w NUMERIC(7, 2) CHECK (min_power_w IS NULL OR (min_power_w >= 0 AND min_power_w <= 240)),
  max_power_w NUMERIC(7, 2) CHECK (max_power_w IS NULL OR (max_power_w >= 0 AND max_power_w <= 240)),
  required_cable_rating TEXT,
  required_device_support TEXT,
  status TEXT NOT NULL DEFAULT 'UNKNOWN' CHECK (status IN (
    'UNKNOWN', 'REPORTED', 'DETECTED', 'VERIFIED', 'AVAILABLE',
    'NEGOTIATING', 'ACTIVE', 'UNSUPPORTED', 'DISABLED', 'FAILED', 'SAFETY_BLOCKED'
  )),
  verification_status TEXT NOT NULL DEFAULT 'UNVERIFIED' CHECK (verification_status IN ('UNVERIFIED', 'VERIFIED', 'REJECTED')),
  detection_source TEXT NOT NULL DEFAULT 'unknown' CHECK (detection_source IN ('hardware_measured', 'controller_reported', 'database_configured', 'unknown')),
  last_verified_at TIMESTAMPTZ,
  limitations JSONB NOT NULL DEFAULT '[]'::jsonb,
  failure_reason TEXT,
  enabled BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_protocol_v_bounds CHECK (min_voltage_v IS NULL OR max_voltage_v IS NULL OR min_voltage_v <= max_voltage_v),
  CONSTRAINT chk_protocol_a_bounds CHECK (min_current_a IS NULL OR max_current_a IS NULL OR min_current_a <= max_current_a),
  CONSTRAINT chk_protocol_w_bounds CHECK (min_power_w IS NULL OR max_power_w IS NULL OR min_power_w <= max_power_w)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_device_protocol_cap
  ON public.device_protocol_capabilities (device_id, protocol_id);

CREATE INDEX IF NOT EXISTS idx_device_protocol_cap_owner
  ON public.device_protocol_capabilities (owner_id, device_id);

ALTER TABLE public.device_protocol_capabilities ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owners read device_protocol_capabilities" ON public.device_protocol_capabilities;
CREATE POLICY "Owners read device_protocol_capabilities"
  ON public.device_protocol_capabilities FOR SELECT
  TO authenticated
  USING (owner_id = auth.uid());

-- 3. Immutable authenticated controller protocol observations
CREATE TABLE IF NOT EXISTS public.device_protocol_observations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id UUID NOT NULL REFERENCES public.devices(id) ON DELETE CASCADE,
  owner_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  event_id TEXT NOT NULL,
  sequence_no BIGINT NOT NULL CHECK (sequence_no >= 0),
  protocol_id TEXT NOT NULL,
  event_type TEXT NOT NULL CHECK (event_type IN (
    'CAPABILITY_REPORT', 'DETECTION_RESULT', 'NEGOTIATION_STARTED', 'NEGOTIATION_COMPLETED',
    'NEGOTIATION_FAILED', 'ACTIVE_PROTOCOL_CHANGED', 'FALLBACK_INITIATED', 'FALLBACK_COMPLETED',
    'CAPABILITY_LOST'
  )),
  status TEXT NOT NULL,
  voltage_v NUMERIC(6, 2),
  current_a NUMERIC(6, 2),
  power_w NUMERIC(7, 2),
  target_device_identity TEXT,
  cable_rating_summary TEXT,
  auth_provenance TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  observed_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_device_protocol_obs_event
  ON public.device_protocol_observations (device_id, event_id);

CREATE INDEX IF NOT EXISTS idx_device_protocol_obs_seq
  ON public.device_protocol_observations (device_id, sequence_no DESC);

ALTER TABLE public.device_protocol_observations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owners read device_protocol_observations" ON public.device_protocol_observations;
CREATE POLICY "Owners read device_protocol_observations"
  ON public.device_protocol_observations FOR SELECT
  TO authenticated
  USING (owner_id = auth.uid());

-- 4. Protocol compatibility assessment snapshots
CREATE TABLE IF NOT EXISTS public.device_protocol_compatibility_assessments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id UUID NOT NULL REFERENCES public.devices(id) ON DELETE CASCADE,
  owner_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  target_profile_id UUID REFERENCES public.target_device_profiles(id) ON DELETE SET NULL,
  target_identity TEXT NOT NULL,
  selected_protocol_id TEXT NOT NULL,
  active_protocol_id TEXT,
  max_verified_power_w NUMERIC(7, 2) CHECK (max_verified_power_w IS NULL OR (max_verified_power_w >= 0 AND max_verified_power_w <= 240)),
  fallback_activated BOOLEAN NOT NULL DEFAULT false,
  fallback_reason TEXT,
  matrix JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_protocol_assessments_device_time
  ON public.device_protocol_compatibility_assessments (device_id, created_at DESC);

ALTER TABLE public.device_protocol_compatibility_assessments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owners read device_protocol_compatibility_assessments" ON public.device_protocol_compatibility_assessments;
CREATE POLICY "Owners read device_protocol_compatibility_assessments"
  ON public.device_protocol_compatibility_assessments FOR SELECT
  TO authenticated
  USING (owner_id = auth.uid());

-- 5. Immutable protocol selection & fallback event audit ledgers
CREATE TABLE IF NOT EXISTS public.device_protocol_selection_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id UUID NOT NULL REFERENCES public.devices(id) ON DELETE CASCADE,
  owner_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  event_id TEXT,
  requested_protocol_id TEXT,
  selected_protocol_id TEXT NOT NULL,
  active_protocol_id TEXT,
  approved_power_w NUMERIC(7, 2) NOT NULL CHECK (approved_power_w >= 0 AND approved_power_w <= 240),
  actor_type TEXT NOT NULL CHECK (actor_type IN ('owner', 'controller', 'compatibility_engine', 'safety_engine')),
  reason TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_protocol_selection_events_device_time
  ON public.device_protocol_selection_events (device_id, created_at DESC);

ALTER TABLE public.device_protocol_selection_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owners read device_protocol_selection_events" ON public.device_protocol_selection_events;
CREATE POLICY "Owners read device_protocol_selection_events"
  ON public.device_protocol_selection_events FOR SELECT
  TO authenticated
  USING (owner_id = auth.uid());

CREATE TABLE IF NOT EXISTS public.device_protocol_fallback_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id UUID NOT NULL REFERENCES public.devices(id) ON DELETE CASCADE,
  owner_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  event_id TEXT,
  previous_protocol_id TEXT NOT NULL,
  fallback_protocol_id TEXT NOT NULL,
  scenario TEXT NOT NULL,
  trigger_reason TEXT NOT NULL,
  final_result TEXT NOT NULL CHECK (final_result IN ('FALLBACK_SELECTED', 'FALLBACK_CONFIRMED', 'SAFETY_BLOCKED', 'DISCONNECTED')),
  approved_power_w NUMERIC(7, 2) NOT NULL CHECK (approved_power_w >= 0 AND approved_power_w <= 240),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_protocol_fallback_events_device_time
  ON public.device_protocol_fallback_events (device_id, created_at DESC);

ALTER TABLE public.device_protocol_fallback_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owners read device_protocol_fallback_events" ON public.device_protocol_fallback_events;
CREATE POLICY "Owners read device_protocol_fallback_events"
  ON public.device_protocol_fallback_events FOR SELECT
  TO authenticated
  USING (owner_id = auth.uid());

-- 6. Extend notifications check constraint with protocol compatibility & fallback event types
ALTER TABLE public.notifications
  DROP CONSTRAINT IF EXISTS notifications_notification_type_check;

ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_notification_type_check
  CHECK (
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
      'safe_fallback_activated', 'high_power_protocol_blocked', 'protocol_capability_lost'
    )
  );

NOTIFY pgrst, 'reload schema';
