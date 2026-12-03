import { Platform } from 'react-native';
import { mobileServices } from './mobileServices';

export interface PushRegistrationOutcome {
  ok: boolean;
  token: string | null;
  permissionStatus: 'granted' | 'denied' | 'unavailable';
  message: string;
}

export type PushNotificationTapTarget =
  | { screen: 'NotificationDetail'; params: { notificationId: string } }
  | { screen: 'CriticalAlerts' }
  | { screen: 'ChargingControl'; params?: { deviceId?: string } }
  | { screen: 'AccountSecurity' }
  | { screen: 'Notifications' };

/**
 * Registers, refreshes, and revokes Expo Push Notification tokens (FCMv1/APNs) for the active user.
 * Never claims live delivery without actual Android/iOS device testing.
 */
export const pushRegistrationService = {
  async registerTokenWithBackend(input: {
    expoPushToken: string;
    deviceLabel?: string;
    provider?: 'expo' | 'fcm' | 'apns';
  }): Promise<PushRegistrationOutcome> {
    const cleanToken = input.expoPushToken.trim();
    if (!cleanToken) {
      return {
        ok: false,
        token: null,
        permissionStatus: 'unavailable',
        message: 'Expo push token is empty or unavailable.',
      };
    }

    const platform = Platform.OS === 'ios' ? 'ios' : 'android';
    const res = await mobileServices.notification.registerPushToken?.({
      token: cleanToken,
      platform,
      provider: input.provider ?? 'expo',
      deviceLabel: input.deviceLabel,
    });

    if (!res || !res.ok) {
      return {
        ok: false,
        token: null,
        permissionStatus: 'granted',
        message: res?.error?.message ?? 'Failed to register push token with SMART SWITCH backend.',
      };
    }

    return {
      ok: true,
      token: cleanToken,
      permissionStatus: 'granted',
      message: 'Push notification token synchronized.',
    };
  },

  async refreshTokenIfNeeded(input: {
    previousToken: string | null;
    nextToken: string;
    deviceLabel?: string;
  }): Promise<PushRegistrationOutcome | null> {
    if (!input.nextToken.trim() || input.previousToken === input.nextToken.trim()) {
      return null;
    }
    if (input.previousToken) {
      await mobileServices.notification.revokePushToken?.(input.previousToken).catch(() => undefined);
    }
    return this.registerTokenWithBackend({
      expoPushToken: input.nextToken,
      deviceLabel: input.deviceLabel,
    });
  },

  resolveTapTarget(data: Record<string, unknown> | null | undefined): PushNotificationTapTarget {
    if (!data) return { screen: 'Notifications' };
    if (typeof data.notificationId === 'string' && data.notificationId) {
      return { screen: 'NotificationDetail', params: { notificationId: data.notificationId } };
    }
    const deepLink = typeof data.deepLink === 'string' ? data.deepLink : '';
    if (data.severity === 'critical' || deepLink.includes('/alerts')) {
      return { screen: 'CriticalAlerts' };
    }
    if (deepLink.includes('/security')) {
      return { screen: 'AccountSecurity' };
    }
    if (deepLink.includes('/control')) {
      return {
        screen: 'ChargingControl',
        params: typeof data.deviceId === 'string' ? { deviceId: data.deviceId } : undefined,
      };
    }
    return { screen: 'Notifications' };
  },

  async revokeOnLogout(expoPushToken?: string): Promise<void> {
    await mobileServices.notification.revokePushToken?.(expoPushToken);
  },
};
