# BLE COMMAND LIFECYCLE — SMART SWITCH

## 1. Mandatory Execution Pipeline
1. `USER_REQUEST` — User taps ON, OFF, or Sync Config.
2. `REQUEST_VALIDATION` — Validates parameters & non-older configuration version.
3. `BLE_AUTHENTICATION` — Verifies non-expired `StoredBleSession` (`requireActiveSession`).
4. `COMMAND_TRANSMISSION` — Signs message with HMAC-SHA256 and transmits MTU chunks.
5. `CONTROLLER_ACKNOWLEDGEMENT` — Waits up to `5000ms` for `CHARGING_STATE_RESPONSE` / `AUTOMATION_CONFIG_ACK` matching `cmdId`.
6. `CONTROLLER_EXECUTION` — Hardware enforces safety interlocks before actuating relay.
7. `PHYSICAL_STATE_CONFIRMATION` — Hardware emits confirmed `relayState` (`ON`, `OFF`, `FAULT`).
8. `UI_UPDATE` — Mobile UI reflects confirmed state (or rejection/timeout error).

## 2. Offline Queue Guardrail
- Idempotent configuration syncs may queue while disconnected.
- Stale `CHARGING_ON_REQUEST` commands are **never** queued for delayed execution after reconnection.
