# SCHEDULE PROCESSING — SMART SWITCH

## 1. Supported Schedule Features
- One-time schedules (`is_one_time = true`, `scheduled_date = YYYY-MM-DD`).
- Recurring daily and selected-weekday schedules (`repeat_days` subset of `0..6`).
- Multiple schedules per device.
- Overnight schedules (`start_time > end_time`, e.g., `22:00` -> `06:00`) evaluated seamlessly without splitting into two records.
- IANA timezone identifiers (e.g., `Asia/Kolkata`, `America/New_York`) evaluated via `Intl.DateTimeFormat`, handling Daylight Saving Time (DST) transitions accurately.

## 2. Restart Safety & Local Offline Continuity
- Each active window computes a deterministic `windowKey` (`YYYY-MM-DD#<scheduleId>`). Overnight schedules continuing past midnight anchor to the start calendar date (`yesterdayIso#<scheduleId>`).
- `last_triggered_window_key` prevents duplicate `POWER_ON` commands if the backend restarts mid-window.
- Full schedule definitions are included in `ControllerAutomationConfigPayload` so hardware continues executing schedules locally when offline.
