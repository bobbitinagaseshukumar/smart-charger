# VERSIONED GATT SERVICE SPECIFICATION (`v1`) — SMART SWITCH

> **Namespace:** Custom vendor 128-bit UUIDs `7b4c00xx-8f2a-4c11-9d10-5a2e3f010000` (never reuses Bluetooth SIG reserved UUIDs).

## Primary Service
- **UUID:** `7b4c0001-8f2a-4c11-9d10-5a2e3f010000`
- **Protocol Version:** `1`
- **Default MTU Payload Limit:** `185` bytes per chunk frame (`247`-byte ATT MTU requested on connect).

## Characteristics Table

| Role | UUID | Properties | Max Frame | Auth Required | Payload Format |
| --- | --- | --- | --- | --- | --- |
| `DEVICE_INFO` | `7b4c0010-...` | Read | 185 B | Public | JSON `BleDeviceInfoPayload` |
| `DEVICE_IDENTITY` | `7b4c0011-...` | Read | 64 B | Public | UTF-8 `sw_<id>` |
| `AUTH_CHALLENGE` | `7b4c0012-...` | Read, Notify | 185 B | Public | JSON nonce challenge |
| `AUTH_RESPONSE` | `7b4c0013-...` | Write | 185 B | Challenge | Signed challenge HMAC |
| `WIFI_PROVISIONING` | `7b4c0003-...` | Write, Notify | 185 B | Authenticated | Encrypted SSID + PSK |
| `COMMAND_REQUEST` | `7b4c0014-...` | Write | Chunked | **Yes (HMAC)** | `F|<tag>|<i|t>|<slice>` |
| `COMMAND_RESPONSE` | `7b4c0015-...` | Notify, Indicate | Chunked | **Yes (HMAC)** | `BleProtocolMessage` |
| `DEVICE_STATUS` | `7b4c0016-...` | Read, Notify | Chunked | **Yes (HMAC)** | Relay & active mode |
| `TELEMETRY_NOTIFY` | `7b4c0017-...` | Notify | Chunked | **Yes (HMAC)** | V, A, °C, uptime |
| `AUTOMATION_CONFIG` | `7b4c0018-...` | Write | Chunked | **Yes (HMAC)** | Versioned config sync |
| `CONFIG_ACK` | `7b4c0019-...` | Indicate | Chunked | **Yes (HMAC)** | Applied version ACK |
| `SAFETY_FAULT_STATUS` | `7b4c001a-...` | Read, Indicate | Chunked | **Yes (HMAC)** | Safety lock & fault code |
