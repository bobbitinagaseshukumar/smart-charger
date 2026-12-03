# 02 — Device Communication, Pairing, Authentication & Automation Flows

This document covers **Sections 9 through 14** of the SMART SWITCH Master Architecture, including the **Device Pairing Sequence Diagram** and **Charging Automation Sequence Diagram**.

---

## 9. Device Communication Architecture (Hardware-Independent)

Because the final microcontroller (MCU) and PCB vendor have not yet been locked, SMART SWITCH defines a **Hardware-Independent Transport & Protocol Abstraction Layer**. Any compliant controller (e.g., ESP32-class, nRF + Wi-Fi co-processor, or dual-radio SoC) can integrate cleanly without rewriting Mobile, Web, or Backend logic.

### 9.1 Transport-Agnostic Protocol Envelope
Every command and telemetry message—whether over **BLE GATT** or **Wi-Fi (`WSS` / `MQTTS`)**—uses the same canonical schema:

```json
{
  "version": 1,
  "message_type": "COMMAND | ACK | TELEMETRY | RULE_SYNC | EVENT",
  "message_id": "uuid-v4",
  "device_id": "sw_01J...",
  "timestamp_ms": 1733213260000,
  "expires_at_ms": 1733213290000,
  "nonce": "random-128bit-hex",
  "payload": {},
  "signature": "hmac-sha256-or-ecdsa"
}
```

Key protocol invariants:
- **Idempotency & Replay Prevention:** Devices cache recent `(message_id, nonce)` pairs within the `expires_at_ms` window and reject duplicates or expired commands.
- **Monotonic State Versioning:** Every device state report carries an incrementing `state_seq` so the Backend, Web, and Mobile apps resolve BLE-vs-Cloud race conditions deterministically.
- **No Cloud-Only Safety Dependence:** Rule payloads pushed to the device include `max_continuous_on_sec` and `stale_telemetry_timeout_sec` enforced locally by hardware.

### 9.2 Transport Evaluation: WebSocket (`WSS`) vs. MQTT (`MQTTS`)
- **Primary Launch Transport (`WSS` over TLS 1.2/1.3):**
  - Runs directly inside the Node.js + Express.js backend on **Render** over standard HTTPS port `443`.
  - Avoids operating/paying for a separate always-on MQTT broker during initial commercial rollout while keeping deployment unified and observable.
- **Optional Future Scale Transport (`MQTTS`):**
  - **When justified:** If fleet size exceeds single-node socket limits (`>10k` concurrent devices) or if the selected MCU firmware heavily prefers lightweight MQTT (`esp-mqtt` / broker-native Last Will & Testament offline detection and QoS 1 persistent sessions).
  - **Zero-Disruption Path:** The Backend isolates transport behind a `DeviceGatewayAdapter` interface (`sendCommand`, `onTelemetry`, `onConnectionChange`). Adding a managed `MQTTS` broker (e.g., EMQX/HiveMQ) requires implementing one adapter without altering REST APIs, DB schemas, or client apps.

---

## 10. Bluetooth Low Energy (BLE) Communication Flow

BLE serves **two distinct roles**: (1) initial onboarding & Wi-Fi provisioning, and (2) nearby offline control when internet/Wi-Fi is unavailable.

### 10.1 Logical GATT Profile (Hardware-Independent Contract)

| Characteristic | Properties | Purpose |
| --- | --- | --- |
| `Device Info` | Read | Model, firmware version, hardware capabilities bitmap, device public ID |
| `Auth / Session Challenge` | Write, Notify | Ephemeral ECDH key exchange + challenge-response using provisioned pairing secret |
| `Wi-Fi Provisioning` | Write, Notify | Scan trigger, encrypted SSID/PSK write, Wi-Fi connection status (`CONNECTING`, `CONNECTED`, `AUTH_FAIL`) |
| `Control & Rule Sync` | Write (Authenticated) | Encrypted/signed commands (`POWER_ON`, `POWER_OFF`, `SET_MODE`, `SYNC_RULES`, `PHONE_SOC_UPDATE`) |
| `State & Telemetry` | Read, Notify | Relay state, active mode, `state_seq`, fault flags, local timer remaining |

### 10.2 BLE Session Flow
1. Mobile app scans for SMART SWITCH BLE Service UUID (filtered by `device_id` prefix from QR or owned device list).
2. App connects and reads `Device Info`, then performs **challenge-response authentication** against `Auth / Session Challenge` using a per-device BLE session secret issued by the backend during pairing (prevents any random nearby phone from toggling the switch).
3. Once authenticated, Mobile sends signed commands or phone SoC updates over `Control & Rule Sync` and subscribes to `State & Telemetry` notifications.
4. When internet returns on Mobile, any state changes observed via BLE (`state_seq`) are reconciled with the Backend so Web and Cloud views stay accurate.

---

## 11. Wi-Fi Communication Flow

Wi-Fi provides **always-available remote management** from anywhere via the Render cloud backend.

1. **Provisioning:** User enters home Wi-Fi SSID & password in the Mobile App (sent exclusively over the encrypted BLE session—never logged in plaintext on backend/DB).
2. **Association & Time Sync:** Hardware connects to router (`DHCP`), resolves backend TLS endpoint, syncs UTC time via NTP (falling back to signed server timestamp in handshake), and connects over `WSS` (`wss://api.smartswitch.../device-ws`).
3. **Device Authentication:** Device presents `device_id` + hardware credential (device secret HMAC challenge or client certificate) and verifies server TLS certificate pin/CA.
4. **Heartbeat & Telemetry:** Device sends periodic lightweight heartbeats (e.g., every 30s) and immediate event pushes whenever relay state, fault status, or local timer state changes.
5. **Remote Command Execution:**
   - User clicks ON/OFF or updates a rule on Web or remote Mobile.
   - Express backend verifies user JWT & device ownership, creates a `command_id` with `expires_at` (e.g., 30s for manual toggle, longer queued sync for rule updates), signs the envelope, and sends it via `WSS`.
   - Hardware validates signature, timestamp, and safety interlocks, actuates the relay, and replies with `ACK` + updated `state_seq`.
   - Backend persists the ACK/audit log and broadcasts the update to all active Web/Mobile sessions via `ClientWebSocketHub`.

---

## 12. QR Pairing Flow

QR pairing guarantees that **only the physical possessor** of a SMART SWITCH can claim it and prevents unauthorized hijack.

### 12.1 QR Payload Format
Printed on the hardware label (and optionally an internal NFC/backup tag):
- `v`: Protocol version (`1`)
- `pid`: Public Device ID (`sw_...`)
- `pk` / `claim_code`: High-entropy cryptographic claim token / public key fingerprint (never a weak sequential serial number)
- `ble_name`: Expected BLE advertising identifier

### 12.2 Device Pairing Sequence Diagram

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant Mobile as Mobile App (React Native)
    participant API as Express Backend (Render)
    participant DB as Supabase PostgreSQL
    participant Dev as SMART SWITCH Hardware

    User->>Mobile: Tap "Add Device" & Scan QR Code
    Mobile->>Mobile: Validate QR schema (pid, claim_code)
    Mobile->>API: POST /api/devices/pairing/claim-intent (JWT, pid, claim_code)
    API->>DB: Verify device exists, unclaimed (or reset), & claim_code hash matches
    DB-->>API: Device eligible
    API-->>Mobile: Short-lived Pairing Session Token + BLE Session Key

    Mobile->>Dev: BLE Connect & Challenge-Response (Pairing Token)
    Dev->>Dev: Verify pairing state (pairing button/factory-unclaimed mode)
    Dev-->>Mobile: BLE Authenticated + Device Nonce/Signature

    Mobile->>API: POST /api/devices/pairing/confirm (pid, device_proof)
    API->>DB: Atomically bind user_id -> device_id & store device auth key
    API-->>Mobile: Ownership Confirmed + Device Cloud Credentials/Provisioning Ack

    User->>Mobile: Select Wi-Fi SSID & Enter Password
    Mobile->>Dev: BLE Encrypted Write (Wi-Fi SSID, PSK, Cloud WSS Endpoint)
    Dev->>Dev: Connect Wi-Fi -> TLS WSS Connect to Backend
    Dev->>API: WSS Device Hello (device_id, auth_proof)
    API->>DB: Mark device online & sync initial default rules
    API-->>Mobile: WSS Event: device.online + ready
```

**Anti-Hijack Safeguards:**
- A previously claimed device **cannot** be re-claimed by scanning its QR code unless the current owner explicitly unbinds it or the user performs a physical hardware factory reset (e.g., holding the physical button for 5–10 seconds).
- `claim_code` is stored only as a cryptographic hash in Supabase PostgreSQL.

---

## 13. Authentication Flow

1. **User Registration & Login:**
   - Web and Mobile authenticate directly against **Supabase Auth** (HTTPS) using email/password (with email verification and password recovery flows).
   - Supabase returns a short-lived `access_token` (JWT) and rotating `refresh_token` (stored in `SecureStore` / Keychain / EncryptedSharedPreferences on Mobile; secure memory/session handling on Web).
2. **Backend API Authorization:**
   - Every REST request and `WSS` client handshake includes `Authorization: Bearer <supabase_jwt>`.
   - Express middleware verifies the JWT signature and expiration, extracts `user_id` (`sub`), and verifies resource ownership (`user_id` matches `devices.user_id`) before executing any action.
3. **Password Recovery & Session Revocation:**
   - Password reset uses Supabase Auth secure recovery links/tokens.
   - Logging out or revoking sessions invalidates refresh tokens; short JWT lifetimes minimize exposure.
4. **Device Authentication (Separate Identity Plane):**
   - Devices **never** receive user passwords or user JWTs.
   - Devices authenticate with unique per-device credentials (`device_id` + asymmetric keypair or provisioned high-entropy device secret) bound strictly to that hardware unit.

---

## 14. Charging Automation Flow

SMART SWITCH cleanly separates **Cloud/Phone-Assisted SoC Automation** from **Hardware-Autonomous Time/Duration/Safety Execution**.

### 14.1 Supported Modes & Precedence
1. **Safety Interlock (Highest Priority — Hardware):** Overcurrent, over-temperature, stale-telemetry timeout, max continuous runtime exceeded -> Force `OFF`.
2. **Manual Override (`MANUAL_ON` / `MANUAL_OFF`):** Immediate user override; optional auto-expiry back to `AUTO` if user chooses "Temporary Charge".
3. **Duration Timer (`DURATION`):** Countdown `N` minutes on hardware monotonic clock -> Force `OFF` when elapsed.
4. **Scheduled Charging (`SCHEDULE`):** Recurring UTC/timezone-offset windows stored in hardware NVS -> `ON` inside window, `OFF` outside (unless paired with SoC stop ceiling).
5. **Automatic Threshold (`AUTO_SOC`):** Uses `start_percent` (e.g., `20%`), `stop_percent` (e.g., `85%`), and minimum hysteresis (e.g., `>= 5%` gap).

### 14.2 Stale-Reading & Hysteresis Protections
- **Hysteresis:** Once `stop_percent` (`85%`) is reached and power cuts OFF, charging does **not** resume at `84%`; it remains OFF until battery drops to `<= start_percent` (`20%`).
- **Stale Telemetry Guard:** If the phone stops sending battery updates while charging in `AUTO_SOC` mode (e.g., phone died, app force-killed on iOS, or BLE/Wi-Fi lost for `> stale_timeout`, e.g., 15–20 min), the hardware does **not** stay ON forever—it triggers a safe cutoff (or configurable fallback timer) and logs `safety_stale_cutoff`.
- **Invalid Reading Rejection:** Out-of-range (`<0` or `>100`), negative timestamp drift, or sudden impossible jumps are rejected by both backend and hardware validators.

### 14.3 Charging Automation Sequence Diagram

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant Phone as Phone OS Battery + Mobile App
    participant Cloud as Express Rule Engine + DB
    participant Dev as SMART SWITCH Hardware

    User->>Phone: Configure Auto Mode (Start 20%, Stop 85%)
    Phone->>Cloud: PUT /api/devices/:id/rules (start=20, stop=85, stale_timeout=900s)
    Cloud->>DB: Persist versioned rule & validate (start < stop - 5)
    Cloud->>Dev: Push Rule Profile (WSS) / Mobile syncs via BLE
    Dev->>Dev: Store rule & safety timers in Non-Volatile Storage

    Note over Phone,Dev: Phone discharging (85% -> 20%)
    Phone->>Cloud: Telemetry Update (phone_soc=20%, ts, source=android_fg / ios_shortcut)
    Cloud->>Cloud: Validate freshness & rule match (20 <= start_percent)
    Cloud->>Dev: Signed Command: POWER_ON (reason=auto_start, max_on=14400s)
    Dev->>Dev: Verify signature, non-duplicate, safety OK -> Relay ON
    Dev-->>Cloud: ACK + State (relay=ON, state_seq=42)
    Cloud-->>Phone: WSS Event: Charging Started (20%)

    Note over Phone,Dev: Phone charging (20% -> 85%)
    loop Every SoC change or heartbeat interval
        Phone->>Dev: Telemetry (BLE if nearby) or via Cloud WSS (phone_soc=65%..85%)
        Dev->>Dev: Reset stale_telemetry_watchdog
    end

    Phone->>Cloud: Telemetry Update (phone_soc=85%)
    Cloud->>Dev: Signed Command: POWER_OFF (reason=auto_stop)
    Dev->>Dev: Relay OFF (latch hysteresis: wait until <= 20%)
    Dev-->>Cloud: ACK + State (relay=OFF, state_seq=43)
    Cloud->>DB: Close charging_session record & trigger notification
    Cloud-->>Phone: Push / WSS: Target 85% Reached — Charging Stopped

    Note over Dev: Fallback if Phone/Cloud goes silent mid-charge
    Dev->>Dev: stale_telemetry_watchdog expires -> Force Relay OFF (reason=safety_stale_cutoff)
```
