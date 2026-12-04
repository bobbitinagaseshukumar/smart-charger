import { createSupabaseAdminClient } from '../../../config/supabase.js';
import type { NotificationEventType } from '../domain/notification.enums.js';
import type { ChannelDispatchResult } from '../domain/notification.types.js';
import { brevoEmailService } from '../services/brevo-email.service.js';
import { emailLayoutService } from '../services/email-layout.service.js';

/**
 * Smart Switch Email Delivery Channel backed by Brevo Transactional API v3.
 * Renders full responsive HTML + plain-text templates with user timezone formatting,
 * tracks provider message IDs, and distinguishes acceptance from inbox delivery.
 */
export const emailChannel = {
  async send(input: {
    userId: string;
    notificationId: string;
    eventType?: NotificationEventType;
    deviceId?: string | null;
    deviceName?: string | null;
    deviceIdentifier?: string | null;
    title: string;
    message: string;
    severity: string;
    category: string;
    createdAt?: string;
    idempotencyKey?: string;
    metadata?: Record<string, unknown>;
  }): Promise<ChannelDispatchResult> {
    const admin = createSupabaseAdminClient();
    const { data: profile } = await admin
      .from('profiles')
      .select('email, full_name, timezone')
      .eq('id', input.userId)
      .maybeSingle();

    if (!profile?.email) {
      return {
        channel: 'email',
        status: 'SKIPPED_UNCONFIGURED',
        errorMessage: 'User has no destination email address.',
        retryable: false,
      };
    }

    let resolvedDeviceName = input.deviceName ?? null;
    let resolvedDeviceIdentifier = input.deviceIdentifier ?? null;
    if (input.deviceId && (!resolvedDeviceName || !resolvedDeviceIdentifier)) {
      try {
        const { data: dev } = await admin
          .from('devices')
          .select('device_name, device_identifier')
          .eq('id', input.deviceId)
          .maybeSingle();
        if (dev) {
          resolvedDeviceName = resolvedDeviceName ?? (dev.device_name as string | null);
          resolvedDeviceIdentifier = resolvedDeviceIdentifier ?? (dev.device_identifier as string | null);
        }
      } catch {
        // Optional enrichment failure must never block email delivery
      }
    }

    const eventType: NotificationEventType = input.eventType ?? 'device_error';
    const rendered = emailLayoutService.renderEmail({
      eventType,
      recipientEmail: profile.email as string,
      userName: (profile.full_name as string | null) ?? null,
      timezone: (profile.timezone as string | null) ?? 'UTC',
      deviceId: input.deviceId,
      deviceName: resolvedDeviceName,
      deviceIdentifier: resolvedDeviceIdentifier,
      occurredAtIso: input.createdAt ?? new Date().toISOString(),
      customTitle: input.title,
      customMessage: input.message,
      metadata: input.metadata,
    });

    const outcome = await brevoEmailService.sendEmail({
      toEmail: profile.email as string,
      toName: (profile.full_name as string | null) ?? null,
      subject: rendered.subject,
      htmlContent: rendered.htmlContent,
      textContent: rendered.textContent,
      idempotencyKey: input.idempotencyKey ?? `email_${input.notificationId}`,
      tags: [rendered.category, rendered.templateId, rendered.priority],
    });

    return {
      channel: 'email',
      status: outcome.status,
      providerMessageId: outcome.providerMessageId,
      providerStatus: outcome.providerStatus,
      recipientEmail: profile.email as string,
      subject: rendered.subject,
      templateId: rendered.templateId,
      templateVersion: rendered.templateVersion,
      errorMessage: outcome.errorMessage,
      retryable: outcome.retryable,
    };
  },

  /**
   * Sends a standalone transactional email directly (e.g. account deletion confirmation after
   * profile cascade or pre-auth password reset request) and persists a delivery ledger row.
   */
  async sendDirectTransactional(input: {
    userId?: string | null;
    recipientEmail: string;
    userName?: string | null;
    timezone?: string | null;
    eventType: NotificationEventType;
    deviceId?: string | null;
    deviceName?: string | null;
    deviceIdentifier?: string | null;
    sourceEventId: string;
    customTitle?: string;
    customMessage?: string;
    metadata?: Record<string, unknown>;
    persistAttempt?: boolean;
    deferDeliveryLog?: boolean;
  }): Promise<ChannelDispatchResult> {
    const nowIso = new Date().toISOString();
    const rendered = emailLayoutService.renderEmail({
      eventType: input.eventType,
      recipientEmail: input.recipientEmail,
      userName: input.userName,
      timezone: input.timezone ?? 'UTC',
      deviceId: input.deviceId,
      deviceName: input.deviceName,
      deviceIdentifier: input.deviceIdentifier,
      occurredAtIso: nowIso,
      customTitle: input.customTitle,
      customMessage: input.customMessage,
      metadata: input.metadata,
    });

    const idempotencyKey = `direct:${input.eventType}:${input.recipientEmail.toLowerCase()}:${input.sourceEventId}`;
    const outcome = await brevoEmailService.sendEmail({
      toEmail: input.recipientEmail,
      toName: input.userName,
      subject: rendered.subject,
      htmlContent: rendered.htmlContent,
      textContent: rendered.textContent,
      idempotencyKey,
      tags: [rendered.category, rendered.templateId, rendered.priority],
    });

    if (input.persistAttempt !== false) {
      const writeDeliveryAttempt = async () => {
        try {
          const safeMetadata = { ...(input.metadata ?? {}) };
          delete safeMetadata.otpCode;
          const admin = createSupabaseAdminClient();
          await admin.from('notification_delivery_attempts').insert({
            notification_id: null,
            user_id: input.userId ?? null,
            channel: 'email',
            status: outcome.status,
            attempt_count: 1,
            max_attempts: 3,
            next_retry_at:
              outcome.status === 'FAILED' && outcome.retryable
                ? new Date(Date.now() + 60_000).toISOString()
                : null,
            provider_message_id: outcome.providerMessageId ?? null,
            provider_name: 'brevo',
            provider_status: outcome.providerStatus,
            recipient_email: input.recipientEmail,
            subject: rendered.subject,
            template_id: rendered.templateId,
            template_version: rendered.templateVersion,
            priority: rendered.priority,
            idempotency_key: idempotencyKey,
            accepted_at: outcome.status === 'ACCEPTED_BY_BREVO' ? nowIso : null,
            error_message: outcome.errorMessage ?? null,
            metadata: safeMetadata,
          });
        } catch {
          // Non-blocking audit insert failure
        }
      };

      if (input.deferDeliveryLog) {
        void writeDeliveryAttempt();
      } else {
        await writeDeliveryAttempt();
      }
    }

    return {
      channel: 'email',
      status: outcome.status,
      providerMessageId: outcome.providerMessageId,
      providerStatus: outcome.providerStatus,
      recipientEmail: input.recipientEmail,
      subject: rendered.subject,
      templateId: rendered.templateId,
      templateVersion: rendered.templateVersion,
      errorMessage: outcome.errorMessage,
      retryable: outcome.retryable,
    };
  },
};
