import { createSupabaseAdminClient } from '../../../config/supabase.js';
import { getEnv } from '../../../config/env.js';
import { ApiError } from '../../../utils/ApiError.js';
import { parsePagination } from '../../../utils/pagination.js';
import type { AuthenticatedUserContext } from '../../../types/express.js';
import { brevoEmailService } from './brevo-email.service.js';

export function isAdminContext(auth: AuthenticatedUserContext): boolean {
  const configuredAdmins = (getEnv().ADMIN_USER_EMAILS ?? '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

  if (auth.email && configuredAdmins.includes(auth.email.toLowerCase())) {
    return true;
  }

  return false;
}

export const emailMonitoringService = {
  async listUserEmailDeliveries(auth: AuthenticatedUserContext, query: Record<string, unknown>) {
    const { page, limit, from, to } = parsePagination(query);

    const { data, count, error } = await auth.supabase
      .from('notification_delivery_attempts')
      .select(
        'id, notification_id, channel, status, attempt_count, max_attempts, provider_message_id, provider_name, provider_status, recipient_email, subject, template_id, template_version, priority, accepted_at, delivered_at, bounced_at, error_message, created_at, updated_at',
        { count: 'exact' }
      )
      .eq('channel', 'email')
      .order('created_at', { ascending: false })
      .range(from, to);

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to retrieve email delivery status history.');
    }

    return {
      items: data ?? [],
      page,
      limit,
      total: count ?? null,
    };
  },

  async getAdminMonitoringSummary(query: Record<string, unknown>) {
    const admin = createSupabaseAdminClient();
    const limit = Math.min(100, Math.max(10, Number(query.limit ?? 50)));

    const { data: attempts, error } = await admin
      .from('notification_delivery_attempts')
      .select(
        'id, notification_id, user_id, channel, status, attempt_count, max_attempts, next_retry_at, provider_message_id, provider_name, provider_status, recipient_email, subject, template_id, template_version, priority, accepted_at, delivered_at, bounced_at, error_message, created_at, updated_at'
      )
      .eq('channel', 'email')
      .order('created_at', { ascending: false })
      .limit(500);

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to retrieve admin email delivery metrics.');
    }

    const rows = attempts ?? [];
    const totalAttempted = rows.length;
    const acceptedByBrevo = rows.filter(
      (r) => r.status === 'ACCEPTED_BY_BREVO' || r.status === 'SENT' || r.status === 'DELIVERED'
    ).length;
    const deliveredConfirmed = rows.filter((r) => r.status === 'DELIVERED').length;
    const bounced = rows.filter((r) => r.status === 'BOUNCED').length;
    const rejected = rows.filter((r) => r.status === 'REJECTED').length;
    const failed = rows.filter(
      (r) => r.status === 'FAILED' || r.status === 'RETRY_EXHAUSTED'
    ).length;
    const pendingRetries = rows.filter(
      (r) => r.status === 'PENDING' || (r.status === 'FAILED' && Boolean(r.next_retry_at))
    ).length;
    const suppressedCooldown = rows.filter((r) => r.status === 'SUPPRESSED_COOLDOWN').length;
    const criticalAlertsSent = rows.filter(
      (r) =>
        r.priority === 'CRITICAL' &&
        (r.status === 'ACCEPTED_BY_BREVO' || r.status === 'SENT' || r.status === 'DELIVERED')
    ).length;

    const recentErrors = rows
      .filter((r) => r.status === 'FAILED' || r.status === 'RETRY_EXHAUSTED' || r.status === 'BOUNCED' || r.status === 'REJECTED')
      .slice(0, 20)
      .map((r) => ({
        id: r.id,
        status: r.status,
        recipientEmail: r.recipient_email,
        subject: r.subject,
        templateId: r.template_id,
        priority: r.priority,
        attemptCount: r.attempt_count,
        errorMessage: r.error_message,
        createdAt: r.created_at,
      }));

    const brevoHealth = await brevoEmailService.verifySenderConfiguration();

    return {
      metrics: {
        totalAttempted,
        acceptedByBrevo,
        deliveredConfirmed,
        bounced,
        rejected,
        failed,
        pendingRetries,
        suppressedCooldown,
        criticalAlertsSent,
      },
      brevoStatus: {
        ...brevoHealth,
        senderName: getEnv().BREVO_SENDER_NAME || 'SMART SWITCH',
        webhookSecretConfigured: Boolean(getEnv().BREVO_WEBHOOK_SECRET?.trim()),
      },
      recentErrors,
      emailEventHistory: rows.slice(0, limit),
    };
  },
};
