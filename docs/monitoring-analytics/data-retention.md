# Data Retention & Scaling Considerations

## 1. Index Strategy (`022_monitoring_rls_and_indexes.sql`)

To keep queries fast without full table scans as device fleet and session counts grow:
- `idx_notifications_user_unread_created`: `(user_id, is_read, created_at DESC)` speeds unread badges & inbox loading.
- `idx_notifications_category_created`: `(user_id, category, created_at DESC)` accelerates filtered notification views.
- `idx_charging_sessions_owner_device_started`: `(owner_id, device_id, started_at DESC)` backs paginated session history & trends.
- `idx_device_telemetry_device_reported`: `(device_id, reported_at DESC)` supports health snapshots & sliding-window energy estimates.
- `idx_device_faults_device_status_detected`: `(device_id, status, detected_at DESC)` supports active fault checks & fault exports.
- Partial index `idx_delivery_attempts_retry`: indexes only `status = 'FAILED'` rows for fast retry sweeps.

## 2. Telemetry Write Throttling & Expected Growth

- Hardware telemetry DB persistence is throttled in `deviceTelemetryService` (`15s` minimum interval for routine readings), while state transitions and faults persist immediately (~`<= 4 rows/min` active charging, ~`< 60 MB/device/year` typical active duty).
- Default configurable retention horizon: `TELEMETRY_RETENTION_DAYS=90` (`apps/backend/src/config/env.ts`) for high-frequency routine `device_telemetry` rows.

## 3. Audit & Safety Preservation Policy

**Never purge** `security_audit_logs`, `device_faults`, or historical `charging_sessions` automatically without explicit user deletion / account erasure (`user.service.ts` / Supabase cascade). Routine telemetry pruning must exclude rows referenced by active fault windows or active sessions.
