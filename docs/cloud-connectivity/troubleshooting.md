# Cloud Connectivity Troubleshooting & Diagnostics

## 1. Wi-Fi Provisioning Failures

- **`EMPTY_SSID` / Wrong Network:** Verify SSID uses the router's **2.4 GHz** band (`802.11 b/g/n`); 5 GHz-only SSIDs are invisible to typical embedded Wi-Fi MCUs.
- **`UNSUPPORTED_SECURITY`:** Enterprise WPA2/802.1X or captive portals (hotel/campus login pages) are unsupported; use home/office WPA/WPA2-PSK.
- **`INVALID_CREDENTIALS`:** Re-enter Wi-Fi password and retry over Bluetooth; remember passwords are never stored in the cloud, so support/backend logs cannot recover typos.
- **`BLE_DISCONNECTED` / `TIMEOUT`:** Keep smartphone within 2 meters of the SMART SWITCH, toggle OS Bluetooth if needed, or click **Reset Device Wi-Fi Credentials** (`WIFI_RESET`).

## 2. Device Joins Wi-Fi But Shows Offline / Reconnecting

- **Clock Skew > 5 min:** Ensure device NTP sync completes after DHCP before calling `/ws/device` (`INVALID_TIMESTAMP` -> HTTP 401).
- **Revoked or Unclaimed Device (`HTTP 403`):** Check `device_status` (`OWNERSHIP_REVOKED`, `SUSPENDED`) or verify user paired device via QR claim code first (`owner_id` set).
- **Rotated / Mismatched Secret (`INVALID_SIGNATURE`):** Re-pair or sync internal credentials over authenticated BLE if factory/rotated secret mismatched.

## 3. Remote Commands Expire or Show Stale Status

- **`POWER_ON` Expired Immediately:** Expected behavior when device is offline (`EXPIRE_IF_OFFLINE`) to prevent unexpected late power restoration. Wait for device `online` status or use local BLE control.
- **Dashboard Shows "Telemetry Stale (>90s)":** Last heartbeat is older than 90 seconds; check router internet uplink, DNS resolution for Render host, and Render service health (`/api/v1/health`).
- **Configuration Sync Stuck in `PENDING_SYNC`:** Trigger manual cloud reconciliation (`POST /api/v1/devices/:deviceId/cloud/reconcile`) once device comes online, or verify controller sends `AUTOMATION_ACK`.
