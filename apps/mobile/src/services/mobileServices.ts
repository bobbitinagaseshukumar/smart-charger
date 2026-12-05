import * as SecureStore from 'expo-secure-store';
import {
  createSmartSwitchServices,
  SmartSwitchHttpClient,
  type AuthSession,
} from '@smart-switch/shared-types';

const ACCESS_TOKEN_KEY = 'smart_switch_access_token';
const REFRESH_TOKEN_KEY = 'smart_switch_refresh_token';

let cachedAccessToken: string | null = null;
let cachedRefreshToken: string | null = null;
let unauthorizedCallback: (() => void) | null = null;
let inFlightRefreshPromise: Promise<string | null> | null = null;

export async function loadStoredAccessToken(): Promise<string | null> {
  if (cachedAccessToken) return cachedAccessToken;
  try {
    cachedAccessToken = await SecureStore.getItemAsync(ACCESS_TOKEN_KEY);
    return cachedAccessToken;
  } catch {
    return null;
  }
}

export async function loadStoredRefreshToken(): Promise<string | null> {
  if (cachedRefreshToken) return cachedRefreshToken;
  try {
    cachedRefreshToken = await SecureStore.getItemAsync(REFRESH_TOKEN_KEY);
    return cachedRefreshToken;
  } catch {
    return null;
  }
}

export async function saveSecureTokens(accessToken: string, refreshToken: string): Promise<void> {
  cachedAccessToken = accessToken;
  cachedRefreshToken = refreshToken;
  await SecureStore.setItemAsync(ACCESS_TOKEN_KEY, accessToken);
  await SecureStore.setItemAsync(REFRESH_TOKEN_KEY, refreshToken);
}

export async function clearSecureTokens(): Promise<void> {
  cachedAccessToken = null;
  cachedRefreshToken = null;
  await SecureStore.deleteItemAsync(ACCESS_TOKEN_KEY).catch(() => null);
  await SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY).catch(() => null);
}

export function registerMobileUnauthorizedHandler(fn: () => void) {
  unauthorizedCallback = fn;
}

const apiBaseUrl = process.env.EXPO_PUBLIC_API_BASE_URL ?? '';
const wsUrl = process.env.EXPO_PUBLIC_WS_URL ?? '';
const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';

export async function refreshMobileAccessToken(): Promise<string | null> {
  if (inFlightRefreshPromise) {
    return inFlightRefreshPromise;
  }

  inFlightRefreshPromise = (async () => {
    const refreshToken = await loadStoredRefreshToken();
    if (!refreshToken) return null;

    const effectiveBaseUrl = process.env.EXPO_PUBLIC_API_BASE_URL ?? apiBaseUrl;
    const refreshClient = new SmartSwitchHttpClient({
      baseUrl: effectiveBaseUrl,
      getAccessToken: () => null,
    });

    const refreshed = await refreshClient.request<AuthSession>('/api/auth/refresh', {
      method: 'POST',
      body: { refreshToken },
      skipAuth: true,
    });

    if (refreshed.ok && refreshed.data.accessToken && refreshed.data.otpVerified !== false) {
      await saveSecureTokens(
        refreshed.data.accessToken,
        refreshed.data.refreshToken || refreshToken
      );
      return refreshed.data.accessToken;
    }

    if (
      !refreshed.ok &&
      (refreshed.error.code === 'UNAUTHORIZED' || refreshed.error.code === 'FORBIDDEN')
    ) {
      await clearSecureTokens();
    }

    return null;
  })().finally(() => {
    inFlightRefreshPromise = null;
  });

  return inFlightRefreshPromise;
}

export const mobileServices = createSmartSwitchServices({
  apiBaseUrl,
  wsUrl,
  supabaseUrl,
  supabaseAnonKey,
  getAccessToken: loadStoredAccessToken,
  onRefreshToken: refreshMobileAccessToken,
  onUnauthorized: () => {
    void clearSecureTokens();
    unauthorizedCallback?.();
  },
});
