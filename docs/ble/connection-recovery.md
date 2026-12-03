# BLE CONNECTION LIFECYCLE & RECOVERY — SMART SWITCH

## 1. Bounded Reconnection Policy
- Unexpected disconnections trigger `bleReconnectionService.scheduleReconnect` up to `MAX_RECONNECT_ATTEMPTS = 3` with exponential backoff (`1.5s -> 3s -> 6s`).
- Reconnection stops immediately if:
  - User taps **Disconnect** (`userInitiatedDisconnect = true`).
  - Bluetooth adapter turns OFF (`observeAdapterState`).
  - Maximum attempts are reached (`DISCONNECTED` state).

## 2. Concurrency & Reconciliation
- `bleConnectionService` enforces a single-flight lock (`connectingPeripheralId`) preventing simultaneous connections to the same device.
- On reconnect or `AppState` foreground return, `useBleConnection` requires reauthentication/status reconciliation (`DEVICE_STATUS_REQUEST`) before marking the session `READY`.
