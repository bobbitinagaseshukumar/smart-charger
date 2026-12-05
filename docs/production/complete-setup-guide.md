# Complete Setup Guide (Development to Production)

## 1. Prerequisites

- **Node.js:** `>= 20.x` (verified locally on `v24.13.0` and CI `22`)
- **npm:** `>= 10.x` (npm workspaces monorepo)
- **Supabase Project:** PostgreSQL 15+, Supabase Auth enabled
- **Hosting Accounts (when deploying):** Render (Backend), Vercel (Web), Expo EAS (Android/iOS native builds)

## 2. Initial Workspace Setup

```bash
npm install
npm run typecheck
npm run test
npm run build --workspace=apps/backend
npm run build:web
```

## 3. Environment Files (Never Commit `.env`)

Copy `.env.example` in each workspace to local `.env` (already gitignored by `.gitignore`):
- Backend: `apps/backend/.env.example` -> `apps/backend/.env`
- Web: `apps/web/.env.example` -> `apps/web/.env`
- Mobile: `apps/mobile/.env.example` -> `apps/mobile/.env`

**Strict Secret Hygiene:** `SUPABASE_SERVICE_ROLE_KEY`, `DEVICE_COMMAND_HMAC_SECRET`, `MQTT_PASSWORD`, `EXPO_ACCESS_TOKEN`, and Wi-Fi PSKs exist ONLY on backend/hardware and must NEVER be placed in `apps/web/` (`VITE_*`) or `apps/mobile/` (`EXPO_PUBLIC_*`).
