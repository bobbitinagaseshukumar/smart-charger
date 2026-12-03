# Backend Deployment Guide (Render)

## 1. Render Blueprint Configuration (`apps/backend/render.yaml`)

- **Service Type:** Web Service (`smart-switch-backend`), Node runtime
- **Root Directory:** `apps/backend`
- **Build Command:** `npm install && npm run build`
- **Start Command:** `npm run start` (`node dist/server.js`)
- **Health Check Path:** `GET /api/health`

## 2. Required Environment Variables

Set in Render Dashboard (`sync: false` in `render.yaml` so secrets never touch Git):
- `NODE_ENV=production`
- `PORT=10000` (Render default)
- `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
- `CORS_ALLOWED_ORIGINS=https://<your-vercel-domain>`
- `DEVICE_COMMAND_HMAC_SECRET` (random >= 32-byte hex secret)
- Optional: `EXPO_PUSH_ENABLED`, `EXPO_ACCESS_TOKEN`, `EMAIL_ALERT_WEBHOOK_URL`, `MQTT_BROKER_URL`, `MQTT_USERNAME`, `MQTT_PASSWORD`, `TELEMETRY_RETENTION_DAYS=90`

## 3. Operational Notes

- `server.ts` attaches Express HTTP + WebSocket upgrades (`/ws/client`, `/ws/device`), starts a 30s `.unref()` heartbeat timeout sweep, and handles `SIGTERM`/`SIGINT` graceful shutdown cleanly.
- Single-instance Render plans store active socket maps in memory; scaling horizontally beyond 1 instance requires enabling `MQTT_BROKER_URL` or adding Redis Pub/Sub.
