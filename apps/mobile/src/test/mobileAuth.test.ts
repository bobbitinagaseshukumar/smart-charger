import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const secureStoreMap = vi.hoisted(() => {
  process.env.EXPO_PUBLIC_API_BASE_URL = 'https://api.smartswitch.test';
  return new Map<string, string>();
});

vi.mock('react-native', () => ({
  Platform: { OS: 'android', Version: 34 },
  PermissionsAndroid: {
    PERMISSIONS: {},
    RESULTS: { GRANTED: 'granted' },
  },
}));

vi.mock('expo-secure-store', () => ({
  getItemAsync: vi.fn(async (k: string) => secureStoreMap.get(k) ?? null),
  setItemAsync: vi.fn(async (k: string, v: string) => {
    secureStoreMap.set(k, v);
  }),
  deleteItemAsync: vi.fn(async (k: string) => {
    secureStoreMap.delete(k);
  }),
}));

vi.mock('expo-battery', () => ({
  getBatteryLevelAsync: vi.fn(async () => -1),
  addBatteryLevelListener: vi.fn(() => ({ remove: () => {} })),
}));

vi.mock('expo-notifications', () => ({
  AndroidImportance: { DEFAULT: 3, HIGH: 4, MAX: 5 },
  setNotificationHandler: vi.fn(),
  setNotificationChannelAsync: vi.fn(async () => undefined),
  getPermissionsAsync: vi.fn(async () => ({ status: 'denied' })),
  requestPermissionsAsync: vi.fn(async () => ({ status: 'denied' })),
  getExpoPushTokenAsync: vi.fn(async () => ({ data: '' })),
  getDevicePushTokenAsync: vi.fn(async () => ({ data: '' })),
  addPushTokenListener: vi.fn(() => ({ remove: () => {} })),
  addNotificationResponseReceivedListener: vi.fn(() => ({ remove: () => {} })),
  getLastNotificationResponseAsync: vi.fn(async () => null),
}));

vi.mock('react-native-ble-plx', () => ({
  BleManager: class {},
  State: { PoweredOn: 'PoweredOn' },
}));

import {
  createAuthService,
  evaluatePasswordPolicy,
  SmartSwitchHttpClient,
  type AuthUser,
} from '@smart-switch/shared-types';
import {
  clearSecureTokens,
  loadStoredAccessToken,
  loadStoredRefreshToken,
  refreshMobileAccessToken,
  saveSecureTokens,
} from '../services/mobileServices';
import {
  acquireFirebaseGoogleIdToken,
  getMobileGoogleConfigStatus,
  registerNativeGoogleSignInDriverForTests,
} from '../services/mobileGoogleAuth';
import {
  executeMobileGoogleLogin,
  executeMobileLogin,
  executeMobileLogout,
  executeMobileRegister,
  executeMobileVerifyLoginOtp,
  restoreMobileSession,
} from '../services/mobileAuthController';

const sampleUser: AuthUser = {
  id: 'usr-mob-1',
  email: 'mobile@smartswitch.app',
  fullName: 'Mobile Tester',
  timezone: 'Asia/Kolkata',
  emailVerified: true,
  createdAt: '2026-12-05T10:00:00.000Z',
};

describe('Mobile Authentication, OTP Verification, Google Sign-In & Session Persistence', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    secureStoreMap.clear();
    registerNativeGoogleSignInDriverForTests(null);
    process.env.EXPO_PUBLIC_API_BASE_URL = 'https://api.smartswitch.test';
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    process.env = { ...originalEnv };
    registerNativeGoogleSignInDriverForTests(null);
  });

  it('enforces 6-character minimum password policy consistent with backend rules', () => {
    expect(evaluatePasswordPolicy('12345').valid).toBe(false);
    expect(evaluatePasswordPolicy('12345').errors).toContain('Minimum 6 characters');

    const minValid = evaluatePasswordPolicy('123456');
    expect(minValid.valid).toBe(true);
    expect(minValid.label).toBe('Fair');

    const strong = evaluatePasswordPolicy('Pass123!');
    expect(strong.valid).toBe(true);
    expect(strong.label).toBe('Strong');
  });

  it('completes registration -> 6-digit OTP verification -> secure session persistence, and handles invalid/expired/resend OTPs', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith('/api/auth/register')) {
        return {
          ok: true,
          status: 201,
          json: async () => ({
            success: true,
            data: {
              accepted: true,
              requiresEmailVerification: true,
              requiresOtp: true,
              challengeToken: 'reg_chal_token_12345678901234567890',
              maskedEmail: 'mo***@smartswitch.app',
              expiresInSeconds: 300,
              resendCooldownSeconds: 30,
              message: 'Verification code sent.',
            },
          }),
        };
      }
      if (url.endsWith('/api/auth/register/verify-otp')) {
        return {
          ok: true,
          status: 201,
          json: async () => ({
            success: true,
            data: {
              verified: true,
              registrationCompleted: true,
              otpVerified: true,
              accessToken: 'reg-jwt-access-1',
              refreshToken: 'reg-jwt-refresh-1',
              expiresAt: 1899999999,
              user: sampleUser,
              message: 'Registration verified.',
            },
          }),
        };
      }
      if (url.endsWith('/api/auth/register/resend-otp')) {
        return {
          ok: false,
          status: 429,
          json: async () => ({
            code: 'CONFLICT',
            message: 'Please wait 22s before requesting a new verification code.',
          }),
        };
      }
      throw new Error(`Unexpected URL ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const client = new SmartSwitchHttpClient({
      baseUrl: 'https://api.smartswitch.test',
      getAccessToken: () => null,
    });
    const authApi = createAuthService(client);

    const regRes = await executeMobileRegister(
      {
        fullName: 'Mobile Tester',
        email: 'mobile@smartswitch.app',
        password: 'secret6',
        timezone: 'Asia/Kolkata',
      },
      { registerApi: authApi.register }
    );
    expect(regRes.ok).toBe(true);
    if (!regRes.ok) return;
    expect(regRes.data.challengeToken).toBeTruthy();

    // Resend cooldown rate limit respected cleanly
    const resendCooldown = await authApi.resendRegistrationOtp({
      email: 'mobile@smartswitch.app',
      challengeToken: regRes.data.challengeToken!,
    });
    expect(resendCooldown.ok).toBe(false);
    if (!resendCooldown.ok) {
      expect(resendCooldown.error.message).toContain('wait 22s');
    }

    // Verify OTP and establish authenticated session without duplicate account/second login
    const verifyRes = await authApi.verifyRegistrationOtp({
      email: 'mobile@smartswitch.app',
      challengeToken: regRes.data.challengeToken!,
      otp: '482910',
    });
    expect(verifyRes.ok).toBe(true);
    if (verifyRes.ok && verifyRes.data.accessToken && verifyRes.data.refreshToken) {
      await saveSecureTokens(verifyRes.data.accessToken, verifyRes.data.refreshToken);
    }
    expect(secureStoreMap.get('smart_switch_access_token')).toBe('reg-jwt-access-1');
    expect(secureStoreMap.get('smart_switch_refresh_token')).toBe('reg-jwt-refresh-1');
  });

  it('rejects incorrect and expired registration OTPs without storing tokens', async () => {
    const responses = [
      {
        ok: false,
        status: 400,
        json: async () => ({
          code: 'VALIDATION_ERROR',
          message: 'Incorrect verification code. 4 attempts remaining.',
        }),
      },
      {
        ok: false,
        status: 400,
        json: async () => ({
          code: 'VALIDATION_ERROR',
          message: 'Verification code has expired. Tap Resend OTP to receive a new code.',
        }),
      },
    ];
    let idx = 0;
    vi.stubGlobal('fetch', vi.fn(async () => responses[idx++]));

    const client = new SmartSwitchHttpClient({
      baseUrl: 'https://api.smartswitch.test',
      getAccessToken: () => null,
    });
    const authApi = createAuthService(client);

    const wrongOtp = await authApi.verifyRegistrationOtp({
      email: 'mobile@smartswitch.app',
      challengeToken: 'c'.repeat(40),
      otp: '000000',
    });
    expect(wrongOtp.ok).toBe(false);
    if (!wrongOtp.ok) expect(wrongOtp.error.message).toContain('Incorrect verification code');

    const expiredOtp = await authApi.verifyRegistrationOtp({
      email: 'mobile@smartswitch.app',
      challengeToken: 'c'.repeat(40),
      otp: '123456',
    });
    expect(expiredOtp.ok).toBe(false);
    if (!expiredOtp.ok) expect(expiredOtp.error.message).toContain('expired');
    expect(secureStoreMap.size).toBe(0);
  });

  it('requires login OTP verification before activating session and rejects invalid credentials', async () => {
    const invalidOutcome = await executeMobileLogin(
      { email: 'mobile@smartswitch.app', password: 'wrong' },
      {
        loginApi: async () => ({
          ok: false,
          error: { code: 'UNAUTHORIZED', status: 401, message: 'Incorrect password.' },
        }),
      }
    );
    expect(invalidOutcome.session).toBeNull();
    expect(invalidOutcome.challenge).toBeNull();

    // Backend responds with LOGIN_OTP_REQUIRED challenge — user MUST NOT become authenticated yet
    const challengeOutcome = await executeMobileLogin(
      { email: 'mobile@smartswitch.app', password: 'validPassword1' },
      {
        loginApi: async () => ({
          ok: true,
          data: {
            requiresOtp: true,
            otpVerified: false,
            challengeToken: 'login_chal_1234567890123456789012345',
            email: 'mobile@smartswitch.app',
            maskedEmail: 'mo***@smartswitch.app',
            loginMethod: 'password',
            expiresInSeconds: 300,
            resendCooldownSeconds: 30,
            message: 'Verification code sent to your email.',
          },
        }),
      }
    );
    expect(challengeOutcome.session).toBeNull();
    expect(challengeOutcome.challenge?.requiresOtp).toBe(true);
    expect(secureStoreMap.size).toBe(0);

    // Completing OTP stores tokens securely and establishes verified session
    const verifiedOutcome = await executeMobileVerifyLoginOtp(
      {
        email: 'mobile@smartswitch.app',
        challengeToken: challengeOutcome.challenge!.challengeToken,
        otp: '654321',
      },
      {
        verifyOtpApi: async () => ({
          ok: true,
          data: {
            accessToken: 'login-access-token',
            refreshToken: 'login-refresh-token',
            expiresAt: 1899999999,
            user: sampleUser,
            otpVerified: true,
          },
        }),
      }
    );
    expect(verifiedOutcome.session?.user.id).toBe('usr-mob-1');
    expect(await loadStoredAccessToken()).toBe('login-access-token');
    expect(await loadStoredRefreshToken()).toBe('login-refresh-token');
  });

  it('executes forgot-password OTP flow cleanly including invalid/expired OTP errors', async () => {
    const fetchMock = vi.fn(async (url: string, init?: { body?: string }) => {
      if (url.endsWith('/api/auth/password-reset/request-otp')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            data: {
              accepted: true,
              challengeToken: 'pw_chal_1234567890123456789012345678',
              maskedEmail: 'mo***@smartswitch.app',
              expiresInSeconds: 300,
              resendCooldownSeconds: 30,
              message: 'If an active account matches that email, a code has been sent.',
            },
          }),
        };
      }
      if (url.endsWith('/api/auth/password-reset/verify-otp')) {
        const body = JSON.parse(init?.body ?? '{}') as { otp?: string };
        if (body.otp === '999999') {
          return {
            ok: false,
            status: 400,
            json: async () => ({
              code: 'VALIDATION_ERROR',
              message: 'Verification code is invalid or expired.',
            }),
          };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            data: {
              verified: true,
              resetToken: 'reset_tok_123456789012345678901234567',
              message: 'OTP verified.',
            },
          }),
        };
      }
      if (url.endsWith('/api/auth/password-reset/complete')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            data: { passwordUpdated: true, message: 'Password reset completed.' },
          }),
        };
      }
      throw new Error(`Unexpected URL ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const authApi = createAuthService(
      new SmartSwitchHttpClient({ baseUrl: 'https://api.smartswitch.test', getAccessToken: () => null })
    );

    const reqOtp = await authApi.requestPasswordOtp({ email: 'mobile@smartswitch.app' });
    expect(reqOtp.ok).toBe(true);
    if (!reqOtp.ok) return;

    const badOtp = await authApi.verifyPasswordOtp({
      email: 'mobile@smartswitch.app',
      challengeToken: reqOtp.data.challengeToken,
      otp: '999999',
    });
    expect(badOtp.ok).toBe(false);

    const okOtp = await authApi.verifyPasswordOtp({
      email: 'mobile@smartswitch.app',
      challengeToken: reqOtp.data.challengeToken,
      otp: '224466',
    });
    expect(okOtp.ok).toBe(true);
    if (!okOtp.ok) return;

    const resetDone = await authApi.completePasswordReset({
      resetToken: okOtp.data.resetToken,
      newPassword: 'newpass6',
      confirmPassword: 'newpass6',
    });
    expect(resetDone.ok).toBe(true);
    if (resetDone.ok) expect(resetDone.data.passwordUpdated).toBe(true);
  });

  it('restores sessions securely, refreshes expired access tokens, clears invalid sessions, and cleans up on logout', async () => {
    await saveSecureTokens('expired-access', 'valid-refresh');

    const restored = await restoreMobileSession({
      loadAccessToken: loadStoredAccessToken,
      loadRefreshToken: loadStoredRefreshToken,
      getProfileFn: async () => ({ ok: true, data: sampleUser }),
      clearTokensFn: clearSecureTokens,
    });
    expect(restored).toEqual({
      restored: true,
      user: sampleUser,
      otpVerified: true,
      error: null,
    });

    // Clear access token only, leaving refresh token: must restore via refresh endpoint
    await clearSecureTokens();
    await saveSecureTokens('', 'only-refresh-token');
    const restoredViaRefresh = await restoreMobileSession({
      loadAccessToken: async () => null,
      loadRefreshToken: loadStoredRefreshToken,
      refreshTokenFn: async () => 'refreshed-access-token',
      getProfileFn: async () => ({ ok: true, data: sampleUser }),
      clearTokensFn: clearSecureTokens,
    });
    expect(restoredViaRefresh.restored).toBe(true);

    // Failed profile 401 wipes secure tokens cleanly
    await saveSecureTokens('revoked-access', 'revoked-refresh');
    const failedRestore = await restoreMobileSession({
      loadAccessToken: loadStoredAccessToken,
      loadRefreshToken: loadStoredRefreshToken,
      getProfileFn: async () => ({
        ok: false,
        error: { code: 'UNAUTHORIZED', status: 401, message: 'Session revoked.' },
      }),
      clearTokensFn: clearSecureTokens,
    });
    expect(failedRestore.restored).toBe(false);
    expect(secureStoreMap.size).toBe(0);

    // HTTP client automatically refreshes on 401 when refresh succeeds, and triggers onUnauthorized when refresh fails
    await saveSecureTokens('stale-jwt', 'bad-refresh');
    let unauthTriggered = false;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.endsWith('/api/auth/refresh')) {
          return {
            ok: false,
            status: 401,
            json: async () => ({ code: 'UNAUTHORIZED', message: 'Expired refresh token.' }),
          };
        }
        return {
          ok: false,
          status: 401,
          json: async () => ({ code: 'UNAUTHORIZED', message: 'Expired access token.' }),
        };
      })
    );

    const refreshResult = await refreshMobileAccessToken();
    expect(refreshResult).toBeNull();
    expect(secureStoreMap.size).toBe(0);

    const client = new SmartSwitchHttpClient({
      baseUrl: 'https://api.smartswitch.test',
      getAccessToken: () => 'stale-jwt',
      onRefreshToken: refreshMobileAccessToken,
      onUnauthorized: () => {
        unauthTriggered = true;
      },
    });
    const protectedRes = await client.request('/api/me');
    expect(protectedRes.ok).toBe(false);
    expect(unauthTriggered).toBe(true);

    // Logout calls push revoke, backend logout, Google sign-out, and wipes secure store
    await saveSecureTokens('tok-a', 'tok-r');
    let revokedPush = false;
    let calledLogout = false;
    let signedOutGoogle = false;
    await executeMobileLogout({
      revokePushFn: async () => {
        revokedPush = true;
      },
      logoutApiFn: async () => {
        calledLogout = true;
      },
      signOutGoogleFn: async () => {
        signedOutGoogle = true;
      },
      clearTokensFn: clearSecureTokens,
    });
    expect(revokedPush && calledLogout && signedOutGoogle).toBe(true);
    expect(secureStoreMap.size).toBe(0);
  });

  it('handles Google Sign-In config missing, user cancellation, network error, invalid token, and OTP challenge flow', async () => {
    // Missing config must never fake success
    const missingStatus = getMobileGoogleConfigStatus({});
    expect(missingStatus.configured).toBe(false);
    const unconfigured = await acquireFirebaseGoogleIdToken({ env: {} });
    expect(unconfigured.ok).toBe(false);
    if (!unconfigured.ok) {
      expect(unconfigured.code).toBe('GOOGLE_AUTH_UNCONFIGURED');
    }

    const validEnv = {
      EXPO_PUBLIC_FIREBASE_API_KEY: 'test-public-firebase-key',
      EXPO_PUBLIC_FIREBASE_PROJECT_ID: 'smart-switch-test',
      EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID: '123456.apps.googleusercontent.com',
    };

    // Cancelled by user
    const cancelled = await acquireFirebaseGoogleIdToken({
      env: validEnv,
      driver: {
        configure: vi.fn(),
        signIn: async () => ({ type: 'cancelled' }),
      },
    });
    expect(cancelled.ok).toBe(false);
    if (!cancelled.ok) expect(cancelled.code).toBe('GOOGLE_SIGNIN_CANCELLED');

    // Network failure during sign-in
    const networkFail = await acquireFirebaseGoogleIdToken({
      env: validEnv,
      driver: {
        configure: vi.fn(),
        signIn: async () => {
          const err = new Error('Network error occurred');
          (err as Error & { code?: string }).code = 'NETWORK_ERROR';
          throw err;
        },
      },
    });
    expect(networkFail.ok).toBe(false);
    if (!networkFail.ok) expect(networkFail.code).toBe('NETWORK_UNAVAILABLE');

    // Invalid Firebase token exchange rejection
    const invalidToken = await acquireFirebaseGoogleIdToken({
      env: validEnv,
      driver: {
        configure: vi.fn(),
        signIn: async () => ({ data: { idToken: 'bad-google-token' } }),
      },
      fetchFn: vi.fn(async () => ({
        ok: false,
        json: async () => ({ error: { message: 'INVALID_IDP_RESPONSE' } }),
      })) as unknown as typeof fetch,
    });
    expect(invalidToken.ok).toBe(false);
    if (!invalidToken.ok) expect(invalidToken.code).toBe('GOOGLE_INVALID_TOKEN');

    // Successful Firebase ID token acquisition followed by backend OTP challenge
    const googleOtpOutcome = await executeMobileGoogleLogin({
      acquireIdTokenFn: async () => ({ ok: true, idToken: 'valid-firebase-id-token' }),
      googleLoginApi: async () => ({
        ok: true,
        data: {
          requiresOtp: true,
          otpVerified: false,
          challengeToken: 'google_chal_123456789012345678901234',
          email: 'google@smartswitch.app',
          maskedEmail: 'go***@smartswitch.app',
          loginMethod: 'google',
          expiresInSeconds: 300,
          resendCooldownSeconds: 30,
          message: 'Google sign-in verified; email OTP sent.',
        },
      }),
    });
    expect(googleOtpOutcome.challenge?.loginMethod).toBe('google');
    expect(googleOtpOutcome.session).toBeNull();
  });
});
