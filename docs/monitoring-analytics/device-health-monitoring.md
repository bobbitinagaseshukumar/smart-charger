# Device Health Monitoring

## 1. Supported Measurements (`deviceHealthService`)

Exposed via `GET /api/devices/:deviceId/health` (`apps/backend/src/modules/monitoring/services/device-health.service.ts`):
- **Output Voltage (`V`):** Validated `[0, 100]`, unit `'V'`.
- **Output Current (`A`):** Validated `[0, 50]`, unit `'A'`.
- **Computed Output Power (`W`):** Computed as `V * I` only when both voltage and current exist (`computed_from_hardware_v_i`).
- **Controller Temperature (`°C`):** Validated `[-40, 150]`, unit `'°C'`.
- **Connectivity & Sync:** `connectionStatus` (`online` | `offline` | `reconnecting`), `wifiConnected`, `cloudConnected`, `lastHeartbeatAt`, `lastSynchronizedAt`, `firmwareVersion`, `relayState`, `safetyLocked`, `activeFaultCount`.

## 2. Validation, Freshness & Missing vs Zero Semantics

Implemented in `validateTelemetrySample()` (`apps/backend/src/modules/monitoring/services/telemetry-monitor.service.ts`):
- Rejects future-skewed timestamps (>5 min), out-of-order chronological samples (`reportedAt < prevReportedAt`), and out-of-range sensor values.
- Tracks per-metric freshness (`isStale = ageMs > 90_000`).
- Preserves `value: null, available: false` when a sensor reading was not reported—distinct from `value: 0, available: true`.
