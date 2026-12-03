import { createSupabaseAdminClient } from '../../../config/supabase.js';
import { getEnv } from '../../../config/env.js';

export interface CooldownEvaluationResult {
  allowed: boolean;
  suppressedCountSinceLastSent: number;
  cooldownKey: string;
}

/**
 * Prevents email flooding via per-(user, device, eventType) cooldown tracking
 * in public.notification_cooldown_state. Never blocks CRITICAL safety faults or mandatory security events.
 */
export const emailCooldownService = {
  buildKey(userId: string, eventType: string, deviceId?: string | null): string {
    return `${userId}:${deviceId ?? 'account'}:${eventType}`;
  },

  async evaluateAndTrack(params: {
    userId: string;
    eventType: string;
    deviceId?: string | null;
    cooldownSeconds: number;
    mandatory: boolean;
    nowMs?: number;
  }): Promise<CooldownEvaluationResult> {
    const cooldownKey = this.buildKey(params.userId, params.eventType, params.deviceId);
    const defaultCooldown = getEnv().EMAIL_ALERT_COOLDOWN_SECONDS ?? 900;
    const effectiveCooldownSec =
      params.mandatory || params.cooldownSeconds <= 0
        ? 0
        : Math.min(params.cooldownSeconds, Math.max(params.cooldownSeconds, defaultCooldown));

    if (effectiveCooldownSec <= 0) {
      return { allowed: true, suppressedCountSinceLastSent: 0, cooldownKey };
    }

    const nowMs = params.nowMs ?? Date.now();
    const nowIso = new Date(nowMs).toISOString();

    try {
      const admin = createSupabaseAdminClient();
      const { data: existing } = await admin
        .from('notification_cooldown_state')
        .select('cooldown_key, last_sent_at, suppressed_count')
        .eq('cooldown_key', cooldownKey)
        .maybeSingle();

      if (existing?.last_sent_at) {
        const lastSentMs = new Date(existing.last_sent_at as string).getTime();
        if (Number.isFinite(lastSentMs) && nowMs - lastSentMs < effectiveCooldownSec * 1000) {
          const nextSuppressed = Number(existing.suppressed_count ?? 0) + 1;
          await admin
            .from('notification_cooldown_state')
            .update({
              suppressed_count: nextSuppressed,
              last_suppressed_at: nowIso,
              updated_at: nowIso,
            })
            .eq('cooldown_key', cooldownKey);

          return {
            allowed: false,
            suppressedCountSinceLastSent: nextSuppressed,
            cooldownKey,
          };
        }
      }

      const previousSuppressed = Number(existing?.suppressed_count ?? 0);
      await admin.from('notification_cooldown_state').upsert(
        {
          cooldown_key: cooldownKey,
          user_id: params.userId,
          device_id: params.deviceId ?? null,
          event_type: params.eventType,
          last_sent_at: nowIso,
          suppressed_count: 0,
          updated_at: nowIso,
        },
        { onConflict: 'cooldown_key' }
      );

      return {
        allowed: true,
        suppressedCountSinceLastSent: previousSuppressed,
        cooldownKey,
      };
    } catch {
      // Never suppress alerts if cooldown store is unreachable or mocked in minimal tests
      return { allowed: true, suppressedCountSinceLastSent: 0, cooldownKey };
    }
  },
};
