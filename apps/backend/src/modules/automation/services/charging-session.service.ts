import { createSupabaseAdminClient } from '../../../config/supabase.js';
import type { DesiredChargingState } from '../domain/automation.types.js';
import type { WinningRuleCategory } from '../domain/automation.enums.js';

export const chargingSessionService = {
  /**
   * Starts or closes charging sessions without duplicating active sessions
   * or inventing missing battery percentages.
   */
  async reconcileSessionOnStateChange(input: {
    deviceId: string;
    ownerId: string;
    confirmedRelayState: 'ON' | 'OFF' | 'FAULT';
    desiredState: DesiredChargingState;
    winningRule: WinningRuleCategory;
    batteryPercentage: number | null;
    triggerMode: 'automatic' | 'manual' | 'scheduled' | 'duration' | 'target_percentage';
    stopReason?:
      | 'target_reached'
      | 'user_stopped'
      | 'schedule_ended'
      | 'duration_elapsed'
      | 'safety_cutoff'
      | 'stale_telemetry'
      | 'device_offline'
      | 'power_loss';
  }): Promise<void> {
    const admin = createSupabaseAdminClient();
    const { data: activeSession } = await admin
      .from('charging_sessions')
      .select('*')
      .eq('device_id', input.deviceId)
      .eq('session_status', 'active')
      .order('started_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    const nowIso = new Date().toISOString();

    if (input.confirmedRelayState === 'ON') {
      if (activeSession) return; // Deduplicate: active session already exists
      await admin.from('charging_sessions').insert({
        device_id: input.deviceId,
        owner_id: input.ownerId,
        started_at: nowIso,
        starting_battery_percentage: input.batteryPercentage,
        trigger_mode: input.triggerMode,
        session_status: 'active',
        winning_rule: input.winningRule,
        desired_state: input.desiredState,
        confirmed_state: 'ON',
      });
      return;
    }

    if (activeSession) {
      const startedMs = new Date(activeSession.started_at).getTime();
      const durationSeconds = Math.max(0, Math.round((Date.now() - startedMs) / 1000));
      await admin
        .from('charging_sessions')
        .update({
          stopped_at: nowIso,
          ending_battery_percentage: input.batteryPercentage,
          duration_seconds: durationSeconds,
          stop_reason:
            input.stopReason ??
            (input.confirmedRelayState === 'FAULT' ? 'safety_cutoff' : 'user_stopped'),
          session_status: input.confirmedRelayState === 'FAULT' ? 'aborted' : 'completed',
          confirmed_state: input.confirmedRelayState,
          winning_rule: input.winningRule,
        })
        .eq('id', activeSession.id);
    }
  },
};
