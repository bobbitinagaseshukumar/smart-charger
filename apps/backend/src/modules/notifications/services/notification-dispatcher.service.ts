import { createSupabaseAdminClient } from '../../../config/supabase.js';
import { logger } from '../../../config/logger.js';
import { inAppChannel } from '../channels/in-app.channel.js';
import { pushChannel } from '../channels/push.channel.js';
import { emailChannel } from '../channels/email.channel.js';
import type { DeliveryChannel } from '../domain/notification.enums.js';
import type { DispatchNotificationInput } from '../domain/notification.types.js';
import {
  notificationPreferenceService,
  resolveEnabledChannelsForEvent,
} from './notification-preference.service.js';
import { notificationTemplateService } from './notification-template.service.js';

const MAX_DELIVERY_ATTEMPTS = 3;

export function buildNotificationIdempotencyKey(input: {
  userId: string;
  eventType: string;
  sourceEventId: string;
}): string {
  return `${input.userId}:${input.eventType}:${input.sourceEventId}`;
}

/**
 * Event-driven notification pipeline with strict idempotency deduplication,
 * user-preference channel routing, isolated delivery attempt logging, and bounded retries.
 */
export const notificationDispatcherService = {
  async dispatch(input: DispatchNotificationInput) {
    const admin = createSupabaseAdminClient();
    const idempotencyKey = buildNotificationIdempotencyKey({
      userId: input.userId,
      eventType: input.eventType,
      sourceEventId: input.sourceEventId,
    });

    const { data: existing } = await admin
      .from('notifications')
      .select('id, created_at')
      .eq('idempotency_key', idempotencyKey)
      .maybeSingle();

    if (existing) {
      return { deduplicated: true as const, notificationId: existing.id as string, deliveries: [] };
    }

    const rendered = notificationTemplateService.render({
      eventType: input.eventType,
      deviceId: input.deviceId,
      deviceName: input.deviceName,
      customTitle: input.title,
      customMessage: input.message,
    });

    const { data: created, error } = await admin
      .from('notifications')
      .insert({
        user_id: input.userId,
        device_id: input.deviceId ?? null,
        notification_type: input.eventType,
        category: rendered.category,
        severity: rendered.severity,
        title: rendered.title,
        message: rendered.message,
        source_event_id: input.sourceEventId,
        idempotency_key: idempotencyKey,
        deep_link: rendered.deepLink,
        metadata: input.metadata ?? {},
      })
      .select('*')
      .single();

    if (error || !created) {
      logger.warn({ idempotencyKey }, 'Skipped notification creation due to duplicate or DB conflict.');
      return { deduplicated: true as const, notificationId: null, deliveries: [] };
    }

    const prefs = await notificationPreferenceService.getAdminPreferences(input.userId);
    const channels = resolveEnabledChannelsForEvent(prefs, rendered.category, rendered.severity);

    const deliveries = [];
    for (const channel of channels) {
      const outcome = await this.deliverToChannel({
        channel,
        userId: input.userId,
        notificationId: created.id as string,
        deviceId: input.deviceId,
        title: rendered.title,
        message: rendered.message,
        category: rendered.category,
        severity: rendered.severity,
        deepLink: rendered.deepLink,
        createdAt: created.created_at as string,
      });

      const nextRetryAt =
        outcome.status === 'FAILED'
          ? new Date(Date.now() + 60_000).toISOString()
          : null;

      await admin.from('notification_delivery_attempts').insert({
        notification_id: created.id,
        channel,
        status: outcome.status,
        attempt_count: 1,
        max_attempts: MAX_DELIVERY_ATTEMPTS,
        next_retry_at: nextRetryAt,
        provider_message_id: outcome.providerMessageId ?? null,
        error_message: outcome.errorMessage ?? null,
      });

      deliveries.push(outcome);
    }

    return {
      deduplicated: false as const,
      notificationId: created.id as string,
      deliveries,
    };
  },

  async deliverToChannel(params: {
    channel: DeliveryChannel;
    userId: string;
    notificationId: string;
    deviceId?: string | null;
    title: string;
    message: string;
    category: string;
    severity: string;
    deepLink: string;
    createdAt: string;
  }) {
    if (params.channel === 'in_app') {
      return inAppChannel.send(params);
    }
    if (params.channel === 'push') {
      return pushChannel.sendToUserTokens(params);
    }
    return emailChannel.send(params);
  },

  async retryFailedDeliveries(nowMs = Date.now()) {
    const admin = createSupabaseAdminClient();
    const { data: failedAttempts } = await admin
      .from('notification_delivery_attempts')
      .select('*, notifications!inner(user_id, device_id, title, message, category, severity, deep_link, created_at)')
      .eq('status', 'FAILED')
      .lte('next_retry_at', new Date(nowMs).toISOString())
      .limit(25);

    let retried = 0;
    for (const row of failedAttempts ?? []) {
      const n = row.notifications as {
        user_id: string;
        device_id: string | null;
        title: string;
        message: string;
        category: string;
        severity: string;
        deep_link: string | null;
        created_at: string;
      };
      const outcome = await this.deliverToChannel({
        channel: row.channel as DeliveryChannel,
        userId: n.user_id,
        notificationId: row.notification_id,
        deviceId: n.device_id,
        title: n.title,
        message: n.message,
        category: n.category,
        severity: n.severity,
        deepLink: n.deep_link ?? 'smartswitch://app/notifications',
        createdAt: n.created_at,
      });

      const nextCount = Number(row.attempt_count) + 1;
      const exhausted = outcome.status === 'FAILED' && nextCount >= Number(row.max_attempts);
      const nextStatus = exhausted ? 'RETRY_EXHAUSTED' : outcome.status;
      const backoffMs = nextCount * 2 * 60_000;

      await admin
        .from('notification_delivery_attempts')
        .update({
          status: nextStatus,
          attempt_count: nextCount,
          next_retry_at:
            nextStatus === 'FAILED' ? new Date(nowMs + backoffMs).toISOString() : null,
          provider_message_id: outcome.providerMessageId ?? null,
          error_message: outcome.errorMessage ?? null,
          updated_at: new Date(nowMs).toISOString(),
        })
        .eq('id', row.id);

      retried += 1;
    }

    return { retried };
  },
};
