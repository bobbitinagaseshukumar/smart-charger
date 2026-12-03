# Firmware-to-Cloud Hardware Contract (v1)

This contract defines the exact runtime interface expected from compatible ESP32 / Wi-Fi microcontroller firmware connecting to the SMART SWITCH cloud backend.

## 1. Provisioning Interface (over BLE GATT)

- **Characteristic UUID:** `7b4c0003-8f3d-4a91-9e12-1b6a9d22c001` (`SMART_SWITCH_WIFI_CHAR_UUID`)
- **Write Payload (UTF-8 Base64 JSON):**
  - Configure Wi-Fi: `{"type":"WIFI_PROVISION","ssid":"<ssid>","psk":"<psk>","security":"WPA2_PSK"}`
  - Clear Credentials: `{"type":"WIFI_RESET"}`
- **Firmware Requirements:** Never echo `psk` in telemetry, BLE notifications, or serial UART logs; persist Wi-Fi credentials in encrypted NVS flash partition; preserve local BLE advertising and automation execution if Wi-Fi fails.

## 2. Cloud TLS Transport (`WSS /ws/device`)

- **Endpoint:** `wss://<render-backend-host>/ws/device`
- **Upgrade Headers:**
  - `x-device-id`: `<device_identifier>`
  - `x-device-timestamp`: `<unix_epoch_ms>`
  - `x-device-signature`: `HMAC-SHA256(device_auth_hash, "{device_identifier}:{timestamp}")`

## 3. Required Inbound & Outbound Frames

- **Device -> Cloud every 30s (`HEARTBEAT`):**
  Matches `deviceHeartbeatPayloadSchema` (`firmware_version`, `protocol_version: 1`, `uptime_seconds`, `wifi_connected`, `cloud_connected`, `wifi_rssi_dbm`, `controller_health`, `last_applied_automation_version`, `actual_output_state`, `timestamp`).
- **Device -> Cloud (`TELEMETRY`):**
  Matches `controllerTelemetryPayloadSchema` (`output_voltage_v`, `output_current_a`, `temperature_c`, `actual_switch_state`, `fault_state`, `safety_locked`, `reported_at`).
- **Device -> Cloud (`COMMAND_ACK` / `AUTOMATION_ACK`):**
  Confirm every remote power command (`ACKNOWLEDGED` -> `EXECUTED` | `FAILED`) and automation bundle (`applied_configuration_version`, `execution_status`, `actual_relay_state`, `safety_lock`).
- **Power-Restore Default:** Boot relay in `OFF` unless explicit validated rule immediately commands `ON` with safe telemetry.
