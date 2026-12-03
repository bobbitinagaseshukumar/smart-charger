# SMART SWITCH Cloud Connectivity Architecture

## 1. End-to-End Topology

SMART SWITCH uses a Render + Supabase + Vercel cloud topology optimized for reliable real-time device control without introducing unnecessary third-party brokers:

```text
+-----------------------+       WSS (/ws/device)       +----------------------------+
| Physical SMART SWITCH | <=========================>  | Render Backend (Node/TS)   |
|  (Wi-Fi Station TLS)  |   HTTPS REST fallback        |  - deviceAuthService       |
+-----------------------+                              |  - deviceConnectionService |
           ^                                           |  - deviceHeartbeatService  |
           | BLE (Local Fallback / Provisioning)       |  - deviceCommandDelivery   |
           v                                           |  - deviceReconciliation    |
+-----------------------+       WSS (/ws/client)       |  - deviceTelemetryService  |
| Mobile App (RN/Expo)  | <=========================>  +-------------+--------------+
+-----------------------+       HTTPS REST                           |
                                                                     v
+-----------------------+       WSS (/ws/client)       +----------------------------+
| Web Dashboard (React) | <=========================>  | Supabase PostgreSQL + Auth |
+-----------------------+                              +----------------------------+
```

## 2. Protocol Selection & Rationale

- **Primary Device Cloud Transport:** Persistent **WebSocket Secure (`WSS` over TLS 443)** at `/ws/device` on the Render backend (`websocketCloudTransport` in `apps/backend/src/modules/device-cloud/transports/websocket.transport.ts`).
  - Works natively on Render alongside Express HTTP routes over standard port 443.
  - Supports bidirectional low-latency push for commands, configuration sync, heartbeats, and acknowledgements.
- **Fallback / Ingestion Channel:** Authenticated HTTPS REST endpoints (`/api/v1/...`) when short-lived cellular/embedded retries are simpler than persistent sockets.
- **Optional MQTT Adapter:** `mqttCloudTransport` (`apps/backend/src/modules/device-cloud/transports/mqtt.transport.ts`) provides pluggable topic routing (`CLOUD_TOPICS_V1`) when `MQTT_BROKER_URL` is configured, without making an external MQTT broker mandatory in default Render deployments.

## 3. Core Architectural Principles

1. **Zero Wi-Fi Password Cloud Storage:** Wi-Fi SSID/PSK credentials are transmitted exclusively over authenticated BLE (`SMART_SWITCH_WIFI_CHAR_UUID`) directly from phone to hardware and are never written to Supabase or logs.
2. **Confirmed Execution Only:** Cloud commands (`POWER_ON`, `POWER_OFF`, config updates) move to `ACKNOWLEDGED` / `EXECUTED` strictly upon signed controller feedback (`handleHardwareCommandAck` / `handleControllerSyncAck`).
3. **Offline Safety First:** `POWER_ON` commands carry policy `EXPIRE_IF_OFFLINE` so they cannot remain queued and unexpectedly turn on power hours later on reconnect.
4. **Local Autonomy Over Cloud Latency:** Once synchronized (`configuration_version`), the physical controller continues running its active automation rules safely even if Wi-Fi drops.
