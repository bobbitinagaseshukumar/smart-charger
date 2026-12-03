# Database Setup, Verification & Recovery Guide (Supabase PostgreSQL)

## 1. Migration Execution Order

Apply all 22 migrations sequentially from `supabase/migrations/`:
1. `001_initial_extensions.sql` .. `018_seed_data.sql` (Core profiles, devices, pairing, configs, schedules, telemetry, commands, sessions, notifications, events, audit logs, indexes, functions, triggers, RLS, storage buckets)
2. `019_device_lifecycle_and_ownership.sql` (Device lifecycle states, ownership history, transfer/revocation)
3. `020_automation_engine_state.sql` (Configuration versioning, sync status, overrides, duration timers, safety locks)
4. `021_notifications_monitoring_analytics.sql` (Notification idempotency keys, categories/severity, preferences, push tokens, delivery attempts, session metadata, structured `device_faults`)
5. `022_monitoring_rls_and_indexes.sql` (RLS policies & composite indexes)

Using Supabase CLI:
```bash
supabase link --project-ref <your-project-ref>
supabase db push
```

## 2. RLS & Ownership Isolation Guarantees

- Every user-facing table enables `ROW LEVEL SECURITY`.
- `device_internal_credentials` has zero authenticated client policies (accessible exclusively to trusted backend `service_role`).
- Client Supabase queries (`auth.supabase`) enforce `auth.uid() = owner_id` / `user_id`; cross-user access or export is blocked both in Express middleware (`requireDeviceOwnership`) and PostgreSQL RLS.

## 3. Backup & Recovery Procedure

1. Enable automated Daily Backups / Point-in-Time Recovery (PITR) in Supabase Dashboard before onboarding production users.
2. Never run destructive `DROP TABLE` / `TRUNCATE` scripts in production; schema updates must remain forward-only additive migrations.
3. For credential compromise recovery on a device, call `POST /api/devices/:deviceId/rotate-credentials` to invalidate old HMAC hashes cleanly.
