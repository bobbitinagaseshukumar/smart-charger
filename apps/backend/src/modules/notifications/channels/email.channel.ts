import { createSupabaseAdminClient } from '../../../config/supabase.js';
import { getEnv } from '../../../config/env.js';
import type { ChannelDispatchResult } from '../domain/notification.types.js';

const BREVO_SEND_EMAIL_URL = 'https://api.brevo.com/v3/smtp/email';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Email alert channel supporting Brevo Transactional Email API v3 (BREVO_API_KEY + BREVO_SENDER_EMAIL)
 * and optional HTTPS relay webhook fallback (EMAIL_ALERT_WEBHOOK_URL).
 * Safely skips without failure when unconfigured so core notifications always persist.
 */
export const emailChannel = {
  async send(input: {
    userId: string;
    notificationId: string;
    title: string;
    message: string;
    severity: string;
    category: string;
  }): Promise<ChannelDispatchResult> {
    const env = getEnv();
    const useBrevo = Boolean(env.BREVO_API_KEY.trim() && env.BREVO_SENDER_EMAIL.trim());
    const useWebhook = Boolean(env.EMAIL_ALERT_WEBHOOK_URL.trim());

    if (!useBrevo && !useWebhook) {
      return {
        channel: 'email',
        status: 'SKIPPED_UNCONFIGURED',
        errorMessage: 'Configure BREVO_API_KEY + BREVO_SENDER_EMAIL (or EMAIL_ALERT_WEBHOOK_URL) to enable email alerts.',
      };
    }

    const admin = createSupabaseAdminClient();
    const { data: profile } = await admin
      .from('profiles')
      .select('email, full_name')
      .eq('id', input.userId)
      .maybeSingle();

    if (!profile?.email) {
      return {
        channel: 'email',
        status: 'SKIPPED_UNCONFIGURED',
        errorMessage: 'User has no destination email address.',
      };
    }

    const subject = `[SMART SWITCH] ${input.title}`;

    try {
      if (useBrevo) {
        const response = await fetch(BREVO_SEND_EMAIL_URL, {
          method: 'POST',
          headers: {
            'api-key': env.BREVO_API_KEY.trim(),
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            sender: {
              email: env.BREVO_SENDER_EMAIL.trim(),
              name: env.BREVO_SENDER_NAME.trim() || 'SMART SWITCH',
            },
            to: [
              {
                email: profile.email,
                name: profile.full_name || profile.email,
              },
            ],
            subject,
            textContent: `${input.message}\n\nCategory: ${input.category}\nSeverity: ${input.severity}`,
            htmlContent: `<div style="font-family:sans-serif;line-height:1.5"><h3>${escapeHtml(
              input.title
            )}</h3><p>${escapeHtml(input.message)}</p><p style="color:#666;font-size:12px">Category: ${escapeHtml(
              input.category
            )} | Severity: ${escapeHtml(input.severity)}</p></div>`,
          }),
        });

        if (!response.ok) {
          return {
            channel: 'email',
            status: 'FAILED',
            errorMessage: `Brevo API returned HTTP ${response.status}`,
          };
        }

        const json = (await response.json().catch(() => ({}))) as { messageId?: string };
        return {
          channel: 'email',
          status: 'SENT',
          providerMessageId: json.messageId,
        };
      }

      const response = await fetch(env.EMAIL_ALERT_WEBHOOK_URL.trim(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: profile.email,
          recipientName: profile.full_name,
          subject,
          text: input.message,
          severity: input.severity,
          category: input.category,
          notificationId: input.notificationId,
        }),
      });

      if (!response.ok) {
        return {
          channel: 'email',
          status: 'FAILED',
          errorMessage: `Email relay returned HTTP ${response.status}`,
        };
      }

      return { channel: 'email', status: 'SENT' };
    } catch (err) {
      return {
        channel: 'email',
        status: 'FAILED',
        errorMessage: err instanceof Error ? err.message : 'Email delivery error.',
      };
    }
  },
};
