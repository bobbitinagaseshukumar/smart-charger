# DATA LIFECYCLE & RETENTION — SMART SWITCH

## 1. High-Volume Telemetry Retention (`device_telemetry`)
- Smartphone SoC and hardware telemetry can grow rapidly across thousands of devices.
- **Query Discipline:** Dashboards never load full `device_telemetry` history; queries use `idx_telemetry_device_reported (device_id, reported_at DESC)` with `LIMIT` or paginated time windows.
- **Automated Pruning:** Migration `015_functions.sql` provides `public.prune_expired_telemetry(retention_days INTEGER DEFAULT 90)` (minimum enforced `7` days), designed to be invoked nightly by a backend scheduler or `pg_cron` job.

## 2. Pairing Sessions (`device_pairing_sessions`)
- Temporary pairing tokens expire rapidly (e.g., 5–10 minutes via `expires_at`). Expired sessions are marked `expired` and rejected by pairing confirmation logic.

## 3. Commands (`device_commands`)
- Every command carries `expires_at` (`> created_at`) and unique `command_identifier`. Stale unacknowledged commands transition to `EXPIRED` and are never executed retroactively.

## 4. Device Unbinding & Account Deletion
- **Device Removal:** Unbinds `owner_id` (or marks `deleted_at`), revokes active `device_internal_credentials`, disables `charging_configurations`/`charging_schedules`, and logs `DEVICE_UNBOUND` in `security_audit_logs`.
- **User Account Deletion:** Deleting an `auth.users` row cascades to `public.profiles`, owned rules/notifications, and sets `security_audit_logs.user_id = NULL` to preserve non-PII compliance audit trails.
