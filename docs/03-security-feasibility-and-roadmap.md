# 03 — Security, Technical Feasibility, Reliability & Implementation Roadmap

This document covers **Sections 15 through 20** of the SMART SWITCH Master Architecture, plus the **Feature Dependency Map**, **Identified Technical Risks**, **OS Limitations Summary**, and **Phased Implementation Order**.

---

## 15. Security & Electrical Safety Architecture

SMART SWITCH controls physical electrical power. Cybersecurity failures or software hangs can create fire, thermal, or battery hazards. Therefore, **security and safety are enforced across three independent boundaries**, with the physical controller acting as the final safety authority.

### 15.1 Cybersecurity Controls
| Threat / Requirement | Architectural Control |
| --- | --- |
| **Device Identity & Provisioning** | Each unit is factory-provisioned with a unique `device_id`, cryptographic identity key/secret, and hashed QR `claim_code`. No shared default passwords. |
| **Authenticated Commands** | Every command over `WSS` or `BLE` carries `command_id`, `timestamp_ms`, `expires_at_ms`, `nonce`, and cryptographic signature (`HMAC-SHA256` or `ECDSA`). |
| **Replay & Duplicate Protection** | Devices maintain a sliding deduplication window of recent `command_id`/`nonce` values and reject commands older than `expires_at_ms` (e.g., 30s for toggles). |
| **Encrypted Transport** | Cloud links mandate TLS 1.2/1.3 (`HTTPS`/`WSS`) with server certificate verification. Local BLE uses authenticated ECDH/session-key encryption above GATT. |
| **Credential Protection** | User JWTs stored in OS Keychain / Android Keystore (`SecureStore`). Wi-Fi PSKs exist only on device NVS and are **never** persisted in Supabase or logs. Supabase Service Role key exists only in Render server env vars. |
| **Authorization & Ownership** | Express validates Supabase JWT (`sub`) + `devices.user_id` ownership on every route; Supabase RLS enforces tenant isolation at the database layer. |
| **Secure OTA Firmware Planning** | Future firmware updates will use signed firmware binaries (RSA/ECDSA image verification in hardware bootloader), SHA-256 checksums, staged rollout channels, and dual-partition A/B rollback if boot self-test fails. |

### 15.2 Electrical Safety & Hardware Reliability Controls
- **Safe Default & Power Restoration State:** Upon cold boot, brownout, or AC mains restoration, the relay defaults to **`OFF`** (safe state) unless the user explicitly configures a safe resume policy for an active hardware-verified schedule.
- **Hardware Watchdog (WDT):** An independent MCU/external watchdog resets the controller if firmware stalls and ensures the relay opens (`OFF`) during fault recovery.
- **Max Continuous ON Safety Ceiling:** Even if a user forgets a manual ON or loses connectivity, hardware enforces a configurable maximum continuous ON limit (e.g., 4–8 hours hard ceiling).
- **Electrical Isolation & Protection (Hardware Requirement):** Physical design must mandate galvanic isolation between mains AC and low-voltage logic (optocoupler/isolated PSU), thermal cutoff fuse, overcurrent protection (resettable fuse / shunt monitoring), and surge/varistor protection.
- **Never Bypass Phone Protections:** SMART SWITCH acts strictly upstream as a power supply gate; it **never** attempts to override the smartphone's internal PMIC, BMS, thermal throttling, or OS battery health limits.

---

## 16. Error Handling Strategy

| Failure Scenario | System Behaviour & Recovery |
| --- | --- |
| **Internet / Wi-Fi Outage** | Hardware keeps executing saved schedules, duration timers, and safety ceilings locally. Mobile automatically switches to **BLE** when in range. |
| **BLE Disconnection / Out of Range** | Mobile routes commands seamlessly via **Cloud (`HTTPS`/`WSS`)** if internet is available; otherwise displays clear offline state without faking success. |
| **Stale or Invalid Phone Battery Reading** | Readings `<0%`, `>100%`, or older than `stale_telemetry_timeout` are rejected. If charging is active in `AUTO_SOC` and telemetry stops arriving, hardware trips `safety_stale_cutoff` -> `OFF` and notifies user. |
| **Command Timeout / Unacknowledged** | Backend waits for device `ACK` (e.g., 5s). If offline, marks command `EXPIRED` (for instant toggles) or `PENDING_SYNC` (for rule updates) and updates UI honestly. |
| **Conflicting BLE + Cloud Commands** | Resolved via monotonic `state_seq` and server/hardware timestamps; last valid authenticated command wins and broadcasts the authoritative state to all clients. |
| **Cloud Backend Restart / Reconnect** | Devices and clients use exponential backoff with jitter (`1s -> 2s -> 4s ... max 60s`) to avoid thundering-herd reconnect storms on Render. |

---

## 17. Deployment Architecture

| Component | Platform | Deployment & Environment Strategy |
| --- | --- | --- |
| **Web Frontend** | **Vercel** | Production (`main`) + Preview PR deployments. Env vars: `VITE_API_URL`, `VITE_WS_URL`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (public only). |
| **Backend API + WSS** | **Render** | Node.js Web Service with health check (`/health`), auto-TLS, persistent WebSocket support. Env vars: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `JWT_SECRET`, `DEVICE_MASTER_HMAC_KEY`, `PUSH_PROVIDER_KEYS`. |
| **Database & Auth** | **Supabase Cloud** | Managed PostgreSQL + Auth + RLS + Storage (if needed). Separate `dev` and `prod` Supabase projects; schema managed via versioned SQL migrations. |
| **Mobile App** | **Google Play & Apple App Store** | React Native release builds signed via EAS/Fastlane or native Gradle/Xcode CI; environment configs separated for `staging` vs `production`. |

---

## 18. External Dependencies (Strict Stack Adherence)

- **Core Platforms:** Vercel (Web), Render (Backend), Supabase (PostgreSQL, Auth, RLS, Storage), Google Firebase Cloud Messaging / Apple APNs (for push notifications—standard mobile OS push delivery).
- **Allowed Key Libraries (to be installed in implementation phases):**
  - Web: `react`, `react-router-dom`, `@supabase/supabase-js`, schema validator (`zod`).
  - Mobile: `react-native`, `react-native-ble-plx` (or equivalent maintained BLE library), camera/QR scanner (`react-native-vision-camera`), `react-native-keychain` / `expo-secure-store`, native Android/iOS battery modules.
  - Backend: `express`, `ws`, `@supabase/supabase-js`, `pg` (or Supabase client), `zod`, `helmet`, `express-rate-limit`, `pino` (structured logging).
- No alternate databases (MongoDB, Redis-required core state, Firebase Firestore) or competing deployment platforms are introduced.

---

## 19. Technical Limitations & Critical Feasibility Analysis

This section directly addresses OS and physical realities so SMART SWITCH does **not** overpromise impossible behavior.

### 19.1 Hardware Cannot Infer Smartphone Battery % from USB Voltage/Current
- **Physical Reality:** Measuring USB bus voltage (`5V/9V/15V/20V` via USB-PD) or current (`0A–5A`) **cannot** determine a phone's State of Charge (`SoC %`).
- **Why:**
  1. Screen brightness, 5G/CPU load, and thermal throttling alter current draw independently of battery %.
  2. Different phones have vastly different battery capacities and CC/CV taper curves.
  3. **Crucially:** When SMART SWITCH cuts power **OFF** at `85%`, current drops to `0.00 A`. The hardware is electrically blind while the phone discharges from `85%` down to `20%`.
- **Engineering Conclusion:** Exact `%`-based automation **must** receive phone-reported SoC (`phone_soc`) from the smartphone OS—never guessed by hardware V/I sensors.

### 19.2 Android Battery Monitoring & Background Execution
- **Capability:** Android exposes exact integer battery % via `BatteryManager` (`ACTION_BATTERY_CHANGED` / `BATTERY_PROPERTY_CAPACITY`).
- **Limitation:** Android Doze Mode, App Standby, and aggressive OEM killers (Xiaomi, Samsung, Oppo, Vivo, OnePlus) terminate normal background timers, and `WorkManager` has a 15-minute minimum periodic interval (too coarse for exact cutoffs).
- **Reliable Architecture:**
  - When `AUTO_SOC` mode is armed, the app starts a **Foreground Service** (showing a transparent persistent notification: *"SMART SWITCH active — monitoring battery for 20%–85% automation"*, compliant with Android 14+ foreground service types).
  - The service listens to OS battery change broadcasts with zero polling overhead and pushes threshold crossings immediately via BLE or Cloud.

### 19.3 iOS Battery Monitoring & Background Execution (Highest Technical Risk)
- **Capability:** `UIDevice.current.isBatteryMonitoringEnabled = true` provides `batteryLevel` (note: iOS may report in rounded increments such as `1%` or `5%` depending on device/OS behavior).
- **Severe Limitation:** iOS **does not allow** third-party apps to run continuous background services or reliably monitor `batteryLevelDidChangeNotification` while suspended/unplugged. `BGAppRefreshTask` fires opportunistically (often hours apart) and **cannot** guarantee waking up right at `20%` or `85%`. If the user swipes the app closed, iOS blocks background execution entirely.
- **Reliable Multi-Layered iOS Architecture:**
  1. **BLE Background Wake (`bluetooth-central`):** When paired hardware is in BLE range and maintains a connection, periodic BLE notifications from the switch can briefly wake the iOS app in the background so it reads `UIDevice.batteryLevel` and reports SoC back (works unless user force-quits the app).
  2. **iOS Shortcuts / AppIntents Integration (Most Reliable Unattended iOS Solution):** iOS natively executes **Personal Automations** in Apple Shortcuts for `"Battery Level rises above X%"` and `"Battery Level falls below Y%"` even when our app is completely closed. SMART SWITCH will expose signed **App Intents** + a 1-tap setup guide so iOS users get 100% reliable OS-level triggers at `20%` and `85%`.
  3. **Active Overnight/Foreground Mode + Live Activities:** When open or charging actively, real-time monitoring works normally; if telemetry stops, hardware **stale-telemetry safety cutoff** protects the battery.

### 19.4 Summary Matrix: What Works Offline / Background?

| Feature | Android (App Backgrounded w/ FG Service) | iOS (Backgrounded) | Hardware Alone (Phone Dead / App Closed) |
| --- | --- | --- | --- |
| **Manual ON / OFF** | Yes (BLE / Cloud) | Yes (BLE / Cloud when opened or via Widget/Intent) | Physical button on hardware |
| **Scheduled Charging** | Yes (Synced to HW) | Yes (Synced to HW) | **Yes (100% Autonomous)** |
| **Duration Timer** | Yes (Synced to HW) | Yes (Synced to HW) | **Yes (100% Autonomous)** |
| **Auto Start/Stop % (`20%–85%`)** | **Yes** (Foreground Service) | **Conditional** (BLE-wake if in range + not force-quit, OR **reliable via iOS Shortcuts AppIntent**) | **No** (Requires phone SoC telemetry; falls back to safety timer) |

---

## 20. Future Hardware Integration Requirements (HAL Contract)

When selecting/designing the physical controller in the hardware phase, it must satisfy:
1. **Dual Radio:** BLE 5.0+ (GATT peripheral) + 2.4 GHz Wi-Fi (`WPA2/WPA3`) with TLS 1.2/1.3 hardware crypto acceleration.
2. **Power Switching Element:** Zero-crossing AC relay or rated DC MOSFET stage with flyback/snubber protection, rated for commercial continuous load + surge margin.
3. **Non-Volatile Storage (NVS/Flash):** Encrypted storage for Wi-Fi credentials, device identity keys, active rule profile, and schedules across power loss.
4. **Timekeeping:** NTP client + monotonic uptime counter (optional battery-backed RTC for offline schedule accuracy across multi-hour outages).
5. **Physical Button & Status LED:** Single-button manual toggle + long-press factory reset (to release ownership/re-enter pairing mode); clear LED states (Offline, Pairing, Connected, Charging ON, Fault).
6. **Safety Hardware:** Hardware watchdog timer, thermal sensor/cutoff, overcurrent detection, and isolated power supply.

---

## 21. Feature Dependency Map

```mermaid
flowchart TD
    DB["Phase 2: Supabase DB Schema & RLS"] --> AUTH["Phase 3: Auth & Express Core API"]
    PROTO["Shared Protocol & TS Types"] --> AUTH
    AUTH --> WEB_CORE["Phase 4: Web App (Landing, Auth, Dashboard)"]
    AUTH --> MOB_CORE["Phase 5: Mobile App (Auth, Dashboard, Cloud Control)"]
    AUTH --> DGW["Phase 6: Backend WSS Device Gateway & Rule Engine"]
    DGW --> BLE_QR["Phase 7: Mobile QR Pairing, BLE & Wi-Fi Provisioning"]
    MOB_CORE --> BLE_QR
    DGW --> AUTO["Phase 8: Battery Telemetry & Automation (Android FG + iOS AppIntents)"]
    BLE_QR --> AUTO
    AUTO --> HW["Phase 9: Physical Hardware Firmware Integration & E2E Safety QA"]
```

---

## 22. Identified Technical Risks

| ID | Risk | Likelihood | Impact | Mitigation |
| --- | --- | --- | --- | --- |
| **R-01** | iOS kills background monitoring, missing `85%` cutoff | **High** | **High** | Provide iOS Shortcuts `AppIntents` automation + BLE wake + mandatory hardware `max_on` & `stale_telemetry` safety cutoffs. |
| **R-02** | Aggressive Android OEMs kill Foreground Service | **Medium** | **Medium** | Use proper `connectedDevice` foreground service type, user battery-optimization guidance, and hardware fallback timers. |
| **R-03** | BLE vs Cloud split-brain state overwrites UI | **Medium** | **Low** | Monotonic `state_seq` + server reconciliation endpoint on every reconnect. |
| **R-04** | Unauthorized QR hijack of an already-owned device | **Low** | **High** | Require physical factory-reset state on hardware + hashed `claim_code` + backend ownership lock. |
| **R-05** | Render free/starter instance spin-down drops `WSS` | **Medium** | **High** | Production deployment must use an always-on Render tier (no sleep) + client/device exponential backoff reconnect. |
| **R-06** | Hardware clock drift offline causes schedule shift | **Medium** | **Low** | Sync NTP on every Wi-Fi connect; sync phone UTC time during BLE sessions. |

---

## 23. Phased Implementation Order (Roadmap)

1. **Phase 1 (Current — Complete):** Product understanding, feasibility verification, and Master Architecture documentation.
2. **Phase 2 — Monorepo & Database Foundation:** Initialize workspace, `packages/shared-types`, Supabase project, PostgreSQL schema migrations, and RLS policies.
3. **Phase 3 — Backend Core API & Auth:** Express.js service on Render, Supabase JWT verification, user/device CRUD, pairing claim logic, and audit logging.
4. **Phase 4 — Web Application:** React.js + TypeScript on Vercel (landing page, auth, remote dashboard, rule/schedule management, history, support).
5. **Phase 5 — Backend Realtime Gateway & Rule Engine:** `WSS` hubs (clients + hardware-independent device gateway), command signing/expiration, telemetry validation, and hardware simulator test harness (strictly for automated integration testing of the protocol).
6. **Phase 6 — Mobile Core & Cloud Control:** React Native TypeScript app (auth, dashboard, remote switching, notifications, charging history).
7. **Phase 7 — Mobile QR, BLE & Wi-Fi Provisioning:** Camera QR scanner, BLE GATT client, encrypted Wi-Fi provisioning, and dual BLE/Cloud transport router.
8. **Phase 8 — Platform Battery Telemetry & Automation:** Android Foreground Service, iOS BLE-wake + `AppIntents`/Shortcuts templates, stale-telemetry safety integration.
9. **Phase 9 — Physical Hardware Integration & Safety Certification:** Connect real MCU firmware to the HAL contract, run electrical safety/watchdog/offline fault testing, and launch.
