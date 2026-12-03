# FAILURE & SAFE RECOVERY MATRIX — SMART SWITCH

| Failure | Detection | Safe Response | Local Automation | Charging Disabled? | Recovery Condition |
| --- | --- | --- | --- | --- | --- |
| **Missing / Stale Phone Telemetry** | `FRESH` window (`15m`) exceeded | Transition to `WAITING_FOR_BATTERY_DATA`; hardware stale watchdog trips `OFF` | Schedules & manual timers continue | Yes (for `AUTO_SOC`) | Fresh valid OS SoC reading received |
| **Controller Offline** | Missed heartbeat / WS close | State -> `DEVICE_OFFLINE`; mark sync `PENDING_SYNC` | Hardware executes saved rules locally | Depends on local hardware rule | Controller reconnects & reconciles `applied_version` |
| **Backend Restart** | Process boot | Re-read persisted overrides, schedules (`windowKey`), and `duration_expires_at` | Hardware unaffected | No | Background processors resume seamlessly |
| **Hardware Fault / Overcurrent / Overtemp** | `safety_lock.locked` or `relay_state = FAULT` | Force `SAFETY_LOCKED` / `FAULT`; block `MANUAL_ON` | Disabled until fault cleared | **Yes (Mandatory)** | Hardware self-check passes & lock cleared |
| **Config Version Conflict** | `expected_version !== current_version` | Reject with `409 CONFIGURATION_VERSION_CONFLICT` | Unchanged | No | Client fetches latest version and retries |
| **Command Timeout / Unacked** | `expires_at` elapsed without `EXECUTED` | Mark command `EXPIRED`; never show physical success | Unchanged | No | User/engine re-evaluates and issues fresh command |
