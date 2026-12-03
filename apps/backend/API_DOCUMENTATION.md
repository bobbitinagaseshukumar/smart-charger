# SMART SWITCH Backend API Documentation

## Standard Response Envelopes
- **Success:** `{ "success": true, "message": "...", "data": {}, "timestamp": "ISO-8601" }`
- **Error:** `{ "success": false, "message": "...", "code": "ERROR_CODE", "timestamp": "ISO-8601" }`

## Endpoints

### Health
- `GET /api/health` — Returns API status, database connectivity status, WebSocket metrics, and MQTT readiness (no secrets exposed).

### Authentication (`/api/auth`)
- `GET /api/auth/me` *(Bearer JWT)*
- `POST /api/auth/logout` *(Bearer JWT)*
- `POST /api/auth/refresh` *(Public, rate-limited)*
- `POST /api/auth/password-recovery` *(Public, rate-limited)*

### Users (`/api/users`)
- `GET /api/users/me` *(Bearer JWT)*
- `PATCH /api/users/me` *(Bearer JWT)*
- `DELETE /api/users/me` *(Bearer JWT — unbinds owned devices, writes audit log, deletes auth user)*

### Devices (`/api/devices`)
- `GET /api/devices`
- `POST /api/devices`
- `GET /api/devices/:deviceId`
- `PATCH /api/devices/:deviceId`
- `DELETE /api/devices/:deviceId`
- `GET /api/devices/:deviceId/status`

### Pairing (`/api/pairing`)
- `POST /api/pairing/sessions`
- `GET /api/pairing/sessions/:sessionId`
- `POST /api/pairing/sessions/:sessionId/complete` *(Requires hardware `device_proof`)*
- `POST /api/pairing/sessions/:sessionId/cancel`

### Charging Control & Configuration (`/api/devices/:deviceId/charging`)
- `GET /api/devices/:deviceId/charging`
- `POST /api/devices/:deviceId/charging/on` *(Returns `202` `PENDING`/`SENT` until hardware confirms)*
- `POST /api/devices/:deviceId/charging/off` *(Returns `202` `PENDING`/`SENT` until hardware confirms)*
- `POST /api/devices/:deviceId/charging/auto` *(Returns `202`)*
- `PUT /api/devices/:deviceId/charging/configuration` *(Enforces `start_percentage < stop_percentage`)*

### Automation & Schedules
- `GET /api/devices/:deviceId/automation`, `POST /api/devices/:deviceId/automation`
- `PATCH /api/automation/:ruleId`, `DELETE /api/automation/:ruleId`, `POST /api/automation/:ruleId/enable`, `POST /api/automation/:ruleId/disable`
- `GET /api/devices/:deviceId/schedules`, `POST /api/devices/:deviceId/schedules`
- `PATCH /api/schedules/:scheduleId`, `DELETE /api/schedules/:scheduleId`

### History, Notifications & Telemetry
- `GET /api/devices/:deviceId/history`, `GET /api/devices/:deviceId/sessions`, `GET /api/devices/:deviceId/events` *(Paginated & date-filtered)*
- `GET /api/notifications`, `PATCH /api/notifications/:notificationId/read`, `POST /api/notifications/read-all`, `DELETE /api/notifications/:notificationId`
- `GET /api/devices/:deviceId/telemetry` *(Owner JWT)*
- `POST /api/devices/:deviceId/telemetry` *(Authenticated device HMAC headers `x-device-id`, `x-device-timestamp`, `x-device-signature`)*

## Realtime Channels
- **Client WebSocket:** `wss://<host>/ws/client?token=<supabase_jwt>` — User-scoped device/charging/command events.
- **Device WebSocket:** `wss://<host>/ws/device` — HMAC-authenticated hardware command/ACK channel.
- **MQTT Topics (when broker is configured):**
  - `smart-switch/devices/{deviceId}/commands` (`QoS 1`, `retain: false`)
  - `smart-switch/devices/{deviceId}/telemetry`
  - `smart-switch/devices/{deviceId}/events`
  - `smart-switch/devices/{deviceId}/status`
