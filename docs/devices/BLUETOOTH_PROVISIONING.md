# BLUETOOTH PROVISIONING & PROPOSED GATT v1 CONTRACT — SMART SWITCH

> **Protocol Note:** The UUIDs below define a **proposed versioned GATT v1 contract** for upcoming SMART SWITCH firmware. They are not claims of pre-existing commercial hardware.

## 1. Proposed GATT Service & Characteristics (`v1`)

| Role | Proposed UUID | Properties | Purpose |
| --- | --- | --- | --- |
| **Primary Service** | `7b4c0001-8f2a-4c11-9d10-5a2e3f010000` | Primary Service | Advertised by SMART SWITCH for filtered BLE discovery |
| **Device Identification** | `7b4c0002-8f2a-4c11-9d10-5a2e3f010000` | Read | Public `device_identifier`, model, hardware revision, firmware version |
| **Pairing Challenge** | `7b4c0003-8f2a-4c11-9d10-5a2e3f010000` | Write | Mobile writes backend-issued challenge nonce (`ble_challenge_token`) |
| **Pairing Response** | `7b4c0004-8f2a-4c11-9d10-5a2e3f010000` | Read, Notify | Hardware returns HMAC `device_proof` proving physical identity |
| **Provisioning Status** | `7b4c0005-8f2a-4c11-9d10-5a2e3f010000` | Read, Notify | Reports `IDLE`, `BLE_VERIFIED`, `WIFI_CONNECTING`, `WIFI_OK`, `WIFI_AUTH_FAIL` |
| **Wi-Fi Config Transfer** | `7b4c0006-8f2a-4c11-9d10-5a2e3f010000` | Write (Encrypted) | Encrypted SSID + PSK transfer after BLE challenge verification |
| **Device Status** | `7b4c0007-8f2a-4c11-9d10-5a2e3f010000` | Read, Notify | Relay state (`ON/OFF/FAULT`), `state_seq`, active mode |
| **Command Communication** | `7b4c0008-8f2a-4c11-9d10-5a2e3f010000` | Write | Signed local BLE commands when offline |

## 2. Mobile BLE Flow (`bluetoothService.ts`)
1. Request OS permissions (`BLUETOOTH_SCAN`, `BLUETOOTH_CONNECT`, or `ACCESS_FINE_LOCATION` on older Android; adapter state check on iOS).
2. Scan filtered by `7b4c0001-...` service UUID; allow user selection and connection.
3. Never simulate a successful BLE connection when the native module or hardware is unavailable.
4. Support clean disconnect, retry, and cleanup when navigating away.
