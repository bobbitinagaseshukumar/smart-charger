# CHARGING STATE MACHINE — SMART SWITCH

## 1. Machine States & Separation of Truth
The engine explicitly separates:
1. **Desired Charging State:** `ON` or `OFF` computed by the Priority Resolver.
2. **Controller-Reported Actual State:** `ON`, `OFF`, `FAULT`, or `UNKNOWN` updated **only** upon controller confirmation.
3. **Last Confirmed Command:** Tracked separately in `device_commands` (`PENDING` -> `SENT` -> `ACKNOWLEDGED` -> `EXECUTED`).
4. **Device Connectivity:** `ONLINE` vs `OFFLINE`.
5. **Safety Lock / Fault State:** `SAFETY_LOCKED` / `FAULT`.

## 2. State Machine Diagram

```mermaid
stateDiagram-v2
    [*] --> OFF
    OFF --> ON : "Rule authorizes ON & confirmed"
    OFF --> WAITING_FOR_BATTERY_DATA : "AUTO_SOC & telemetry STALE/UNAVAILABLE"
    OFF --> WAITING_FOR_SCHEDULE : "SCHEDULE & outside window"
    OFF --> DURATION_ACTIVE : "Duration timer started"
    OFF --> MANUAL_OVERRIDE : "User override ON/OFF"
    ON --> OFF : "Stop threshold / schedule end / duration expired"
    DURATION_ACTIVE --> OFF : "duration_expires_at reached or cancelled"
    MANUAL_OVERRIDE --> OFF : "Override cancelled or expired"
    WAITING_FOR_BATTERY_DATA --> ON : "Fresh SoC <= start_percentage"
    WAITING_FOR_SCHEDULE --> ON : "Entered active schedule window"
    ON --> SAFETY_LOCKED : "Hardware safety lock / thermal / overcurrent"
    ON --> DEVICE_OFFLINE : "Controller heartbeat lost"
    ON --> FAULT : "Hardware relay fault"
    SAFETY_LOCKED --> OFF : "Safety cleared & validated"
```
