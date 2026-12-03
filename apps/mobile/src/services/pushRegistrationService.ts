import { Platform } from 'react-native';
import { mobileServices } from './mobileServices';

export interface PushRegistrationOutcome {
  ok: boolean;
  token: string | null;
  permissionStatus: 'granted' | 'denied' | 'unavailable';
  message: string;
}

/**
 * Registers or refreshes an Expo Push Notification token (FCMv1/APNs) for the active user.
 * Never guarantees delivery and never embeds server push credentials on the client.
 */
export const pushRegistrationService = {
  async registerTokenWithBackend(input: {
    expoPushToken: string;
    deviceLabel?: string;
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
      provider: 'expo',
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

  async revokeOnLogout(expoPushToken?: string): Promise<void> {
    await mobileServices.notification.revokePushToken?.(expoPushToken);
  },
};
