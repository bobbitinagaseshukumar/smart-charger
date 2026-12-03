# ROW LEVEL SECURITY (RLS) POLICIES — SMART SWITCH

## Security Model
1. **Default Deny:** RLS is enabled on all 13 `public` tables in `017_rls_policies.sql`.
2. **Identity Source:** Every user-facing policy checks `auth.uid()` (derived from Supabase Auth JWT) rather than trusting client-supplied `owner_id` or `user_id` fields.
3. **Cross-Table Ownership Verification:** Configuration, rule, schedule, telemetry, command, session, and device event policies verify `EXISTS (SELECT 1 FROM public.devices d WHERE d.id = device_id AND d.owner_id = auth.uid())`.
4. **Immutable Ownership on Client Updates:** Even if a user owns a device, `enforce_device_owner_immutability()` prevents `authenticated` sessions from altering `devices.owner_id` directly.
5. **Secret & Audit Isolation:**
   - `public.device_internal_credentials` has **zero** client policies (`service_role` only).
   - `public.security_audit_logs` permits `SELECT` for `auth.uid() = user_id` and blocks client `INSERT`/`UPDATE`/`DELETE`.
6. **Storage Isolation:**
   - `avatars` and `support-attachments` enforce `(storage.foldername(name))[1] = auth.uid()::text`.
   - `device-docs` is read-only to authenticated users.
