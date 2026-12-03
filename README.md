# SMART SWITCH — Commercial Smart Charging Control Ecosystem

SMART SWITCH is a full-stack smart charging controller ecosystem designed to automate and safely control electrical charging power via smartphone (Android & iOS BLE + Wi-Fi), Web Dashboard, Node.js/Express Cloud Gateway, and Supabase PostgreSQL.

> **Current Verification Boundary:** All software workspaces (`@smart-switch/shared-types`, `@smart-switch/backend`, `@smart-switch/web`, `@smart-switch/mobile`) and PostgreSQL migrations (`001..022`) are implemented and verified with automated `tsc`, `vitest`, production builds, and `pgsql-parser` SQL checks using simulated/mocked hardware fixtures. Physical controller firmware (`firmware/`), physical electrical load testing, and live Render/Vercel/Supabase deployment require hardware and cloud provisioning.

---

## System Architecture

```text
[ Physical SMART SWITCH Hardware (Firmware Contract) ]
       ^                              ^
       | BLE (Local Fallback & Setup) | WSS (/ws/device HMAC) / HTTPS
       v                              v
[ Mobile App (Expo / RN) ] <---> [ Node.js + Express Backend (Render) ] <---> [ Supabase PostgreSQL + Auth + RLS ]
                                              ^
                                              | WSS (/ws/client JWT) / HTTPS
                                              v
                                 [ React Web Dashboard (Vercel) ]
```

## Technology Stack

- **Web Frontend (`apps/web`):** React 18, TypeScript, Vite, SPA routing (`vercel.json`)
- **Mobile App (`apps/mobile`):** React Native (`0.76.7`), Expo (`~52.0.38`), TypeScript, `react-native-ble-plx`, `expo-camera`, `expo-battery`, `expo-secure-store`
- **Backend API & Gateway (`apps/backend`):** Node.js, Express, TypeScript (`NodeNext`), WebSocket (`ws`), optional MQTT adapter, Zod, Pino, Helmet (`render.yaml`)
- **Database & Auth (`supabase/`):** Supabase PostgreSQL (`migrations/001..022`), Supabase Auth, Row Level Security (RLS), composite indexes, triggers
- **Shared Contracts (`packages/shared-types`):** API contracts, `SmartSwitchHttpClient`, domain validators, theme tokens

## Repository Structure

```text
smart-charger/
├── apps/
│   ├── backend/          # Express REST API, WSS gateway, automation, cloud, notifications, monitoring, analytics
│   ├── mobile/           # Android & iOS React Native app (QR onboarding, BLE control, Wi-Fi provisioning, push)
│   └── web/              # React SPA landing site & cloud dashboard + charts + CSV export
├── packages/
│   └── shared-types/     # Shared types, HTTP client (envelope unwrapping), API services, validators
├── supabase/
│   ├── migrations/       # 001_initial_extensions.sql .. 022_monitoring_rls_and_indexes.sql
│   ├── seed.sql
│   └── tests/
├── .github/workflows/    # GitHub Actions CI pipeline (ci.yml)
└── docs/                 # Master architecture, DB, devices, automation, BLE, cloud, analytics & production docs
```

## Quick Start & Development Commands

1. **Install dependencies:**
   ```bash
   npm install
   ```
2. **Copy environment templates (never commit `.env`):**
   - `apps/backend/.env.example` -> `apps/backend/.env`
   - `apps/web/.env.example` -> `apps/web/.env`
   - `apps/mobile/.env.example` -> `apps/mobile/.env`
3. **Run local dev servers:**
   ```bash
   npm run dev:backend   # Express + WebSocket API on :4000
   npm run dev:web       # Vite React web dashboard on :5173
   npm run dev:mobile    # Expo Dev Client (for physical Android/iOS BLE)
   ```
4. **Verify types, automated tests & production builds:**
   ```bash
   npm run typecheck
   npm run test
   npm run build --workspace=apps/backend
   npm run build:web
   ```

## Documentation Index

- **Production Readiness & Deployment:** [`docs/production/`](./docs/production/final-architecture.md)
- **Database Architecture & Migrations (`001..022`):** [`docs/database/`](./docs/database/DATABASE_ARCHITECTURE.md)
- **Automation Engine:** [`docs/automation/`](./docs/automation/)
- **BLE Hardware Protocol:** [`docs/ble/`](./docs/ble/)
- **Wi-Fi & Cloud Connectivity:** [`docs/cloud-connectivity/`](./docs/cloud-connectivity/cloud-architecture.md)
- **Notifications, Monitoring & Analytics:** [`docs/monitoring-analytics/`](./docs/monitoring-analytics/notification-architecture.md)
