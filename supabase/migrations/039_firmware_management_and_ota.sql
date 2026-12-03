-- 039_firmware_management_and_ota.sql
-- Central Firmware Release Registry, Staged Rollouts, OTA Update Jobs,
-- Private `firmware-packages` Storage Bucket, and Bootloader Compatibility Metadata.

-- 1. Extend devices with bootloader & OTA capability flags reported authentically by controller
ALTER TABLE public.devices
  ADD COLUMN IF NOT EXISTS bootloader_version TEXT,
  ADD COLUMN IF NOT EXISTS ota_supported BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS ota_transport TEXT NOT NULL DEFAULT 'none'
    CHECK (ota_transport IN ('none', 'wifi', 'ble', 'both')),
  ADD COLUMN IF NOT EXISTS rollback_supported BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS active_ota_partition TEXT;

-- 2. Private Firmware Binary Storage Bucket (never public; signed short-lived download URLs only)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'firmware-packages',
  'firmware-packages',
  false,
  16777216,
  ARRAY['application/octet-stream', 'application/x-binary', 'application/macbinary']
)
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = 16777216;

-- 3. Central Signed Firmware Releases Registry
CREATE TABLE IF NOT EXISTS public.firmware_releases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  version TEXT NOT NULL CHECK (version ~ '^\d+\.\d+\.\d+(-[a-zA-Z0-9.-]+)?$'),
  build_identifier TEXT NOT NULL CHECK (char_length(trim(build_identifier)) BETWEEN 1 AND 80),
  hardware_model TEXT NOT NULL CHECK (char_length(trim(hardware_model)) BETWEEN 1 AND 80),
  compatible_revisions JSONB NOT NULL DEFAULT '["*"]'::jsonb CHECK (jsonb_typeof(compatible_revisions) = 'array'),
  min_bootloader_version TEXT,
  release_channel TEXT NOT NULL
    CHECK (release_channel IN ('development', 'beta', 'stable', 'emergency')),
  release_status TEXT NOT NULL DEFAULT 'draft'
    CHECK (release_status IN ('draft', 'published', 'paused', 'stopped', 'withdrawn')),
  release_notes TEXT NOT NULL,
  file_size_bytes INTEGER NOT NULL CHECK (file_size_bytes > 0),
  checksum_sha256 TEXT NOT NULL CHECK (char_length(checksum_sha256) = 64),
  signature_ed25519 TEXT NOT NULL CHECK (char_length(signature_ed25519) >= 32),
  signing_key_id TEXT NOT NULL,
  security_epoch INTEGER NOT NULL DEFAULT 1 CHECK (security_epoch >= 1),
  storage_path TEXT NOT NULL,
  allow_downgrade BOOLEAN NOT NULL DEFAULT false,
  supports_wifi_ota BOOLEAN NOT NULL DEFAULT true,
  supports_ble_ota BOOLEAN NOT NULL DEFAULT true,
  rollout_policy JSONB NOT NULL DEFAULT '{"stage":"internal","percentage":0,"betaDeviceIds":[],"requireOutputOff":true}'::jsonb
    CHECK (jsonb_typeof(rollout_policy) = 'object'),
  published_at TIMESTAMPTZ,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (hardware_model, version, release_channel)
);

CREATE INDEX IF NOT EXISTS idx_firmware_releases_lookup
  ON public.firmware_releases (hardware_model, release_status, release_channel, created_at DESC);

ALTER TABLE public.firmware_releases ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS firmware_releases_select_published ON public.firmware_releases;
CREATE POLICY firmware_releases_select_published ON public.firmware_releases
  FOR SELECT TO authenticated
  USING (release_status IN ('published', 'paused'));

REVOKE INSERT, UPDATE, DELETE ON TABLE public.firmware_releases FROM anon, authenticated;
GRANT SELECT ON TABLE public.firmware_releases TO authenticated;
GRANT ALL ON TABLE public.firmware_releases TO service_role;

-- 4. OTA Firmware Update Jobs & History
CREATE TABLE IF NOT EXISTS public.firmware_update_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id UUID NOT NULL REFERENCES public.devices(id) ON DELETE CASCADE,
  owner_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  release_id UUID NOT NULL REFERENCES public.firmware_releases(id) ON DELETE RESTRICT,
  previous_version TEXT,
  target_version TEXT NOT NULL,
  update_method TEXT NOT NULL CHECK (update_method IN ('wifi', 'ble')),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (
      status IN (
        'pending',
        'downloading',
        'verifying',
        'transferring',
        'installing',
        'rebooting',
        'verifying_installation',
        'completed',
        'failed',
        'cancelled',
        'recovery_required'
      )
    ),
  progress_percent INTEGER NOT NULL DEFAULT 0 CHECK (progress_percent BETWEEN 0 AND 100),
  bytes_transferred INTEGER NOT NULL DEFAULT 0 CHECK (bytes_transferred >= 0),
  retry_count INTEGER NOT NULL DEFAULT 0 CHECK (retry_count >= 0),
  failure_reason TEXT,
  controller_acknowledged BOOLEAN NOT NULL DEFAULT false,
  controller_ack_payload JSONB,
  rollback_result TEXT CHECK (rollback_result IS NULL OR rollback_result IN ('none', 'rolled_back', 'recovery_mode', 'failed')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_firmware_jobs_device_started
  ON public.firmware_update_jobs (device_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_firmware_jobs_owner_status
  ON public.firmware_update_jobs (owner_id, status, started_at DESC);

ALTER TABLE public.firmware_update_jobs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS firmware_jobs_select_own ON public.firmware_update_jobs;
CREATE POLICY firmware_jobs_select_own ON public.firmware_update_jobs
  FOR SELECT TO authenticated
  USING (auth.uid() = owner_id);

GRANT SELECT ON TABLE public.firmware_update_jobs TO authenticated;
GRANT ALL ON TABLE public.firmware_update_jobs TO service_role;

-- 5. Firmware Update Stage Audit Events
CREATE TABLE IF NOT EXISTS public.firmware_update_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id UUID NOT NULL REFERENCES public.firmware_update_jobs(id) ON DELETE CASCADE,
  device_id UUID NOT NULL REFERENCES public.devices(id) ON DELETE CASCADE,
  stage TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('backend', 'controller', 'ble_client', 'admin')),
  message TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metadata) = 'object'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_firmware_events_job_created
  ON public.firmware_update_events (job_id, created_at ASC);

ALTER TABLE public.firmware_update_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS firmware_events_select_own ON public.firmware_update_events;
CREATE POLICY firmware_events_select_own ON public.firmware_update_events
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.firmware_update_jobs j
      WHERE j.id = job_id AND j.owner_id = auth.uid()
    )
  );

GRANT SELECT ON TABLE public.firmware_update_events TO authenticated;
GRANT ALL ON TABLE public.firmware_update_events TO service_role;

-- 6. Extend notifications_notification_type_check cleanly for firmware OTA lifecycle
ALTER TABLE public.notifications
  DROP CONSTRAINT IF EXISTS notifications_notification_type_check;

ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_notification_type_check
  CHECK (
    notification_type IN (
      'charging_started', 'charging_stopped', 'target_reached', 'duration_expired',
      'charging_interrupted', 'charging_command_failed', 'automation_enabled',
      'automation_disabled', 'automation_paused', 'threshold_updated', 'schedule_started',
      'schedule_ended', 'override_activated', 'override_expired', 'automation_sync_failed',
      'device_connected', 'device_disconnected', 'device_offline', 'device_online',
      'device_reconnected', 'firmware_updated', 'config_synchronized', 'pairing_success',
      'pairing_failure', 'overtemperature_warning', 'controller_fault',
      'safety_lock_activated', 'output_protection_disabled', 'unexpected_switch_state',
      'device_recovery', 'device_error', 'security_alert', 'welcome_email',
      'account_registration_confirmed', 'email_verification', 'password_reset_requested',
      'password_reset_otp', 'password_changed', 'email_change_requested', 'email_changed',
      'new_login_detected', 'unrecognized_device_login', 'account_security_warning',
      'device_ownership_changed', 'account_deletion_confirmed', 'device_paired',
      'pairing_request_received', 'device_offline_extended', 'device_registered',
      'device_removed', 'device_configuration_changed', 'firmware_update_available',
      'firmware_update_failed', 'min_threshold_reached', 'max_threshold_reached',
      'manual_charging_started', 'manual_charging_stopped', 'scheduled_charging_started',
      'scheduled_charging_completed', 'charging_duration_completed', 'charging_session_summary',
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
      'firmware_update_started', 'firmware_recovery_required', 'firmware_security_advisory'
    )
  );

NOTIFY pgrst, 'reload schema';
