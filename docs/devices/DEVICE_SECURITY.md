# DEVICE SECURITY — SMART SWITCH

## Security Controls
1. **Unique Identities:** Each unit has a unique `device_identifier`, `serial_number`, and isolated `device_internal_credentials` row (zero client RLS access).
2. **Cryptographic Authentication:** Hardware telemetry, pairing completion, and ownership transfer require HMAC-SHA256 `device_proof` / `x-device-signature` verification (`timingSafeEqual`).
3. **Ephemeral Pairing Sessions:** Short-lived TTL (`expires_at`), hashed challenge tokens (`pairing_token_hash`), and strict rate limiting (`pairingRateLimiter`).
4. **Credential Rotation:** `POST /api/devices/:deviceId/rotate-credentials` and automatic rotation on ownership transfer/revocation update `device_auth_hash` and `rotated_at`.
5. **No Client Private Keys:** Permanent device secrets are never shipped inside mobile or web codebases.
6. **Auditability:** All claims, denied proofs, ownership transfers, credential rotations, and revocations are recorded in `security_audit_logs` and `device_ownership_history`.
