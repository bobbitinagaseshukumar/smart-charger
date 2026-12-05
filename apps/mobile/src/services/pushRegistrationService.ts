import * as Notifications from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { getOrCreateMobileClientId } from './batteryService';
import { mobileServices } from './mobileServices';

const PUSH_TOKEN_KEY = 'smart_switch_registered_push_token';
const PUSH_TOKEN_USER_KEY = 'smart_switch_registered_push_user';

export interface PushRegistrationOutcome {
  ok: boolean;
  token: string | null;
  installationId: string | null;
  permissionStatus: 'granted' | 'denied' | 'unavailable';
  message: string;
}

export type PushNotificationTapTarget =
  | { screen: 'NotificationDetail'; params: { notificationId: string } }
  | { screen: 'CriticalAlerts' }
  | { screen: 'ChargingControl'; params?: { deviceId?: string } }
  | { screen: 'DeviceDetails'; params: { deviceId: string } }
  | { screen: 'AccountSecurity' }
  | { screen: 'Notifications' };

let handlerConfigured = false;

async function readStoredString(key: string): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(key);
  } catch {
    return null;
  }
}

async function writeStoredString(key: string, value: string | null): Promise<void> {
  try {
    if (value === null) {
      await SecureStore.deleteItemAsync(key);
    } else {
      await SecureStore.setItemAsync(key, value);
    }
  } catch {
    // SecureStore may be unavailable in headless test environments
  }
}

export function configureNotificationRuntime(): void {
  if (!handlerConfigured && typeof Notifications.setNotificationHandler === 'function') {
    handlerConfigured = true;
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowAlert: true,
        shouldPlaySound: true,
        shouldSetBadge: true,
      }),
    });
  }
}

export async function ensureAndroidNotificationChannels(): Promise<void> {
  if (
    Platform.OS !== 'android' ||
    typeof Notifications.setNotificationChannelAsync !== 'function'
  ) {
    return;
  }

  const importance = Notifications.AndroidImportance ?? {
    DEFAULT: 3,
    HIGH: 4,
    MAX: 5,
  };

  await Promise.all([
    Notifications.setNotificationChannelAsync('charging-alerts', {
      name: 'Charging Alerts',
      importance: importance.DEFAULT,
      sound: 'default',
    }).catch(() => undefined),
    Notifications.setNotificationChannelAsync('device-status', {
      name: 'Device Status & Warnings',
      importance: importance.HIGH,
      sound: 'default',
    }).catch(() => undefined),
    Notifications.setNotificationChannelAsync('safety-critical', {
      name: 'Critical Safety Alerts',
      importance: importance.MAX,
      sound: 'default',
      vibrationPattern: [0, 300, 150, 300],
      enableLights: true,
    }).catch(() => undefined),
  ]);
}

/**
 * Registers, refreshes, routes, and revokes Expo/FCMv1/APNs push tokens cleanly
 * per authenticated user and mobile app installation.
 * Live native push delivery requires an Android/iOS development or production build.
 */
export const pushRegistrationService = {
  async registerForPushNotifications(
    input?: { userId?: string; deviceLabel?: string },
    deps?: {
      getPermissionsAsync?: () => Promise<{ status: string }>;
      requestPermissionsAsync?: () => Promise<{ status: string }>;
      getExpoPushTokenAsync?: () => Promise<{ data?: string }>;
      getDevicePushTokenAsync?: () => Promise<{ data?: unknown; type?: string }>;
      getInstallationIdAsync?: () => Promise<string>;
      configureChannelsAsync?: () => Promise<void>;
    }
  ): Promise<PushRegistrationOutcome> {
    configureNotificationRuntime();
    const configureChannels =
      deps?.configureChannelsAsync ?? ensureAndroidNotificationChannels;
    await configureChannels();

    const getInstallationId =
      deps?.getInstallationIdAsync ?? getOrCreateMobileClientId;
    const installationId = await getInstallationId();

    const getPerms =
      deps?.getPermissionsAsync ??
      (typeof Notifications.getPermissionsAsync === 'function'
        ? () => Notifications.getPermissionsAsync()
        : null);
    const reqPerms =
      deps?.requestPermissionsAsync ??
      (typeof Notifications.requestPermissionsAsync === 'function'
        ? () => Notifications.requestPermissionsAsync()
        : null);

    if (!getPerms || !reqPerms) {
      return {
        ok: false,
        token: null,
        installationId,
        permissionStatus: 'unavailable',
        message: 'Native push permissions API unavailable in this runtime.',
      };
    }

    try {
      let perm = await getPerms();
      if (perm.status !== 'granted') {
        perm = await reqPerms();
      }
      if (perm.status !== 'granted') {
        return {
          ok: false,
          token: null,
          installationId,
          permissionStatus: 'denied',
          message:
            'Push notification permission was denied. Enable notifications in system settings to receive real-time charging and safety alerts.',
        };
      }
    } catch {
      return {
        ok: false,
        token: null,
        installationId,
        permissionStatus: 'unavailable',
        message: 'Unable to check or request notification permissions.',
      };
    }

    let tokenValue = '';
    let provider: 'expo' | 'fcm' | 'apns' = 'expo';

    try {
      const getExpoToken =
        deps?.getExpoPushTokenAsync ??
        (typeof Notifications.getExpoPushTokenAsync === 'function'
          ? () => {
              const projectId = process.env.EXPO_PUBLIC_EAS_PROJECT_ID?.trim();
              return Notifications.getExpoPushTokenAsync(
                projectId ? { projectId } : undefined
              );
            }
          : null);
      if (getExpoToken) {
        const res = await getExpoToken();
        if (typeof res?.data === 'string' && res.data.trim()) {
          tokenValue = res.data.trim();
          provider = 'expo';
        }
      }
    } catch {
      // Fallback to native device push token when EAS projectId / Expo Push token API is unavailable
    }

    if (!tokenValue) {
      try {
        const getNativeToken =
          deps?.getDevicePushTokenAsync ??
          (typeof Notifications.getDevicePushTokenAsync === 'function'
            ? () => Notifications.getDevicePushTokenAsync()
            : null);
        if (getNativeToken) {
          const nativeRes = await getNativeToken();
          if (typeof nativeRes?.data === 'string' && nativeRes.data.trim()) {
            tokenValue = nativeRes.data.trim();
            provider = Platform.OS === 'ios' ? 'apns' : 'fcm';
          }
        }
      } catch {
        // Simulator / Expo Go without push capability
      }
    }

    if (!tokenValue) {
      return {
        ok: false,
        token: null,
        installationId,
        permissionStatus: 'unavailable',
        message:
          'Device push token unavailable in this runtime. Use a development or production Android/iOS build on a physical device.',
      };
    }

    const previousToken = await readStoredString(PUSH_TOKEN_KEY);
    const previousUser = await readStoredString(PUSH_TOKEN_USER_KEY);
    if (
      previousToken === tokenValue &&
      (!input?.userId || previousUser === input.userId)
    ) {
      return {
        ok: true,
        token: tokenValue,
        installationId,
        permissionStatus: 'granted',
        message: 'Push notification token already synchronized.',
      };
    }

    if (previousToken && previousToken !== tokenValue) {
      await mobileServices.notification
        .revokePushToken?.({ token: previousToken, installationId })
        .catch(() => undefined);
    }

    const registered = await this.registerTokenWithBackend({
      expoPushToken: tokenValue,
      installationId,
      provider,
      deviceLabel: input?.deviceLabel,
    });

    if (registered.ok && input?.userId) {
      await writeStoredString(PUSH_TOKEN_USER_KEY, input.userId);
    }
    return registered;
  },

  async registerTokenWithBackend(input: {
    expoPushToken: string;
    installationId?: string;
    deviceLabel?: string;
    provider?: 'expo' | 'fcm' | 'apns';
  }): Promise<PushRegistrationOutcome> {
    const cleanToken = input.expoPushToken.trim();
    const installationId =
      input.installationId?.trim() || (await getOrCreateMobileClientId());

    if (!cleanToken) {
      return {
        ok: false,
        token: null,
        installationId,
        permissionStatus: 'unavailable',
        message: 'Expo push token is empty or unavailable.',
      };
    }

    const platform = Platform.OS === 'ios' ? 'ios' : 'android';
    const res = await mobileServices.notification.registerPushToken?.({
      token: cleanToken,
      platform,
      provider: input.provider ?? 'expo',
      deviceLabel: input.deviceLabel ?? `${Platform.OS.toUpperCase()} Mobile App`,
      installationId,
    });

    if (!res || !res.ok) {
      return {
        ok: false,
        token: null,
        installationId,
        permissionStatus: 'granted',
        message: res?.error?.message ?? 'Failed to register push token with SMART SWITCH backend.',
      };
    }

    await writeStoredString(PUSH_TOKEN_KEY, cleanToken);

    return {
      ok: true,
      token: cleanToken,
      installationId,
      permissionStatus: 'granted',
      message: 'Push notification token synchronized.',
    };
  },

  async refreshTokenIfNeeded(input: {
    previousToken: string | null;
    nextToken: string;
    installationId?: string;
    deviceLabel?: string;
    provider?: 'expo' | 'fcm' | 'apns';
  }): Promise<PushRegistrationOutcome | null> {
    const cleanNext = input.nextToken.trim();
    if (!cleanNext || input.previousToken === cleanNext) {
      return null;
    }
    const installationId =
      input.installationId?.trim() || (await getOrCreateMobileClientId());
    if (input.previousToken) {
      await mobileServices.notification
        .revokePushToken?.({ token: input.previousToken, installationId })
        .catch(() => undefined);
    }
    return this.registerTokenWithBackend({
      expoPushToken: cleanNext,
      installationId,
      deviceLabel: input.deviceLabel,
      provider: input.provider,
    });
  },

  subscribePushTokenRefresh(
    onRefreshed?: (outcome: PushRegistrationOutcome) => void
  ): () => void {
    if (typeof Notifications.addPushTokenListener !== 'function') {
      return () => undefined;
    }
    try {
      const sub = Notifications.addPushTokenListener((ev) => {
        const nextToken = typeof ev?.data === 'string' ? ev.data.trim() : '';
        if (!nextToken) return;
        void readStoredString(PUSH_TOKEN_KEY).then(async (prev) => {
          const outcome = await this.refreshTokenIfNeeded({
            previousToken: prev,
            nextToken,
            provider: Platform.OS === 'ios' ? 'apns' : 'fcm',
          });
          if (outcome && onRefreshed) {
            onRefreshed(outcome);
          }
        });
      });
      return () => {
        try {
          sub?.remove?.();
        } catch {
          // Safe cleanup
        }
      };
    } catch {
      return () => undefined;
    }
  },

  subscribeNotificationResponses(
    onTarget: (target: PushNotificationTapTarget) => void
  ): () => void {
    const subs: Array<{ remove?: () => void }> = [];

    if (typeof Notifications.addNotificationResponseReceivedListener === 'function') {
      try {
        const sub = Notifications.addNotificationResponseReceivedListener((response) => {
          const rawData = response?.notification?.request?.content?.data;
          const data =
            rawData && typeof rawData === 'object'
              ? (rawData as Record<string, unknown>)
              : null;
          onTarget(this.resolveTapTarget(data));
        });
        if (sub) subs.push(sub);
      } catch {
        // Ignore in headless test runtime
      }
    }

    if (typeof Notifications.getLastNotificationResponseAsync === 'function') {
      void Notifications.getLastNotificationResponseAsync()
        .then((response) => {
          if (!response) return;
          const rawData = response?.notification?.request?.content?.data;
          const data =
            rawData && typeof rawData === 'object'
              ? (rawData as Record<string, unknown>)
              : null;
          onTarget(this.resolveTapTarget(data));
        })
        .catch(() => undefined);
    }

    return () => {
      for (const s of subs) {
        try {
          s.remove?.();
        } catch {
          // Safe cleanup
        }
      }
    };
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
    if (typeof data.deviceId === 'string' && data.deviceId) {
      return { screen: 'DeviceDetails', params: { deviceId: data.deviceId } };
    }
    return { screen: 'Notifications' };
  },

  async revokeOnLogout(expoPushToken?: string): Promise<void> {
    const storedToken = expoPushToken ?? (await readStoredString(PUSH_TOKEN_KEY)) ?? undefined;
    const installationId = await getOrCreateMobileClientId().catch(() => undefined);
    if (storedToken || installationId) {
      await mobileServices.notification
        .revokePushToken?.({
          ...(storedToken ? { token: storedToken } : {}),
          ...(installationId ? { installationId } : {}),
        })
        .catch(() => undefined);
    }
    await Promise.all([
      writeStoredString(PUSH_TOKEN_KEY, null),
      writeStoredString(PUSH_TOKEN_USER_KEY, null),
    ]);
  },
};
