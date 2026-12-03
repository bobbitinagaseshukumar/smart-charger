# CONTROLLER AUTOMATION CONTRACT (v1) — SMART SWITCH

> **Status:** Versioned interface specification (`CONTROLLER_CONTRACT_VERSION = 1`) for upcoming physical hardware firmware.

## 1. Outbound Payload (`ControllerAutomationConfigPayload`)
- `device_identifier`, `configuration_version`, `mode`, `thresholds`, `schedules`, `duration_deadline_iso`, `manual_override`, `validity_expires_at_iso`.
- `safety_constraints`: `max_continuous_on_sec`, `stale_telemetry_cutoff_sec`, `power_restore_default_state: 'OFF'`, `watchdog_required: true`.
- HMAC-SHA256 `signature` so hardware rejects tampered or unauthorized configurations.

## 2. Inbound Confirmation (`ControllerAutomationAckPayload`)
- `applied_configuration_version`, `actual_relay_state` (`ON|OFF|FAULT`), `command_id`, `execution_status`, `timestamp_iso`, optional `electrical_telemetry`, and `safety_lock` status.
- Backend updates `applied_version` and `sync_status = 'SYNCHRONIZED'` **only** upon receiving this confirmation.
- On reconnect, stale controller ACKs with older `applied_configuration_version` are flagged for reconciliation.
