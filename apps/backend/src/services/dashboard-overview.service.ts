import type { AuthenticatedUserContext } from '../types/express.js';
import { deviceService } from './device.service.js';

export const dashboardOverviewService = {
  async getOverview(auth: AuthenticatedUserContext) {
    const [mappedDevices, { data: sessions }, { count: unread }] = await Promise.all([
      deviceService.listDevices(auth),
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

    const nameById = new Map(mappedDevices.map((d) => [d.id, d.name]));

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
