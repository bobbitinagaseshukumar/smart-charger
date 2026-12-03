# DATABASE SCHEMA — SMART SWITCH

## Schema Namespace
All application tables reside in the `public` schema, referencing `auth.users` for user identity and `storage.buckets` / `storage.objects` for private file storage.

## Extensions
- `pgcrypto` — Cryptographic hashing (`digest`) and `gen_random_uuid()`.
- `citext` — Case-insensitive email storage in `public.profiles.email`.

## Implemented Tables (13)
1. `public.profiles`
2. `public.devices`
3. `public.device_internal_credentials` (server-only secret isolation)
4. `public.device_pairing_sessions`
5. `public.charging_configurations`
6. `public.automation_rules`
7. `public.charging_schedules`
8. `public.device_telemetry`
9. `public.device_commands`
10. `public.charging_sessions`
11. `public.notifications`
12. `public.device_events`
13. `public.security_audit_logs`

For column-by-column definitions, constraints, indexes, and RLS policies, see [TABLE_REFERENCE.md](./TABLE_REFERENCE.md).
