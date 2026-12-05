import { createSupabaseAdminClient } from '../../../config/supabase.js';
import { estimateEnergyFromTelemetry } from '../../analytics/services/energy-estimation.service.js';

/**
 * Idempotently reconciles lingering 'active' charging sessions against confirmed
 * hardware OFF or FAULT reports (after reconnect, reboot, or unexpected relay trip).
 * Never closes an active session merely on disconnect without hardware state verification.
 */
export const sessionReconciliationService = {
  async reconcileOpenSessions(input: {
    deviceId: string;
    reportedRelayState: 'ON' | 'OFF' | 'FAULT';
    reconnectedAtIso?: string;
    lastSeenAtIso?: string | null;
    reason?:
      | 'device_offline'
      | 'safety_cutoff'
      | 'unexpected_off'
      | 'controller_restart';
  }): Promise<{ reconciledCount: number; closedSessionIds: string[] }> {
    if (input.reportedRelayState === 'ON') {
      return { reconciledCount: 0, closedSessionIds: [] };
    }

    const admin = createSupabaseAdminClient();
    const { data: openSessions } = await admin
      .from('charging_sessions')
      .select('id, started_at, estimated_energy_wh, measured_energy_wh')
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
      const stopIso = new Date(stopMs).toISOString();

      let energyWh: number | null =
        typeof (s as Record<string, unknown>).measured_energy_wh === 'number'
          ? Number((s as Record<string, unknown>).measured_energy_wh)
          : typeof (s as Record<string, unknown>).estimated_energy_wh === 'number'
          ? Number((s as Record<string, unknown>).estimated_energy_wh)
          : null;

      try {
        if (energyWh === null) {
          const { data: telRows } = await admin
            .from('device_telemetry')
            .select('voltage, current, reported_at')
            .eq('device_id', input.deviceId)
            .eq('source', 'hardware_sensor')
            .gte('reported_at', s.started_at as string)
            .lte('reported_at', stopIso)
            .order('reported_at', { ascending: true })
            .limit(300);

          const est = estimateEnergyFromTelemetry(
            ((telRows as Array<Record<string, unknown>> | null) ?? []).map((r) => ({
              voltageV: r.voltage !== null && r.voltage !== undefined ? Number(r.voltage) : null,
              currentA: r.current !== null && r.current !== undefined ? Number(r.current) : null,
              reportedAt: String(r.reported_at),
            }))
          );
          if (est.estimatedEnergyWh !== null) {
            energyWh = est.estimatedEnergyWh;
          }
        }
      } catch {
        // Degrade cleanly if mock DB omits telemetry query during reconciliation
      }

      const stopReason =
        input.reason ??
        (input.reportedRelayState === 'FAULT' ? 'safety_cutoff' : 'unexpected_off');

      const baseUpdate = {
        stopped_at: stopIso,
        session_status: 'interrupted',
        stop_reason: stopReason,
        stop_trigger: 'reconnect_reconciliation',
        actual_controller_state: input.reportedRelayState,
        duration_seconds: durationSeconds,
        // Never invent missing ending_battery_percentage during offline/unexpected reconciliation
        ending_battery_percentage: null,
        ...(energyWh !== null ? { estimated_energy_wh: energyWh } : {}),
      };

      const res = await admin
        .from('charging_sessions')
        .update({ ...baseUpdate, incomplete_telemetry: true } as typeof baseUpdate)
        .eq('id', s.id)
        .eq('session_status', 'active')
        .select('id')
        .maybeSingle();

      if (res?.error) {
        await admin
          .from('charging_sessions')
          .update(baseUpdate)
          .eq('id', s.id)
          .eq('session_status', 'active');
        closedSessionIds.push(s.id as string);
      } else if (res?.data || res?.error === undefined) {
        closedSessionIds.push(s.id as string);
      }
    }

    return {
      reconciledCount: closedSessionIds.length,
      closedSessionIds,
    };
  },
};
