# Cloud Telemetry Pipeline & Data Integrity

## 1. Strict Separation of Hardware Sensors vs Phone Battery

SMART SWITCH enforces strict provenance separation across database and real-time payloads:
- **Physical Controller Telemetry (`deviceTelemetryService.ingestControllerTelemetry`):**
  - Stored with `source: 'hardware_sensor'`, `battery_percentage: null`, `voltage`, `current`, `temperature`, `power_state` (`ON | OFF | FAULT`), `charging_state`, and `connection_type: 'wifi'`.
- **Phone Battery State (`telemetry.service.ts` / BLE / OS reporter):**
  - Stored separately via phone-originated `source` values (`phone_os_android`, `phone_os_ios`, `phone_shortcut_ios`) so electrical output sensors and smartphone battery % are never conflated.

## 2. Output Power Computation (`computeControllerPowerWatts`)

- Wattage (`powerW`) is computed **strictly** as `Number((voltageV * currentA).toFixed(2))` only when both `output_voltage_v` and `output_current_a` are valid non-null finite numbers.
- If either sensor is `null` or uncalibrated, `powerW` returns `null` rather than inventing simulated/default wattage.

## 3. Persistence Throttling & Immediate Fault Recording

To protect Supabase PostgreSQL write budgets while keeping dashboards responsive:
1. Routine `DEVICE_TELEMETRY` frames update `devices.last_seen_at` and broadcast immediately over `/ws/client` (`telemetry.received`).
2. `device_telemetry` historical rows are persisted at most once every `15 seconds` (`ROUTINE_PERSIST_MIN_INTERVAL_MS = 15_000`) **unless** either:
   - `actual_switch_state` changed (`ON` <-> `OFF` <-> `FAULT`), OR
   - `fault_state` is present / `actual_switch_state === 'FAULT'`, in which case both `device_telemetry` and `device_events` (`hardware_fault`) are persisted immediately without waiting for the throttle window.
