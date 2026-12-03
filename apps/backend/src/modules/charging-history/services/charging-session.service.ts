import { createSupabaseAdminClient } from '../../../config/supabase.js';
import { notificationDispatcherService } from '../../notifications/services/notification-dispatcher.service.js';

export interface ConfirmedRelayTransitionInput {
  deviceId: string;
  ownerId: string | null;
  deviceName?: string | null;
  previousState: 'ON' | 'OFF' | 'FAULT' | 'UNKNOWN';
  newState: 'ON' | 'OFF' | 'FAULT';
  triggerMode?: 'automatic' | 'manual' | 'scheduled' | 'duration' | 'target_percentage';
  automationMode?: string;
  triggerLabel?: string;
  stopReason?:
    | 'target_reached'
    | 'user_stopped'
    | 'schedule_ended'
    | 'duration_elapsed'
    | 'safety_cutoff'
    | 'stale_telemetry'
    | 'device_offline'
    | 'power_loss';
  batteryPercentage?: number | null;
  telemetrySource?: string | null;
  sourceEventId: string;
  occurredAt?: string;
  estimatedEnergyWh?: number | null;
}

/**
 * Manages charging_sessions lifecycle exclusively from confirmed controller state transitions.
 * Never fabricates missing SoC percentages and deduplicates repeated controller events.
 */
export const chargingSessionService = {
  async handleConfirmedRelayTransition(input: ConfirmedRelayTransitionInput) {
    const admin = createSupabaseAdminClient();
    const nowIso = input.occurredAt ?? new Date().toISOString();

    if (input.newState === 'ON') {
      if (!input.ownerId) return { action: 'skipped_unowned' as const };

      const { data: existingByEvent } = await admin
        .from('charging_sessions')
        .select('id')
        .eq('device_id', input.deviceId)
        .eq('source_start_event_id', input.sourceEventId)
        .maybeSingle();

      if (existingByEvent) {
        return { action: 'deduplicated' as const, sessionId: existingByEvent.id as string };
      }

      const { data: openSession } = await admin
        .from('charging_sessions')
        .select('id')
        .eq('device_id', input.deviceId)
        .eq('session_status', 'active')
        .maybeSingle();

      if (openSession) {
        return { action: 'already_active' as const, sessionId: openSession.id as string };
      }

      const { data: created } = await admin
        .from('charging_sessions')
        .insert({
          device_id: input.deviceId,
          owner_id: input.ownerId,
          started_at: nowIso,
          starting_battery_percentage: input.batteryPercentage ?? null,
          trigger_mode: input.triggerMode ?? 'automatic',
          automation_mode: input.automationMode ?? null,
          start_trigger: input.triggerLabel ?? 'controller_confirmed_on',
          actual_controller_state: 'ON',
          telemetry_source: input.telemetrySource ?? null,
          source_start_event_id: input.sourceEventId,
          session_status: 'active',
        })
        .select('id')
        .single();

      if (created) {
        const startEventType =
          input.triggerMode === 'manual'
            ? 'manual_charging_started'
            : input.triggerMode === 'scheduled'
            ? 'scheduled_charging_started'
            : input.triggerLabel === 'min_threshold_reached'
            ? 'min_threshold_reached'
            : 'charging_started';

        await notificationDispatcherService.dispatch({
          userId: input.ownerId,
          deviceId: input.deviceId,
          deviceName: input.deviceName,
          eventType: startEventType,
          sourceEventId: `session_start_${input.sourceEventId}`,
          metadata: {
            batteryPercentage: input.batteryPercentage ?? null,
            chargingMode: input.automationMode ?? input.triggerMode ?? 'Automatic',
            reason: input.triggerLabel ?? 'Confirmed by Smart Switch controller',
          },
        });
      }

      return { action: 'started' as const, sessionId: (created?.id as string) ?? null };
    }

    // Confirmed OFF or FAULT closes any active session cleanly
    const { data: activeSession } = await admin
      .from('charging_sessions')
      .select('id, started_at, owner_id')
      .eq('device_id', input.deviceId)
      .eq('session_status', 'active')
      .order('started_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!activeSession) {
      return { action: 'no_active_session' as const };
    }

    const startMs = new Date(activeSession.started_at as string).getTime();
    const stopMs = new Date(nowIso).getTime();
    const durationSeconds =
      Number.isFinite(startMs) && Number.isFinite(stopMs) && stopMs >= startMs
        ? Math.floor((stopMs - startMs) / 1000)
        : 0;

    const isInterrupted =
      input.newState === 'FAULT' ||
      input.stopReason === 'safety_cutoff' ||
      input.stopReason === 'device_offline' ||
      input.stopReason === 'power_loss' ||
      input.stopReason === 'stale_telemetry';

    const resolvedStatus = isInterrupted ? 'interrupted' : 'completed';
    const resolvedStopReason =
      input.stopReason ?? (input.newState === 'FAULT' ? 'safety_cutoff' : 'user_stopped');

    await admin
      .from('charging_sessions')
      .update({
        stopped_at: nowIso,
        ending_battery_percentage: input.batteryPercentage ?? null,
        stop_reason: resolvedStopReason,
        stop_trigger: input.triggerLabel ?? `controller_confirmed_${input.newState.toLowerCase()}`,
        actual_controller_state: input.newState,
        telemetry_source: input.telemetrySource ?? null,
        source_stop_event_id: input.sourceEventId,
        duration_seconds: durationSeconds,
        estimated_energy_wh: input.estimatedEnergyWh ?? null,
        session_status: resolvedStatus,
      })
      .eq('id', activeSession.id);

    if (input.ownerId) {
      const eventType =
        resolvedStopReason === 'target_reached'
          ? 'target_reached'
          : resolvedStopReason === 'duration_elapsed'
          ? 'charging_duration_completed'
          : resolvedStopReason === 'schedule_ended'
          ? 'scheduled_charging_completed'
          : isInterrupted
          ? 'charging_interrupted'
          : input.triggerMode === 'manual'
          ? 'manual_charging_stopped'
          : 'charging_stopped';

      const durationMinutes = Math.round(durationSeconds / 60);

      await notificationDispatcherService.dispatch({
        userId: input.ownerId,
        deviceId: input.deviceId,
        deviceName: input.deviceName,
        eventType,
        sourceEventId: `session_stop_${input.sourceEventId}`,
        metadata: {
          batteryPercentage: input.batteryPercentage ?? null,
          durationMinutes,
          estimatedEnergyWh: input.estimatedEnergyWh ?? null,
          chargingMode: input.automationMode ?? input.triggerMode ?? 'Automatic',
          reason: resolvedStopReason.replace(/_/g, ' '),
        },
      });
    }

    return {
      action: 'closed' as const,
      sessionId: activeSession.id as string,
      status: resolvedStatus,
      durationSeconds,
    };
  },
};
