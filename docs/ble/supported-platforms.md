# SUPPORTED PLATFORMS & OS PERMISSIONS — SMART SWITCH BLE

## 1. Minimum Supported OS Versions
- **Android:** Android 10 (API 29) and newer.
- **iOS:** iOS 15.0 and newer.
- **Build Target:** Expo Development Build (`expo run:android` / `expo run:ios`), not Expo Go.

## 2. Android Manifest & Runtime Permissions (`apps/mobile/app.json`)
- **Android 12+ (API 31+):** `BLUETOOTH_SCAN` and `BLUETOOTH_CONNECT` requested at runtime.
- **Android 10–11 (API 29–30):** `ACCESS_FINE_LOCATION` requested at runtime only on `< API 31` because Android OS requires location permission for BLE peripheral discovery on those versions.
- **Foreground Service Declarations:** `FOREGROUND_SERVICE` and `FOREGROUND_SERVICE_CONNECTED_DEVICE` for armed foreground sessions.

## 3. iOS `Info.plist` & Background Notes
- `NSBluetoothAlwaysUsageDescription`: Explains local BLE pairing, Wi-Fi setup, and offline charger control.
- `UIBackgroundModes`: `["bluetooth-central"]`.
- **Platform Limitation:** iOS suspends arbitrary background scanning/execution; reliable local BLE commands require foreground interaction or active BLE wake triggers while in range (never guaranteed if the user force-quits the app).
