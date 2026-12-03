import { createSupabaseAdminClient } from '../../../config/supabase.js';

/**
 * Reconciles lingering 'active' charging sessions when a device reconnects or
 * misses heartbeats and confirms physical output is actually OFF or FAULT.
 */
export const sessionReconciliationService = {
  async reconcileOpenSessions(input: {
    deviceId: string;
    reportedRelayState: 'ON' | 'OFF' | 'FAULT';
    reconnectedAtIso?: string;
    lastSeenAtIso?: string | null;
  }): Promise<{ reconciledCount: number; closedSessionIds: string[] }> {
    if (input.reportedRelayState === 'ON') {
      return { reconciledCount: 0, closedSessionIds: [] };
    }

    const admin = createSupabaseAdminClient();
    const { data: openSessions } = await admin
      .from('charging_sessions')
      .select('id, started_at')
      .eq('device_id', input.deviceId)
      .eq('session_status', 'active');

    const closedSessionIds: string[] = [];
    const fallbackStopIso = input.lastSeenAtIso ?? input.reconnectedAtIso ?? new Date().toISOString();

    for (const s of openSessions ?? []) {
      const startMs = new Date(s.started_at as string).getTime();
      const stopMs = Math.max(startMs, new Date(fallbackStopIso).getTime());
      const durationSeconds = Number.isFinite(stopMs - startMs)
        ? Math.floor((stopMs - startMs) / 1000)
        : 0;

      await admin
        .from('charging_sessions')
        .update({
          stopped_at: new Date(stopMs).toISOString(),
          session_status: 'interrupted',
          stop_reason: input.reportedRelayState === 'FAULT' ? 'safety_cutoff' : 'device_offline',
          stop_trigger: 'reconnect_reconciliation',
          actual_controller_state: input.reportedRelayState,
          duration_seconds: durationSeconds,
          // Never invent missing ending_battery_percentage during offline reconciliation
          ending_battery_percentage: null,
        })
        .eq('id', s.id);

      closedSessionIds.push(s.id as string);
    }

    return {
      reconciledCount: closedSessionIds.length,
      closedSessionIds,
    };
  },
};
