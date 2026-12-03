# SMART SWITCH — Final Integrated System Architecture

## 1. Unified Monorepo Overview

```text
smart-charger/
├── packages/shared-types/      # Shared TS contracts, SmartSwitchHttpClient, API services, theme tokens
├── apps/web/                   # React + TypeScript Vite SPA (Vercel deployment target)
├── apps/mobile/                # React Native + Expo TypeScript app (Android/iOS BLE & Wi-Fi control)
├── apps/backend/               # Node.js + Express + WebSocket (/ws/client, /ws/device) API gateway
│   └── src/modules/            # automation, device-cloud, notifications, charging-history, monitoring, analytics
├── supabase/                   # 22 ordered PostgreSQL SQL migrations + RLS + indexes + triggers + tests
├── .github/workflows/ci.yml    # GitHub Actions CI (typecheck, test, backend build, web build, audit)
└── docs/                       # Architecture, database, devices, automation, BLE, cloud, analytics & production docs
```

## 2. End-to-End Request & Event Flow

1. **Client Authentication & API Communication:**
   - Web & Mobile use `SmartSwitchHttpClient` (`packages/shared-types/src/client/httpClient.ts`), automatically attaching Bearer JWT tokens and unwrapping `{ success: true, data }` backend envelopes.
   - Real-time state updates arrive over `WSS /ws/client` (Supabase JWT validated in `websocket.server.ts`) with timestamp watermark deduplication (`DashboardContext.tsx`).
2. **Physical Controller Cloud Link:**
   - Wi-Fi hardware connects to `WSS /ws/device` using per-device HMAC-SHA256 headers (`x-device-id`, `x-device-timestamp`, `x-device-signature` verified by `deviceAuthService`).
   - Reconnect reconciliation (`deviceReconciliationService`) purges stale queued `POWER_ON` commands, closes orphaned charging sessions (`sessionReconciliationService`), and pushes pending `configuration_version` automation rules.
3. **Offline & Local Control Path:**
   - Mobile connects directly over BLE (`apps/mobile/src/modules/ble/`) using challenge-response authentication, binary/JSON packet framing, Wi-Fi provisioning (`WIFI_PROVISION` / `WIFI_RESET`), and local relay control without internet access.
