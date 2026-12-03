# MIGRATIONS GUIDE — SMART SWITCH

## Ordered Migration Sequence
| Order | File | Purpose |
| --- | --- | --- |
| 001 | `001_initial_extensions.sql` | Enable `pgcrypto` and `citext` extensions |
| 002 | `002_user_profiles.sql` | `profiles` table linked to `auth.users` |
| 003 | `003_devices.sql` | `devices` and isolated `device_internal_credentials` |
| 004 | `004_device_pairing.sql` | `device_pairing_sessions` with expiry & hashed tokens |
| 005 | `005_charging_configurations.sql` | `charging_configurations` with threshold & version checks |
| 006 | `006_automation_rules.sql` | `automation_rules` structured JSONB definitions |
| 007 | `007_charging_schedules.sql` | `charging_schedules` timezone & overnight windows |
| 008 | `008_device_telemetry.sql` | `device_telemetry` phone vs hardware source separation |
| 009 | `009_device_commands.sql` | `device_commands` idempotent command ledger |
| 010 | `010_charging_sessions.sql` | `charging_sessions` historical charge episodes |
| 011 | `011_notifications.sql` | `notifications` user inbox |
| 012 | `012_device_events.sql` | `device_events` operational/diagnostic log |
| 013 | `013_security_audit_logs.sql` | `security_audit_logs` security audit ledger |
| 014 | `014_indexes.sql` | Composite & partial performance/uniqueness indexes |
| 015 | `015_functions.sql` | Profile signup, validation, audit, & telemetry retention functions |
| 016 | `016_triggers.sql` | Trigger bindings across auth and public tables |
| 017 | `017_rls_policies.sql` | Mandatory RLS policies and private Storage buckets |
| 018 | `018_seed_data.sql` | Production-safe dev seed marker (dev seeds live in `supabase/seed.sql`) |

## Operational Rules
- Never modify an already-deployed migration in production; always create a new numbered migration (`019_...sql`).
- In local environments with Supabase CLI + Docker running:
  - `supabase db reset` applies migrations `001..018` followed by `supabase/seed.sql`.
  - `supabase db push` applies migrations `001..018` to a linked remote Supabase project **without** running `supabase/seed.sql`.
- **Rollback Strategy:** Before running new schema changes on production, capture a logical snapshot (`pg_dump` or Supabase automated daily/PITR backup) and author additive forward-fix migrations.
