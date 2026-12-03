# Remote Command Delivery Lifecycle

## 1. Command States

Tracked in Supabase `device_commands` (`CommandState` in `apps/backend/src/types/charging.types.ts`):

1. `PENDING`: Inserted with bounded `expires_at` (`5s–3600s`); no active transport delivered yet.
2. `SENT`: Dispatched over `/ws/device` (primary) or MQTTS (optional fallback), awaiting controller reply.
3. `ACKNOWLEDGED`: Controller validated signature and queued action locally.
4. `EXECUTED`: Hardware physically confirmed relay/mode state change; `devices.relay_state` updated **only here**.
5. `FAILED`: Controller rejected command or hardware fault prevented execution.
6. `EXPIRED`: TTL elapsed OR `POWER_ON` blocked by offline safety policy.

## 2. Duplicate & Replay Safety

- Every command carries a unique `command_identifier` (client-supplied or generated via `generateCommandIdentifier()`).
- Duplicate submissions to `deviceCommandDeliveryService.dispatchRemoteCommand()` or `chargingService.dispatchCommand()` are safely rejected or return the existing recorded command state without re-actuating the relay.
- Envelopes include `issued_at`, `expires_at`, and an HMAC-SHA256 signature computed over `"{deviceIdentifier}:{commandIdentifier}:{commandType}:{expiresAt}"`.

## 3. Explicit Offline Command Policy (`getOfflinePolicyForCommand`)

| Command Type | Offline Policy | Reason |
|---|---|---|
| `POWER_ON` | `EXPIRE_IF_OFFLINE` | Prevents surprise late energization if user pressed ON while device was disconnected |
| `POWER_OFF` | `QUEUE_WITH_TTL` | Turning power OFF remains safe to retry within bounded TTL upon reconnect |
| `SET_AUTO_MODE`, `SET_CHARGING_RULE`, `SET_SCHEDULE`, `UPDATE_CONFIGURATION`, `REQUEST_STATUS` | `QUEUE_WITH_TTL` | Safe configuration/query convergence within TTL |

When `POWER_ON` encounters an offline controller, `command_status` is set immediately to `EXPIRED`, `command.failed` is pushed to the user's connected dashboards, and no delayed turn-on executes on reconnect.
