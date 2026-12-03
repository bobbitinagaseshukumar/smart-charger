# STRUCTURED BLE MESSAGE PROTOCOL (`v1`) — SMART SWITCH

## 1. Serialization Choice
Compact UTF-8 JSON wrapped in an MTU-safe chunk framing prefix (`F|<tag>|<index>|<total>|<utf8_slice>` encoded as Base64 for `react-native-ble-plx` characteristic transfers). This keeps mobile and embedded C/C++ firmware parsing deterministic, human-auditable, and resilient to ATT MTU variance.

## 2. Canonical Envelope
```json
{
  "v": 1,
  "type": "CHARGING_ON_REQUEST",
  "cmdId": "ble_9f12a4c0e112",
  "deviceId": "sw_unit_01",
  "cfgVer": 3,
  "ts": 1733213260000,
  "nonce": "a8b1c2d3e4f5061728394a5b",
  "payload": { "requestedState": "ON" },
  "crc32": "4e19ab02",
  "hmac": "64-hex-sha256-hmac"
}
```

## 3. Supported Message Types
`DEVICE_INFO_REQUEST`, `DEVICE_INFO_RESPONSE`, `AUTH_CHALLENGE`, `AUTH_RESPONSE`, `DEVICE_STATUS_REQUEST`, `DEVICE_STATUS_RESPONSE`, `CHARGING_ON_REQUEST`, `CHARGING_OFF_REQUEST`, `CHARGING_STATE_RESPONSE`, `AUTOMATION_CONFIG_UPDATE`, `AUTOMATION_CONFIG_ACK`, `TELEMETRY_UPDATE`, `SAFETY_STATUS_UPDATE`, `ERROR_RESPONSE`, `HEARTBEAT`.

## 4. Validation Rules
- `v` must equal `1` (`UNSUPPORTED_PROTOCOL` otherwise).
- `crc32` computed over canonical fields must match (`INVALID_PACKET` otherwise).
- `(deviceId, cmdId)` pairs are tracked in a bounded deduplication cache (`COMMAND_REJECTED` on replay).
