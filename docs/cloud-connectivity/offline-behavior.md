# Offline Behavior, Reconnect & Cloud Reconciliation

## 1. Physical Controller Behavior Without Internet

When Wi-Fi drops or the Render cloud is unreachable:
- The controller preserves its latest acknowledged automation rules (`configuration_version`), thresholds, schedules, and safety locks locally.
- Local BLE control (`bleCommandService` & `bleAutomationSyncService` from Prompt 7) remains functional for direct phone control and rule updates.
- Default safe state on unexpected power cycle remains `OFF` until an explicit rule, manual action, or schedule triggers `ON`.

## 2. Backend Behavior While Device Is Offline

- Missed heartbeats transition the device cleanly from `online` -> `offline` via `deviceHeartbeatService.markMissedHeartbeatsOffline()`.
- Client dashboards display offline/stale badges and disable remote power buttons that require live confirmation (`ChargingStatusCard.tsx`, `ChargingControlScreen`).
- Any `POWER_ON` request is expired immediately (`EXPIRE_IF_OFFLINE`); `POWER_OFF` and config changes queue within explicit TTL.

## 3. Automated Reconnect Reconciliation (`deviceReconciliationService`)

Triggered automatically on `/ws/device` handshake in `apps/backend/src/server.ts` and manually via `POST /api/v1/devices/:deviceId/cloud/reconcile`:

1. **Mark Device Online:** `deviceConnectionService.markConnected()` persists `connection_status: 'online'`, logs `device_connected` event, and notifies the owner via `/ws/client`.
2. **Purge Unsafe & Expired Queued Commands:** Any pending/sent `POWER_ON` commands and any commands past `expires_at` are transitioned immediately to `EXPIRED`.
3. **Deliver Safe Valid Queued Commands:** Remaining non-expired `POWER_OFF` / config commands are re-signed and delivered sequentially.
4. **Push Newer Cloud Automation Configuration:** If controller `applied_version < activeConfig.configuration_version` or `sync_status !== 'SYNCHRONIZED'`, the cloud dispatches the full signed configuration bundle (`automationSyncService.pushConfigurationToController()`), updating `sync_status = SYNCHRONIZED` only once hardware sends `AUTOMATION_ACK`.
