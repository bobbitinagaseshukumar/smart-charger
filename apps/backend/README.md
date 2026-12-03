# SMART SWITCH Backend (`apps/backend`)

Production Express.js + TypeScript API, WebSocket realtime gateway, and MQTT integration layer for the SMART SWITCH IoT ecosystem.

## Scripts
- `npm run dev` — Run local TypeScript watch server (`tsx watch src/server.ts`)
- `npm run build` — Compile TypeScript to `dist/`
- `npm run start` — Start compiled server (`node dist/server.js`)
- `npm run typecheck` — Strict TypeScript verification
- `npm run test` — Run automated Vitest + Supertest suite

## Render Deployment Environment Variables
Set these securely inside the Render Dashboard (never commit `.env` files):

| Variable | Required | Purpose |
| --- | --- | --- |
| `NODE_ENV` | Yes | `production` |
| `PORT` | Yes | Render port (e.g. `10000`) |
| `SUPABASE_URL` | Yes | Supabase project URL |
| `SUPABASE_ANON_KEY` | Yes | Supabase public anon key (used for RLS-scoped user calls) |
| `SUPABASE_SERVICE_ROLE_KEY` | Yes | Server-only service key (pairing, device telemetry, account deletion) |
| `CORS_ALLOWED_ORIGINS` | Yes | Comma-separated Vercel frontend origins |
| `DEVICE_COMMAND_HMAC_SECRET` | Yes | Server-side HMAC secret for signing outbound command envelopes |
| `MQTT_BROKER_URL` | Optional | TLS broker URL (`mqtts://...`) when external MQTT broker is deployed |
| `MQTT_USERNAME` / `MQTT_PASSWORD` | Optional | Broker service credentials |

See [API_DOCUMENTATION.md](./API_DOCUMENTATION.md) for endpoint contracts and MQTT/WebSocket details.
