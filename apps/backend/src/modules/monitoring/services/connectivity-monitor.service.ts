import type { AuthenticatedUserContext } from '../../../types/express.js';
import { TELEMETRY_BOUNDS } from './telemetry-monitor.service.js';

export interface ConnectivitySnapshot {
  deviceId: string;
  connectionStatus: 'online' | 'offline' | 'reconnecting';
  connectionType: 'none' | 'wifi' | 'ble' | 'both';
  wifiConnected: boolean;
  cloudConnected: boolean;
  lastHeartbeatAt: string | null;
  isStale: boolean;
  recentEventsCount: number;
}

export const connectivityMonitorService = {
  async getDeviceConnectivitySnapshot(
    auth: AuthenticatedUserContext,
    device: {
      id: string;
      connection_status: 'online' | 'offline' | 'reconnecting';
      connection_type: 'none' | 'wifi' | 'ble' | 'both';
      last_seen_at: string | null;
    },
    nowMs = Date.now()
  ): Promise<ConnectivitySnapshot> {
    const lastMs = device.last_seen_at ? new Date(device.last_seen_at).getTime() : 0;
    const isStale =
      !device.last_seen_at ||
      !Number.isFinite(lastMs) ||
      nowMs - lastMs > TELEMETRY_BOUNDS.staleThresholdMs;

    const { count } = await auth.supabase
      .from('device_events')
      .select('id', { count: 'exact', head: true })
      .eq('device_id', device.id)
      .in('event_type', ['device_connected', 'device_offline', 'device_status_changed']);

    return {
      deviceId: device.id,
      connectionStatus: device.connection_status,
      connectionType: device.connection_type,
      wifiConnected: device.connection_type === 'wifi' || device.connection_type === 'both',
      cloudConnected: device.connection_status === 'online' && !isStale,
      lastHeartbeatAt: device.last_seen_at,
      isStale,
      recentEventsCount: count ?? 0,
    };
  },
};
