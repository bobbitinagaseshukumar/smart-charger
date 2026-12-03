import { ApiError } from '../../../utils/ApiError.js';
import { parsePagination } from '../../../utils/pagination.js';
import { createSupabaseAdminClient } from '../../../config/supabase.js';
import type { AuthenticatedUserContext } from '../../../types/express.js';
import type {
  NotificationPreferenceRecord,
  PerDeviceNotificationPreference,
} from '../domain/notification.types.js';
import { emailChannel } from '../channels/email.channel.js';
import { notificationPreferenceService } from './notification-preference.service.js';
import { notificationDispatcherService } from './notification-dispatcher.service.js';
import { emailMonitoringService, isAdminContext } from './email-monitoring.service.js';
import { summaryReportService } from './summary-report.service.js';

function toPreferenceDto(record: NotificationPreferenceRecord) {
  return {
    categories: {
      CHARGING_STARTED: record.charging_events,
      CHARGING_STOPPED: record.charging_events,
      TARGET_REACHED: record.charging_events,
      SCHEDULE_STARTED: record.automation_events,
      SCHEDULE_COMPLETED: record.automation_events,
      DEVICE_DISCONNECTED: record.device_connectivity,
      DEVICE_RECONNECTED: record.device_connectivity,
      PAIRING_COMPLETED: record.device_connectivity,
      DEVICE_ERROR: record.fault_notifications,
      SECURITY_ALERT: record.account_security_emails ?? true,
    },
    pushEnabled: record.push_enabled,
    emailAlertsEnabled: record.email_alerts_enabled,
    inAppEnabled: record.in_app_enabled,
    chargingUpdatesEnabled: record.charging_events,
    automationUpdatesEnabled: record.automation_events,
    deviceConnectivityEnabled: record.device_connectivity,
    informationalEmails: record.informational_emails ?? true,
    warningEmails: (record.warning_emails ?? true) && record.safety_warnings,
    accountSecurityEmails: record.account_security_emails ?? true,
    dailySummaryEnabled: record.daily_summary_enabled ?? false,
    monthlySummaryEnabled: record.monthly_summary_enabled ?? true,
    devicePreferences: record.device_preferences ?? {},
    // Preserve snake_case aliases cleanly for API consumers
    charging_events: record.charging_events,
    automation_events: record.automation_events,
    device_connectivity: record.device_connectivity,
    safety_warnings: record.safety_warnings,
    fault_notifications: record.fault_notifications,
    push_enabled: record.push_enabled,
    email_alerts_enabled: record.email_alerts_enabled,
    in_app_enabled: record.in_app_enabled,
    informational_emails: record.informational_emails ?? true,
    warning_emails: record.warning_emails ?? true,
    account_security_emails: record.account_security_emails ?? true,
    daily_summary_enabled: record.daily_summary_enabled ?? false,
    monthly_summary_enabled: record.monthly_summary_enabled ?? true,
    device_preferences: record.device_preferences ?? {},
    channel_matrix: record.channel_matrix ?? {},
  };
}

function normalizePreferencePatch(
  raw: Record<string, unknown>
): Partial<Omit<NotificationPreferenceRecord, 'user_id'>> {
  const patch: Partial<Omit<NotificationPreferenceRecord, 'user_id'>> = {};
  const cats = (raw.categories && typeof raw.categories === 'object'
    ? raw.categories
    : {}) as Record<string, unknown>;

  if (typeof raw.push_enabled === 'boolean') patch.push_enabled = raw.push_enabled;
  else if (typeof raw.pushEnabled === 'boolean') patch.push_enabled = raw.pushEnabled;

  if (typeof raw.email_alerts_enabled === 'boolean')
    patch.email_alerts_enabled = raw.email_alerts_enabled;
  else if (typeof raw.emailAlertsEnabled === 'boolean')
    patch.email_alerts_enabled = raw.emailAlertsEnabled;

  if (typeof raw.in_app_enabled === 'boolean') patch.in_app_enabled = raw.in_app_enabled;
  else if (typeof raw.inAppEnabled === 'boolean') patch.in_app_enabled = raw.inAppEnabled;

  if (typeof raw.charging_events === 'boolean') patch.charging_events = raw.charging_events;
  else if (typeof raw.chargingUpdatesEnabled === 'boolean')
    patch.charging_events = raw.chargingUpdatesEnabled;
  else if (typeof cats.CHARGING_STARTED === 'boolean')
    patch.charging_events = cats.CHARGING_STARTED;

  if (typeof raw.automation_events === 'boolean') patch.automation_events = raw.automation_events;
  else if (typeof raw.automationUpdatesEnabled === 'boolean')
    patch.automation_events = raw.automationUpdatesEnabled;
  else if (typeof cats.SCHEDULE_STARTED === 'boolean')
    patch.automation_events = cats.SCHEDULE_STARTED;

  if (typeof raw.device_connectivity === 'boolean')
    patch.device_connectivity = raw.device_connectivity;
  else if (typeof raw.deviceConnectivityEnabled === 'boolean')
    patch.device_connectivity = raw.deviceConnectivityEnabled;
  else if (typeof cats.DEVICE_DISCONNECTED === 'boolean')
    patch.device_connectivity = cats.DEVICE_DISCONNECTED;

  if (typeof raw.safety_warnings === 'boolean') patch.safety_warnings = raw.safety_warnings;
  if (typeof raw.fault_notifications === 'boolean')
    patch.fault_notifications = raw.fault_notifications;

  if (typeof raw.informational_emails === 'boolean')
    patch.informational_emails = raw.informational_emails;
  else if (typeof raw.informationalEmails === 'boolean')
    patch.informational_emails = raw.informationalEmails;

  if (typeof raw.warning_emails === 'boolean') {
    patch.warning_emails = raw.warning_emails;
    patch.safety_warnings = raw.warning_emails;
  } else if (typeof raw.warningEmails === 'boolean') {
    patch.warning_emails = raw.warningEmails;
    patch.safety_warnings = raw.warningEmails;
  }

  if (typeof raw.account_security_emails === 'boolean')
    patch.account_security_emails = raw.account_security_emails;
  else if (typeof raw.accountSecurityEmails === 'boolean')
    patch.account_security_emails = raw.accountSecurityEmails;

  if (typeof raw.daily_summary_enabled === 'boolean')
    patch.daily_summary_enabled = raw.daily_summary_enabled;
  else if (typeof raw.dailySummaryEnabled === 'boolean')
    patch.daily_summary_enabled = raw.dailySummaryEnabled;

  if (typeof raw.monthly_summary_enabled === 'boolean')
    patch.monthly_summary_enabled = raw.monthly_summary_enabled;
  else if (typeof raw.monthlySummaryEnabled === 'boolean')
    patch.monthly_summary_enabled = raw.monthlySummaryEnabled;

  const devPrefs = raw.device_preferences ?? raw.devicePreferences;
  if (devPrefs && typeof devPrefs === 'object' && !Array.isArray(devPrefs)) {
    patch.device_preferences = devPrefs as Record<string, PerDeviceNotificationPreference>;
  }

  if (raw.channel_matrix && typeof raw.channel_matrix === 'object') {
    patch.channel_matrix = raw.channel_matrix as NotificationPreferenceRecord['channel_matrix'];
  }

  return patch;
}

export const moduleNotificationService = {
  async listNotifications(auth: AuthenticatedUserContext, query: Record<string, unknown>) {
    const { page, limit, from, to } = parsePagination(query);
    let q = auth.supabase
      .from('notifications')
      .select('*', { count: 'exact' })
      .eq('user_id', auth.userId)
      .order('created_at', { ascending: false })
      .range(from, to);

    if (typeof query.category === 'string' && query.category.trim()) {
      q = q.eq('category', query.category.trim().toUpperCase());
    }
    if (query.unreadOnly === 'true') {
      q = q.eq('is_read', false);
    }

    const { data, count, error } = await q;
    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to load notifications.');
    }

    const unreadCount = await this.getUnreadCount(auth);
    return {
      items: data ?? [],
      unreadCount,
      page,
      limit,
      total: count ?? null,
    };
  },

  async getUnreadCount(auth: AuthenticatedUserContext): Promise<number> {
    const { count, error } = await auth.supabase
      .from('notifications')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', auth.userId)
      .eq('is_read', false);

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to count unread notifications.');
    }
    return count ?? 0;
  },

  async getNotificationById(auth: AuthenticatedUserContext, notificationId: string) {
    const { data, error } = await auth.supabase
      .from('notifications')
      .select('*')
      .eq('id', notificationId)
      .eq('user_id', auth.userId)
      .maybeSingle();

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to load notification details.');
    }
    if (!data) {
      throw new ApiError(404, 'NOTIFICATION_NOT_FOUND', 'Notification not found.');
    }
    return data;
  },

  async markRead(auth: AuthenticatedUserContext, notificationId: string) {
    const { data, error } = await auth.supabase
      .from('notifications')
      .update({ is_read: true, read_at: new Date().toISOString() })
      .eq('id', notificationId)
      .eq('user_id', auth.userId)
      .select('*')
      .maybeSingle();

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to update notification.');
    }
    if (!data) {
      throw new ApiError(404, 'NOTIFICATION_NOT_FOUND', 'Notification not found.');
    }
    return data;
  },

  async markAllRead(auth: AuthenticatedUserContext) {
    const { error } = await auth.supabase
      .from('notifications')
      .update({ is_read: true, read_at: new Date().toISOString() })
      .eq('user_id', auth.userId)
      .eq('is_read', false);

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to mark all notifications read.');
    }
    return { markedAllRead: true };
  },

  async deleteNotification(auth: AuthenticatedUserContext, notificationId: string) {
    const { data, error } = await auth.supabase
      .from('notifications')
      .delete()
      .eq('id', notificationId)
      .eq('user_id', auth.userId)
      .select('id')
      .maybeSingle();

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to delete notification.');
    }
    if (!data) {
      throw new ApiError(404, 'NOTIFICATION_NOT_FOUND', 'Notification not found.');
    }
    return { deleted: true, notificationId };
  },

  async clearAllNotifications(auth: AuthenticatedUserContext) {
    const { error } = await auth.supabase
      .from('notifications')
      .delete()
      .eq('user_id', auth.userId);

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to clear notifications.');
    }
    return { cleared: true };
  },

  async getPreferences(auth: AuthenticatedUserContext) {
    const record = await notificationPreferenceService.getPreferences(auth.supabase, auth.userId);
    return toPreferenceDto(record);
  },

  async updatePreferences(
    auth: AuthenticatedUserContext,
    patch: Record<string, unknown>
  ) {
    const normalized = normalizePreferencePatch(patch);
    const updated = await notificationPreferenceService.upsertPreferences(
      auth.supabase,
      auth.userId,
      normalized
    );
    return toPreferenceDto(updated);
  },

  async sendTestEmail(auth: AuthenticatedUserContext) {
    const admin = createSupabaseAdminClient();
    const { data: profile } = await admin
      .from('profiles')
      .select('email, full_name, timezone')
      .eq('id', auth.userId)
      .maybeSingle();

    const recipientEmail = (profile?.email as string | null) ?? auth.email ?? '';
    if (!recipientEmail) {
      throw new ApiError(400, 'NO_RECIPIENT_EMAIL', 'Your account has no registered email address.');
    }

    const result = await emailChannel.sendDirectTransactional({
      userId: auth.userId,
      recipientEmail,
      userName: (profile?.full_name as string | null) ?? null,
      timezone: (profile?.timezone as string | null) ?? 'UTC',
      eventType: 'test_email',
      sourceEventId: `test_${Date.now()}`,
      metadata: {
        reason: 'User-initiated email notification test from Notification Settings.',
      },
    });

    if (result.status === 'SKIPPED_UNCONFIGURED') {
      throw new ApiError(
        503,
        'EMAIL_PROVIDER_UNCONFIGURED',
        result.errorMessage ?? 'Brevo email service is not configured.'
      );
    }

    if (result.status === 'FAILED' || result.status === 'REJECTED') {
      throw new ApiError(
        502,
        'EMAIL_DELIVERY_FAILED',
        result.errorMessage ?? 'Brevo rejected or failed to accept the test email.'
      );
    }

    return {
      acceptedByBrevo: result.status === 'ACCEPTED_BY_BREVO',
      status: result.status,
      provider: 'brevo',
      providerMessageId: result.providerMessageId ?? null,
      recipientEmail,
      subject: result.subject ?? 'Smart Switch | Email Delivery Verification Test',
      note: 'Brevo accepted the message for delivery. Final inbox delivery is confirmed asynchronously via provider webhooks.',
    };
  },

  async listEmailDeliveries(auth: AuthenticatedUserContext, query: Record<string, unknown>) {
    return emailMonitoringService.listUserEmailDeliveries(auth, query);
  },

  async triggerSummaryEmail(
    auth: AuthenticatedUserContext,
    input: { period?: 'daily' | 'monthly'; deviceId?: string | null }
  ) {
    return summaryReportService.sendUserActivitySummary(
      auth,
      input.period ?? 'monthly',
      input.deviceId ?? null
    );
  },

  async getAdminEmailMonitoring(auth: AuthenticatedUserContext, query: Record<string, unknown>) {
    if (!isAdminContext(auth)) {
      throw new ApiError(403, 'FORBIDDEN', 'Admin privileges are required to view global email monitoring.');
    }
    return emailMonitoringService.getAdminMonitoringSummary(query);
  },

  async retryFailedEmails(auth: AuthenticatedUserContext) {
    if (!isAdminContext(auth)) {
      throw new ApiError(403, 'FORBIDDEN', 'Admin privileges are required to trigger manual delivery retries.');
    }
    return notificationDispatcherService.retryFailedDeliveries();
  },

  async registerPushToken(
    auth: AuthenticatedUserContext,
    input: { token: string; platform: 'android' | 'ios' | 'web'; provider?: 'expo' | 'fcm' | 'apns'; deviceLabel?: string }
  ) {
    const nowIso = new Date().toISOString();
    const { data, error } = await auth.supabase
      .from('push_device_tokens')
      .upsert(
        {
          user_id: auth.userId,
          token: input.token.trim(),
          platform: input.platform,
          provider: input.provider ?? 'expo',
          device_label: input.deviceLabel ?? null,
          active: true,
          last_refreshed_at: nowIso,
          updated_at: nowIso,
        },
        { onConflict: 'user_id,token' }
      )
      .select('*')
      .single();

    if (error || !data) {
      throw new ApiError(500, 'PUSH_TOKEN_SAVE_FAILED', 'Unable to register push device token.');
    }
    return data;
  },

  async revokePushToken(auth: AuthenticatedUserContext, token?: string) {
    let q = auth.supabase
      .from('push_device_tokens')
      .update({ active: false, updated_at: new Date().toISOString() })
      .eq('user_id', auth.userId);

    if (token) {
      q = q.eq('token', token.trim());
    }

    const { error } = await q;
    if (error) {
      throw new ApiError(500, 'PUSH_TOKEN_REVOKE_FAILED', 'Unable to revoke push device token.');
    }
    return { revoked: true };
  },
};
