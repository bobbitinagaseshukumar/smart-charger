import * as SecureStore from 'expo-secure-store';
import { createSmartSwitchServices } from '@smart-switch/shared-types';

const ACCESS_TOKEN_KEY = 'smart_switch_access_token';
const REFRESH_TOKEN_KEY = 'smart_switch_refresh_token';

let cachedAccessToken: string | null = null;
let unauthorizedCallback: (() => void) | null = null;

export async function loadStoredAccessToken(): Promise<string | null> {
  if (cachedAccessToken) return cachedAccessToken;
  try {
    cachedAccessToken = await SecureStore.getItemAsync(ACCESS_TOKEN_KEY);
    return cachedAccessToken;
  } catch {
    return null;
  }
}

export async function saveSecureTokens(accessToken: string, refreshToken: string): Promise<void> {
  cachedAccessToken = accessToken;
  await SecureStore.setItemAsync(ACCESS_TOKEN_KEY, accessToken);
  await SecureStore.setItemAsync(REFRESH_TOKEN_KEY, refreshToken);
}

export async function clearSecureTokens(): Promise<void> {
  cachedAccessToken = null;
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

export const mobileServices = createSmartSwitchServices({
  apiBaseUrl,
  wsUrl,
  supabaseUrl,
  supabaseAnonKey,
  getAccessToken: loadStoredAccessToken,
  onUnauthorized: () => {
    void clearSecureTokens();
    unauthorizedCallback?.();
  },
});
