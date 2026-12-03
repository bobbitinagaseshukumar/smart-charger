import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { getEnv } from './env.js';
import { ApiError } from '../utils/ApiError.js';

function normalizeSupabaseUrl(url: string): string {
  return url.trim().replace(/\/rest\/v1\/?$/i, '').replace(/\/+$/, '');
}

export function isSupabaseConfigured(): boolean {
  const env = getEnv();
  return Boolean(
    normalizeSupabaseUrl(env.SUPABASE_URL) &&
      env.SUPABASE_ANON_KEY &&
      env.SUPABASE_SERVICE_ROLE_KEY
  );
}

/**
 * Trusted server-only Supabase client (bypasses RLS strictly for pairing,
 * device gateway ingestion, and admin user deletion workflows).
 * NEVER expose SUPABASE_SERVICE_ROLE_KEY to Web or Mobile clients.
 */
export function createSupabaseAdminClient(): SupabaseClient {
  const env = getEnv();
  const baseUrl = normalizeSupabaseUrl(env.SUPABASE_URL);
  if (!baseUrl || !env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new ApiError(
      503,
      'SERVICE_UNAVAILABLE',
      'Supabase server configuration is incomplete.'
    );
  }
  return createClient(baseUrl, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

/**
 * Per-request user-scoped Supabase client enforcing PostgreSQL Row Level Security
 * via the caller's verified JWT.
 */
export function createUserScopedSupabaseClient(userAccessToken: string): SupabaseClient {
  const env = getEnv();
  const baseUrl = normalizeSupabaseUrl(env.SUPABASE_URL);
  if (!baseUrl || !env.SUPABASE_ANON_KEY) {
    throw new ApiError(
      503,
      'SERVICE_UNAVAILABLE',
      'Supabase authentication configuration is incomplete.'
    );
  }
  return createClient(baseUrl, env.SUPABASE_ANON_KEY, {
    ...(userAccessToken
      ? {
          global: {
            headers: {
              Authorization: `Bearer ${userAccessToken}`,
            },
          },
        }
      : {}),
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

export async function checkDatabaseConnectivity(): Promise<'connected' | 'unconfigured' | 'error'> {
  if (!isSupabaseConfigured()) return 'unconfigured';
  try {
    const admin = createSupabaseAdminClient();
    const { error } = await admin.from('profiles').select('id').limit(1);
    return error ? 'error' : 'connected';
  } catch {
    return 'error';
  }
}
