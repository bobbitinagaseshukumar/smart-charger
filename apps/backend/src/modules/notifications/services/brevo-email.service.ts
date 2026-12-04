import { getEnv } from '../../../config/env.js';
import { logger } from '../../../config/logger.js';

const BREVO_SEND_EMAIL_URL = 'https://api.brevo.com/v3/smtp/email';
const BREVO_SENDERS_URL = 'https://api.brevo.com/v3/senders';
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export interface BrevoSendEmailInput {
  toEmail: string;
  toName?: string | null;
  subject: string;
  htmlContent: string;
  textContent: string;
  idempotencyKey?: string;
  tags?: string[];
}

export interface BrevoSendEmailResult {
  status: 'ACCEPTED_BY_BREVO' | 'REJECTED' | 'FAILED' | 'SKIPPED_UNCONFIGURED';
  providerMessageId?: string;
  providerStatus: string;
  errorMessage?: string;
  retryable: boolean;
}

export function isValidEmailAddress(email: string): boolean {
  const trimmed = email.trim();
  return trimmed.length <= 254 && EMAIL_REGEX.test(trimmed);
}

/**
 * Centralized Brevo Transactional Email API v3 integration.
 * Strictly separates API acceptance ("ACCEPTED_BY_BREVO") from provider inbox delivery confirmation,
 * classifies transient vs permanent failures for safe retries, and never logs credentials.
 */
export const brevoEmailService = {
  isConfigured(): boolean {
    const env = getEnv();
    return Boolean(env.BREVO_API_KEY?.trim() && env.BREVO_SENDER_EMAIL?.trim());
  },

  async sendEmail(input: BrevoSendEmailInput): Promise<BrevoSendEmailResult> {
    const env = getEnv();
    const apiKey = env.BREVO_API_KEY?.trim() ?? '';
    const senderEmail = env.BREVO_SENDER_EMAIL?.trim() ?? '';
    const senderName = env.BREVO_SENDER_NAME?.trim() || 'SMART SWITCH';
    const supportEmail = env.SUPPORT_EMAIL?.trim() || senderEmail;
    const webhookUrl = env.EMAIL_ALERT_WEBHOOK_URL?.trim() ?? '';

    if (!apiKey || !senderEmail) {
      if (webhookUrl) {
        return this.sendViaFallbackRelay(webhookUrl, input);
      }
      return {
        status: 'SKIPPED_UNCONFIGURED',
        providerStatus: 'unconfigured',
        errorMessage: 'Configure BREVO_API_KEY and BREVO_SENDER_EMAIL to enable Brevo email delivery.',
        retryable: false,
      };
    }

    if (!isValidEmailAddress(input.toEmail)) {
      return {
        status: 'REJECTED',
        providerStatus: 'invalid_recipient_email',
        errorMessage: 'Recipient email address is invalid.',
        retryable: false,
      };
    }

    if (!isValidEmailAddress(senderEmail)) {
      return {
        status: 'FAILED',
        providerStatus: 'invalid_sender_email',
        errorMessage: 'Configured BREVO_SENDER_EMAIL is invalid.',
        retryable: false,
      };
    }

    try {
      const response = await fetch(BREVO_SEND_EMAIL_URL, {
        method: 'POST',
        signal: typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(8000) : undefined,
        headers: {
          'api-key': apiKey,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          sender: {
            email: senderEmail,
            name: senderName,
          },
          replyTo: isValidEmailAddress(supportEmail)
            ? { email: supportEmail, name: `${senderName} Support` }
            : undefined,
          to: [
            {
              email: input.toEmail.trim(),
              name: input.toName?.trim() || input.toEmail.trim(),
            },
          ],
          subject: input.subject.slice(0, 240),
          htmlContent: input.htmlContent,
          textContent: input.textContent,
          tags: (input.tags ?? ['smart-switch']).slice(0, 5),
          headers: input.idempotencyKey
            ? { 'X-Idempotency-Key': input.idempotencyKey.slice(0, 128) }
            : undefined,
        }),
      });

      const body = (await response.json().catch(() => ({}))) as {
        messageId?: string;
        code?: string;
        message?: string;
      };

      if (!response.ok) {
        const retryable = response.status === 408 || response.status === 429 || response.status >= 500;
        const status = response.status === 400 ? 'REJECTED' : 'FAILED';
        const safeErr = body.message
          ? `Brevo HTTP ${response.status}: ${String(body.message).slice(0, 180)}`
          : `Brevo API returned HTTP ${response.status}`;

        logger.warn({ httpStatus: response.status, retryable }, 'Brevo email request failed.');
        return {
          status,
          providerStatus: body.code ? String(body.code) : `http_${response.status}`,
          errorMessage: safeErr,
          retryable,
        };
      }

      return {
        status: 'ACCEPTED_BY_BREVO',
        providerMessageId: body.messageId,
        providerStatus: 'accepted',
        retryable: false,
      };
    } catch (err) {
      logger.warn(
        { err: err instanceof Error ? err.message : 'network_error' },
        'Brevo network delivery error.'
      );
      return {
        status: 'FAILED',
        providerStatus: 'network_error',
        errorMessage: err instanceof Error ? err.message : 'Network error connecting to Brevo.',
        retryable: true,
      };
    }
  },

  async sendViaFallbackRelay(
    relayUrl: string,
    input: BrevoSendEmailInput
  ): Promise<BrevoSendEmailResult> {
    try {
      const response = await fetch(relayUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: input.toEmail,
          recipientName: input.toName,
          subject: input.subject,
          text: input.textContent,
          html: input.htmlContent,
          idempotencyKey: input.idempotencyKey,
        }),
      });
      if (!response.ok) {
        return {
          status: 'FAILED',
          providerStatus: `relay_http_${response.status}`,
          errorMessage: `Email relay returned HTTP ${response.status}`,
          retryable: response.status >= 500 || response.status === 429,
        };
      }
      return {
        status: 'ACCEPTED_BY_BREVO',
        providerStatus: 'relay_accepted',
        retryable: false,
      };
    } catch (err) {
      return {
        status: 'FAILED',
        providerStatus: 'relay_error',
        errorMessage: err instanceof Error ? err.message : 'Email relay error.',
        retryable: true,
      };
    }
  },

  async verifySenderConfiguration(): Promise<{
    configured: boolean;
    senderEmail: string;
    senderVerified: boolean | null;
    availableSenders: Array<{ email: string; name: string; active: boolean }>;
  }> {
    const env = getEnv();
    const apiKey = env.BREVO_API_KEY?.trim() ?? '';
    const senderEmail = env.BREVO_SENDER_EMAIL?.trim() ?? '';

    if (!apiKey || !senderEmail) {
      return {
        configured: false,
        senderEmail,
        senderVerified: null,
        availableSenders: [],
      };
    }

    try {
      const response = await fetch(BREVO_SENDERS_URL, {
        headers: { 'api-key': apiKey, Accept: 'application/json' },
      });
      if (!response.ok) {
        return { configured: true, senderEmail, senderVerified: null, availableSenders: [] };
      }
      const data = (await response.json().catch(() => ({}))) as {
        senders?: Array<{ email: string; name: string; active: boolean }>;
      };
      const senders = (data.senders ?? []).map((s) => ({
        email: s.email,
        name: s.name,
        active: Boolean(s.active),
      }));
      const matched = senders.find(
        (s) => s.email.toLowerCase() === senderEmail.toLowerCase() && s.active
      );
      return {
        configured: true,
        senderEmail,
        senderVerified: Boolean(matched),
        availableSenders: senders,
      };
    } catch {
      return { configured: true, senderEmail, senderVerified: null, availableSenders: [] };
    }
  },
};
