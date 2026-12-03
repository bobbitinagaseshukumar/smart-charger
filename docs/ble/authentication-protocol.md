# BLE AUTHENTICATION & SESSION SECURITY — SMART SWITCH

## 1. Challenge-Response Flow
1. Mobile reads fresh `challengeNonce` from `AUTH_CHALLENGE`.
2. Mobile computes `HMAC-SHA256(pairingSessionSecretHex, deviceId + ":" + challengeNonce + ":" + clientNonce)` via `@noble/hashes` (`bleAuthenticationService.buildChallengeResponse`).
3. Hardware validates HMAC and replies with authenticated confirmation; mobile derives a 30-minute session key (`session:<deviceId>:<challengeNonce>`) and persists it in OS Keychain/Keystore via `expo-secure-store` (`sessionKeyService`).
4. Every subsequent charging or configuration command includes a fresh 12-byte random `nonce` and `HMAC-SHA256` tag over `v:type:cmdId:deviceId:ts:nonce:crc32`.

## 2. Session Expiry & Security Rules
- Sessions expire deterministically after `30 minutes` (`SESSION_TTL_MS`); expired sessions trigger `AUTHENTICATION_FAILED` and require explicit reauthentication.
- Unauthenticated charging commands are rejected locally before BLE write and on firmware.
- Permanent keys, Wi-Fi passwords, and session keys are never placed in QR codes or logged.
