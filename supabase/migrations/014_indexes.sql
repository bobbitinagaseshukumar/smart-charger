-- 014_indexes.sql
-- Performance and uniqueness indexes aligned with SMART SWITCH query patterns.

-- Devices
CREATE INDEX IF NOT EXISTS idx_devices_owner_active
  ON public.devices (owner_id, registered_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_devices_connection_status
  ON public.devices (connection_status, last_seen_at DESC);

-- Device pairing
CREATE INDEX IF NOT EXISTS idx_pairing_device_status
  ON public.device_pairing_sessions (device_id, pairing_status, expires_at DESC);

CREATE INDEX IF NOT EXISTS idx_pairing_user_created
  ON public.device_pairing_sessions (user_id, created_at DESC);

-- Charging configurations
CREATE UNIQUE INDEX IF NOT EXISTS uq_charging_config_active_per_device
  ON public.charging_configurations (device_id)
  WHERE enabled = true;

CREATE INDEX IF NOT EXISTS idx_charging_config_device_version
  ON public.charging_configurations (device_id, configuration_version DESC);

-- Automation rules & schedules
CREATE INDEX IF NOT EXISTS idx_automation_rules_device_enabled
  ON public.automation_rules (device_id, enabled, priority DESC);

CREATE INDEX IF NOT EXISTS idx_charging_schedules_device_enabled
  ON public.charging_schedules (device_id, enabled);

-- Telemetry (high-volume time-series composite index for latest-reading & paginated queries)
CREATE INDEX IF NOT EXISTS idx_telemetry_device_reported
  ON public.device_telemetry (device_id, reported_at DESC);

CREATE INDEX IF NOT EXISTS idx_telemetry_received_at
  ON public.device_telemetry (received_at DESC);

-- Device commands
CREATE INDEX IF NOT EXISTS idx_commands_device_status_created
  ON public.device_commands (device_id, command_status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_commands_pending_expiry
  ON public.device_commands (expires_at)
  WHERE command_status IN ('PENDING', 'SENT');

-- Charging sessions
CREATE INDEX IF NOT EXISTS idx_sessions_device_started
  ON public.charging_sessions (device_id, started_at DESC);

CREATE INDEX IF NOT EXISTS idx_sessions_owner_started
  ON public.charging_sessions (owner_id, started_at DESC);

-- Notifications (unread badge & inbox pagination)
CREATE INDEX IF NOT EXISTS idx_notifications_user_unread
  ON public.notifications (user_id, is_read, created_at DESC);

-- Device events & security audit logs
CREATE INDEX IF NOT EXISTS idx_device_events_device_occurred
  ON public.device_events (device_id, occurred_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_user_created
  ON public.security_audit_logs (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_device_created
  ON public.security_audit_logs (device_id, created_at DESC);
