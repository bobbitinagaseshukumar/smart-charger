import { websocketGateway } from '../../../integrations/websocket/websocket.server.js';
import type { ChannelDispatchResult } from '../domain/notification.types.js';

/**
 * In-app delivery channel: emits realtime event over authenticated /ws/client sockets
 * after the notification record is persisted in Supabase PostgreSQL.
 */
export const inAppChannel = {
  async send(input: {
    userId: string;
    notificationId: string;
    deviceId?: string | null;
    title: string;
    message: string;
    category: string;
    severity: string;
    deepLink: string;
    createdAt: string;
  }): Promise<ChannelDispatchResult> {
    websocketGateway.emitToUser(input.userId, {
      type: 'notification.created',
      deviceId: input.deviceId ?? undefined,
      payload: {
        notificationId: input.notificationId,
        title: input.title,
        message: input.message,
        category: input.category,
        severity: input.severity,
        deepLink: input.deepLink,
      },
      timestamp: input.createdAt,
    });

    return {
      channel: 'in_app',
      status: 'SENT',
      providerMessageId: input.notificationId,
    };
  },
};
