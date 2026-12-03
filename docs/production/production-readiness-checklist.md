# SMART SWITCH Production Readiness Checklist

## Software & Automation Core
- [x] Monorepo workspaces (`shared-types`, `backend`, `web`, `mobile`) typecheck cleanly (`tsc --noEmit`).
- [x] Client API unwrapping (`SmartSwitchHttpClient`) & Web/Mobile/Backend endpoints synchronized (`/api/auth/*`, `/api/me*`, `/api/dashboard/overview`, `/api/devices/*`, `/api/analytics/*`, `/api/reports/*`, `/api/notifications/*`).
- [x] PostgreSQL schema (`001..022`) validated (`28/28` SQL files parsed with `0` failures).
- [x] Backend, Mobile, and Web Vitest suites green (mocked/simulated cloud & BLE fixtures).
- [x] GitHub Actions CI pipeline added (`.github/workflows/ci.yml`).

## Blocking Gates Before Commercial Release
- [ ] **Supabase Cloud:** Link live project and run `supabase db push`; verify live RLS & Supabase Auth signup/login email flow.
- [ ] **Render & Vercel:** Deploy backend (`render.yaml`) & web (`vercel.json`) with production env secrets; verify `GET /api/health` and live `WSS` upgrades.
- [ ] **Embedded Firmware:** Implement & bench-test microcontroller firmware matching `docs/ble/` and `docs/cloud-connectivity/firmware-cloud-contract.md`.
- [ ] **Electrical Safety & Compliance:** Complete physical load testing, thermal imaging, USB-C PD validation, and regulatory certification (CE/FCC/UL/BIS).
- [ ] **Mobile Store Release:** Configure EAS signing certificates + FCMv1 + APNs push credentials and verify physical Android/iOS BLE & push flows.
