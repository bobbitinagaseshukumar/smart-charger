# Monitoring, Notifications & Analytics Testing Guide

## 1. Automated Test Coverage (`vitest run`)

Backend suites (`apps/backend/src/modules/`):
- **Notifications (`notifications/tests/notifications.test.ts`):**
  - Event notification creation & template rendering.
  - Idempotency duplicate prevention (`sourceEventId` reuse).
  - Preference category & channel routing (`resolveEnabledChannelsForEvent`).
  - Unconfigured / failing push delivery fallback + `retryFailedDeliveries()` retry/exhaustion behavior.
- **Charging History (`charging-history/tests/charging-history.test.ts`):**
  - Confirmed ON session creation & OFF completion without inventing missing SoC %.
  - Duplicate start event deduplication.
  - Interrupted fault session & reconnect `sessionReconciliationService` recovery.
  - Multi-filter device/date/mode/status queries.
- **Monitoring & Faults (`monitoring/tests/monitoring.test.ts`):**
  - Valid vs invalid/out-of-order telemetry validation, zero vs `null` handling, stale detection.
  - Fault creation, duplicate active fault suppression, severity retention, and recovery notifications.
- **Analytics, Energy & Authorization (`analytics/tests/analytics.test.ts`):**
  - Daily/weekly/monthly aggregation and overview metrics with missing durations.
  - Trapezoidal $P = V \times I$ energy estimation (`MAX_SAMPLE_GAP_SECONDS = 300` skipping gaps & insufficient-sample fallback).
  - CSV report escaping and owner-scoped isolation checks rejecting unauthorized user access / exports.

## 2. Simulated Fixtures vs Real Device Verification

All automated suites run deterministically using mocked Supabase clients and synthetic controller telemetry fixtures (`Simulated` / `Fixture Tests`). End-to-end physical hardware tests require attaching an authenticated SMART SWITCH controller reporting live sensor readings and Expo Push credentials on a physical phone.

## 3. Verification Commands

```bash
npm run typecheck
npm run test
npm run build --workspace=apps/backend
npm run build:web
```
