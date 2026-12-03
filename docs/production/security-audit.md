# SMART SWITCH Security Audit Report

## 1. Implemented Security Controls

| Control Area | Implementation | Status |
|---|---|---|
| User Auth & JWT | Supabase Auth JWT validation per request (`authenticateUser`) and `/ws/client` | Verified (Mocked Auth/JWT tests) |
| Row Level Security (RLS) | Enabled on all user/device tables across `017_rls_policies.sql`, `019`, `020`, `022` | Verified (SQL syntax check) |
| Ownership & Lifecycle | `requireDeviceOwnership` middleware + ownership transfer + revocation (`OWNERSHIP_REVOKED`) | Verified (`tests/devices.test.ts`, `onboarding-ownership.test.ts`) |
| QR Pairing Safety | Rejects `wifi_password`/`psk` inside QR payloads (`parsePairingQrPayload`); hashes claim codes (`SHA-256`) | Verified (`mobile.test.ts`, `devices.test.ts`) |
| Device Cloud Auth | `/ws/device` HMAC-SHA256 using `device_internal_credentials.device_auth_hash`, constant-time compare, 5-min replay window | Verified (`device-auth.test.ts`) |
| Wi-Fi Secret Hygiene | PSK transmitted solely over BLE characteristic; transient password buffer cleared; never stored in Supabase or logs | Verified (`deviceOnboarding.test.ts`, `wifiProvisioning.test.ts`) |
| Replay & Duplicate Protection | `command_identifier` uniqueness, MQTT 5-min dedup window, Notification `idempotency_key`, `telemetry` clock-skew bounds | Verified across module tests |
| HTTP Security & Rate Limiting | `helmet()`, strict `CORS_ALLOWED_ORIGINS` check, 64KB JSON body limit, global & auth/command rate limiters | Verified (`tests/api-security.test.ts`, `e2e-integration.test.ts`) |
| Secret Management | `.gitignore` ignores `.env` & `.env.*` (`!.env.example`); zero production secrets committed | Verified |

## 2. Dependency Vulnerability Audit (`npm audit`)

Observed output on `npm audit --json`:
- **Total across all workspaces (including Expo dev/CLI build tools):** `29` (`moderate: 20`, `high: 6`, `critical: 3`)
- **Primary Drivers in `npm audit --omit=dev`:** `@xmldom/xmldom` (high via `@expo/plist`), `ajv` (moderate via `expo-dev-launcher`), `tar` (critical via `@expo/cli` build tooling), `glob` (moderate via `@expo/cli`), and `zod < 4.6.6` (high — `GHSA-mrhx-c7xc-m3w5`: memory exhaustion on oversized arrays).
- **Mitigations & Remediation Status:**
  - Do not blindly run `npm audit fix --force` (which forces an incompatible major Expo 58 jump).
  - `zod` DoS vector is mitigated at HTTP edge by `express.json({ limit: '64kb' })` in `apps/backend/src/app.ts` and strict array length bounds on backend schemas.
  - Expo `@xmldom/xmldom` / `tar` advisories live in build-time CLI packaging tools, not runtime backend/mobile handlers, and should be patched during scheduled minor Expo/dependency upgrades before App Store/Play Store binary submission.
