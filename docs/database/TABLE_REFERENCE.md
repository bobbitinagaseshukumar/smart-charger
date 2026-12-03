# TABLE REFERENCE — SMART SWITCH

## 1. `public.profiles`
- **Purpose:** Application user profile linked 1:1 with `auth.users`.
- **Columns:** `id` (UUID PK FK->`auth.users.id`), `full_name` (TEXT NOT NULL), `email` (CITEXT), `phone_number` (TEXT), `avatar_url` (TEXT), `timezone` (TEXT NOT NULL DEFAULT `'UTC'`), `account_status` (TEXT CHECK `active|suspended|pending_verification|deleted`), `created_at` (TIMESTAMPTZ), `updated_at` (TIMESTAMPTZ).
- **Indexes:** PK on `id`.
- **RLS Policies:** `profiles_select_own`, `profiles_update_own` (`auth.uid() = id`).
- **Access Patterns:** Read/update by authenticated user on login and profile edit; auto-inserted via `on_auth_user_created` trigger.

## 2. `public.devices`
- **Purpose:** Registered SMART SWITCH physical controllers.
- **Columns:** `id` (UUID PK), `owner_id` (UUID FK->`profiles.id`), `device_identifier` (TEXT UNIQUE `^sw_[a-zA-Z0-9_-]{4,64}$`), `device_name`, `device_model`, `hardware_revision`, `firmware_version`, `device_status` (`unclaimed|active|disabled|fault|decommissioned`), `connection_type` (`none|wifi|ble|both`), `connection_status` (`online|offline|reconnecting`), `relay_state` (`ON|OFF|FAULT|UNKNOWN`), `last_state_seq` (BIGINT), `last_seen_at`, `registered_at`, `updated_at`, `deleted_at`.
- **Constraints:** `chk_device_owner_status` ensures active devices always have `owner_id` and unclaimed devices have `NULL` owner.
- **Indexes:** `idx_devices_owner_active`, `idx_devices_connection_status`, unique `device_identifier`.
- **RLS Policies:** `devices_select_own`, `devices_update_own`, `devices_delete_own` (`auth.uid() = owner_id`). Ownership reassignment blocked for client roles by `enforce_device_owner_immutability` trigger.
- **Access Patterns:** Dashboard device grid, device detail lookup, status updates via backend `service_role`.

## 3. `public.device_internal_credentials`
- **Purpose:** Isolates hashed factory claim codes and cloud device secrets from user-readable tables.
- **Columns:** `device_id` (UUID PK FK->`devices.id`), `claim_code_hash`, `device_auth_hash`, `ble_session_secret_encrypted`, `rotated_at`, `created_at`.
- **RLS Policies:** RLS enabled with **zero** client policies (`service_role` backend only).
- **Access Patterns:** Pairing verification and device WebSocket handshake inside Render backend.

## 4. `public.device_pairing_sessions`
- **Purpose:** Tracks ephemeral QR/BLE/Wi-Fi onboarding sessions.
- **Columns:** `id` (UUID PK), `device_id` (FK), `user_id` (FK), `pairing_method` (`qr|ble|manual|wifi_provisioning`), `pairing_status`, `pairing_token_hash`, `wifi_provisioning_ref`, `expires_at`, `completed_at`, `created_at`.
- **Constraints:** `expires_at > created_at`, `completed_at >= created_at`.
- **Indexes:** `idx_pairing_device_status`, `idx_pairing_user_created`.
- **RLS Policies:** `pairing_select_own` (`auth.uid() = user_id`); creation/completion executed by backend `service_role`.

## 5. `public.charging_configurations`
- **Purpose:** Versioned charging thresholds and active mode per device.
- **Columns:** `id` (UUID PK), `device_id` (FK), `owner_id` (FK), `start_percentage` (`0..100`), `stop_percentage` (`0..100`), `charging_mode`, `duration_minutes` (`1..720`), `auto_revert_to_auto`, `enabled`, `configuration_version`, `created_at`, `updated_at`.
- **Constraints:** `start_percentage < stop_percentage`; trigger verifies `owner_id = devices.owner_id` and auto-increments `configuration_version`.
- **Indexes:** `uq_charging_config_active_per_device` (partial unique `WHERE enabled = true`), `idx_charging_config_device_version`.
- **RLS Policies:** `configs_select_own`, `configs_insert_own`, `configs_update_own`.

## 6. `public.automation_rules`
- **Purpose:** Declarative JSONB rules (`battery_threshold`, `time_schedule`, `charging_duration`, `manual_override`).
- **Columns:** `id`, `device_id`, `owner_id`, `rule_name`, `rule_type`, `trigger_condition` (JSONB object), `action` (JSONB object), `priority` (`1..100`), `enabled`, `created_at`, `updated_at`.
- **Indexes:** `idx_automation_rules_device_enabled`.
- **RLS Policies:** `rules_all_own`.

## 7. `public.charging_schedules`
- **Purpose:** Timezone-aware recurring and overnight charging windows.
- **Columns:** `id`, `device_id`, `owner_id`, `schedule_name`, `start_time` (TIME), `end_time` (TIME), `timezone`, `repeat_days` (`SMALLINT[]` subset of `0..6`), `repeat_weekly`, `enabled`, `created_at`, `updated_at`.
- **Constraints:** `start_time <> end_time` (supports `22:00 -> 06:00` overnight).
- **Indexes:** `idx_charging_schedules_device_enabled`.
- **RLS Policies:** `schedules_all_own`.

## 8. `public.device_telemetry`
- **Purpose:** Time-series readings distinguishing smartphone OS SoC from hardware sensors.
- **Columns:** `id`, `device_id`, `battery_percentage` (`NULL` or `0..100`), `charging_state`, `power_state`, `voltage`, `current`, `temperature`, `connection_type`, `source`, `reported_at`, `received_at`.
- **Indexes:** `idx_telemetry_device_reported`, `idx_telemetry_received_at`.
- **RLS Policies:** `telemetry_select_own` (device owner read-only; writes via backend `service_role`).

## 9. `public.device_commands`
- **Purpose:** Idempotent, expiring command queue & execution ledger.
- **Columns:** `id`, `device_id`, `owner_id`, `command_type`, `command_payload`, `command_status`, `command_identifier` (UNIQUE), `created_at`, `sent_at`, `acknowledged_at`, `executed_at`, `expires_at`, `error_message`.
- **Indexes:** `idx_commands_device_status_created`, `idx_commands_pending_expiry`.
- **RLS Policies:** `commands_select_own`.

## 10. `public.charging_sessions`
- **Purpose:** Historical charging episodes with nullable telemetry fields (never fabricated).
- **Columns:** `id`, `device_id`, `owner_id`, `started_at`, `stopped_at`, `starting_battery_percentage`, `ending_battery_percentage`, `trigger_mode`, `stop_reason`, `duration_seconds`, `session_status`.
- **Indexes:** `idx_sessions_device_started`, `idx_sessions_owner_started`.
- **RLS Policies:** `sessions_select_own`.

## 11. `public.notifications`
- **Purpose:** User alerts inbox.
- **Columns:** `id`, `user_id`, `device_id`, `notification_type`, `title`, `message`, `is_read`, `created_at`, `read_at`.
- **Indexes:** `idx_notifications_user_unread`.
- **RLS Policies:** `notifications_select_own`, `notifications_update_own`, `notifications_delete_own`.

## 12. `public.device_events`
- **Purpose:** Diagnostic and lifecycle event stream from hardware/gateway.
- **Columns:** `id`, `device_id`, `event_type`, `event_payload`, `event_source`, `occurred_at`, `received_at`.
- **Indexes:** `idx_device_events_device_occurred`.
- **RLS Policies:** `device_events_select_own`.

## 13. `public.security_audit_logs`
- **Purpose:** Tamper-resistant security and ownership audit trail.
- **Columns:** `id`, `user_id`, `device_id`, `action`, `resource_type`, `resource_id`, `result`, `metadata`, `created_at`.
- **Indexes:** `idx_audit_logs_user_created`, `idx_audit_logs_device_created`.
- **RLS Policies:** `audit_logs_select_own` (client read-only for own logs; writes via SECURITY DEFINER triggers / `service_role`).
