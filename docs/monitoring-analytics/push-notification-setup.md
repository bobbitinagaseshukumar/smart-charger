# Push Notification Setup & Provider Evaluation

## 1. Provider Selection: Expo Push Service (FCMv1 + APNs)

Because the mobile app runs React Native + Expo (`~52.0.38`) in this monorepo:

| Criterion | Expo Push Service (Selected) | Raw FCM + APNs Separately | Paid SaaS (OneSignal / Knock) |
|---|---|---|---|
| Android & iOS | Native FCMv1 + APNs unified API | Two separate SDKs/APIs | Vendor lock-in |
| Token Management | `ExponentPushToken[...]` managed in `push_device_tokens` | Separate native tokens | Vendor user store |
| Cost | Free tier covers standard transactional IoT alerts | Free | Paid tiers / quota gates |
| Render Backend Fit | Simple HTTPS `fetch` with zero heavy native SDKs | `firebase-admin` + HTTP/2 certs | Extra vendor webhook & key |

## 2. Architecture & Security Controls

- **Backend Channel:** `apps/backend/src/modules/notifications/channels/push.channel.ts` posts to `https://exp.host/--/api/v2/push/send` only when `EXPO_PUSH_ENABLED=true`.
- **Token Lifecycle (`public.push_device_tokens`):**
  - Register/refresh: `POST /api/notifications/push-tokens` via `pushRegistrationService.registerTokenWithBackend()` (`apps/mobile/src/services/pushRegistrationService.ts`).
  - Logout/revocation cleanup: `DELETE /api/notifications/push-tokens` (also called automatically in `authController.logout`).
  - Stale cleanup: `DeviceNotRegistered` receipts deactivate tokens (`active = false`) automatically.
- **Deep Linking:** Payloads attach `deepLink` (`smartswitch://app/faults?deviceId=...` or `chargingcontrol?deviceId=...`).
- **Setup Requirements (EAS + Render):**
  1. Upload Android FCMv1 service account key & iOS APNs `.p8` key to Expo EAS credentials (never stored in repository or mobile bundle).
  2. Set `EXPO_PUSH_ENABLED=true` and optional `EXPO_ACCESS_TOKEN` in Render backend environment variables.
  3. Grant OS notification permission on Android 13+ (`POST_NOTIFICATIONS`) and iOS in the Expo dev build.
