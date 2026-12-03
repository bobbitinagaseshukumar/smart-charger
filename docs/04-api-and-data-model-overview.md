# 04 — Initial API Responsibility Map & Database Entity Relationship Overview

> **Scope Note:** This document defines the architectural **API boundaries** and **conceptual data model** only. Actual SQL migrations, RLS scripts, and Express route implementations belong to their dedicated later phases.

---

## 1. Initial API Responsibility Map

### 1.1 REST API Groups (Express.js on Render)

| Domain Group | Base Path | Auth | Core Responsibilities |
| --- | --- | --- | --- |
| **Health & Meta** | `/api/health` | Public | Liveness/readiness checks for Render & uptime monitors (DB ping, WS hub status). |
| **User Profile** | `/api/me` | User JWT | Fetch/update user profile, timezone, notification preferences, active push tokens. |
| **Devices** | `/api/devices` | User JWT | List owned devices, get live/last-known snapshot, rename device, unbind/remove device. |
| **QR Pairing & Provisioning** | `/api/devices/pairing` | User JWT | `claim-intent` (validate QR `pid` + `claim_code`), `confirm` (finalize ownership & issue device cloud auth), `reset-status`. |
| **Charging Commands** | `/api/devices/:id/commands` | User JWT | Issue manual `ON`/`OFF` or temporary override; tracks `command_id`, `expires_at`, and delivery status (`PENDING`, `ACKED`, `EXPIRED`, `REJECTED`). |
| **Automation & Rules** | `/api/devices/:id/rules` | User JWT | Configure mode (`AUTO_SOC`, `MANUAL`, `SCHEDULE`, `DURATION`), `start_percent`, `stop_percent`, `stale_timeout_sec`, and recurring schedules. |
| **Battery Telemetry** | `/api/devices/:id/telemetry` | User JWT | Ingest verified phone OS battery SoC (`phone_soc`, `platform`, `source`, `recorded_at`) to drive `AUTO_SOC` evaluation. |
| **Charging History & Audit** | `/api/devices/:id/sessions`, `/api/audit` | User JWT | Paginated charging sessions (start/stop times, trigger reasons, duration) and security/command audit trail. |
| **Notifications** | `/api/notifications` | User JWT | List in-app alerts, mark read, register/unregister mobile FCM/APNs device tokens. |

### 1.2 WebSocket (`WSS`) Realtime Channels

| Channel | Endpoint | Auth | Direction & Events |
| --- | --- | --- | --- |
| **Client Realtime Hub** | `/ws/client` | User JWT | **Server -> Client:** `device.status_changed`, `device.connectivity`, `command.ack`, `session.started`, `session.stopped`, `alert.safety`. |
| **Device Gateway** | `/ws/device` | Device Identity Proof | **Bidirectional:** Signed `COMMAND`, `RULE_SYNC`, `ACK`, `TELEMETRY`, `HEARTBEAT`, `EVENT` (hardware-independent envelope). |

---

## 2. Initial Database Entity Relationship Overview (Supabase PostgreSQL)

### 2.1 Entity Relationship Diagram

```mermaid
erDiagram
    USERS_PROFILE ||--o{ DEVICES : owns
    USERS_PROFILE ||--o{ PUSH_TOKENS : registers
    USERS_PROFILE ||--o{ NOTIFICATIONS : receives
    USERS_PROFILE ||--o{ AUDIT_LOGS : triggers

    DEVICES ||--o| DEVICE_CREDENTIALS : authenticates_with
    DEVICES ||--o{ CHARGING_RULES : configured_by
    DEVICES ||--o{ CHARGING_SCHEDULES : scheduled_by
    DEVICES ||--o{ DEVICE_COMMANDS : receives
    DEVICES ||--o{ CHARGING_SESSIONS : records
    DEVICES ||--o{ PHONE_TELEMETRY_LOG : tracks
    DEVICES ||--o{ AUDIT_LOGS : targets

    CHARGING_RULES ||--o{ CHARGING_SCHEDULES : contains

    USERS_PROFILE {
        uuid id PK "References auth.users.id"
        text full_name
        text timezone
        timestamptz created_at
    }

    DEVICES {
        uuid id PK
        text public_device_id UK "QR pid (e.g. sw_...)"
        uuid owner_user_id FK "Nullable when unclaimed"
        text name
        text firmware_version
        text relay_state "ON | OFF | FAULT"
        text active_mode "MANUAL | AUTO_SOC | SCHEDULE | DURATION"
        bigint last_state_seq
        boolean is_online
        timestamptz last_seen_at
        timestamptz paired_at
    }

    DEVICE_CREDENTIALS {
        uuid device_id PK, FK
        text claim_code_hash "Hashed factory QR secret"
        text device_auth_hash "Hashed cloud auth secret / pubkey"
        text ble_key_encrypted "Backend-sealed BLE session key"
        timestamptz rotated_at
    }

    CHARGING_RULES {
        uuid id PK
        uuid device_id FK
        text mode "AUTO_SOC | MANUAL | SCHEDULE | DURATION"
        int start_percent "e.g. 20"
        int stop_percent "e.g. 85"
        int duration_minutes
        int max_continuous_on_sec
        int stale_telemetry_timeout_sec
        boolean auto_revert_to_auto
        int rule_version
        boolean is_active
        timestamptz updated_at
    }

    CHARGING_SCHEDULES {
        uuid id PK
        uuid device_id FK
        uuid rule_id FK
        int[] days_of_week "0=Sun..6=Sat"
        time start_time_local
        time end_time_local
        text timezone
        boolean enabled
    }

    DEVICE_COMMANDS {
        uuid id PK "command_id"
        uuid device_id FK
        uuid issued_by_user_id FK
        text command_type "POWER_ON | POWER_OFF | SYNC_RULES"
        text transport_used "WSS | BLE"
        text status "PENDING | ACKED | EXPIRED | REJECTED"
        timestamptz expires_at
        timestamptz acked_at
        timestamptz created_at
    }

    PHONE_TELEMETRY_LOG {
        uuid id PK
        uuid device_id FK
        uuid user_id FK
        int phone_soc_percent
        text source_platform "ANDROID_FG | IOS_BLE | IOS_SHORTCUT | FG_APP"
        timestamptz recorded_at
    }

    CHARGING_SESSIONS {
        uuid id PK
        uuid device_id FK
        uuid user_id FK
        text start_reason
        text stop_reason
        int start_soc_percent
        int end_soc_percent
        timestamptz started_at
        timestamptz ended_at
    }

    NOTIFICATIONS {
        uuid id PK
        uuid user_id FK
        uuid device_id FK
        text type "TARGET_REACHED | SAFETY_CUTOFF | OFFLINE"
        text title
        text body
        boolean is_read
        timestamptz created_at
    }

    PUSH_TOKENS {
        uuid id PK
        uuid user_id FK
        text platform "ANDROID | IOS"
        text token UK
        timestamptz updated_at
    }

    AUDIT_LOGS {
        uuid id PK
        uuid user_id FK
        uuid device_id FK
        text action "PAIR | UNBIND | CMD_ON | CMD_OFF | RULE_UPDATE | AUTH_FAIL"
        jsonb metadata
        timestamptz created_at
    }
```

### 2.2 Row Level Security (RLS) & Data Isolation Principles
- `USERS_PROFILE`, `NOTIFICATIONS`, `PUSH_TOKENS`: Strictly `auth.uid() = user_id`.
- `DEVICES`, `CHARGING_RULES`, `CHARGING_SCHEDULES`, `DEVICE_COMMANDS`, `CHARGING_SESSIONS`, `PHONE_TELEMETRY_LOG`, `AUDIT_LOGS`: Readable/writable by authenticated user **only** where `DEVICES.owner_user_id = auth.uid()`.
- `DEVICE_CREDENTIALS`: **Zero client RLS access** (backend service-role only) so factory claim hashes and device auth secrets can never be queried from Web or Mobile clients.
- **Unbinding a Device:** Sets `owner_user_id = NULL`, clears active user rules/schedules, revokes the active BLE/cloud session secret, and logs the `UNBIND` event in `AUDIT_LOGS` while preserving anonymized/compliance audit records as required.
