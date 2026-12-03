# QR PAIRING PROTOCOL — SMART SWITCH

## 1. QR Payload Format
Supported encodings:
- URI: `smartswitch://pair?v=1&pid=sw_<id>&claim=<claim_code>[&ble=<ble_prefix>]`
- JSON: `{"v":1,"pid":"sw_<id>","claim_code":"<claim_code>","ble_name":"..."}`

## 2. Forbidden QR Fields
QR codes **must never** contain:
- `wifi_password` / `psk`
- `private_key` / permanent device signing secrets
- `access_token` / `refresh_token`
- `service_role_key` / cloud credentials

Both `packages/shared-types` (`parsePairingQrPayload`) and `apps/backend` (`validateQrProvisioningPayload`) reject QR payloads containing any forbidden keys.

## 3. Anti-Replay & Anti-Hijack Safeguards
- Pairing sessions carry strict `expires_at` TTL (`60..900` seconds).
- `pairing_token_hash` is stored hashed in `device_pairing_sessions`.
- Pairing endpoints are protected by `pairingRateLimiter` (`15` requests / 15 min) to prevent brute-force claim attempts.
- Devices already claimed (`owner_id IS NOT NULL`) reject new QR claim attempts with `409 ALREADY_REGISTERED`.
