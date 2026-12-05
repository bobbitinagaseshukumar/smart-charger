import type { SupabaseClient } from '@supabase/supabase-js';
import { createSupabaseAdminClient } from '../../../config/supabase.js';
import type {
  DeliveryChannel,
  NotificationDomainCategory,
  NotificationPriority,
  NotificationSeverity,
} from '../domain/notification.enums.js';
import type { NotificationPreferenceRecord } from '../domain/notification.types.js';

export function buildDefaultPreferences(userId: string): NotificationPreferenceRecord {
  return {
    user_id: userId,
    charging_events: true,
    automation_events: true,
    device_connectivity: true,
    safety_warnings: true,
    fault_notifications: true,
    push_enabled: true,
    email_alerts_enabled: false,
    in_app_enabled: true,
    informational_emails: true,
    account_security_emails: true,
    warning_emails: true,
    daily_summary_enabled: false,
    monthly_summary_enabled: true,
    device_preferences: {},
    channel_matrix: {},
  };
}

export interface ChannelResolutionOptions {
  priority?: NotificationPriority;
  mandatory?: boolean;
  deviceId?: string | null;
}

/**
 * Resolves eligible delivery channels from user preferences and per-device settings
 * without ever letting preferences silence mandatory critical safety or essential security notices.
 */
export function resolveEnabledChannelsForEvent(
  prefs: NotificationPreferenceRecord,
  category: NotificationDomainCategory,
  severity: NotificationSeverity,
  options?: ChannelResolutionOptions
): DeliveryChannel[] {
  const mandatory =
    Boolean(options?.mandatory) ||
    (category === 'SAFETY_FAULT' && severity === 'critical');
  const priority = options?.priority;
  const devicePref = options?.deviceId ? prefs.device_preferences?.[options.deviceId] : undefined;

  const categoryAllowed =
    category === 'CHARGING'
      ? prefs.charging_events && (devicePref?.charging_events ?? true)
      : category === 'AUTOMATION'
      ? prefs.automation_events
      : category === 'DEVICE'
      ? prefs.device_connectivity
      : category === 'SAFETY_FAULT'
      ? severity === 'warning'
        ? prefs.safety_warnings && (devicePref?.warning_emails ?? true)
        : mandatory || prefs.fault_notifications
      : category === 'SECURITY' || category === 'ACCOUNT'
      ? prefs.account_security_emails ?? true
      : true;

  if (!categoryAllowed && !mandatory) return [];

  const matrix = prefs.channel_matrix?.[category] ?? {};
  const channels: DeliveryChannel[] = [];

  if ((matrix.in_app ?? prefs.in_app_enabled) === true || mandatory) {
    channels.push('in_app');
  }
  if ((matrix.push ?? prefs.push_enabled) === true || mandatory) {
    channels.push('push');
  }

  let emailAllowedByPriority = true;
  if (priority === 'INFO') {
    emailAllowedByPriority = prefs.informational_emails ?? true;
  } else if (priority === 'WARNING') {
    emailAllowedByPriority =
      (prefs.warning_emails ?? true) && (devicePref?.warning_emails ?? true);
  } else if (priority === 'SUMMARY') {
    emailAllowedByPriority =
      (prefs.monthly_summary_enabled ?? true) || (prefs.daily_summary_enabled ?? false);
  }

  const deviceEmailEnabled = devicePref?.email_enabled ?? true;
  const baseEmailEnabled = (matrix.email ?? prefs.email_alerts_enabled) === true;

  if (mandatory || (baseEmailEnabled && deviceEmailEnabled && emailAllowedByPriority)) {
    channels.push('email');
  }

  return channels;
}

export const notificationPreferenceService = {
  async getPreferences(client: SupabaseClient, userId: string): Promise<NotificationPreferenceRecord> {
    const { data } = await client
      .from('notification_preferences')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();

    const defaults = buildDefaultPreferences(userId);
    if (!data) return defaults;
    return {
      ...defaults,
      ...(data as Partial<NotificationPreferenceRecord>),
      user_id: userId,
    };
  },

  async upsertPreferences(
    client: SupabaseClient,
    userId: string,
    patch: Partial<Omit<NotificationPreferenceRecord, 'user_id'>>
  ): Promise<NotificationPreferenceRecord> {
    const current = await this.getPreferences(client, userId);
    const merged: NotificationPreferenceRecord = {
      ...current,
      ...patch,
      device_preferences:
        patch.device_preferences !== undefined
          ? { ...(current.device_preferences ?? {}), ...patch.device_preferences }
          : current.device_preferences ?? {},
      channel_matrix:
        patch.channel_matrix !== undefined
          ? { ...(current.channel_matrix ?? {}), ...patch.channel_matrix }
          : current.channel_matrix ?? {},
      user_id: userId,
    };

    const { data, error } = await client
      .from('notification_preferences')
      .upsert(
        {
          ...merged,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id' }
      )
      .select('*')
      .single();

    if (error || !data) {
      throw new Error('UNABLE_TO_SAVE_NOTIFICATION_PREFERENCES');
    }

    return data as NotificationPreferenceRecord;
  },

  async getAdminPreferences(userId: string): Promise<NotificationPreferenceRecord> {
    return this.getPreferences(createSupabaseAdminClient(), userId);
  },
};
