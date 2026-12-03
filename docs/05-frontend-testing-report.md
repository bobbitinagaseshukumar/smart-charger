# 05 — Frontend Testing Report (Phase 2)

## 1. Automated Verification Results

| Check | Workspace | Scope | Status | Observed Output |
| --- | --- | --- | --- | --- |
| `tsc --noEmit` | `@smart-switch/shared-types` | Shared domain models, validation, HTTP/WS client | **Passed** | `0` TypeScript errors |
| `tsc --noEmit` | `@smart-switch/web` | 13 public pages, 12 dashboard pages, reusable components, contexts | **Passed** | `0` TypeScript errors |
| `tsc --noEmit` | `@smart-switch/mobile` | React Native screens, navigation stacks, BLE/Wi-Fi/Battery services | **Passed** | `0` TypeScript errors |
| `vitest run` | `@smart-switch/web` | 8 unit/component tests (threshold/schedule/QR validation, landing walkthrough, auth guard, login validation, battery provenance, offline control disable) | **Passed (8/8)** | `224ms` test duration |
| `vitest run` | `@smart-switch/mobile` | 4 service tests (honest BLE unavailability, BLE-required Wi-Fi provisioning + SSID validation, `UNAVAILABLE` battery handling, unconfigured API handling) | **Passed (4/4)** | `3ms` test duration |
| `vite build` | `@smart-switch/web` | Production bundle (`tsc -b && vite build`) | **Passed** | `dist/index.html` (`0.96 kB`), CSS (`8.74 kB`), JS (`291.50 kB`) |

---

## 2. Platform & Hardware Verification Boundaries

- **Web Responsive Layout:** CSS breakpoints (`<=768px`, `<=1024px`, desktop) and mobile drawer/table overflow styling are implemented in `apps/web/src/styles/global.css`; live browser rendering across physical desktop/mobile viewports should be verified once deployed to Vercel preview.
- **Android & iOS Native Capabilities:** Native BLE scanning (`react-native-ble-plx`), camera QR scanning (`expo-camera`), `expo-secure-store`, and `expo-battery` require an **Expo Development Build** on physical Android/iOS devices (`expo run:android` / `expo run:ios`) and physical SMART SWITCH hardware in Phase 9.
- **Backend Integration:** All REST and `WSS` interfaces cleanly report `BACKEND_NOT_CONFIGURED` / `NETWORK_UNAVAILABLE` until Phase 4 backend endpoints are deployed on Render.
