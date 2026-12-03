# DEVICE LIFECYCLE & CONNECTION STATES — SMART SWITCH

## 1. Registration Lifecycle (`provisioning_status`)
- `UNREGISTERED`: Factory-seeded hardware without an owner.
- `PROVISIONING`: Pre-claim provisioning state.
- `PAIRING`: Temporary pairing session active (`device_pairing_sessions`).
- `REGISTERED`: Verified ownership bound to an authenticated user.
- `OWNERSHIP_REVOKED`: Owner revoked access or unbound device; cloud credentials cleared.
- `DECOMMISSIONED`: Permanently retired hardware unit.

## 2. Connection States (`connection_status`)
- `ONLINE`: Active Wi-Fi/cloud or verified session heartbeat within freshness window.
- `OFFLINE`: No active cloud link (device may still be `REGISTERED` and executing local schedules/BLE).
- `CONNECTING`: Handshake in progress.
- `DISCONNECTED`: Clean transport disconnect.
- `ERROR`: Fault or repeated authentication failure.

Registered status and online status are strictly decoupled: a registered device can safely be offline.
