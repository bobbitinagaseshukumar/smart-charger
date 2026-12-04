import {
  createSupabaseAdminClient,
  createUserScopedSupabaseClient,
  isSupabaseConfigured,
} from '../config/supabase.js';
import { getEnv } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';
import { verifyFirebaseIdToken } from '../utils/firebaseTokenVerifier.js';
import { notificationDispatcherService } from '../modules/notifications/services/notification-dispatcher.service.js';
import type { AuthenticatedUserContext } from '../types/express.js';
import { decodeJwtSessionId, recordUserAuthSession } from '../utils/clientSessionMeta.js';
import { findAuthUserByEmail } from '../utils/otpHelpers.js';
import { loginOtpService } from './login-otp.service.js';
import { registrationOtpService } from './registration-otp.service.js';
import { passwordResetService } from './password-reset.service.js';

export const authService = {
  async authenticatePasswordCredentials(
    input: { email: string; password: string }
  ) {
    if (!isSupabaseConfigured()) {
      throw new ApiError(503, 'SERVICE_UNAVAILABLE', 'Supabase Auth is not configured.');
    }
    const normalizedEmail = input.email.trim().toLowerCase();
    const client = createUserScopedSupabaseClient('');
    const { data, error } = await client.auth.signInWithPassword({
      email: normalizedEmail,
      password: input.password,
    });

    if (error || !data.session || !data.user) {
      throw new ApiError(401, 'UNAUTHORIZED', error?.message ?? 'Invalid email or password.');
    }

    if (!data.user.email_confirmed_at) {
      throw new ApiError(
        403,
        'EMAIL_NOT_VERIFIED',
        'Please complete your 6-digit email OTP verification before signing in.'
      );
    }

    let profileName: string | null = null;
    let profileTimezone: string | null = null;
    try {
      const admin = createSupabaseAdminClient();
      const { data: prof } = await admin
        .from('profiles')
        .select('account_status, full_name, timezone')
        .eq('id', data.user.id)
        .maybeSingle();
      if (prof?.account_status === 'suspended') {
        throw new ApiError(403, 'ACCOUNT_SUSPENDED', 'Your account has been suspended by an administrator.');
      }
      if (prof?.account_status === 'deleted') {
        throw new ApiError(401, 'ACCOUNT_DELETED', 'This account has been deleted.');
      }
      profileName = (prof?.full_name as string | null) ?? null;
      profileTimezone = (prof?.timezone as string | null) ?? null;
    } catch (err) {
      if (err instanceof ApiError) throw err;
    }

    const fullName =
      profileName ||
      String(data.user.user_metadata?.full_name ?? data.user.email ?? 'SMART SWITCH User');
    const timezone =
      profileTimezone || String(data.user.user_metadata?.timezone ?? 'UTC');

    return {
      accessToken: data.session.access_token,
      refreshToken: data.session.refresh_token,
      expiresAt: data.session.expires_at ?? Math.floor(Date.now() / 1000) + 3600,
      user: {
        id: data.user.id,
        email: data.user.email ?? normalizedEmail,
        fullName,
        timezone,
        emailVerified: true,
        createdAt: data.user.created_at ?? new Date().toISOString(),
        lastLoginAt: new Date().toISOString(),
      },
    };
  },

  async login(
    input: { email: string; password: string },
    clientMeta?: { userAgent?: string | null; approximateLocation?: string | null; requestIp?: string | null }
  ) {
    const verifiedSession = await this.authenticatePasswordCredentials(input);
    if (getEnv().LOGIN_OTP_REQUIRED !== 'false') {
      return loginOtpService.initiateLoginChallenge({
        userId: verifiedSession.user.id,
        email: verifiedSession.user.email,
        fullName: verifiedSession.user.fullName,
        timezone: verifiedSession.user.timezone,
        loginMethod: 'password',
        requestIp: clientMeta?.requestIp ?? null,
        session: verifiedSession,
      });
    }

    const nowIso = new Date().toISOString();
    await recordUserAuthSession({
      userId: verifiedSession.user.id,
      accessToken: verifiedSession.accessToken,
      loginMethod: 'password',
      userAgent: clientMeta?.userAgent,
      approximateLocation: clientMeta?.approximateLocation,
    });
    const sid = decodeJwtSessionId(verifiedSession.accessToken);
    if (sid) {
      const admin = createSupabaseAdminClient();
      void Promise.resolve(
        admin
          .from('user_auth_sessions')
          .update({ otp_verified: true, otp_verified_at: nowIso })
          .eq('user_id', verifiedSession.user.id)
          .eq('auth_session_id', sid)
      ).catch(() => {});
    }

    return {
      ...verifiedSession,
      requiresOtp: false as const,
      otpVerified: true as const,
    };
  },

  async loginWithFirebaseGoogle(
    idToken: string,
    clientMeta?: { userAgent?: string | null; approximateLocation?: string | null; requestIp?: string | null }
  ) {
    if (!isSupabaseConfigured()) {
      throw new ApiError(503, 'SERVICE_UNAVAILABLE', 'Supabase Auth is not configured.');
    }

    const env = getEnv();
    if (!env.FIREBASE_PROJECT_ID.trim()) {
      throw new ApiError(
        503,
        'SERVICE_UNAVAILABLE',
        'Firebase Google Sign-In is not configured (FIREBASE_PROJECT_ID missing).'
      );
    }
    const claims = await verifyFirebaseIdToken(idToken, env.FIREBASE_PROJECT_ID.trim());
    const admin = createSupabaseAdminClient();
    const normalizedEmail = claims.email.trim().toLowerCase();
    const fallbackName = claims.name || normalizedEmail.split('@')[0] || 'SMART SWITCH User';

    // Identify existing account by verified email first to preserve profile, history, and device ownership
    const [{ data: existingProfile }, existingAuthUser] = await Promise.all([
      admin
        .from('profiles')
        .select('id, full_name, timezone, account_status')
        .eq('email', normalizedEmail)
        .maybeSingle(),
      findAuthUserByEmail(normalizedEmail),
    ]);

    if (existingProfile?.account_status === 'suspended') {
      throw new ApiError(403, 'ACCOUNT_SUSPENDED', 'Your account has been suspended by an administrator.');
    }
    if (existingProfile?.account_status === 'deleted') {
      throw new ApiError(401, 'ACCOUNT_DELETED', 'This account has been deleted.');
    }

    // Security policy: never auto-link Google to an unverified password account
    if (existingAuthUser && !existingAuthUser.email_confirmed_at) {
      throw new ApiError(
        409,
        'ACCOUNT_LINK_VERIFICATION_REQUIRED',
        'An unverified email/password registration already exists for this email. Complete email OTP verification first before linking Google Sign-In.'
      );
    }

    const isNewGoogleAccount = !existingAuthUser && !existingProfile?.id;
    if (isNewGoogleAccount) {
      const { error: createErr } = await admin.auth.admin.createUser({
        email: normalizedEmail,
        email_confirm: true,
        user_metadata: {
          full_name: fallbackName,
          avatar_url: claims.picture,
          firebase_uid: claims.uid,
          auth_provider: 'firebase_google',
        },
      });

      if (
        createErr &&
        !createErr.message.toLowerCase().includes('already') &&
        !createErr.message.toLowerCase().includes('exists')
      ) {
        throw new ApiError(500, 'GOOGLE_AUTH_SYNC_FAILED', createErr.message);
      }
    }

    const { data: linkData, error: linkErr } = await admin.auth.admin.generateLink({
      type: 'magiclink',
      email: normalizedEmail,
    });

    const hashedToken = linkData?.properties?.hashed_token;
    if (linkErr || !hashedToken) {
      throw new ApiError(500, 'GOOGLE_SESSION_FAILED', 'Unable to mint Supabase session for Google login.');
    }

    const anonClient = createUserScopedSupabaseClient('');
    const { data: verified, error: verifyErr } = await anonClient.auth.verifyOtp({
      token_hash: hashedToken,
      type: 'magiclink',
    });

    if (verifyErr || !verified.session || !verified.user) {
      throw new ApiError(401, 'GOOGLE_SESSION_FAILED', 'Unable to verify Google login session.');
    }

    // Double-check profile status by verified UUID (for accounts created previously with a different case/provider)
    const { data: profileById } = await admin
      .from('profiles')
      .select('full_name, timezone, account_status')
      .eq('id', verified.user.id)
      .maybeSingle();

    if (profileById?.account_status === 'suspended') {
      throw new ApiError(403, 'ACCOUNT_SUSPENDED', 'Your account has been suspended by an administrator.');
    }
    if (profileById?.account_status === 'deleted') {
      throw new ApiError(401, 'ACCOUNT_DELETED', 'This account has been deleted.');
    }

    const resolvedName =
      (profileById?.full_name as string | null) ??
      (existingProfile?.full_name as string | null) ??
      String(verified.user.user_metadata?.full_name ?? fallbackName);
    const resolvedTimezone =
      (profileById?.timezone as string | null) ??
      (existingProfile?.timezone as string | null) ??
      String(verified.user.user_metadata?.timezone ?? 'UTC');

    const nowIso = new Date().toISOString();
    if (isNewGoogleAccount || !profileById) {
      try {
        await admin.from('profiles').upsert(
          {
            id: verified.user.id,
            email: normalizedEmail,
            full_name: resolvedName,
            timezone: resolvedTimezone,
            account_status: 'active',
            updated_at: nowIso,
          },
          { onConflict: 'id' }
        );
      } catch {
        // Trigger already synced profile
      }
    }

    const sessionPayload = {
      accessToken: verified.session.access_token,
      refreshToken: verified.session.refresh_token,
      expiresAt: verified.session.expires_at ?? Math.floor(Date.now() / 1000) + 3600,
      user: {
        id: verified.user.id,
        email: verified.user.email ?? normalizedEmail,
        fullName: resolvedName,
        timezone: resolvedTimezone,
        emailVerified: true,
        createdAt: verified.user.created_at ?? nowIso,
        lastLoginAt: nowIso,
      },
    };

    if (env.LOGIN_OTP_REQUIRED !== 'false') {
      return loginOtpService.initiateLoginChallenge({
        userId: verified.user.id,
        email: verified.user.email ?? normalizedEmail,
        fullName: resolvedName,
        timezone: resolvedTimezone,
        loginMethod: 'google',
        requestIp: clientMeta?.requestIp ?? null,
        session: sessionPayload,
      });
    }

    await recordUserAuthSession({
      userId: verified.user.id,
      accessToken: sessionPayload.accessToken,
      loginMethod: 'google',
      userAgent: clientMeta?.userAgent,
      approximateLocation: clientMeta?.approximateLocation,
    });
    const sid = decodeJwtSessionId(sessionPayload.accessToken);
    if (sid) {
      void Promise.resolve(
        admin
          .from('user_auth_sessions')
          .update({ otp_verified: true, otp_verified_at: nowIso })
          .eq('user_id', verified.user.id)
          .eq('auth_session_id', sid)
      ).catch(() => {});
    }
    try {
      await Promise.resolve(
        admin.from('security_audit_logs').insert({
          user_id: verified.user.id,
          action: isNewGoogleAccount ? 'GOOGLE_ACCOUNT_CREATED' : 'GOOGLE_SIGN_IN',
          resource_type: 'auth_user',
          resource_id: verified.user.id,
          result: 'success',
          metadata: { verified_email: true },
        })
      );
    } catch {
      // Non-blocking on minimal mocks
    }

    return {
      ...sessionPayload,
      requiresOtp: false as const,
      otpVerified: true as const,
    };
  },

  async register(
    input: { fullName: string; email: string; password: string; timezone?: string },
    requestIp?: string
  ) {
    return registrationOtpService.requestRegistrationOtp({
      fullName: input.fullName,
      email: input.email,
      password: input.password,
      timezone: input.timezone,
      requestIp,
    });
  },

  async resendVerification(email: string, challengeToken?: string, requestIp?: string) {
    if (!challengeToken) {
      return {
        message: 'Submit your registration form to receive a fresh 6-digit numeric verification code via email.',
      };
    }
    return registrationOtpService.resendRegistrationOtp({
      email,
      challengeToken,
      requestIp,
    });
  },

  async resetPassword(auth: AuthenticatedUserContext, newPassword: string) {
    const { error } = await auth.supabase.auth.updateUser({ password: newPassword });
    if (error) {
      throw new ApiError(400, 'PASSWORD_RESET_FAILED', error.message);
    }
    await notificationDispatcherService
      .dispatch({
        userId: auth.userId,
        eventType: 'password_changed',
        sourceEventId: `pw_reset_${auth.userId}_${Date.now()}`,
      })
      .catch(() => undefined);
    return { message: 'Password updated successfully.' };
  },

  async getCurrentUser(auth: AuthenticatedUserContext) {
    const { data, error } = await auth.supabase
      .from('profiles')
      .select('id, full_name, email, phone_number, avatar_url, timezone, account_status, created_at, updated_at')
      .eq('id', auth.userId)
      .maybeSingle();

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to fetch authenticated profile.');
    }

    return data ?? { id: auth.userId, email: auth.email };
  },

  async logout(auth: AuthenticatedUserContext) {
    if (auth.jwtSessionId) {
      try {
        const admin = createSupabaseAdminClient();
        await admin
          .from('user_auth_sessions')
          .update({ revoked_at: new Date().toISOString() })
          .eq('user_id', auth.userId)
          .eq('auth_session_id', auth.jwtSessionId)
          .is('revoked_at', null);
      } catch {
        // Non-blocking on minimal mocks
      }
    }
    const { error } = await auth.supabase.auth.signOut();
    if (error) {
      throw new ApiError(400, 'LOGOUT_FAILED', 'Unable to sign out session.');
    }
    return { signedOut: true };
  },

  async refreshSession(
    refreshToken: string,
    clientMeta?: { userAgent?: string | null; approximateLocation?: string | null }
  ) {
    if (!isSupabaseConfigured()) {
      throw new ApiError(503, 'SERVICE_UNAVAILABLE', 'Supabase Auth is not configured.');
    }
    const env = getEnv();
    const client = createUserScopedSupabaseClient('');
    const { data, error } = await client.auth.refreshSession({ refresh_token: refreshToken });

    if (error || !data.session) {
      throw new ApiError(401, 'INVALID_REFRESH_TOKEN', 'Refresh token is invalid or expired.');
    }

    const admin = createSupabaseAdminClient();
    const sid = decodeJwtSessionId(data.session.access_token);
    let profileRow: Record<string, unknown> | null = null;
    try {
      const { data: prof } = await admin
        .from('profiles')
        .select('id, full_name, email, phone_number, avatar_url, timezone, account_status, created_at, updated_at')
        .eq('id', data.session.user.id)
        .maybeSingle();
      profileRow = (prof as Record<string, unknown> | null) ?? null;
      if (prof?.account_status === 'suspended') {
        throw new ApiError(403, 'ACCOUNT_SUSPENDED', 'Your account has been suspended by an administrator.');
      }
      if (prof?.account_status === 'deleted') {
        throw new ApiError(401, 'ACCOUNT_DELETED', 'This account has been deleted.');
      }

      if (sid) {
        const { data: sessionRow } = await admin
          .from('user_auth_sessions')
          .select('revoked_at, otp_verified')
          .eq('user_id', data.session.user.id)
          .eq('auth_session_id', sid)
          .maybeSingle();

        if (sessionRow?.revoked_at) {
          throw new ApiError(401, 'SESSION_REVOKED', 'Session has been revoked. Please sign in again.');
        }
        if (sessionRow && sessionRow.otp_verified === false) {
          throw new ApiError(403, 'OTP_VERIFICATION_REQUIRED', 'Please complete email OTP verification.');
        }
      }
    } catch (err) {
      if (err instanceof ApiError) throw err;
    }

    await recordUserAuthSession({
      userId: data.session.user.id,
      accessToken: data.session.access_token,
      loginMethod: 'refresh',
      userAgent: clientMeta?.userAgent,
      approximateLocation: clientMeta?.approximateLocation,
    });

    const userEmail = (profileRow?.email as string | null) ?? data.session.user.email ?? '';
    return {
      accessToken: data.session.access_token,
      refreshToken: data.session.refresh_token,
      expiresAt: data.session.expires_at ?? Math.floor(Date.now() / 1000) + 3600,
      otpVerified: true,
      user: {
        id: data.session.user.id,
        email: userEmail,
        fullName:
          (profileRow?.full_name as string | null) ??
          String(data.session.user.user_metadata?.full_name ?? userEmail ?? 'SMART SWITCH User'),
        timezone:
          (profileRow?.timezone as string | null) ??
          String(data.session.user.user_metadata?.timezone ?? 'UTC'),
        emailVerified: Boolean(data.session.user.email_confirmed_at ?? true),
        phoneNumber: (profileRow?.phone_number as string | null) ?? null,
        avatarUrl: (profileRow?.avatar_url as string | null) ?? null,
        accountStatus: (profileRow?.account_status as string | null) ?? 'active',
        createdAt:
          (profileRow?.created_at as string | null) ??
          data.session.user.created_at ??
          new Date().toISOString(),
        environment: env.NODE_ENV,
      },
    };
  },

  async requestPasswordRecovery(email: string, requestIp?: string) {
    return passwordResetService.requestOtp({
      email,
      requestIp,
    });
  },
};
