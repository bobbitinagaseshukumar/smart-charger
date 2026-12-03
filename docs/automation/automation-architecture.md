# AUTOMATION ENGINE ARCHITECTURE — SMART SWITCH

## 1. Overview
The Smart Charging Automation Engine (`apps/backend/src/modules/automation/`) separates deterministic rule evaluation from database persistence, background deadline processors, and hardware communication contracts.

## 2. Layered Module Structure
- **Domain (`domain/`):** Mode enums, machine states, telemetry freshness states, conflict-resolution categories, validation helpers, and version conflict errors.
- **Engine (`engine/`):** Pure, deterministic evaluators (`threshold.evaluator.ts`, `schedule.evaluator.ts`, `duration.evaluator.ts`, `manual-override.manager.ts`, `safety.guard.ts`, `priority.resolver.ts`, `charging.state-machine.ts`, `automation.engine.ts`) runnable with zero database dependencies.
- **Services (`services/`):** Versioned config persistence (`configuration-version.service.ts`), controller sync & ACK reconciliation (`automation-sync.service.ts`), telemetry classification (`battery-telemetry.service.ts`), deduplicated session lifecycle (`charging-session.service.ts`), and orchestration (`automation.service.ts`).
- **Restart-Safe Jobs (`jobs/`):** Idempotent schedule window detection, persisted duration expiry (`duration_off_dispatched_at` guard), and stale-telemetry cutoff evaluation.
- **Interfaces (`interfaces/`):** Versioned `ControllerAutomationConfigPayload` / `ControllerAutomationAckPayload` and `BatteryTelemetryProvider`.
