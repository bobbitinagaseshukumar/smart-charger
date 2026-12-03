export type DeviceCloudConnectionStatus = 'online' | 'offline' | 'reconnecting';

export interface DeviceHeartbeatPayload {
  device_identifier: string;
  firmware_version: string;
  protocol_version: number;
  uptime_seconds: number | null;
  wifi_connected: boolean;
  cloud_connected: boolean;
  wifi_rssi_dbm: number | null;
  controller_health: 'ok' | 'degraded' | 'fault';
  last_applied_automation_version: number;
  actual_output_state: 'ON' | 'OFF' | 'FAULT';
  timestamp: string;
}

export interface DeviceConnectivitySummary {
  deviceId: string;
  deviceIdentifier: string;
  status: DeviceCloudConnectionStatus;
  wifiConnected: boolean;
  cloudConnected: boolean;
  lastSeenAt: string | null;
  isStale: boolean;
}
