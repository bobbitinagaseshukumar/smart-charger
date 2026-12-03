# Cloud Communication Protocol Specification (v1)

## 1. Channels & Topic Naming (`CLOUD_TOPICS_V1`)

Defined in `apps/backend/src/modules/device-cloud/domain/device-message.types.ts`:

| Channel Constant | Topic / Logical Route | Direction | Purpose |
|---|---|---|---|
| `DEVICE_STATUS` | `smart-switch/v1/devices/{id}/status` | Bidirectional | Online/offline/health state sync |
| `DEVICE_HEARTBEAT` | `smart-switch/v1/devices/{id}/heartbeat` | Device -> Cloud | Periodic liveness + firmware + applied version |
| `DEVICE_TELEMETRY` | `smart-switch/v1/devices/{id}/telemetry` | Device -> Cloud | Hardware V/A/°C, relay state, RSSI |
| `DEVICE_COMMANDS` | `smart-switch/v1/devices/{id}/commands` | Cloud -> Device | Signed power & mode commands |
| `DEVICE_COMMAND_ACKNOWLEDGEMENTS` | `smart-switch/v1/devices/{id}/command-ack` | Device -> Cloud | `ACKNOWLEDGED` / `EXECUTED` / `FAILED` |
| `AUTOMATION_CONFIGURATION` | `smart-switch/v1/devices/{id}/automation` | Cloud -> Device | Versioned thresholds, schedules, timers |
| `AUTOMATION_ACKNOWLEDGEMENTS` | `smart-switch/v1/devices/{id}/automation-ack` | Device -> Cloud | Controller `applied_configuration_version` ACK |
| `DEVICE_EVENTS` | `smart-switch/v1/devices/{id}/events` | Device -> Cloud | Audit events & transitions |
| `DEVICE_FAULTS` | `smart-switch/v1/devices/{id}/faults` | Device -> Cloud | Immediate safety trips & faults |

## 2. Standard JSON Envelope (`CloudDeviceMessageEnvelope`)

Validated by Zod (`cloudEnvelopeSchema` in `device-message.validator.ts`):

```json
{
  "protocol_version": 1,
  "channel": "DEVICE_HEARTBEAT",
  "message_id": "msg_9a28c1...",
  "device_identifier": "sw_unit_001",
  "timestamp": "2026-12-03T09:00:00Z",
  "configuration_version": 4,
  "payload": {},
  "signature": "<64-char-hex-hmac-sha256>"
}
```

## 3. Idempotency & Monotonic Ordering

- Inbound MQTT messages are deduplicated in a 5-minute sliding window (`validateAndDeduplicateMqttMessage`).
- Telemetry & Realtime UI events carry ISO UTC timestamps + sequence markers (`lastStateSeq`) and are deduplicated by `DashboardContext` (`lastEventWatermarkRef`) so reconnect bursts never replay stale transitions.
- Automation acknowledgements reject stale `applied_configuration_version < activeConfig.applied_version` (`StaleConfigurationError`).
