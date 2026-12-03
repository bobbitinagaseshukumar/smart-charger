-- 034_notification_center_and_alerts.sql
-- Notification center completeness: advisory critical-alert acknowledgement tracking,
-- delivery audit preservation on inbox deletion, and query indexes.

-- 1. Preserve notification delivery audit rows when a user deletes an inbox notification
DO $$
DECLARE
  fk_name TEXT;
BEGIN
  SELECT c.conname INTO fk_name
  FROM pg_constraint c
  JOIN pg_class t ON c.conrelid = t.oid
  WHERE t.relname = 'notification_delivery_attempts'
    AND c.contype = 'f'
    AND pg_get_constraintdef(c.oid) LIKE '%REFERENCES public.notifications%';

  IF fk_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.notification_delivery_attempts DROP CONSTRAINT %I', fk_name);
  END IF;
END $$;

ALTER TABLE public.notification_delivery_attempts
  DROP CONSTRAINT IF EXISTS fk_delivery_attempts_notification_id;

ALTER TABLE public.notification_delivery_attempts
  ADD CONSTRAINT fk_delivery_attempts_notification_id
  FOREIGN KEY (notification_id)
  REFERENCES public.notifications(id)
  ON DELETE SET NULL;

-- 2. Ensure email_changed and email_change_requested are permitted in notifications_notification_type_check
ALTER TABLE public.notifications
  DROP CONSTRAINT IF EXISTS notifications_notification_type_check;

ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_notification_type_check
  CHECK (notification_type IN (
    'charging_started',
    'charging_stopped',
    'target_reached',
    'duration_expired',
    'charging_interrupted',
    'charging_command_failed',
    'automation_enabled',
    'automation_disabled',
    'automation_paused',
    'threshold_updated',
    'schedule_started',
    'schedule_ended',
    'override_activated',
    'override_expired',
    'automation_sync_failed',
    'device_connected',
    'device_disconnected',
    'device_offline',
    'device_online',
    'device_reconnected',
    'firmware_updated',
    'config_synchronized',
    'pairing_success',
    'pairing_failure',
    'overtemperature_warning',
    'controller_fault',
    'safety_lock_activated',
    'output_protection_disabled',
    'unexpected_switch_state',
    'device_recovery',
    'device_error',
    'security_alert',
    'welcome_email',
    'account_registration_confirmed',
    'email_verification',
    'password_reset_requested',
    'password_reset_otp',
    'password_changed',
    'email_change_requested',
    'email_changed',
    'new_login_detected',
    'unrecognized_device_login',
    'account_security_warning',
    'device_ownership_changed',
    'account_deletion_confirmed',
    'device_paired',
    'pairing_request_received',
    'device_offline_extended',
    'device_registered',
    'device_removed',
    'device_configuration_changed',
    'firmware_update_available',
    'firmware_update_failed',
    'min_threshold_reached',
    'max_threshold_reached',
    'manual_charging_started',
    'manual_charging_stopped',
    'scheduled_charging_started',
    'scheduled_charging_completed',
    'charging_duration_completed',
    'charging_session_summary',
    'battery_telemetry_unavailable',
    'battery_telemetry_stale',
    'battery_telemetry_sync_failed',
    'device_communication_interrupted',
    'bluetooth_disconnected',
    'wifi_disconnected',
    'internet_unavailable',
    'cloud_sync_failed',
    'charging_automation_paused',
    'charging_schedule_missed',
    'charging_command_unacknowledged',
    'charging_state_unverified',
    'device_config_sync_failed',
    'device_time_sync_failed',
    'device_resource_warning',
    'overtemperature_detected',
    'overcurrent_detected',
    'overvoltage_detected',
    'undervoltage_detected',
    'short_circuit_protection_activated',
    'hardware_protection_activated',
    'relay_fault_detected',
    'abnormal_electrical_measurement',
    'controller_safety_shutdown',
    'critical_hardware_fault',
    'device_recovery_reconnected',
    'communication_restored',
    'automation_resumed',
    'warning_resolved',
    'safety_fault_cleared',
    'firmware_update_completed',
    'scheduled_maintenance_reminder',
    'device_health_report',
    'monthly_charging_report',
    'test_email'
  ));

-- 3. Add advisory user acknowledgement & occurrence tracking to device_faults
-- Hardware safety status & safety_lock_activated remain strictly hardware/backend-controlled.
ALTER TABLE public.device_faults
  ADD COLUMN IF NOT EXISTS acknowledged_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS acknowledged_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS latest_occurrence_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS occurrence_count INTEGER NOT NULL DEFAULT 1 CHECK (occurrence_count >= 1);

-- Allow authenticated owners to record advisory alert acknowledgement on their own device faults
DROP POLICY IF EXISTS device_faults_acknowledge_own ON public.device_faults;
CREATE POLICY device_faults_acknowledge_own ON public.device_faults
  FOR UPDATE TO authenticated
  USING (auth.uid() = owner_id)
  WITH CHECK (auth.uid() = owner_id);

-- Prevent authenticated users from modifying hardware fault status/safety flags via REST/RLS
CREATE OR REPLACE FUNCTION public.guard_fault_acknowledgement_only()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF current_setting('role', true) = 'authenticated' THEN
    IF NEW.status IS DISTINCT FROM OLD.status
       OR NEW.charging_disabled IS DISTINCT FROM OLD.charging_disabled
       OR NEW.safety_lock_activated IS DISTINCT FROM OLD.safety_lock_activated
       OR NEW.recovered_at IS DISTINCT FROM OLD.recovered_at THEN
      RAISE EXCEPTION 'Hardware fault state and safety locks can only be cleared by verified controller recovery.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_fault_acknowledgement_only ON public.device_faults;
CREATE TRIGGER trg_guard_fault_acknowledgement_only
  BEFORE UPDATE ON public.device_faults
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_fault_acknowledgement_only();

-- 4. Indexes for notification center filters & critical alerts sorting
CREATE INDEX IF NOT EXISTS idx_notifications_user_created_desc
  ON public.notifications (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_notifications_user_unread
  ON public.notifications (user_id, is_read, severity, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_device_faults_owner_status_detected
  ON public.device_faults (owner_id, status, detected_at DESC)
  WHERE owner_id IS NOT NULL;

NOTIFY pgrst, 'reload schema';
