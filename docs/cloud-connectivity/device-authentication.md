# Device Authentication & Security Model

## 1. Per-Device Cryptographic Identity

Every SMART SWITCH unit receives unique manufacturing and internal credentials persisted in `devices` (`device_identifier` matching `^sw_[a-zA-Z0-9_-]{4,64}$`) and `device_internal_credentials` (`device_auth_hash`, `rotated_at`).

- User JWT tokens (Supabase Auth) authenticate **clients** (`/ws/client`, `/api/v1/*`).
- Device HMAC credentials authenticate **hardware controllers** (`/ws/device`, telemetry ingestion, optional MQTTS).

## 2. WebSocket Handshake Verification (`/ws/device`)

Implemented in `deviceAuthService.authenticateHandshake()` (`apps/backend/src/modules/device-cloud/services/device-auth.service.ts`) and invoked by `SmartSwitchWebSocketGateway.handleUpgrade()` (`apps/backend/src/integrations/websocket/websocket.server.ts`):

Required HTTP upgrade headers:
- `x-device-id`: `device_identifier`
- `x-device-timestamp`: Unix epoch milliseconds (`Date.now()`)
- `x-device-signature`: hex HMAC-SHA256 computed with `device_auth_hash` over `"{deviceIdentifier}:{timestampMs}"`

Validation rules:
1. **Freshness Window (`INVALID_TIMESTAMP` -> HTTP 401):** Reject timestamps drifting more than `5 minutes` (`MAX_CLOCK_SKEW_MS = 300_000`) from server UTC time.
2. **Existence Check (`DEVICE_NOT_FOUND` -> HTTP 403):** Reject unknown or soft-deleted (`deleted_at IS NOT NULL`) devices.
3. **Lifecycle & Ownership Enforcement (HTTP 403):**
   - `OWNERSHIP_REVOKED`: Rejected even if HMAC material was previously cached.
   - `DEVICE_SUSPENDED`: Rejected immediately.
   - `UNCLAIMED_DEVICE` (`owner_id === null`): Unpaired hardware cannot establish an active user cloud channel.
4. **Constant-Time Verification (`INVALID_SIGNATURE` -> HTTP 401):** Verified via `timingSafeCompareHex` (`apps/backend/src/utils/commandId.ts`) to eliminate timing side-channels.

## 3. Envelope Signing & Secret Hygiene

- All outbound/inbound control frames follow deterministic canonical HMAC-SHA256 strings (`deviceAuthService.verifyEnvelopeSignature`).
- Secrets (`device_auth_hash`, `deviceSecret`, Wi-Fi PSKs, `DEVICE_COMMAND_HMAC_SECRET`) are **never logged** to Pino logs or exposed in API list endpoints.
- On ownership revocation or transfer, `deviceAuthService.rotateCredential(deviceId)` invalidates prior credentials by issuing a new 32-byte random secret (`crypto.randomBytes(32)`) and hashing it into `device_internal_credentials`.
