# Production Operations & Integration Troubleshooting

## 1. Web / Mobile Client Connectivity

- **`BACKEND_NOT_CONFIGURED`:** Populate `VITE_API_BASE_URL` / `VITE_WS_URL` (Web) or `EXPO_PUBLIC_API_BASE_URL` / `EXPO_PUBLIC_WS_URL` (Mobile) from Render URL.
- **CORS Blocked in Browser:** Add the exact Vercel URL (no trailing slash) into backend `CORS_ALLOWED_ORIGINS`.
- **401 Token Loops:** Verify `SUPABASE_URL` & `SUPABASE_ANON_KEY` match the exact Supabase project across Web, Mobile, and Render Backend.

## 2. Database & Migration Troubleshooting

- **RLS Permission Errors:** Inspect `017_rls_policies.sql` & `022_monitoring_rls_and_indexes.sql`; verify `devices.owner_id` matches `auth.uid()` and soft delete (`deleted_at`) is `NULL`.
- **PostgreSQL Migration Conflicts:** All migrations (`001..022`) use `CREATE TABLE IF NOT EXISTS` / `ADD COLUMN IF NOT EXISTS` for idempotent forward rollout.

## 3. Hardware, BLE & Wi-Fi Cloud Faults

- **WebSocket Device Rejected (`401` / `403`):** Check NTP clock drift (<5 min), `device_status` (`active`, not `OWNERSHIP_REVOKED`), `owner_id != NULL`, and matching HMAC over `"{deviceIdentifier}:{timestampMs}"`.
- **BLE Cannot Connect on Expo Go:** Native BLE (`react-native-ble-plx`) requires `expo prebuild` / `expo-dev-client` development build—not Expo Go.
- **Remote `POWER_ON` Returns `EXPIRED`:** Expected offline safety behavior whenever no active `/ws/device` or MQTT connection is present.
