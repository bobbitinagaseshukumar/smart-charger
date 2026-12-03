export type NotificationDomainCategory =
  | 'CHARGING'
  | 'AUTOMATION'
  | 'DEVICE'
  | 'SAFETY_FAULT'
  | 'SECURITY';

export type NotificationSeverity = 'info' | 'warning' | 'critical';

export type DeliveryChannel = 'in_app' | 'push' | 'email';

export type DeliveryAttemptStatus =
  | 'PENDING'
  | 'SENT'
  | 'FAILED'
  | 'SKIPPED_UNCONFIGURED'
  | 'RETRY_EXHAUSTED';

export type NotificationEventType =
  | 'charging_started'
  | 'charging_stopped'
  | 'target_reached'
  | 'duration_expired'
  | 'charging_interrupted'
  | 'charging_command_failed'
  | 'automation_enabled'
  | 'automation_disabled'
  | 'threshold_updated'
  | 'schedule_started'
  | 'schedule_ended'
  | 'override_activated'
  | 'override_expired'
  | 'automation_sync_failed'
  | 'device_connected'
  | 'device_disconnected'
  | 'device_offline'
  | 'device_online'
  | 'device_reconnected'
  | 'firmware_updated'
  | 'config_synchronized'
  | 'pairing_success'
  | 'pairing_failure'
  | 'overtemperature_warning'
  | 'controller_fault'
  | 'safety_lock_activated'
  | 'output_protection_disabled'
  | 'unexpected_switch_state'
  | 'device_recovery'
  | 'device_error'
  | 'security_alert';
