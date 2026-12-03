# ENTITY RELATIONSHIP DIAGRAM — SMART SWITCH

```mermaid
erDiagram
    AUTH_USERS ||--|| PROFILES : "1:1 id"
    PROFILES ||--o{ DEVICES : "owns (owner_id)"
    PROFILES ||--o{ DEVICE_PAIRING_SESSIONS : "initiates (user_id)"
    PROFILES ||--o{ CHARGING_CONFIGURATIONS : "owns (owner_id)"
    PROFILES ||--o{ AUTOMATION_RULES : "owns (owner_id)"
    PROFILES ||--o{ CHARGING_SCHEDULES : "owns (owner_id)"
    PROFILES ||--o{ DEVICE_COMMANDS : "issues (owner_id)"
    PROFILES ||--o{ CHARGING_SESSIONS : "owns (owner_id)"
    PROFILES ||--o{ NOTIFICATIONS : "receives (user_id)"
    PROFILES ||--o{ SECURITY_AUDIT_LOGS : "recorded_for (user_id)"

    DEVICES ||--|| DEVICE_INTERNAL_CREDENTIALS : "1:1 service_role only"
    DEVICES ||--o{ DEVICE_PAIRING_SESSIONS : "paired_via"
    DEVICES ||--o{ CHARGING_CONFIGURATIONS : "configured_by"
    DEVICES ||--o{ AUTOMATION_RULES : "automated_by"
    DEVICES ||--o{ CHARGING_SCHEDULES : "scheduled_by"
    DEVICES ||--o{ DEVICE_TELEMETRY : "reports"
    DEVICES ||--o{ DEVICE_COMMANDS : "receives"
    DEVICES ||--o{ CHARGING_SESSIONS : "records"
    DEVICES ||--o{ NOTIFICATIONS : "referenced_by"
    DEVICES ||--o{ DEVICE_EVENTS : "emits"
    DEVICES ||--o{ SECURITY_AUDIT_LOGS : "audited_for"
```

## Referential Integrity Rules
- `profiles.id -> auth.users(id)` uses `ON DELETE CASCADE` so account deletion removes profile and owned records cleanly.
- `devices.owner_id -> profiles(id)` uses `ON DELETE SET NULL` (combined with soft-deletion / unbind workflow) while child operational tables (`charging_configurations`, `automation_rules`, `charging_schedules`, `device_telemetry`, `device_commands`, `charging_sessions`, `device_events`) cascade on device deletion.
- `notifications.device_id` and `security_audit_logs.user_id`/`device_id` use `ON DELETE SET NULL` so alerts and security audit history remain intact after device removal.
