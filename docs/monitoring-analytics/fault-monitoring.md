# Fault Monitoring & Recovery Tracking

## 1. Supported Hardware & Controller Fault Categories (`public.device_faults`)

Implemented in `apps/backend/src/modules/monitoring/services/fault-monitor.service.ts`:
- `overtemperature`
- `overcurrent`
- `overvoltage`
- `undervoltage`
- `short_circuit`
- `communication_failure`
- `unexpected_output_state`
- `sensor_failure`
- `watchdog_reset`
- `internal_error`

**Important Safety Separation:** Backend fault monitoring logs, correlates, and notifies users of faults; electrical current/voltage/thermal cutoffs are enforced autonomously in physical controller hardware/firmware and never depend on cloud latency or notification settings.

## 2. Fault Lifecycle, Deduplication & Recovery

- **Record (`reportFault`):** Partial unique index `uq_device_faults_active_code (device_id, fault_code) WHERE status = 'ACTIVE'` suppresses repeated rows and alert spam while a fault persists.
- **Notify Once:** Sends one critical notification (`safety_lock_activated` / `overtemperature_warning` / `output_protection_disabled` / `controller_fault`) upon initial fault detection.
- **Recover (`recoverFault`):** Marks `status = 'RECOVERED'` with `recovered_at` and emits one `device_recovery` notification when hardware clears the condition.
