# Analytics Definitions & Aggregation Logic

## 1. Endpoints & Services (`apps/backend/src/modules/analytics/`)

- `GET /api/analytics/overview` (`analyticsService.getOverview`):
  - Computes `totalChargingSessions`, `activeChargingSessions`, `totalDurationSeconds`, `averageDurationSeconds` (from non-null recorded durations), `mostRecentDevice`, `onlineDevices`, and `offlineDevices`.
- `GET /api/analytics/charging-trends` (`analyticsService.getChargingTrends`):
  - Aggregates real `charging_sessions` into UTC daily (`YYYY-MM-DD`), ISO weekly (`YYYY-Wnn`, via `getIsoWeekBucket`), or monthly (`YYYY-MM`) buckets, plus per-device duration totals (`deviceComparison`).
  - Units and date ranges (`dateRange`, `units`) are returned explicitly alongside every series; zero synthetic/hardcoded chart points are generated when no sessions exist.
- `GET /api/analytics/automation` (`analyticsService.getAutomationAnalytics`):
  - Counts configured automation modes (`AUTO_SOC`, `MANUAL_ON`, `MANUAL_OFF`, `SCHEDULE`, `DURATION`), session trigger breakdowns (`trigger_mode`), active overrides, and synchronized controller configurations.
- `GET /api/analytics/devices` (`analyticsService.getDeviceAnalytics`):
  - Aggregates device connectivity states, fault totals/active counts, recent faults, and hardware telemetry energy estimation where calibrated V/I samples exist.
