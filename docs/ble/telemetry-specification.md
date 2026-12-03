# BLE TELEMETRY SPECIFICATION — SMART SWITCH

## 1. Electrical vs. Battery Separation
- Hardware BLE telemetry (`TELEMETRY_NOTIFY`) reports `relayState`, `activeMode`, `appliedConfigVersion`, `uptimeSeconds`, `outputVoltageV`, `outputCurrentA`, `temperatureC`, `safetyLocked`, `faultCode`, and `faultReason`.
- `parseAndValidateBleTelemetry` always sets `batteryPercentage: null` and `batterySource: 'UNAVAILABLE'` for hardware packets—never deriving smartphone SoC% from USB voltage or current.

## 2. Validation Rules
- Rejects telemetry with timestamps more than 5 minutes ahead of local clock.
- Rejects negative voltage/current/uptime or temperatures outside `-40..150 °C`.
- Automatically transitions `bleStore.lifecycleState` to `HARDWARE_FAULT` if `safetyLocked === true` or `relayState === 'FAULT'`.
