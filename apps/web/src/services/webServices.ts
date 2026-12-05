import { createSmartSwitchServices } from '@smart-switch/shared-types';

let inMemoryAccessToken: string | null = null;

export function setWebAccessToken(token: string | null) {
  inMemoryAccessToken = token;
}

export function getWebAccessToken(): string | null {
  return inMemoryAccessToken;
}

const isHostedVercel =
  typeof window !== 'undefined' && window.location.hostname.endsWith('.vercel.app');
const isVitest = import.meta.env.MODE === 'test' || Boolean(import.meta.env.VITEST);
const apiBaseUrl =
  import.meta.env.VITE_API_BASE_URL ||
  (isHostedVercel ? 'https://smart-charger.onrender.com' : isVitest ? 'http://localhost:4000' : '');
const wsUrl =
  import.meta.env.VITE_WS_URL ||
  (isHostedVercel ? 'wss://smart-charger.onrender.com' : isVitest ? 'ws://localhost:4000' : '');
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL ?? '';
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY ?? '';

let unauthorizedHandler: (() => void) | null = null;

export function registerUnauthorizedHandler(fn: () => void) {
  unauthorizedHandler = fn;
}

export const webServices = createSmartSwitchServices({
  apiBaseUrl,
  wsUrl,
  supabaseUrl,
  supabaseAnonKey,
  getAccessToken: () => inMemoryAccessToken,
  onUnauthorized: () => {
    inMemoryAccessToken = null;
    unauthorizedHandler?.();
  },
});

export const webApiBaseUrl = apiBaseUrl;

export const webEnvConfig = {
  hasApiBaseUrl: Boolean(apiBaseUrl),
  hasWsUrl: Boolean(wsUrl),
  hasSupabaseConfig: Boolean(supabaseUrl && supabaseAnonKey),
};

let lastWarmupAtMs = 0;

/**
 * Triggers a non-blocking, throttled health ping so cloud backends wake from
 * idle sleep while visitors navigate or type auth credentials.
 */
export function warmBackendServer(): void {
  if (isVitest || !apiBaseUrl || typeof fetch !== 'function') return;
  const now = Date.now();
  if (now - lastWarmupAtMs < 120_000) return;
  lastWarmupAtMs = now;
  const url = `${apiBaseUrl.replace(/\/+$/, '')}/api/health`;
  void fetch(url, { method: 'GET', keepalive: true }).catch(() => {
    // Silent background pre-warm
  });
}
