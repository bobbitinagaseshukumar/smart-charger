import type { NextFunction, Request, Response } from 'express';
import { createUserScopedSupabaseClient } from '../config/supabase.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { decodeJwtSessionId, extractTrustedGeoLocation } from '../utils/clientSessionMeta.js';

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
    const { data, error } = await supabase.auth.getUser(token);

    if (error || !data.user) {
      throw new ApiError(401, 'INVALID_TOKEN', 'Authentication token is invalid or expired.');
    }

    try {
      const { data: profileStatusRow } = await supabase
        .from('profiles')
        .select('account_status')
        .eq('id', data.user.id)
        .maybeSingle();

      if (profileStatusRow?.account_status === 'suspended') {
        throw new ApiError(403, 'ACCOUNT_SUSPENDED', 'This account has been suspended by an administrator.');
      }
      if (profileStatusRow?.account_status === 'deleted') {
        throw new ApiError(401, 'ACCOUNT_DELETED', 'This account has been deleted.');
      }
    } catch (err) {
      if (err instanceof ApiError) throw err;
    }

    const jwtSessionId = decodeJwtSessionId(token);
    if (jwtSessionId) {
      try {
        const { data: sessionRow } = await supabase
          .from('user_auth_sessions')
          .select('revoked_at, otp_verified')
          .eq('user_id', data.user.id)
          .eq('auth_session_id', jwtSessionId)
          .maybeSingle();
        if (sessionRow) {
          if (sessionRow.revoked_at) {
            throw new ApiError(401, 'SESSION_REVOKED', 'Your session was signed out or revoked. Please sign in again.');
          }
          if (sessionRow.otp_verified === false) {
            throw new ApiError(403, 'OTP_VERIFICATION_REQUIRED', 'Complete email OTP verification before accessing the dashboard.');
          }
        }
      } catch (err) {
        if (err instanceof ApiError) throw err;
      }
    }

    const providersRaw = data.user.app_metadata?.providers;
    const authProviders = Array.isArray(providersRaw)
      ? providersRaw.map((p) => String(p))
      : typeof data.user.app_metadata?.provider === 'string'
      ? [data.user.app_metadata.provider]
      : ['email'];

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
