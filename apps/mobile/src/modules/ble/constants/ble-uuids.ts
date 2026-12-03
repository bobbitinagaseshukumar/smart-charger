/**
 * Versioned SMART SWITCH Custom 128-bit BLE GATT Service & Characteristics (v1).
 * Generated exclusively under vendor UUID namespace 7b4c00xx-8f2a-4c11-9d10-5a2e3f010000
 * (never reuses Bluetooth SIG 0x0000xxxx-0000-1000-8000-00805f9b34fb reserved UUIDs).
 */
export const BLE_GATT_VERSION = 1 as const;

export const BLE_SERVICE_UUID = '7b4c0001-8f2a-4c11-9d10-5a2e3f010000';

export const BLE_CHARACTERISTICS = {
  DEVICE_INFO: '7b4c0010-8f2a-4c11-9d10-5a2e3f010000',           // Read (Public hardware metadata)
  DEVICE_IDENTITY: '7b4c0011-8f2a-4c11-9d10-5a2e3f010000',       // Read (sw_ identifier)
  AUTH_CHALLENGE: '7b4c0012-8f2a-4c11-9d10-5a2e3f010000',        // Read / Notify (Fresh nonce challenge)
  AUTH_RESPONSE: '7b4c0013-8f2a-4c11-9d10-5a2e3f010000',         // Write (Signed HMAC challenge response)
  WIFI_PROVISIONING: '7b4c0003-8f2a-4c11-9d10-5a2e3f010000',     // Write / Notify (Encrypted Wi-Fi setup)
  COMMAND_REQUEST: '7b4c0014-8f2a-4c11-9d10-5a2e3f010000',       // Write (Authenticated commands & chunks)
  COMMAND_RESPONSE: '7b4c0015-8f2a-4c11-9d10-5a2e3f010000',      // Notify / Indicate (ACK & execution result)
  DEVICE_STATUS: '7b4c0016-8f2a-4c11-9d10-5a2e3f010000',         // Read / Notify (Relay & mode snapshot)
  TELEMETRY_NOTIFY: '7b4c0017-8f2a-4c11-9d10-5a2e3f010000',      // Notify (V, I, temp, uptime)
  AUTOMATION_CONFIG: '7b4c0018-8f2a-4c11-9d10-5a2e3f010000',     // Write (Versioned automation rules)
  CONFIG_ACK: '7b4c0019-8f2a-4c11-9d10-5a2e3f010000',            // Indicate (Applied version confirmation)
  SAFETY_FAULT_STATUS: '7b4c001a-8f2a-4c11-9d10-5a2e3f010000',   // Read / Indicate (Safety lock & fault codes)
} as const;
