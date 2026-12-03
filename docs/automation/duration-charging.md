# DURATION-BASED CHARGING — SMART SWITCH

## 1. Behaviour
- Users select a duration from `1` to `720` minutes (`12 hours`).
- Backend persists `duration_started_at`, absolute `duration_expires_at`, and `duration_status = 'ACTIVE'` in PostgreSQL (`charging_configurations`) rather than relying solely on volatile in-memory `setTimeout` timers.

## 2. Restart Recovery & Duplicate Prevention
- `duration.processor.ts` queries persisted `ACTIVE` sessions on startup and periodic ticks.
- When `now >= duration_expires_at`, an atomic conditional update (`WHERE duration_off_dispatched_at IS NULL`) claims expiry and issues one idempotent `POWER_OFF` command (`dur_exp_<cfg>_<epoch>`).
- Cancelling early (`DELETE /api/devices/:deviceId/charging/duration`) sets `duration_status = 'CANCELLED'` and dispatches `POWER_OFF`.
- Physical controllers also receive `duration_deadline_iso` in `ControllerAutomationConfigPayload` to enforce the cutoff offline.
