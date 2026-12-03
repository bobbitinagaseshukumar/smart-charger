import { createSupabaseAdminClient } from '../../../config/supabase.js';
import { getEnv } from '../../../config/env.js';
import { logger } from '../../../config/logger.js';
import { inAppChannel } from '../channels/in-app.channel.js';
import { pushChannel } from '../channels/push.channel.js';
import { emailChannel } from '../channels/email.channel.js';
import type { DeliveryChannel, NotificationEventType } from '../domain/notification.enums.js';
import type { ChannelDispatchResult, DispatchNotificationInput } from '../domain/notification.types.js';
import {
  notificationPreferenceService,
  resolveEnabledChannelsForEvent,
} from './notification-preference.service.js';
import { notificationTemplateService } from './notification-template.service.js';
import { emailCooldownService } from './email-cooldown.service.js';

export function buildNotificationIdempotencyKey(input: {
  userId: string;
  eventType: string;
  sourceEventId: string;
}): string {
  return `${input.userId}:${input.eventType}:${input.sourceEventId}`;
}

/**
 * Event-driven notification pipeline with strict idempotency deduplication,
 * priority & mandatory routing, warning cooldown protection, isolated delivery
 * logging, and bounded retry backoff.
 */
export const notificationDispatcherService = {
  async dispatch(input: DispatchNotificationInput) {
    const admin = createSupabaseAdminClient();
    const maxAttempts = getEnv().EMAIL_MAX_RETRIES || 3;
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
        priority: rendered.priority,
        template_id: rendered.templateId,
        template_version: rendered.templateVersion,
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
    const channels = resolveEnabledChannelsForEvent(prefs, rendered.category, rendered.severity, {
      priority: rendered.priority,
      mandatory: rendered.mandatory,
      deviceId: input.deviceId,
    });

    const deliveries: ChannelDispatchResult[] = [];
    for (const channel of channels) {
      if (channel === 'email') {
        const cooldown = await emailCooldownService.evaluateAndTrack({
          userId: input.userId,
          eventType: input.eventType,
          deviceId: input.deviceId,
          cooldownSeconds: rendered.cooldownSeconds,
          mandatory: rendered.mandatory,
        });

        if (!cooldown.allowed) {
          const suppressedResult: ChannelDispatchResult = {
            channel: 'email',
            status: 'SUPPRESSED_COOLDOWN',
            templateId: rendered.templateId,
            templateVersion: rendered.templateVersion,
            errorMessage: `Suppressed repeated warning within cooldown (${cooldown.suppressedCountSinceLastSent} suppressed).`,
            retryable: false,
          };

          await admin.from('notification_delivery_attempts').insert({
            notification_id: created.id,
            user_id: input.userId,
            channel: 'email',
            status: 'SUPPRESSED_COOLDOWN',
            attempt_count: 1,
            max_attempts: maxAttempts,
            template_id: rendered.templateId,
            template_version: rendered.templateVersion,
            priority: rendered.priority,
            idempotency_key: `email:${idempotencyKey}`,
            error_message: suppressedResult.errorMessage ?? null,
            metadata: { suppressedCount: cooldown.suppressedCountSinceLastSent },
          });

          deliveries.push(suppressedResult);
          continue;
        }
      }

      const emailIdempotencyKey = `email:${idempotencyKey}`;
      const outcome = await this.deliverToChannel({
        channel,
        userId: input.userId,
        notificationId: created.id as string,
        eventType: input.eventType,
        deviceId: input.deviceId,
        deviceName: input.deviceName,
        deviceIdentifier: input.deviceIdentifier,
        title: rendered.title,
        message: rendered.message,
        category: rendered.category,
        severity: rendered.severity,
        deepLink: rendered.deepLink,
        createdAt: created.created_at as string,
        idempotencyKey: emailIdempotencyKey,
        metadata: input.metadata,
      });

      const isRetryableFailure = outcome.status === 'FAILED' && outcome.retryable !== false;
      const nextRetryAt = isRetryableFailure
        ? new Date(Date.now() + 60_000).toISOString()
        : null;
      const isAccepted = outcome.status === 'ACCEPTED_BY_BREVO' || outcome.status === 'SENT';

      await admin.from('notification_delivery_attempts').insert({
        notification_id: created.id,
        user_id: input.userId,
        channel,
        status: outcome.status,
        attempt_count: 1,
        max_attempts: maxAttempts,
        next_retry_at: nextRetryAt,
        provider_message_id: outcome.providerMessageId ?? null,
        provider_name: channel === 'email' ? 'brevo' : channel,
        provider_status: outcome.providerStatus ?? null,
        recipient_email: outcome.recipientEmail ?? null,
        subject: outcome.subject ?? null,
        template_id: outcome.templateId ?? rendered.templateId,
        template_version: outcome.templateVersion ?? rendered.templateVersion,
        priority: rendered.priority,
        idempotency_key: channel === 'email' ? emailIdempotencyKey : null,
        accepted_at: channel === 'email' && isAccepted ? new Date().toISOString() : null,
        error_message: outcome.errorMessage ?? null,
        metadata: input.metadata ?? {},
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
    eventType?: NotificationEventType;
    deviceId?: string | null;
    deviceName?: string | null;
    deviceIdentifier?: string | null;
    title: string;
    message: string;
    category: string;
    severity: string;
    deepLink: string;
    createdAt: string;
    idempotencyKey?: string;
    metadata?: Record<string, unknown>;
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
      .select(
        '*, notifications(user_id, device_id, notification_type, title, message, category, severity, deep_link, created_at, metadata)'
      )
      .eq('status', 'FAILED')
      .lte('next_retry_at', new Date(nowMs).toISOString())
      .limit(25);

    let retried = 0;
    for (const row of failedAttempts ?? []) {
      const n = row.notifications as {
        user_id: string;
        device_id: string | null;
        notification_type?: string;
        title: string;
        message: string;
        category: string;
        severity: string;
        deep_link: string | null;
        created_at: string;
        metadata?: Record<string, unknown>;
      } | null;

      if (!n) continue;

      const outcome = await this.deliverToChannel({
        channel: row.channel as DeliveryChannel,
        userId: n.user_id,
        notificationId: row.notification_id,
        eventType: n.notification_type as NotificationEventType | undefined,
        deviceId: n.device_id,
        title: n.title,
        message: n.message,
        category: n.category,
        severity: n.severity,
        deepLink: n.deep_link ?? 'smartswitch://app/notifications',
        createdAt: n.created_at,
        idempotencyKey: row.idempotency_key ?? undefined,
        metadata: n.metadata,
      });

      const nextCount = Number(row.attempt_count) + 1;
      const exhausted =
        outcome.status === 'FAILED' &&
        (outcome.retryable === false || nextCount >= Number(row.max_attempts));
      const nextStatus = exhausted ? 'RETRY_EXHAUSTED' : outcome.status;
      const backoffMs = nextCount * 2 * 60_000;
      const nowIso = new Date(nowMs).toISOString();

      await admin
        .from('notification_delivery_attempts')
        .update({
          status: nextStatus,
          attempt_count: nextCount,
          next_retry_at:
            nextStatus === 'FAILED' ? new Date(nowMs + backoffMs).toISOString() : null,
          provider_message_id: outcome.providerMessageId ?? row.provider_message_id ?? null,
          provider_status: outcome.providerStatus ?? null,
          accepted_at:
            outcome.status === 'ACCEPTED_BY_BREVO' || outcome.status === 'SENT' ? nowIso : null,
          error_message: outcome.errorMessage ?? null,
          updated_at: nowIso,
        })
        .eq('id', row.id);

      retried += 1;
    }

    return { retried };
  },
};
