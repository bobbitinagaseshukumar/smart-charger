import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { createUserScopedSupabaseClient } from '../config/supabase.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { decodeJwtSessionId, extractTrustedGeoLocation } from '../utils/clientSessionMeta.js';

interface CachedVerifiedAuth {
  userId: string;
  email: string | null;
  jwtSessionId: string | null;
  lastSignInAt: string | null;
  pendingEmail: string | null;
  emailConfirmedAt: string | null;
  authCreatedAt: string | null;
  authProviders: string[];
  expiresAtMs: number;
}

const AUTH_CACHE_TTL_MS = 15_000;
const AUTH_CACHE_MAX_ENTRIES = 250;
const verifiedAuthCache = new Map<string, CachedVerifiedAuth>();

function hashAccessToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function invalidateAuthCacheForToken(token: string | null | undefined): void {
  if (!token) return;
  verifiedAuthCache.delete(hashAccessToken(token));
}

export function invalidateAuthCacheForUser(userId: string | null | undefined): void {
  if (!userId) return;
  for (const [key, entry] of verifiedAuthCache.entries()) {
    if (entry.userId === userId) {
      verifiedAuthCache.delete(key);
    }
  }
}

export const authenticateUser = asyncHandler(
  async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new ApiError(401, 'UNAUTHORIZED', 'Missing or malformed Authorization Bearer token.');
    }

    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      throw new ApiError(401, 'UNAUTHORIZED', 'Empty access token.');
    }

    const supabase = createUserScopedSupabaseClient(token);
    const cacheEnabled = process.env.NODE_ENV !== 'test';
    const tokenKey = cacheEnabled ? hashAccessToken(token) : '';
    const cached = cacheEnabled ? verifiedAuthCache.get(tokenKey) : undefined;
    const nowMs = Date.now();

    if (cached && cached.expiresAtMs > nowMs) {
      req.auth = {
        userId: cached.userId,
        email: cached.email,
        accessToken: token,
        supabase,
        jwtSessionId: cached.jwtSessionId,
        lastSignInAt: cached.lastSignInAt,
        pendingEmail: cached.pendingEmail,
        emailConfirmedAt: cached.emailConfirmedAt,
        authCreatedAt: cached.authCreatedAt,
        authProviders: cached.authProviders,
        userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
        approximateLocation: extractTrustedGeoLocation(req.headers as Record<string, unknown>),
      };
      next();
      return;
    }

    const { data, error } = await supabase.auth.getUser(token);

    if (error || !data.user) {
      throw new ApiError(401, 'INVALID_TOKEN', 'Authentication token is invalid or expired.');
    }

    const jwtSessionId = decodeJwtSessionId(token);
    const [profileRes, sessionRes] = await Promise.all([
      (async () => {
        try {
          return await supabase
            .from('profiles')
            .select('account_status')
            .eq('id', data.user.id)
            .maybeSingle();
        } catch {
          return { data: null };
        }
      })(),
      jwtSessionId
        ? (async () => {
            try {
              return await supabase
                .from('user_auth_sessions')
                .select('revoked_at, otp_verified')
                .eq('user_id', data.user.id)
                .eq('auth_session_id', jwtSessionId)
                .maybeSingle();
            } catch {
              return { data: null };
            }
          })()
        : Promise.resolve({ data: null }),
    ]);

    const profileStatusRow = (profileRes as { data?: { account_status?: string } | null })?.data;
    if (profileStatusRow?.account_status === 'suspended') {
      throw new ApiError(403, 'ACCOUNT_SUSPENDED', 'This account has been suspended by an administrator.');
    }
    if (profileStatusRow?.account_status === 'deleted') {
      throw new ApiError(401, 'ACCOUNT_DELETED', 'This account has been deleted.');
    }

    const sessionRow = (sessionRes as { data?: { revoked_at?: string | null; otp_verified?: boolean } | null })?.data;
    if (sessionRow) {
      if (sessionRow.revoked_at) {
        throw new ApiError(401, 'SESSION_REVOKED', 'Your session was signed out or revoked. Please sign in again.');
      }
      if (sessionRow.otp_verified === false) {
        throw new ApiError(403, 'OTP_VERIFICATION_REQUIRED', 'Complete email OTP verification before accessing the dashboard.');
      }
    }

    const providersRaw = data.user.app_metadata?.providers;
    const authProviders = Array.isArray(providersRaw)
      ? providersRaw.map((p) => String(p))
      : typeof data.user.app_metadata?.provider === 'string'
      ? [data.user.app_metadata.provider]
      : ['email'];

    if (cacheEnabled) {
      if (verifiedAuthCache.size >= AUTH_CACHE_MAX_ENTRIES) {
        const oldestKey = verifiedAuthCache.keys().next().value;
        if (oldestKey) verifiedAuthCache.delete(oldestKey);
      }
      verifiedAuthCache.set(tokenKey, {
        userId: data.user.id,
        email: data.user.email ?? null,
        jwtSessionId,
        lastSignInAt: data.user.last_sign_in_at ?? null,
        pendingEmail: data.user.new_email ?? null,
        emailConfirmedAt: data.user.email_confirmed_at ?? null,
        authCreatedAt: data.user.created_at ?? null,
        authProviders,
        expiresAtMs: nowMs + AUTH_CACHE_TTL_MS,
      });
    }

    req.auth = {
      userId: data.user.id,
      email: data.user.email ?? null,
      accessToken: token,
      supabase,
      jwtSessionId,
      lastSignInAt: data.user.last_sign_in_at ?? null,
      pendingEmail: data.user.new_email ?? null,
      emailConfirmedAt: data.user.email_confirmed_at ?? null,
      authCreatedAt: data.user.created_at ?? null,
      authProviders,
      userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
      approximateLocation: extractTrustedGeoLocation(req.headers as Record<string, unknown>),
    };

    next();
  }
);
