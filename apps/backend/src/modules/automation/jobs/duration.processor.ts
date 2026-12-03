import { createSupabaseAdminClient } from '../../../config/supabase.js';
import { DurationStatus } from '../domain/automation.enums.js';
import { evaluateDurationSession } from '../engine/duration.evaluator.js';
import { automationRepository } from '../repositories/automation.repository.js';

/**
 * Restart-safe duration deadline processor.
 * Queries persisted `duration_expires_at` values and marks expired timers idempotently
 * using `duration_off_dispatched_at` so repeated ticks never emit duplicate OFF commands.
 */
export async function processExpiredDurationSessions(
  dispatchOffFn: (input: {
    deviceId: string;
    ownerId: string;
    commandIdentifier: string;
  }) => Promise<void>,
  nowMs: number = Date.now()
): Promise<{ processed: number }> {
  const activeConfigs = await automationRepository.listActiveDurationConfigs();
  const admin = createSupabaseAdminClient();
  let processed = 0;

  for (const cfg of activeConfigs) {
    if (cfg.duration_off_dispatched_at) continue;

    const evalOut = evaluateDurationSession(
      {
        status: cfg.duration_status as DurationStatus,
        durationMinutes: cfg.duration_minutes,
        startedAt: cfg.duration_started_at,
        expiresAt: cfg.duration_expires_at,
        offDispatchedAt: cfg.duration_off_dispatched_at,
      },
      nowMs
    );

    if (!evalOut.expiredNow) continue;

    const nowIso = new Date(nowMs).toISOString();
    const { data: claimed } = await admin
      .from('charging_configurations')
      .update({
        duration_status: DurationStatus.EXPIRED,
        duration_off_dispatched_at: nowIso,
        desired_charging_state: 'OFF',
      })
      .eq('id', cfg.id)
      .is('duration_off_dispatched_at', null)
      .select('id')
      .maybeSingle();

    if (!claimed) continue; // Another worker already handled this expiry

    await dispatchOffFn({
      deviceId: cfg.device_id,
      ownerId: cfg.owner_id,
      commandIdentifier: `dur_exp_${cfg.id.slice(0, 8)}_${new Date(cfg.duration_expires_at).getTime()}`,
    });

    processed += 1;
  }

  return { processed };
}
