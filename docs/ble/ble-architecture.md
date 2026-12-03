# BLE COMMUNICATION ARCHITECTURE — SMART SWITCH

## 1. Selected Library & Justification
SMART SWITCH uses **`react-native-ble-plx`** (`^3.5.1`) encapsulated exclusively inside `apps/mobile/src/modules/ble/services/` (never imported directly by UI screens):
- Supports Android (`API 29+`) and iOS (`iOS 15+`) with full TypeScript types.
- Provides GATT service/characteristic discovery, read/write-with-response, notify/indicate subscriptions, MTU negotiation, and disconnect event callbacks.
- Compatible with React Native `0.76.x` and Expo Development Builds (`expo-dev-client`). **Expo Go is not supported** because `react-native-ble-plx` requires native Android/iOS Bluetooth bindings.

## 2. Module Layout (`apps/mobile/src/modules/ble/`)
- `constants/` — Versioned 128-bit GATT UUIDs (`ble-uuids.ts`) and timing/MTU constants (`ble-protocol.ts`).
- `protocol/` — CRC32 checksum, protocol version guard, deduplicating message validator, MTU chunk encoder, and chunk reassembly decoder.
- `security/` — RFC 2104 HMAC-SHA256 (`@noble/hashes`) challenge-response auth and `expo-secure-store` session key persistence.
- `services/` — Manager, scanner, connection, discovery, command orchestration, notifications, and bounded reconnection.
- `state/` & `hooks/` — Reactive `bleStore` and `useBleScanner`, `useBleConnection`, `useBleDeviceStatus`.
