# AUTOMATION TESTING GUIDE — SMART SWITCH

## 1. Running Automated Tests
From the repository root (`d:\kumar projects\smart charger`):
- Run all workspace typechecks: `npm run typecheck`
- Run all unit & integration tests: `npm run test`
- Run automation module tests specifically: `npx --workspace=apps/backend vitest run src/modules/automation/tests`

## 2. Deterministic Testing & Simulation Boundary
- Time-dependent schedule, DST, override expiry, and duration deadline tests use deterministic fake clocks (`vi.useFakeTimers()`).
- Controller synchronization and ACK tests use clearly labelled **simulated controller payloads** (`ControllerAutomationAckPayload` fixtures). They validate the software protocol contract and do **not** represent tests against physical MCU hardware.
