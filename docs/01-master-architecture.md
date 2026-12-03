# 01 — Master System & Application Architecture

This document covers **Sections 1 through 8** of the SMART SWITCH Master Architecture, along with the **Technology Responsibility Map**, **Proposed Directory Structure**, **System Architecture Diagram**, and **Application Communication Flow Diagram**.

---

## 1. Product Overview

**SMART SWITCH** is an end-to-end intelligent charging control ecosystem built for everyday consumers to automate and safeguard device charging.

### Core Problem Solved
Conventional chargers deliver power continuously until unplugged, keeping lithium-ion batteries at 100% state-of-charge (SoC) for hours (accelerating chemical degradation and heat stress) or offering no remote/scheduled cutoff. Basic Wi-Fi smart plugs lack phone-battery awareness, local fail-safe automation, and dual BLE/Wi-Fi resilience.

### SMART SWITCH Solution
Users plug their charger into the **SMART SWITCH Hardware Controller** and manage it via the **SMART SWITCH Mobile App (Android/iOS)** or **Web Dashboard**:

- **Battery-Threshold Automation:** Automatically turns power **ON** at a user-defined lower threshold (e.g., `20%`) and **OFF** at an upper threshold (e.g., `85%`), cycling safely until disabled.
- **Autonomous Modes:** Supports manual ON/OFF, time-of-day schedules, duration timers, and temporary boost charging.
- **Dual-Path Control:** Works **remotely over Wi-Fi + Cloud** from anywhere, and **locally over Bluetooth Low Energy (BLE)** when nearby without internet access.
- **Hardware-Enforced Safety:** Critical cutoffs, safety timers, power-restoration defaults, and electrical protections execute directly on the physical controller—independent of phone battery drain, app closure, or internet outages.

---

## 2. Functional Requirements

### 2.1 Charging Intelligence & Control
- **FR-01 Manual Power Switching:** Immediate ON/OFF toggle from Mobile (BLE or Cloud) and Web (Cloud).
- **FR-02 Automatic Threshold Charging:** Configurable `start_percent` (e.g., 10%–80%) and `stop_percent` (e.g., 50%–100%, strictly `start_percent < stop_percent - hysteresis`).
- **FR-03 Scheduled Charging:** Recurring daily/weekly time windows (e.g., Mon–Fri 22:00–06:00) stored in the cloud and synced to hardware RTC/scheduler.
- **FR-04 Duration-Based Charging:** Countdown timer mode (e.g., charge for `45 minutes`, then auto-OFF).
- **FR-05 Temporary / One-Shot Override:** Temporary charging bypass (e.g., "Charge to 100% once before travel", then revert to saved automation profile).
- **FR-06 Hardware-Local Rule Execution:** Schedules, duration timers, and max-runtime safety limits execute on the controller even when offline.

### 2.2 Device Lifecycle & Management
- **FR-07 QR-Code Onboarding:** Scan unique device QR payload to initiate ownership claim and BLE discovery.
- **FR-08 BLE Pairing & Wi-Fi Provisioning:** Establish authenticated BLE session to scan/provision home Wi-Fi SSID/credentials onto the device.
- **FR-09 Multi-Device Management:** One user account can register, rename, group, monitor, and control multiple SMART SWITCH units.
- **FR-10 Live Connectivity & State Sync:** Display online/offline status, active transport (`Wi-Fi`, `BLE`, or `Both`), relay state (`ON`/`OFF`), and active mode.
- **FR-11 Device De-registration / Factory Reset:** Securely unbind device ownership from account, revoking cloud tokens and clearing local user configuration.

### 2.3 User Account, Monitoring & History
- **FR-12 Account Lifecycle:** Email/password registration, login, email verification, password reset, and session revocation via Supabase Auth.
- **FR-13 Battery & Telemetry Visibility:** Display phone-reported battery percentage (clearly labeled as phone-sourced) and hardware-reported relay/power state.
- **FR-14 Charging History & Audit Logs:** Record session start/stop timestamps, trigger reason (`auto_threshold`, `manual`, `schedule`, `duration`, `safety_cutoff`), and command audit trail.
- **FR-15 Notifications:** Push/in-app alerts for target percentage reached, device offline, safety cutoff triggered, and firmware update availability.

---

## 3. Non-Functional Requirements

| Category | Requirement | Target / Standard |
| --- | --- | --- |
| **Safety & Fail-Safe** | Hardware must enforce safe state on boot, brownout, watchdog reset, or stale telemetry | Default relay `OFF` on power restore (configurable safe policy); max-charge hardware watchdog |
| **Latency** | Local BLE command turnaround | `< 500 ms` |
| **Latency** | Cloud WebSocket remote command turnaround | `< 1.5 s` under normal broadband |
| **Reliability** | Offline continuity | Schedules, timers, and safety limits operate with `0%` cloud dependency |
| **Security** | Transport & command integrity | TLS 1.2/1.3 (`HTTPS`/`WSS`), BLE encrypted/authenticated session, signed/nonced commands, RLS |
| **Availability** | Backend & database uptime | `>= 99.5%` target on Render + Supabase |
| **Compatibility** | Mobile OS support | Android 10+ (API 29+) and iOS 15+ |
| **Compatibility** | Web responsiveness | Desktop, tablet, and mobile viewports (Chrome, Safari, Edge, Firefox) |
| **Maintainability** | Hardware abstraction | Protocol-first HAL; zero hardcoded vendor/MCU assumptions |

---

## 4. System Architecture

SMART SWITCH follows a **4-Tier Cloud-Edge-Mobile Architecture** with an explicit **Hardware Abstraction Contract**:

1. **Client Tier:**
   - **Web App (React.js + TypeScript on Vercel):** Marketing site, authentication, cloud dashboard, device/rule management, history, and documentation.
   - **Mobile App (React Native + TypeScript on Android/iOS):** Primary controller bridging phone OS battery state, local BLE control/provisioning, and cloud REST/WSS connectivity.
2. **Backend & Realtime Tier (Node.js + Express.js on Render):**
   - **REST API Service:** Auth middleware (Supabase JWT verification), device registry, pairing validation, rule CRUD, history queries, and audit logging.
   - **Realtime Gateway (`WSS`):** Persistent bidirectional connections to Web/Mobile clients and Wi-Fi-connected SMART SWITCH devices (with a pluggable adapter interface for future `MQTTS` if fleet scale warrants it).
   - **Automation & Safety Coordinator:** Evaluates cloud-assisted rules, tracks telemetry freshness, issues versioned idempotent commands, and triggers push notifications.
3. **Data & Identity Tier (Supabase):**
   - **Supabase Auth:** Identity provider issuing JWTs (`access_token` / `refresh_token`).
   - **Supabase PostgreSQL:** Source of truth for users, devices, ownership, rules, schedules, telemetry snapshots, session history, notifications, and audit logs, protected by **Row Level Security (RLS)**.
   - **Supabase Storage:** Reserved strictly for binary assets if needed (e.g., firmware binaries, user avatars, support media).
4. **Edge Hardware Tier (Physical SMART SWITCH Controller):**
   - Hardware-independent logical controller exposing **BLE GATT** (local control & provisioning) and **Wi-Fi TLS Client** (`WSS` / optional `MQTTS`), backed by non-volatile rule storage, local RTC/monotonic timers, relay driver, and hardware safety interlocks.

### System Architecture Diagram

```mermaid
flowchart TB
    subgraph Clients["Client Tier"]
        WEB["Web App (React.js + TS on Vercel)"]
        MOB["Mobile App (React Native + TS on Android & iOS)"]
    end

    subgraph Cloud["Backend Tier (Node.js + Express.js on Render)"]
        API["REST API Controllers & Auth Middleware"]
        WS["Realtime Gateway (WSS for Clients & Devices)"]
        ENG["Automation, Command & Notification Engine"]
        HAL["Hardware-Independent Protocol Adapter"]
    end

    subgraph Data["Data & Auth Tier (Supabase Cloud)"]
        AUTH["Supabase Auth (JWT / Sessions)"]
        PG["Supabase PostgreSQL + RLS"]
        STOR["Supabase Storage (Firmware / Media Only)"]
    end

    subgraph Edge["Physical Edge Tier"]
        DEV["SMART SWITCH Controller (MCU-Agnostic HAL)"]
        PWR["AC/DC Power Switching & Safety Protection"]
    end

    WEB -->|"HTTPS REST + WSS"| API
    WEB -->|"WSS"| WS
    MOB -->|"HTTPS REST + WSS"| API
    MOB -->|"WSS"| WS
    MOB <-->|"BLE GATT (Local Control & Provisioning)"| DEV

    API --> ENG
    WS --> ENG
    ENG --> HAL
    HAL <-->|"Wi-Fi TLS (WSS / Optional MQTTS)"| DEV

    API -->|"Verify JWT / Auth"| AUTH
    API -->|"Parameterized Queries / Service Role"| PG
    ENG -->|"Persist Rules, Logs, Telemetry"| PG
    API -->|"Signed Asset URLs"| STOR

    DEV --- PWR
```

---

## 5. Frontend Architecture (Web Application)

- **Framework & Language:** React.js with strict TypeScript (`tsconfig.json` strict mode).
- **Hosting:** Vercel (edge CDN for static assets, SPA routing, environment-injected public API/Supabase URLs only—**never** service-role keys).
- **Module Boundaries:**
  - `public/`: Marketing landing page, product overview, "How SMART SWITCH Works", safety guarantees, and documentation/FAQ.
  - `auth/`: Registration, login, forgot/reset password, email verification callback.
  - `dashboard/`: Multi-device live status grid (connected via `WSS`), quick manual ON/OFF controls, active automation summary.
  - `devices/`: Device details, rename, connectivity diagnostics, automation profile editor (thresholds, schedules, duration, temporary override), charging session history, and unbind device.
  - `settings/`: Profile, password/session management, notification preferences.
- **State & Networking:**
  - Typed REST client (`fetch`/Axios wrapper with automatic JWT refresh and correlation IDs).
  - Reconnecting `WSS` client subscribed to user-scoped device state events (`device.status`, `device.command_ack`, `charging.session_update`).
- **Responsive Design:** Mobile-first CSS layout breakpoints supporting 360px phones up to desktop monitors.

---

## 6. Mobile Architecture (React Native)

- **Framework & Language:** React Native (TypeScript) targeting Android and iOS from a shared codebase, paired with native bridges where OS capabilities require it.
- **Core Architectural Layers:**
  1. **Presentation & Navigation Layer:** Auth stack + Main Tab/Stack navigation (Dashboard, Devices, Automation, History, Settings) + QR Onboarding wizard modal.
  2. **Domain & State Layer:** Synchronized device store reconciling **two transport sources** (Cloud `WSS` state and local `BLE` GATT state) using monotonic `state_version` / timestamps so stale packets never overwrite newer state.
  3. **Connectivity Abstraction (`TransportRouter`):**
     - Automatically selects `BLE` (when paired device is in Bluetooth range and internet is unavailable or user prefers local low-latency control) vs `Cloud REST/WSS` (when remote).
     - Enforces identical signed/authenticated command payloads across both paths.
  4. **Native Platform Bridges:**
     - **BLE Manager Module:** Scanning (filtered by SMART SWITCH service UUID), bonding/session key handshake, GATT read/write/notify, MTU negotiation, and Wi-Fi credential provisioning.
     - **QR Scanner Module:** Camera permission handling + strict QR payload schema validation before initiating pairing.
     - **Battery Telemetry Service (Platform-Specific):**
       - *Android:* Native Foreground Service (when SoC automation is armed) listening to `ACTION_BATTERY_CHANGED` and pushing verified SoC updates.
       - *iOS:* `UIDevice.batteryLevel` listener + BLE background wake (`bluetooth-central`) + guided `AppIntents` / Apple Shortcuts automation templates (detailed in [03-security-feasibility-and-roadmap.md](./03-security-feasibility-and-roadmap.md)).

---

## 7. Backend Architecture (Node.js + Express.js)

- **Runtime & Hosting:** Node.js LTS + Express.js + TypeScript, deployed on **Render** as a stateful-capable web service (supporting both HTTPS REST and long-lived `WSS` upgrades).
- **Layered Modular Monolith Structure:**
  - `routes/` & `controllers/`: Input validation (schema-validated request bodies), HTTP status mapping, rate limiting.
  - `middleware/`:
    - `authenticateUser`: Validates Supabase JWT signature/claims on every protected user route.
    - `authenticateDevice`: Validates device identity (device JWT / HMAC / mTLS token depending on gateway mode).
    - `requestContext`: Attaches `requestId` and structured logging.
  - `services/`:
    - `authService`, `deviceService`, `pairingService`, `automationService`, `commandService`, `historyService`, `notificationService`.
  - `gateway/`:
    - `ClientWebSocketHub`: User-scoped `WSS` channels pushing real-time device status & command ACKs to Web/Mobile.
    - `DeviceGatewayAdapter`: Hardware-independent device connection manager (`WSS` primary, optional `MQTTS` adapter) handling heartbeats, command dispatch, deduplication (`command_id`), and `expires_at` enforcement.
  - `repositories/`: Clean data-access layer communicating with Supabase PostgreSQL.

### Application Communication Flow Diagram

```mermaid
flowchart LR
    WEB["Web Client (React.js)"]
    MOB["Mobile Client (React Native)"]
    REST["Express REST API"]
    HUB["Client WSS Hub"]
    CMD["Command & Rule Engine"]
    DGW["Device Gateway Adapter"]
    DB["Supabase PostgreSQL"]
    HW["SMART SWITCH Hardware"]

    WEB -->|"1. Auth & Config (HTTPS)"| REST
    MOB -->|"1. Auth, Pairing & Telemetry (HTTPS)"| REST
    REST -->|"2. Validate & Persist"| DB
    REST -->|"3. Enqueue Command"| CMD

    CMD -->|"4. Dispatch (command_id, exp, sig)"| DGW
    DGW <-->|"5. Wi-Fi WSS / Optional MQTTS"| HW
    MOB <-->|"5b. Direct BLE GATT (Offline/Nearby)"| HW

    HW -->|"6. State & Ack"| DGW
    DGW -->|"7. Update Snapshot & History"| DB
    DGW -->|"8. Broadcast Event"| HUB
    HUB -->|"9. Live UI Sync (WSS)"| WEB
    HUB -->|"9. Live UI Sync (WSS)"| MOB
```

---

## 8. Database Architecture Overview

- **Engine:** Supabase PostgreSQL (single centralized database).
- **Access & Security Model:**
  - **Supabase Auth (`auth.users`)** manages credentials, password resets, and JWT issuance.
  - **Row Level Security (RLS)** enabled on all user-accessible tables (`devices`, `charging_rules`, `charging_schedules`, `charging_sessions`, `notifications`, etc.) so direct or proxied user queries are strictly isolated to `auth.uid() = user_id`.
  - **Express Backend** uses the Supabase Service Role key strictly server-side (stored in Render environment variables) for device-originated updates, pairing ownership transfers, and cross-table atomic transactions—after validating device authentication and user ownership in application logic.
  - **Supabase Storage** is reserved only if binary artifacts (e.g., OTA firmware images or user profile avatars) are introduced.
- Full entity design and ER diagram are documented in [04-api-and-data-model-overview.md](./04-api-and-data-model-overview.md). Actual SQL migrations are deferred to the dedicated Database Implementation Phase.

---

## 9. Complete Technology Responsibility Map

| Component | Exact Technology | Responsibilities | Explicitly Out of Scope |
| --- | --- | --- | --- |
| **Web App** | React.js, TypeScript, Vercel | Public product site, auth UI, remote dashboard, rule/schedule editor, history viewer, account settings | Direct BLE access, background phone battery reading, storing secrets |
| **Mobile App** | React Native, TypeScript, Android/iOS Native Modules | Primary UX, QR scanning, BLE pairing & local control, Wi-Fi provisioning, OS battery telemetry, notifications | Acting as sole safety cutoff authority; bypassing OS battery/power limits |
| **Backend API** | Node.js, Express.js, TypeScript, Render | JWT verification, device ownership/pairing, command signing & expiration, rule orchestration, audit logs, push trigger | Direct SQL from clients bypassing validation; storing plaintext Wi-Fi passwords |
| **Realtime Layer** | WebSocket (`WSS`) on Express (Render) | Real-time client UI updates, persistent Wi-Fi device command/telemetry channel | Unauthenticated broadcast channels |
| **Database & Auth** | Supabase PostgreSQL, Supabase Auth, RLS, Storage | User auth, relational persistence, RLS enforcement, transactional integrity | Business logic orchestration (belongs in Express/Hardware) |
| **Edge Hardware** | MCU-agnostic HAL (BLE + Wi-Fi) | Physical power switching, BLE GATT, Wi-Fi TLS, local RTC/timers, NVS rule persistence, safety watchdog | Guessing phone SoC % from USB V/I; trusting expired/unauthenticated commands |

---

## 10. Proposed Project Directory Structure

When implementation phases begin, the workspace (`d:\kumar projects\smart charger`) will be structured as a clean, type-shared monorepo:

```text
smart-charger/
├── README.md
├── docs/
│   ├── 01-master-architecture.md
│   ├── 02-communication-and-automation.md
│   ├── 03-security-feasibility-and-roadmap.md
│   └── 04-api-and-data-model-overview.md
├── packages/
│   └── shared-types/                  # Shared TS contracts (API DTOs, device protocol frames, error codes)
│       ├── package.json
│       └── src/
│           ├── protocol/              # Hardware-independent command & telemetry schemas
│           ├── api/                   # Request/Response types for Web, Mobile, Backend
│           └── domain/                # Charging modes, states, rule constraints
├── apps/
│   ├── web/                           # React.js + TypeScript (Deployed to Vercel)
│   │   ├── package.json
│   │   ├── vercel.json
│   │   └── src/
│   │       ├── pages/                 # Landing, Auth, Dashboard, DeviceDetail, Settings, Support
│   │       ├── components/
│   │       ├── services/              # REST + WSS client
│   │       └── context/
│   ├── mobile/                        # React Native + TypeScript (Android & iOS)
│   │   ├── package.json
│   │   ├── android/                   # Native Android Foreground Service & BLE permissions
│   │   ├── ios/                       # Native iOS BLE background & AppIntents bridge
│   │   └── src/
│   │       ├── screens/               # Auth, Dashboard, Pairing/QR, WiFiSetup, Automation, History
│   │       ├── transport/             # Unified BLE + Cloud transport router
│   │       ├── ble/                   # BLE GATT protocol client
│   │       ├── battery/               # Platform battery telemetry abstraction
│   │       └── services/              # Backend REST + WSS client
│   └── backend/                       # Node.js + Express.js (Deployed to Render)
│       ├── package.json
│       ├── render.yaml
│       └── src/
│           ├── config/
│           ├── middleware/            # User JWT auth, Device auth, Rate limiting, Error handler
│           ├── routes/
│           ├── controllers/
│           ├── services/              # Pairing, Automation, Command, History, Notifications
│           ├── gateway/               # WSS Client Hub & Device Gateway Adapter (WSS / MQTTS)
│           └── repositories/          # Supabase PostgreSQL data access
├── supabase/                          # Dedicated Database Phase (migrations, RLS policies, seeds)
│   └── migrations/
└── hardware-interface/                # Protocol specs & reference test vectors (no firmware yet)
    └── protocol-spec.md
```
