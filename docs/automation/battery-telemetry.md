# BATTERY TELEMETRY & PLATFORM LIMITATIONS — SMART SWITCH

## 1. Telemetry Source Separation
- **Phone Battery Telemetry (`phone_os_android`, `phone_os_ios`, `phone_shortcut_ios`):** Reported by the paired smartphone OS. Drives `AUTO_SOC` threshold decisions.
- **Controller Electrical Telemetry (`hardware_sensor`):** USB voltage, current, controller temperature, relay state, fault status. Never used to guess smartphone battery percentage.

## 2. Telemetry Freshness States
- `FRESH`: Valid integer `0..100`, monotonic timestamp within `15 minutes` of current time.
- `STALE`: Older than `15 minutes`; threshold evaluator refuses to authorize new charging (`OFF`).
- `UNAVAILABLE`: Missing/null reading; **never** interpreted as `0%`.
- `INVALID`: Out of `0..100` range, invalid date, or >5 min ahead of clock.
- `OUT_OF_ORDER`: Older than `lastAcceptedReportedAt`; ignored so stale packets never overwrite newer state.

## 3. Android & iOS Background Limitations
- **Android:** Requires a Foreground Service (`connectedDevice`) while `AUTO_SOC` is armed; OEM battery killers can still pause background work if the user restricts the service.
- **iOS:** Prohibits continuous third-party background battery polling. Relies on BLE background wake when in range or iOS Shortcuts `AppIntents` triggers. Whenever fresh phone telemetry is unavailable, scheduled, duration, and manual modes remain independently usable.
