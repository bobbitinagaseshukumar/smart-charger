# RULE PRIORITY & CONFLICT RESOLUTION POLICY (v1) — SMART SWITCH

## 1. Deterministic 7-Level Priority Order
Evaluated centrally in `priority.resolver.ts`:
1. **Hardware Safety Protection & Controller Fault Lock** (`HARDWARE_SAFETY_LOCK`) — Always forces `OFF`.
2. **Explicit Safety Shutdown** (`EXPLICIT_SAFETY_SHUTDOWN`) — Always forces `OFF`.
3. **Active User `MANUAL_OFF` Override** (`MANUAL_OFF_OVERRIDE`) — Blocks schedules and automatic rules until cancelled or expired.
4. **Active User `MANUAL_ON` Override** (`MANUAL_ON_OVERRIDE`) — Permits charging unless blocked by Priorities 1–2.
5. **Active Schedule Window / Active Duration Session** (`ACTIVE_SCHEDULE` / `ACTIVE_DURATION`).
6. **Automatic Battery Threshold Decision** (`AUTO_THRESHOLD` with hysteresis).
7. **Default Safe State** (`SAFE_DEFAULT_OFF`) — Forces `OFF` whenever no valid rule can authorize charging.

## 2. Conflict Guarantees
- No software command or manual ON override can bypass hardware safety locks.
- A recurring schedule never silently cancels an active `MANUAL_OFF` override.
- Expired overrides (`DURATION` or `NEXT_SCHEDULE_TRANSITION`) are removed deterministically.
- Every evaluation returns `winningRule` and `reason` for UI explainability and auditability.
