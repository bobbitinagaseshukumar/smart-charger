import { ApiError } from '../../../utils/ApiError.js';
import { parsePagination } from '../../../utils/pagination.js';
import type { AuthenticatedUserContext } from '../../../types/express.js';
import { notificationPreferenceService } from './notification-preference.service.js';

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
    return notificationPreferenceService.getPreferences(auth.supabase, auth.userId);
  },

  async updatePreferences(
    auth: AuthenticatedUserContext,
    patch: Record<string, unknown>
  ) {
    return notificationPreferenceService.upsertPreferences(auth.supabase, auth.userId, patch);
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
