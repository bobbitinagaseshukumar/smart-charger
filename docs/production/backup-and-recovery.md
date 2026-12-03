# SMART SWITCH Backup & Disaster Recovery Runbook

## 1. Honest Backup Status Disclosure
- Application code in this repository does **not** automatically provision scheduled database backups or external cold-storage replicas.
- Production backups rely directly on **Supabase Managed Database Backups** (daily snapshots on Pro plans or Point-in-Time Recovery / PITR when enabled in the Supabase dashboard) and **manual/CI-triggered SQL exports** (`pg_dump` using operator credentials outside Git).
- Do not claim automated PITR or multi-region replication exists unless verified active on the target Supabase billing tier.

## 2. Database Schema & Migration Recovery
1. Provision a target PostgreSQL 15+ / Supabase instance.
2. Set `DATABASE_URL` in your operator environment (`apps/backend/.env` locally or CI secret).
3. Reapply all deterministic schema migrations in sequence (`001` through `040`):
   ```bash
   npm run db:migrate --workspace=apps/backend
   ```
4. Verify tracking in `public._smart_switch_migrations` and check RLS across all `public.*` tables.

## 3. Data & Audit Log Retention Policy
- **Routine Telemetry (`public.device_telemetry`):** Configurable retention window (`TELEMETRY_RETENTION_DAYS`, default `90` days). Pruning must exclude active charging sessions and active fault windows.
- **Security Audit & Fault History (`public.security_audit_logs`, `public.device_faults`):** Retained cleanly for product safety and operational accountability. Account deletion anonymizes/retains required safety logs while removing/unbinding personal profile data and turning off devices (`owner_id = NULL`, `relay_state = 'OFF'`).

## 4. Firmware Package & Signing Key Recovery
- **Firmware Binaries (`firmware-packages` private bucket):** Store canonical signed builds (`.bin` images + manifest SHA-256 checksums + Ed25519 signatures) in your release artifact vault prior to upload so Supabase Storage can be re-populated if needed.
- **Ed25519 Private Signing Key (`FIRMWARE_SIGNING_PRIVATE_KEY_PEM`):** Kept strictly in secret management (Render dashboard / offline HSM backup, **never** in Git). Rotating the key increments `FIRMWARE_SIGNING_KEY_ID`; public verification keys remain non-secret and distributed via `GET /api/firmware/public-key`.

## 5. Critical Secret & Incident Recovery Checklist
1. **Suspected Credential Exposure:** Rotate `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL` password, `DEVICE_COMMAND_HMAC_SECRET`, `BREVO_API_KEY`, `BREVO_WEBHOOK_SECRET`, and `MQTT_PASSWORD` immediately in Render & provider dashboards.
2. **Compromised Device Credential:** Call `POST /api/devices/:deviceId/rotate-credentials` (or admin device revoke/disable) to invalidate `device_auth_hash` immediately.
3. **Compromised Admin or User Account:** Suspend account / revoke role via Super Admin Portal (`/admin/roles` / `/admin/users/:id`) and trigger global session sign-out (`POST /api/me/sessions/revoke-all`).

## 6. Known Data-Loss Risks Without Enabled Managed Backups
- Free-tier Supabase projects without daily scheduled backups or PITR carry risk of data loss between manual `pg_dump` exports. Enable Supabase Daily Backups / PITR before onboarding production customers.
