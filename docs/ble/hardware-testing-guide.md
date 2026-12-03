# HARDWARE BLE TESTING GUIDE — SMART SWITCH

## 1. Automated Mocked Verification
Run from repository root:
- `npm run test --workspace=apps/mobile`

## 2. Physical Hardware Bring-Up Checklist (When Hardware Is Available)
1. Build Expo Development Build (`npx expo run:android` / `npx expo run:ios`).
2. Verify Bluetooth permissions prompt and adapter OFF handling.
3. Scan and confirm unrelated nearby BLE devices are filtered out.
4. Connect, verify `DEVICE_INFO`, complete HMAC challenge-response (`AUTH_CHALLENGE` / `AUTH_RESPONSE`).
5. Read `DEVICE_STATUS` and subscribe to `TELEMETRY_NOTIFY`.
6. Send authorized `CHARGING_ON_REQUEST` and `CHARGING_OFF_REQUEST`, confirming physical relay click/LED and `CHARGING_STATE_RESPONSE`.
7. Disconnect, walk out of range, reconnect, and verify local automation persists offline.

*Note: Physical controller tests have not yet been executed because physical SMART SWITCH hardware is not attached to this workstation.*
