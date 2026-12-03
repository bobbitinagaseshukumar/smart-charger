# Local Development Guide

## 1. Running Workspaces Locally

Start backend development server (port `4000` by default):
```bash
npm run dev:backend
```

Start React Web Dashboard (port `5173` by default):
```bash
npm run dev:web
```

Start Mobile Expo Dev Client (for BLE & native camera/battery testing on physical phones):
```bash
npm run dev:mobile
```

## 2. Quality & Validation Commands

- Typecheck all 4 workspaces: `npm run typecheck`
- Run all unit & simulated integration tests: `npm run test`
- Build backend JS output: `npm run build --workspace=apps/backend`
- Build web production assets: `npm run build:web`

## 3. Environment Without Live Supabase

When `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are empty locally, all Vitest automated suites still run deterministically using mocked Supabase/WebSocket fixtures, while live HTTP routes requiring auth/DB cleanly report `503 SERVICE_UNAVAILABLE` rather than returning fake success data.
