# Wi-Fi Provisioning Guide & State Machine

## 1. BLE-Based Credential Handover

Wi-Fi onboarding runs directly between the React Native mobile app and the physical SMART SWITCH controller over an already-authenticated BLE link (`apps/mobile/src/services/wifiProvisioningService.ts`):

1. Mobile authenticates to the SMART SWITCH controller over BLE (Prompt 7).
2. Mobile collects 2.4 GHz Wi-Fi credentials (`ssid`, `password`, optional security selector) on `WifiProvisioningScreen` (`apps/mobile/src/screens/DeviceAndPairingScreens.tsx`).
3. `wifiProvisioningService.provisionWifi()` encodes a compact JSON frame (`{ type: "WIFI_PROVISION", ssid, psk, security }`) and writes Base64 UTF-8 to `SMART_SWITCH_WIFI_CHAR_UUID` (`7b4c0003-8f3d-4a91-9e12-1b6a9d22c001`).
4. Mobile never persists PSKs to AsyncStorage, SecureStore, URL query parameters, analytics, or backend APIs.

## 2. State Machine

- `IDLE`: Ready to configure Wi-Fi or after `WIFI_RESET`.
- `SENDING_CREDENTIALS`: Writing encrypted/authenticated BLE GATT characteristic.
- `AWAITING_DEVICE_WIFI_CHECK`: Credentials accepted by BLE peripheral; controller attempting local DHCP/Wi-Fi association.
- `WIFI_CONNECTED_CONNECTING_CLOUD`: Local Wi-Fi joined; resolving DNS / opening TLS `/ws/device`.
- `CONNECTED`: Controller registered an active authenticated cloud session.
- `CANCELLED`: User aborted via `AbortController` before BLE write completed.
- `TIMEOUT`: No BLE GATT response within `DEFAULT_WIFI_PROVISION_TIMEOUT_MS` (`15000 ms`).
- `FAILED`: Validation, security, or connection error.

## 3. Error Classification & User Actions

| Error Code | Cause | UI / Recovery Action |
|---|---|---|
| `EMPTY_SSID` | Blank Wi-Fi SSID | Prompt user to enter 2.4 GHz SSID |
| `BLE_DISCONNECTED` | Phone lost BLE connection | Reconnect via Bluetooth screen first |
| `UNSUPPORTED_SECURITY` | Enterprise 802.1X / incompatible WPA3-only | Inform user SMART SWITCH requires 2.4 GHz WPA/WPA2-PSK |
| `INVALID_CREDENTIALS` | Wrong PSK reported by controller | Prompt password re-entry |
| `NETWORK_UNAVAILABLE` | SSID not visible on 2.4 GHz band | Check router 2.4 GHz band and proximity |
| `TIMEOUT` / `CANCELLED` | Slow BLE or user cancelled | Offer one-tap retry |

## 4. Credential Wipe / Reset

Calling `wifiProvisioningService.resetWifiCredentials()` sends `{ type: "WIFI_RESET" }` over BLE so users can clear stored SSID/PSK before moving routers or transferring ownership without sacrificing local BLE control.
