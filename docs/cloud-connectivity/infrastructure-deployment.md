# Infrastructure & Cloud Deployment Guide (Render + Supabase + Vercel)

## 1. Deployment Architecture

| Layer | Host / Provider | Protocol & Role |
|---|---|---|
| Backend API & WebSocket Gateway | **Render Web Service** | Express REST + `/ws/client` + `/ws/device` over TLS 443 |
| Database & Auth | **Supabase** | Managed PostgreSQL, RLS policies, Auth JWT verification |
| Web Frontend | **Vercel** | Static Vite/React bundle connecting via `VITE_API_BASE_URL` & `VITE_WS_URL` |
| Mobile App | **Expo / EAS Native Build** | BLE provisioning/control + `WSS`/`HTTPS` cloud access |

## 2. Required Backend Environment Variables (Render)

Validated at startup by `apps/backend/src/config/env.ts`:
- `NODE_ENV=production`
- `PORT` (Render injects automatically; default `4000` locally)
- `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
- `DEVICE_COMMAND_HMAC_SECRET` (high-entropy server signing key for command/config envelopes)
- `CORS_ALLOWED_ORIGINS` (Vercel web URL + custom domains)
- **Optional:** `MQTT_BROKER_URL`, `MQTT_USERNAME`, `MQTT_PASSWORD` — omit unless explicitly provisioning an external MQTTS broker; Render WebSocket (`WSS`) requires zero extra broker cost.

## 3. Render WebSocket & Health Configuration

- Ensure Render **Health Check Path** targets `GET /api/v1/health`.
- Notice Render single-instance WebSocket connections remain pinned in memory (`websocketGateway.deviceSockets`). For horizontal scaling (>1 Render instance), add Redis Pub/Sub or switch device routing onto a shared MQTTS broker using `mqttCloudTransport`.
- Set `NODE_OPTIONS=--max-old-space-size=512` on starter plans and monitor `/api/v1/health` metrics (`connectedUsers`, `connectedDevices`).
