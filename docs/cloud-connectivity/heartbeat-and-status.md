# Heartbeat & Live Connectivity Status Monitoring

## 1. Heartbeat Cadence & Payload (`deviceHeartbeatPayloadSchema`)

Controllers transmit a signed `DEVICE_HEARTBEAT` every `30 seconds` (`DEFAULT_HEARTBEAT_INTERVAL_SEC = 30`).

Validated fields:
- `device_identifier` (`sw_*`)
- `firmware_version`
- `protocol_version` (`1`)
- `uptime_seconds` (`integer | null`)
- `wifi_connected` (`boolean`) & `cloud_connected` (`boolean`)
- `wifi_rssi_dbm` (`-120..0 | null`)
- `controller_health` (`'ok' | 'degraded' | 'fault'`)
- `last_applied_automation_version` (`integer >= 0`)
- `actual_output_state` (`'ON' | 'OFF' | 'FAULT'`)
- `timestamp` (ISO 8601 UTC with offset)

## 2. Server-Side Processing (`deviceHeartbeatService`)

- `processHeartbeat()` validates the payload with Zod, updates `devices.last_seen_at`, `connection_status` (`'online'` if `cloud_connected === true`, `'reconnecting'` otherwise), `connection_type`, `relay_state`, and `firmware_version`, and emits `device.status.updated` to the authenticated owner's `/ws/client` sockets.
- It **separates Wi-Fi association from cloud readiness**: a controller on local Wi-Fi before TLS session authentication reports `reconnecting`, never `online`.

## 3. Missed Heartbeat Timeout & Stale Detection

- `DEFAULT_OFFLINE_TIMEOUT_SEC = 90` (3x heartbeat interval).
- `apps/backend/src/server.ts` executes `deviceHeartbeatService.markMissedHeartbeatsOffline()` every 30s (`unref` timer, cleared on graceful shutdown).
- Any device still marked `online` with `last_seen_at < now - 90s` is transitioned via `deviceConnectionService.transitionStatus()` to `'offline'`, recorded in `device_events` (`device_offline`), and broadcast to connected clients (`device.disconnected`).
- Client components (`ChargingStatusCard.tsx`, `ChargingControlScreen`) also compute client-side staleness (`> 90s` since `lastSeenAt`) so browsers recovering from sleep flag stale data visibly.
