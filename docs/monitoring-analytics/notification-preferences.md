# Notification Preferences & Safety Guarantees

## 1. User Preferences Schema (`public.notification_preferences`)

Managed via `notificationPreferenceService` (`apps/backend/src/modules/notifications/services/notification-preference.service.ts`) and exposed at:
- `GET /api/notification-preferences` / `GET /api/notifications/preferences`
- `PUT /api/notification-preferences` / `PUT /api/notifications/preferences`

Supported category & channel controls:
- Categories: `charging_events`, `automation_events`, `device_connectivity`, `safety_warnings`, `fault_notifications`
- Channels: `in_app_enabled`, `push_enabled`, `email_alerts_enabled`
- Per-category channel overrides via `channel_matrix` JSONB (`{ CHARGING: { push: false }, ... }`).

## 2. Non-Negotiable Safety Boundaries

1. **Zero Effect on Hardware Protection:** Disabling `safety_warnings` or `fault_notifications` only suppresses external alerts/notifications—it **never** modifies automation evaluation, physical overtemperature trips, hardware safety locks, or relay shutoffs.
2. **Critical Distinction:** Safety and fault notifications always carry `severity = 'critical'` or `'warning'` in `notifications` and high priority in Expo push payloads when enabled.
3. **Strict Ownership Isolation:** RLS policies (`notification_prefs_select_own`, `notification_prefs_update_own`) guarantee users can only view or modify their own row (`auth.uid() = user_id`).
