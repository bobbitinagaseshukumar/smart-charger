import { createSupabaseAdminClient } from '../../../config/supabase.js';
import type { AuthenticatedUserContext } from '../../../types/express.js';
import { notificationDispatcherService } from './notification-dispatcher.service.js';

export const summaryReportService = {
  async sendUserActivitySummary(
    auth: AuthenticatedUserContext,
    period: 'daily' | 'monthly',
    deviceId?: string | null
  ) {
    const admin = createSupabaseAdminClient();
    const now = new Date();
    const daysBack = period === 'daily' ? 1 : 30;
    const sinceIso = new Date(now.getTime() - daysBack * 24 * 60 * 60 * 1000).toISOString();

    let sessionQ = admin
      .from('charging_sessions')
      .select('id, device_id, duration_seconds, estimated_energy_wh, session_status, started_at')
      .eq('owner_id', auth.userId)
      .gte('started_at', sinceIso);

    if (deviceId) {
      sessionQ = sessionQ.eq('device_id', deviceId);
    }

    const { data: sessions } = await sessionQ;
    const sessionRows = sessions ?? [];
    const totalDurationSeconds = sessionRows.reduce(
      (sum, s) => sum + Number(s.duration_seconds ?? 0),
      0
    );
    const totalMinutes = Math.round(totalDurationSeconds / 60);
    const measuredEnergyRows = sessionRows.filter(
      (s) => s.estimated_energy_wh !== null && s.estimated_energy_wh !== undefined
    );
    const totalEnergyWh =
      measuredEnergyRows.length > 0
        ? measuredEnergyRows.reduce((sum, s) => sum + Number(s.estimated_energy_wh ?? 0), 0)
        : null;

    let faultQ = admin
      .from('device_faults')
      .select('id', { count: 'exact', head: true })
      .eq('owner_id', auth.userId)
      .gte('detected_at', sinceIso);
    if (deviceId) {
      faultQ = faultQ.eq('device_id', deviceId);
    }
    const { count: faultCount } = await faultQ;

    const eventType = period === 'monthly' ? 'monthly_charging_report' : 'charging_session_summary';
    const message =
      `Verified ${period} activity across ${sessionRows.length} charging session(s) ` +
      `totaling ${totalMinutes} minute(s)` +
      (totalEnergyWh !== null ? ` and ${totalEnergyWh.toFixed(2)} Wh measured energy` : '') +
      `. Active/recorded hardware faults in period: ${faultCount ?? 0}.`;

    const dispatchRes = await notificationDispatcherService.dispatch({
      userId: auth.userId,
      deviceId: deviceId ?? null,
      eventType,
      sourceEventId: `summary_${period}_${now.toISOString().slice(0, 13)}_${deviceId ?? 'all'}`,
      message,
      metadata: {
        durationMinutes: totalMinutes,
        estimatedEnergyWh: totalEnergyWh ?? undefined,
        reason: `${period === 'monthly' ? '30-day' : '24-hour'} verified activity summary (${sessionRows.length} session(s), ${faultCount ?? 0} fault(s))`,
      },
    });

    return {
      period,
      sessionsCount: sessionRows.length,
      totalMinutes,
      totalEnergyWh,
      faultCount: faultCount ?? 0,
      dispatch: dispatchRes,
    };
  },
};
