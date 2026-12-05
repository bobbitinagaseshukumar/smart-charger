import { describe, expect, it, vi, beforeEach } from 'vitest';

const secureStoreData = vi.hoisted(() => new Map<string, string>());
const notifMocks = vi.hoisted(() => ({
  getPermissionsAsync: vi.fn(async () => ({ status: 'granted' })),
  requestPermissionsAsync: vi.fn(async () => ({ status: 'granted' })),
  getExpoPushTokenAsync: vi.fn(async () => ({
    data: 'expo_mock_mobile_install_token_123456',
  })),
  getDevicePushTokenAsync: vi.fn(async () => ({
    data: 'fcm_native_token_abcdef_1234567890',
    type: 'android',
  })),
  setNotificationChannelAsync: vi.fn(async (_channelId: string, _cfg: Record<string, unknown>) => undefined),
  setNotificationHandler: vi.fn(),
  addPushTokenListener: vi.fn(() => ({ remove: vi.fn() })),
  addNotificationResponseReceivedListener: vi.fn(() => ({ remove: vi.fn() })),
  getLastNotificationResponseAsync: vi.fn(async () => null),
  registerCalls: [] as Array<Record<string, unknown>>,
  revokeCalls: [] as Array<unknown>,
}));

vi.mock('react-native', () => ({
  Platform: { OS: 'android', Version: 34 },
  AppState: { currentState: 'active', addEventListener: vi.fn(() => ({ remove: vi.fn() })) },
}));

vi.mock('expo-secure-store', () => ({
  getItemAsync: vi.fn(async (key: string) => secureStoreData.get(key) ?? null),
  setItemAsync: vi.fn(async (key: string, val: string) => {
    secureStoreData.set(key, val);
  }),
  deleteItemAsync: vi.fn(async (key: string) => {
    secureStoreData.delete(key);
  }),
}));

vi.mock('expo-battery', () => ({
  BatteryState: { UNKNOWN: 0, UNPLUGGED: 1, CHARGING: 2, FULL: 3 },
  isAvailableAsync: vi.fn(async () => false),
  getBatteryLevelAsync: vi.fn(async () => -1),
  getBatteryStateAsync: vi.fn(async () => 0),
  addBatteryLevelListener: vi.fn(() => ({ remove: vi.fn() })),
  addBatteryStateListener: vi.fn(() => ({ remove: vi.fn() })),
}));

vi.mock('expo-notifications', () => ({
  AndroidImportance: { DEFAULT: 3, HIGH: 4, MAX: 5 },
  setNotificationHandler: notifMocks.setNotificationHandler,
  setNotificationChannelAsync: notifMocks.setNotificationChannelAsync,
  getPermissionsAsync: notifMocks.getPermissionsAsync,
  requestPermissionsAsync: notifMocks.requestPermissionsAsync,
  getExpoPushTokenAsync: notifMocks.getExpoPushTokenAsync,
  getDevicePushTokenAsync: notifMocks.getDevicePushTokenAsync,
  addPushTokenListener: notifMocks.addPushTokenListener,
  addNotificationResponseReceivedListener: notifMocks.addNotificationResponseReceivedListener,
  getLastNotificationResponseAsync: notifMocks.getLastNotificationResponseAsync,
}));

vi.mock('../services/mobileServices', () => ({
  clearSecureTokens: vi.fn(async () => undefined),
  loadStoredAccessToken: vi.fn(async () => 'access-1'),
  loadStoredRefreshToken: vi.fn(async () => 'refresh-1'),
  refreshMobileAccessToken: vi.fn(async () => 'access-1'),
  saveSecureTokens: vi.fn(async () => undefined),
  mobileServices: {
    auth: { logout: vi.fn(async () => ({ ok: true })) },
    notification: {
      registerPushToken: vi.fn(async (payload: Record<string, unknown>) => {
        notifMocks.registerCalls.push(payload);
        return { ok: true, data: { id: 'tok-row-1' } };
      }),
      revokePushToken: vi.fn(async (arg: unknown) => {
        notifMocks.revokeCalls.push(arg);
        return { ok: true, data: { revoked: true } };
      }),
    },
  },
}));

vi.mock('../services/mobileGoogleAuth', () => ({
  acquireFirebaseGoogleIdToken: vi.fn(async () => ({ ok: false, error: { code: 'CANCELLED', message: 'c' } })),
  signOutMobileGoogle: vi.fn(async () => undefined),
}));

import { pushRegistrationService } from '../services/pushRegistrationService';
import { executeMobileLogout } from '../services/mobileAuthController';

describe('Prompt 05 — Mobile Push Notifications, Lifecycle & Tap Navigation', () => {
  beforeEach(() => {
    secureStoreData.clear();
    notifMocks.registerCalls = [];
    notifMocks.revokeCalls = [];
    vi.clearAllMocks();
    notifMocks.getPermissionsAsync.mockResolvedValue({ status: 'granted' });
    notifMocks.requestPermissionsAsync.mockResolvedValue({ status: 'granted' });
    notifMocks.getExpoPushTokenAsync.mockResolvedValue({
      data: 'expo_mock_mobile_install_token_123456',
    });
  });

  it('requests permission, configures Android notification channels, registers token once per user, and avoids duplicates', async () => {
    const first = await pushRegistrationService.registerForPushNotifications({ userId: 'user-1' });
    expect(first.ok).toBe(true);
    expect(first.permissionStatus).toBe('granted');
    expect(first.token).toBe('expo_mock_mobile_install_token_123456');
    expect(first.installationId).toBeTruthy();

    // Android notification channels configured
    const channelIds = notifMocks.setNotificationChannelAsync.mock.calls.map((c) => c[0]);
    expect(channelIds).toContain('charging-alerts');
    expect(channelIds).toContain('device-status');
    expect(channelIds).toContain('safety-critical');
    expect(notifMocks.registerCalls).toHaveLength(1);

    // Repeating for same user + same token avoids duplicate registration calls
    const second = await pushRegistrationService.registerForPushNotifications({ userId: 'user-1' });
    expect(second.ok).toBe(true);
    expect(notifMocks.registerCalls).toHaveLength(1);
  });

  it('handles denied push permissions cleanly without crashing or calling backend', async () => {
    notifMocks.getPermissionsAsync.mockResolvedValueOnce({ status: 'undetermined' });
    notifMocks.requestPermissionsAsync.mockResolvedValueOnce({ status: 'denied' });

    const denied = await pushRegistrationService.registerForPushNotifications({ userId: 'user-1' });
    expect(denied.ok).toBe(false);
    expect(denied.token).toBeNull();
    expect(denied.permissionStatus).toBe('denied');
    expect(denied.message).toMatch(/denied/i);
    expect(notifMocks.registerCalls).toHaveLength(0);
  });

  it('supports token refresh rotation and per-installation logout cleanup', async () => {
    await pushRegistrationService.registerForPushNotifications({ userId: 'user-1' });
    expect(notifMocks.registerCalls).toHaveLength(1);

    const rotated = await pushRegistrationService.refreshTokenIfNeeded({
      previousToken: 'expo_mock_mobile_install_token_123456',
      nextToken: 'expo_mock_rotated_mobile_token_789012',
      installationId: 'mob_install_a',
    });
    expect(rotated?.ok).toBe(true);
    expect(notifMocks.revokeCalls).toContainEqual({
      token: 'expo_mock_mobile_install_token_123456',
      installationId: 'mob_install_a',
    });
    expect(notifMocks.registerCalls[1]?.token).toBe(
      'expo_mock_rotated_mobile_token_789012'
    );

    // Logout revokes active installation token cleanly
    notifMocks.revokeCalls = [];
    await executeMobileLogout();
    expect(notifMocks.revokeCalls).toHaveLength(1);
    expect(notifMocks.revokeCalls[0]).toMatchObject({
      token: 'expo_mock_rotated_mobile_token_789012',
    });
    expect(secureStoreData.get('smart_switch_registered_push_token')).toBeUndefined();
  });

  it('routes notification tap payloads accurately across all protected destinations', () => {
    expect(
      pushRegistrationService.resolveTapTarget({ notificationId: 'notif-99' })
    ).toEqual({ screen: 'NotificationDetail', params: { notificationId: 'notif-99' } });

    expect(
      pushRegistrationService.resolveTapTarget({ severity: 'critical', deepLink: '/app/alerts' })
    ).toEqual({ screen: 'CriticalAlerts' });

    expect(
      pushRegistrationService.resolveTapTarget({ deepLink: '/app/control', deviceId: 'dev-42' })
    ).toEqual({ screen: 'ChargingControl', params: { deviceId: 'dev-42' } });

    expect(
      pushRegistrationService.resolveTapTarget({ deviceId: 'dev-42' })
    ).toEqual({ screen: 'DeviceDetails', params: { deviceId: 'dev-42' } });

    expect(
      pushRegistrationService.resolveTapTarget({ deepLink: '/app/security' })
    ).toEqual({ screen: 'AccountSecurity' });

    expect(pushRegistrationService.resolveTapTarget(null)).toEqual({ screen: 'Notifications' });
  });
});
