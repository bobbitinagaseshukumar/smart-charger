import type { SupabaseClient } from '@supabase/supabase-js';
import { createSupabaseAdminClient } from '../../../config/supabase.js';
import type {
  DeliveryChannel,
  NotificationDomainCategory,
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
    channel_matrix: {},
  };
}

/**
 * Resolves eligible delivery channels from user preferences without ever letting
 * notification preferences alter physical controller safety behavior.
 */
export function resolveEnabledChannelsForEvent(
  prefs: NotificationPreferenceRecord,
  category: NotificationDomainCategory,
  severity: NotificationSeverity
): DeliveryChannel[] {
  const categoryAllowed =
    category === 'CHARGING'
      ? prefs.charging_events
      : category === 'AUTOMATION'
      ? prefs.automation_events
      : category === 'DEVICE'
      ? prefs.device_connectivity
      : category === 'SAFETY_FAULT'
      ? severity === 'warning'
        ? prefs.safety_warnings
        : prefs.fault_notifications
      : true;

  if (!categoryAllowed) return [];

  const matrix = prefs.channel_matrix?.[category] ?? {};
  const channels: DeliveryChannel[] = [];

  if ((matrix.in_app ?? prefs.in_app_enabled) === true) {
    channels.push('in_app');
  }
  if ((matrix.push ?? prefs.push_enabled) === true) {
    channels.push('push');
  }
  if ((matrix.email ?? prefs.email_alerts_enabled) === true && severity !== 'info') {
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

    return (data as NotificationPreferenceRecord | null) ?? buildDefaultPreferences(userId);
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
