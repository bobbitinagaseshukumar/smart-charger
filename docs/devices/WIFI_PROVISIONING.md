# WI-FI PROVISIONING — SMART SWITCH

## 1. Provisioning Flow
1. Mobile establishes an authenticated BLE connection (`ble_verified` state).
2. User selects a Wi-Fi network (where supported) or manually enters SSID + password (manual SSID entry is always available across Android and iOS restrictions).
3. Mobile transmits credentials solely over the BLE `WIFI_CONFIG_TRANSFER` characteristic (`wifiProvisioningService.ts`) and immediately clears the password variable from transient UI memory (`clearPasswordMemory()`).
4. Hardware attempts router association and reports non-secret connection status (`connected`, `invalid_credentials`, `network_timeout`, `failed`) via BLE notify and backend `POST /api/pairing/sessions/:sessionId/wifi-status`.

## 2. Security Rules
- Wi-Fi passwords are **never** logged in mobile, web, or backend logs (`pino` redaction + zero-log policy).
- Wi-Fi passwords are **never** persisted in Supabase PostgreSQL.
- Timeout and invalid-password responses return actionable retry guidance without clearing device identity.
