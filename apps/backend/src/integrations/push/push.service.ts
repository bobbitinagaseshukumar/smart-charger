import { logger } from '../../config/logger.js';

export const pushService = {
  async dispatchUserNotification(input: {
    userId: string;
    title: string;
    body: string;
    category: string;
  }): Promise<{ dispatched: boolean }> {
    // FCM / APNs token dispatch hooks into this adapter once provider keys are configured.
    logger.debug(
      { userId: input.userId, category: input.category },
      'Push notification queued in adapter.'
    );
    return { dispatched: false };
  },
};
