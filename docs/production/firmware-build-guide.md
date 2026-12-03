# Firmware Build & Protocol Alignment Guide

## 1. Current Repository Status

- **Software Repository Status:** `NOT_IMPLEMENTED` — No embedded C/C++ firmware project (`firmware/`) is present in this software repository; SMART SWITCH maintains hardware independence across an explicit protocol contract.
- **Software Protocol Contracts Defined & Tested:**
  - **BLE GATT Contract:** `docs/ble/` and `apps/mobile/src/modules/ble/` (`SMART_SWITCH_SERVICE_UUID`, `WIFI_CHAR_UUID`, binary/JSON framing, challenge-response auth).
  - **Cloud WebSocket Contract:** `docs/cloud-connectivity/firmware-cloud-contract.md` (`/ws/device` HMAC-SHA256 handshake, 30s heartbeats, `COMMAND_ACK`, `AUTOMATION_ACK`, `TELEMETRY`, `DEVICE_FAULTS`).

## 2. Requirements for Target MCU Firmware

When developing the embedded controller firmware (e.g., ESP-IDF / Zephyr / Arduino-ESP32):
1. Implement boot-to-safe-`OFF` relay initialization and independent hardware/timer watchdog.
2. Implement autonomous electrical protection (overcurrent, overvoltage, short-circuit, overtemperature) independent of Wi-Fi, cloud, or phone BLE connectivity.
3. Implement USB-C PD negotiation pass-through or dedicated VBUS load switching compliant with USB-PD specifications rather than hot-switching high-current CC lines with an unrated mechanical relay.
4. Persist active `configuration_version` automation schedules/thresholds in encrypted NVS flash and return `applied_configuration_version` inside `AUTOMATION_ACK` and `HEARTBEAT`.
