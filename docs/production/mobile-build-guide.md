# Mobile App Build & Release Guide (Android & iOS / Expo)

## 1. App Configuration (`apps/mobile/app.json`)

- **Scheme:** `smartswitch://` (supports deep links from push alerts & notifications)
- **Android Package:** `com.smartswitch.app`
  - Permissions: `CAMERA`, `BLUETOOTH_SCAN`, `BLUETOOTH_CONNECT`, `ACCESS_FINE_LOCATION`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_CONNECTED_DEVICE`
- **iOS Bundle ID:** `com.smartswitch.app`
  - `Info.plist` keys: `NSCameraUsageDescription`, `NSBluetoothAlwaysUsageDescription`, `UIBackgroundModes: ["bluetooth-central"]`

## 2. Environment Variables (`apps/mobile/.env.example`)

Configure via EAS Build profiles (`development`, `preview`, `production`):
- `EXPO_PUBLIC_API_BASE_URL=https://<your-render-backend>.onrender.com`
- `EXPO_PUBLIC_WS_URL=wss://<your-render-backend>.onrender.com`
- `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY`

## 3. Native Dev Client & Store Builds

Because `react-native-ble-plx`, `expo-camera`, and `expo-battery` require native modules, Expo Go cannot run hardware BLE scanning:
```bash
cd apps/mobile
npx expo prebuild
npx expo run:android   # Physical Android device via USB debugging
npx expo run:ios       # Physical iPhone via Xcode
```
For production releases, configure Android Keystore + FCMv1 credentials and Apple Distribution Certificate + APNs `.p8` key inside EAS credentials before running `eas build`.
