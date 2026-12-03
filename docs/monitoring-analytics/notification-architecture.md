# SMART SWITCH Notification Architecture

## 1. Supported Categories & Event Types

Defined in `apps/backend/src/modules/notifications/domain/notification.enums.ts` and persisted in `public.notifications`:

- **Charging (`CHARGING`):** `charging_started`, `charging_stopped`, `target_reached`, `duration_expired`, `charging_interrupted`, `charging_command_failed`
- **Automation (`AUTOMATION`):** `automation_enabled`, `automation_disabled`, `threshold_updated`, `schedule_started`, `schedule_ended`, `override_activated`, `override_expired`, `automation_sync_failed`
- **Device (`DEVICE`):** `device_connected`, `device_disconnected`, `device_offline`, `device_online`, `device_reconnected`, `firmware_updated`, `config_synchronized`, `pairing_success`, `pairing_failure`
- **Safety & Fault (`SAFETY_FAULT`):** `overtemperature_warning`, `controller_fault`, `safety_lock_activated`, `output_protection_disabled`, `unexpected_switch_state`, `device_recovery`, `device_error`
- **Security (`SECURITY`):** `security_alert`

All notifications require confirmed hardware, automation, connectivity, or authentication evidence; the backend never invents faults or completion alerts.

## 2. Event-Driven Idempotency & Deduplication

`notificationDispatcherService.dispatch()` (`apps/backend/src/modules/notifications/services/notification-dispatcher.service.ts`) enforces:
1. Deterministic `idempotency_key` (`"{userId}:{eventType}:{sourceEventId}"`) backed by partial unique index `uq_notifications_idempotency_key` in PostgreSQL (`021_notifications_monitoring_analytics.sql`).
2. Inbox persistence happens **first** so temporary push or email provider outages never drop an in-app notification.
3. Delivery attempts are stored separately in `public.notification_delivery_attempts` with bounded retries (`max_attempts = 3`, exponential backoff).
4. Persistent faults are deduplicated in `public.device_faults` (`uq_device_faults_active_code`), emitting one initial critical alert and one recovery alert (`device_recovery`) only when the fault genuinely clears.
