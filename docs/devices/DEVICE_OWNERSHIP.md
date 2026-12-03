# DEVICE OWNERSHIP — SMART SWITCH

## 1. Single-Owner Model
- Active devices (`device_status = 'active'`, `provisioning_status = 'REGISTERED'`) have exactly one `owner_id` referencing `public.profiles(id)`.
- RLS policies + backend `requireDeviceOwnership` middleware enforce tenant isolation across every device, configuration, schedule, command, telemetry, and history endpoint.

## 2. Ownership Operations
- **Register:** Via verified pairing flow (`POST /api/pairing/sessions` -> `complete`) or direct verified claim (`POST /api/devices`).
- **Rename / Update:** `PATCH /api/devices/:deviceId` (owner only; `enforce_device_owner_immutability` trigger blocks direct client `owner_id` tampering).
- **Transfer Ownership:** `POST /api/devices/:deviceId/transfer-ownership` requires current owner JWT, active target recipient account, and cryptographic hardware `device_proof`; disables prior owner's rules/schedules and rotates `device_auth_hash`.
- **Revoke Access / Remove:** `POST /api/devices/:deviceId/revoke` or `DELETE /api/devices/:deviceId` unbinds `owner_id`, transitions `provisioning_status = 'OWNERSHIP_REVOKED'`, disables automation, revokes credentials, and logs to `device_ownership_history` + `security_audit_logs`.
