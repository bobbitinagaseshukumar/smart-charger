# Charging History & Session Lifecycle

## 1. Confirmed State Transitions Only (`chargingSessionService`)

Implemented in `apps/backend/src/modules/charging-history/services/charging-session.service.ts`:
- A row in `public.charging_sessions` starts **only** when the physical controller confirms relay transition to `ON` (`handleHardwareCommandAck` -> `EXECUTED`).
- Sessions deduplicate on `(device_id, source_start_event_id)` (`uq_charging_sessions_start_event`).
- Session completion (`completed`) or interruption (`interrupted`) triggers on confirmed `OFF` / `FAULT` transitions, computing `duration_seconds = stopped_at - started_at`.
- Missing battery percentages remain `NULL` (`starting_battery_percentage`, `ending_battery_percentage`); missing telemetry is never filled with guesses.

## 2. Reconnect Session Reconciliation (`sessionReconciliationService`)

If a device loses Wi-Fi mid-session and reconnects confirming relay state `OFF` or `FAULT`, `reconcileOpenSessions()` closes orphaned `'active'` sessions as `'interrupted'` (`stop_reason = 'device_offline' | 'safety_cutoff'`) using `last_seen_at` and leaves `ending_battery_percentage = null`.

## 3. Filtering, Pagination & Session Correlation

Available at `GET /api/history`, `GET /api/devices/:deviceId/charging-history`, and `GET /api/devices/:deviceId/charging-sessions/:sessionId`:
- Filter by `deviceId`, `from`, `to`, `mode`, `status` (`active`, `completed`, `interrupted`, `aborted`), `stopReason`, and `sort` (`asc` | `desc`).
- Session detail automatically correlates matching `device_faults` detected during `[started_at, stopped_at]`.
