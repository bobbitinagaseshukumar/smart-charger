import { createSupabaseAdminClient } from '../../../config/supabase.js';
import { getEnv } from '../../../config/env.js';
import type { ChannelDispatchResult } from '../domain/notification.types.js';

const EXPO_PUSH_ENDPOINT = 'https://exp.host/--/api/v2/push/send';

/**
 * Expo Push Notification channel (backed by FCMv1 on Android and APNs on iOS).
 * Requires EXPO_PUSH_ENABLED=true and optional EXPO_ACCESS_TOKEN; degrades safely
 * when unconfigured without affecting core in-app notifications or hardware safety.
 */
export const pushChannel = {
  async sendToUserTokens(input: {
    userId: string;
    title: string;
    message: string;
    severity: string;
    deepLink: string;
    notificationId: string;
  }): Promise<ChannelDispatchResult> {
    const env = getEnv();
    if (env.EXPO_PUSH_ENABLED !== 'true') {
      return {
        channel: 'push',
        status: 'SKIPPED_UNCONFIGURED',
        errorMessage: 'EXPO_PUSH_ENABLED is not enabled.',
      };
    }

    const admin = createSupabaseAdminClient();
    const { data: tokens } = await admin
      .from('push_device_tokens')
      .select('id, token')
      .eq('user_id', input.userId)
      .eq('active', true);

    if (!tokens || tokens.length === 0) {
      return {
        channel: 'push',
        status: 'SKIPPED_UNCONFIGURED',
        errorMessage: 'No active push device tokens registered for user.',
      };
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    if (env.EXPO_ACCESS_TOKEN) {
      headers.Authorization = `Bearer ${env.EXPO_ACCESS_TOKEN}`;
    }

    const channelId = input.severity === 'critical' ? 'safety-critical' : 'charging-alerts';
    const seenTokens = new Set<string>();
    const uniqueTokens = tokens.filter((row) => {
      if (seenTokens.has(row.token)) return false;
      seenTokens.add(row.token);
      return true;
    });

    const messages = uniqueTokens.map((row) => ({
      to: row.token,
      title: input.title,
      body: input.message,
      sound: 'default',
      channelId,
      priority: input.severity === 'critical' ? 'high' : 'default',
      data: {
        notificationId: input.notificationId,
        deepLink: input.deepLink,
        severity: input.severity,
      },
    }));

    try {
      const response = await fetch(EXPO_PUSH_ENDPOINT, {
        method: 'POST',
        headers,
        body: JSON.stringify(messages),
      });

      if (!response.ok) {
        return {
          channel: 'push',
          status: 'FAILED',
          errorMessage: `Expo Push API returned HTTP ${response.status}`,
        };
      }

      const json = (await response.json()) as {
        data?: Array<{ id?: string; status?: string; details?: { error?: string } }>;
      };

      // Deactivate permanently unregistered DeviceNotRegistered tokens
      const firstTicket = json.data?.[0];
      for (let i = 0; i < (json.data?.length ?? 0); i++) {
        const ticket = json.data?.[i];
        if (ticket?.details?.error === 'DeviceNotRegistered' && tokens[i]) {
          await admin
            .from('push_device_tokens')
            .update({ active: false, updated_at: new Date().toISOString() })
            .eq('id', tokens[i].id);
        }
      }

      if (firstTicket?.status === 'error') {
        return {
          channel: 'push',
          status: 'FAILED',
          errorMessage: firstTicket.details?.error ?? 'Expo Push ticket error.',
        };
      }

      return {
        channel: 'push',
        status: 'SENT',
        providerMessageId: firstTicket?.id,
      };
    } catch (err) {
      return {
        channel: 'push',
        status: 'FAILED',
        errorMessage: err instanceof Error ? err.message : 'Push network request failed.',
      };
    }
  },
};
