import crypto from 'node:crypto';
import { createSupabaseAdminClient } from '../../../config/supabase.js';
import { getEnv } from '../../../config/env.js';
import { timingSafeCompareHex } from '../../../utils/commandId.js';

export interface BrevoWebhookPayload {
  event?: string;
  email?: string;
  'message-id'?: string;
  messageId?: string;
  id?: string | number;
  ts_event?: number;
  date?: string;
  reason?: string;
  tag?: string;
}

const BREVO_STATUS_MAP: Record<
  string,
  'ACCEPTED_BY_BREVO' | 'DELIVERED' | 'BOUNCED' | 'REJECTED' | 'FAILED'
> = {
  request: 'ACCEPTED_BY_BREVO',
  delivered: 'DELIVERED',
  soft_bounce: 'BOUNCED',
  hard_bounce: 'BOUNCED',
  blocked: 'REJECTED',
  invalid_email: 'REJECTED',
  spam: 'REJECTED',
  unsubscribed: 'REJECTED',
  error: 'FAILED',
  deferred: 'FAILED',
};

function hashToken(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export const brevoWebhookService = {
  verifyAuthenticity(headers: Record<string, string | string[] | undefined>, queryToken?: string): boolean {
    const secret = getEnv().BREVO_WEBHOOK_SECRET?.trim() ?? '';
    if (!secret) {
      // If no webhook secret is configured in non-test environments, reject forged webhook ingestion
      return getEnv().NODE_ENV === 'test';
    }

    const authHeader = String(headers.authorization ?? '');
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const tokenHeader = String(headers['x-brevo-webhook-token'] ?? '').trim();
    const candidate = bearer || tokenHeader || (queryToken?.trim() ?? '');

    if (!candidate) return false;
    return timingSafeCompareHex(hashToken(secret), hashToken(candidate));
  },

  async processEvent(payload: BrevoWebhookPayload) {
    const rawEvent = String(payload.event ?? '').trim().toLowerCase();
    const messageId = String(payload['message-id'] ?? payload.messageId ?? '').trim() || null;
    const recipientEmail = String(payload.email ?? '').trim() || null;
    const occurredAt =
      typeof payload.ts_event === 'number'
        ? new Date(payload.ts_event * 1000).toISOString()
        : payload.date
        ? new Date(payload.date).toISOString()
        : new Date().toISOString();

    const providerEventId = payload.id
      ? `brevo:${payload.id}`
      : `brevo:${rawEvent}:${messageId ?? 'none'}:${recipientEmail ?? 'none'}:${occurredAt}`;

    const admin = createSupabaseAdminClient();
    const { data: existing } = await admin
      .from('email_webhook_events')
      .select('id')
      .eq('provider_event_id', providerEventId)
      .maybeSingle();

    if (existing) {
      return { deduplicated: true as const, eventId: existing.id as string };
    }

    const mappedStatus = BREVO_STATUS_MAP[rawEvent] ?? null;

    const { data: inserted, error } = await admin
      .from('email_webhook_events')
      .insert({
        provider: 'brevo',
        provider_event_id: providerEventId,
        provider_message_id: messageId,
        event_type: rawEvent || 'unknown',
        recipient_email: recipientEmail,
        occurred_at: occurredAt,
        payload,
        processed: Boolean(mappedStatus && messageId),
      })
      .select('id')
      .single();

    if (error || !inserted) {
      return { deduplicated: true as const, eventId: null };
    }

    if (mappedStatus && messageId) {
      const updatePatch: Record<string, unknown> = {
        status: mappedStatus,
        provider_status: rawEvent,
        updated_at: new Date().toISOString(),
      };
      if (mappedStatus === 'DELIVERED') {
        updatePatch.delivered_at = occurredAt;
      } else if (mappedStatus === 'BOUNCED') {
        updatePatch.bounced_at = occurredAt;
        updatePatch.error_message = payload.reason ?? 'Email bounced at recipient mail server.';
      } else if (mappedStatus === 'REJECTED' || mappedStatus === 'FAILED') {
        updatePatch.error_message = payload.reason ?? `Brevo reported webhook event: ${rawEvent}`;
      }

      await admin
        .from('notification_delivery_attempts')
        .update(updatePatch)
        .eq('provider_message_id', messageId);
    }

    return {
      deduplicated: false as const,
      eventId: inserted.id as string,
      mappedStatus,
      providerMessageId: messageId,
    };
  },
};
