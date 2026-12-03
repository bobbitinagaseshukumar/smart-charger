import { createSupabaseAdminClient } from '../config/supabase.js';
import { ApiError } from '../utils/ApiError.js';
import { notificationDispatcherService } from '../modules/notifications/services/notification-dispatcher.service.js';
import { emailChannel } from '../modules/notifications/channels/email.channel.js';
import type { AuthenticatedUserContext } from '../types/express.js';

export const userService = {
  async getProfile(auth: AuthenticatedUserContext) {
    const { data, error } = await auth.supabase
      .from('profiles')
      .select('id, full_name, email, phone_number, avatar_url, timezone, account_status, created_at, updated_at')
      .eq('id', auth.userId)
      .single();

    if (error || !data) {
      throw new ApiError(404, 'PROFILE_NOT_FOUND', 'User profile not found.');
    }
    return data;
  },

  async updateProfile(
    auth: AuthenticatedUserContext,
    updates: {
      full_name?: string;
      fullName?: string;
      phone_number?: string | null;
      avatar_url?: string | null;
      timezone?: string;
    }
  ) {
    const dbPatch: Record<string, unknown> = {};
    if (updates.full_name ?? updates.fullName) {
      dbPatch.full_name = updates.full_name ?? updates.fullName;
    }
    if (updates.phone_number !== undefined) dbPatch.phone_number = updates.phone_number;
    if (updates.avatar_url !== undefined) dbPatch.avatar_url = updates.avatar_url;
    if (updates.timezone !== undefined) dbPatch.timezone = updates.timezone;

    const { data, error } = await auth.supabase
      .from('profiles')
      .update(dbPatch)
      .eq('id', auth.userId)
      .select('id, full_name, email, phone_number, avatar_url, timezone, account_status, created_at, updated_at')
      .single();

    if (error || !data) {
      throw new ApiError(400, 'PROFILE_UPDATE_FAILED', 'Unable to update user profile.');
    }
    return data;
  },

  async changePassword(auth: AuthenticatedUserContext, newPassword: string) {
    const { error } = await auth.supabase.auth.updateUser({ password: newPassword });
    if (error) {
      throw new ApiError(400, 'PASSWORD_CHANGE_FAILED', error.message);
    }
    await notificationDispatcherService
      .dispatch({
        userId: auth.userId,
        eventType: 'password_changed',
        sourceEventId: `pw_chg_${auth.userId}_${Date.now()}`,
      })
      .catch(() => undefined);
    return { message: 'Password updated successfully.' };
  },

  async listSecuritySessions(auth: AuthenticatedUserContext) {
    const { data: tokens } = await auth.supabase
      .from('push_device_tokens')
      .select('id, device_label, platform, last_refreshed_at')
      .eq('user_id', auth.userId)
      .eq('active', true)
      .order('last_refreshed_at', { ascending: false });

    const list = (tokens ?? []).map((t) => ({
      id: t.id as string,
      deviceLabel: (t.device_label as string | null) ?? `SMART SWITCH (${String(t.platform)})`,
      platform: String(t.platform).toUpperCase(),
      lastActiveAt: t.last_refreshed_at as string,
      current: false,
    }));

    return [
      {
        id: 'current-session',
        deviceLabel: 'Current Authenticated Client',
        platform: 'API',
        lastActiveAt: new Date().toISOString(),
        current: true,
      },
      ...list,
    ];
  },

  async revokeSecuritySession(auth: AuthenticatedUserContext, sessionId: string) {
    if (sessionId === 'current-session') {
      await auth.supabase.auth.signOut();
      return { revoked: true };
    }
    await auth.supabase
      .from('push_device_tokens')
      .update({ active: false, updated_at: new Date().toISOString() })
      .eq('id', sessionId)
      .eq('user_id', auth.userId);
    return { revoked: true };
  },

  /**
   * Account deletion policy:
   * 1. Unbinds all owned devices back to unclaimed / soft-deleted state and revokes credentials.
   * 2. Records ACCOUNT_DELETED audit entry (with user_id set NULL on cascade).
   * 3. Deletes Supabase Auth user (cascading profile, notifications, and rules).
   */
  async deleteAccount(auth: AuthenticatedUserContext) {
    const admin = createSupabaseAdminClient();
    const { data: profile } = await admin
      .from('profiles')
      .select('email, full_name, timezone')
      .eq('id', auth.userId)
      .maybeSingle();

    await admin
      .from('devices')
      .update({
        owner_id: null,
        device_status: 'unclaimed',
        connection_status: 'offline',
        relay_state: 'OFF',
      })
      .eq('owner_id', auth.userId);

    await admin.from('security_audit_logs').insert({
      user_id: auth.userId,
      action: 'ACCOUNT_DELETED',
      resource_type: 'profile',
      resource_id: auth.userId,
      result: 'success',
      metadata: { policy: 'unbind_devices_and_cascade_profile' },
    });

    const { error } = await admin.auth.admin.deleteUser(auth.userId);
    if (error) {
      throw new ApiError(500, 'ACCOUNT_DELETION_FAILED', 'Unable to delete account.');
    }

    const emailToNotify = (profile?.email as string | null) ?? auth.email;
    if (emailToNotify) {
      await emailChannel
        .sendDirectTransactional({
          recipientEmail: emailToNotify,
          userName: (profile?.full_name as string | null) ?? null,
          timezone: (profile?.timezone as string | null) ?? 'UTC',
          eventType: 'account_deletion_confirmed',
          sourceEventId: `acct_del_${auth.userId}`,
          persistAttempt: false,
        })
        .catch(() => undefined);
    }

    return { deleted: true };
  },
};
