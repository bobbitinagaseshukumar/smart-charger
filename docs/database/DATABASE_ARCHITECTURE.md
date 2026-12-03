# DATABASE ARCHITECTURE — SMART SWITCH

## 1. Overview
SMART SWITCH uses **Supabase PostgreSQL (PostgreSQL 15)** integrated with **Supabase Auth** and **Row Level Security (RLS)** as the single centralized relational data store for web, mobile, and backend cloud services.

## 2. Core Architectural Principles
1. **Identity Delegation:** Authentication credentials (password hashes, MFA, refresh tokens) reside exclusively in `auth.users` managed by Supabase Auth. `public.profiles` stores application profile attributes via a `1:1` foreign key.
2. **Secret Isolation:** Permanent hardware credentials (`claim_code_hash`, `device_auth_hash`, `ble_session_secret_encrypted`) are isolated in `public.device_internal_credentials`, which has RLS enabled and **zero** client policies (`service_role` backend only).
3. **Database-Enforced Validation:** Percentages (`0..100`), threshold order (`start_percentage < stop_percentage`), pairing expiration (`expires_at > created_at`), command expiration, unique command identifiers, and non-zero schedule windows are enforced by PostgreSQL `CHECK`, `UNIQUE`, `FK`, and trigger constraints.
4. **Hardware-Local Execution Boundary:** PostgreSQL persists rules, schedules, telemetry, and command state—it does **not** run the real-time charging control loop. Physical controllers execute local rules and safety cutoffs autonomously.
5. **Private Storage Only:** `avatars`, `device-docs`, and `support-attachments` are configured as private buckets with user-scoped policies; no device secrets are ever stored in Supabase Storage.
