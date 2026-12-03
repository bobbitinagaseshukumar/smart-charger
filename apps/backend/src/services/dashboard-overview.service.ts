import { ApiError } from '../utils/ApiError.js';
import type { AuthenticatedUserContext } from '../types/express.js';

function mapConnectionTransport(type: string, status: string) {
  if (status === 'offline') return 'DISCONNECTED';
  if (type === 'both') return 'BOTH';
  if (type === 'ble') return 'BLE';
  if (type === 'wifi') return 'WIFI_CLOUD';
  return 'DISCONNECTED';
}

export const dashboardOverviewService = {
  async getOverview(auth: AuthenticatedUserContext) {
    const [{ data: devices, error: devErr }, { data: configs }, { data: sessions }, { count: unread }] =
      await Promise.all([
        auth.supabase
          .from('devices')
          .select(
            'id, device_identifier, device_name, device_model, firmware_version, relay_state, connection_type, connection_status, last_seen_at, last_state_seq, registered_at'
          )
          .eq('owner_id', auth.userId)
          .is('deleted_at', null)
          .order('registered_at', { ascending: false }),
        auth.supabase
          .from('charging_configurations')
          .select('device_id, charging_mode, last_synced_at, duration_expires_at, duration_status')
          .eq('owner_id', auth.userId)
          .eq('enabled', true),
        auth.supabase
          .from('charging_sessions')
          .select(
            'id, device_id, started_at, stopped_at, duration_seconds, starting_battery_percentage, ending_battery_percentage, trigger_mode, stop_reason'
          )
          .eq('owner_id', auth.userId)
          .order('started_at', { ascending: false })
          .limit(10),
        auth.supabase
          .from('notifications')
          .select('id', { count: 'exact', head: true })
          .eq('user_id', auth.userId)
          .eq('is_read', false),
      ]);

    if (devErr) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to load dashboard overview.');
    }

    const configByDevice = new Map((configs ?? []).map((c) => [c.device_id as string, c]));
    const nameById = new Map((devices ?? []).map((d) => [d.id as string, d.device_name as string]));

    const mappedDevices = (devices ?? []).map((d) => {
      const cfg = configByDevice.get(d.id as string);
      const durExpMs =
        cfg?.duration_status === 'ACTIVE' && cfg.duration_expires_at
          ? new Date(cfg.duration_expires_at as string).getTime()
          : 0;
      const remainingDurationSec =
        durExpMs > Date.now() ? Math.floor((durExpMs - Date.now()) / 1000) : null;

      return {
        id: d.id as string,
        publicDeviceId: d.device_identifier as string,
        name: d.device_name as string,
        model: d.device_model as string,
        firmwareVersion: (d.firmware_version as string | null) ?? null,
        relayState: d.relay_state,
        activeMode: cfg?.charging_mode ?? 'AUTO_SOC',
        isOnline: d.connection_status === 'online',
        transport: mapConnectionTransport(
          String(d.connection_type ?? 'none'),
          String(d.connection_status ?? 'offline')
        ),
        lastSeenAt: (d.last_seen_at as string | null) ?? null,
        lastSynchronizedAt: (cfg?.last_synced_at as string | null) ?? null,
        lastStateSeq: Number(d.last_state_seq ?? 0),
        pairedAt: d.registered_at as string,
        remainingDurationSec,
      };
    });

    const recentActivity = (sessions ?? []).map((s) => ({
      id: s.id as string,
      deviceId: s.device_id as string,
      deviceName: nameById.get(s.device_id as string) ?? 'SMART SWITCH',
      eventType: s.stopped_at ? 'CHARGING_STOPPED' : 'CHARGING_STARTED',
      triggerSource: s.trigger_mode === 'manual' ? 'MANUAL_APP' : 'AUTO_THRESHOLD',
      startedAt: s.started_at as string,
      stoppedAt: (s.stopped_at as string | null) ?? null,
      durationSeconds: (s.duration_seconds as number | null) ?? null,
      startPercent: (s.starting_battery_percentage as number | null) ?? null,
      stopPercent: (s.ending_battery_percentage as number | null) ?? null,
      notes: (s.stop_reason as string | null) ?? null,
    }));

    return {
      totalDevices: mappedDevices.length,
      connectedDevices: mappedDevices.filter((d) => d.isOnline).length,
      disconnectedDevices: mappedDevices.filter((d) => !d.isOnline).length,
      activeChargingDevices: mappedDevices.filter((d) => d.relayState === 'ON').length,
      devices: mappedDevices,
      unreadNotifications: unread ?? 0,
      recentActivity,
    };
  },
};
