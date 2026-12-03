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
import { recordUserAuthSession } from '../utils/clientSessionMeta.js';

export const authService = {
  async login(
    input: { email: string; password: string },
    clientMeta?: { userAgent?: string | null; approximateLocation?: string | null }
  ) {
    if (!isSupabaseConfigured()) {
      throw new ApiError(503, 'SERVICE_UNAVAILABLE', 'Supabase Auth is not configured.');
    }
    const client = createUserScopedSupabaseClient('');
    const { data, error } = await client.auth.signInWithPassword({
      email: input.email,
      password: input.password,
    });

    if (error || !data.session || !data.user) {
      throw new ApiError(401, 'UNAUTHORIZED', error?.message ?? 'Invalid email or password.');
    }

    try {
      const admin = createSupabaseAdminClient();
      const { data: prof } = await admin
        .from('profiles')
        .select('account_status')
        .eq('id', data.user.id)
        .maybeSingle();
      if (prof?.account_status === 'suspended') {
        throw new ApiError(403, 'ACCOUNT_SUSPENDED', 'Your account has been suspended by an administrator.');
      }
    } catch (err) {
      if (err instanceof ApiError) throw err;
    }

    await recordUserAuthSession({
      userId: data.user.id,
      accessToken: data.session.access_token,
      loginMethod: 'password',
      userAgent: clientMeta?.userAgent,
      approximateLocation: clientMeta?.approximateLocation,
    });

    await notificationDispatcherService
      .dispatch({
        userId: data.user.id,
        eventType: 'new_login_detected',
        sourceEventId: `login_${data.user.id}_${Date.now()}`,
        metadata: { clientSummary: 'Email & password sign-in' },
      })
      .catch(() => undefined);

    return {
      accessToken: data.session.access_token,
      refreshToken: data.session.refresh_token,
      expiresAt: data.session.expires_at ?? Math.floor(Date.now() / 1000) + 3600,
      user: {
        id: data.user.id,
        email: data.user.email ?? input.email,
        fullName: String(data.user.user_metadata?.full_name ?? data.user.email ?? 'SMART SWITCH User'),
        timezone: String(data.user.user_metadata?.timezone ?? 'UTC'),
        emailVerified: Boolean(data.user.email_confirmed_at),
        createdAt: data.user.created_at ?? new Date().toISOString(),
        lastLoginAt: new Date().toISOString(),
      },
    };
  },

  async loginWithFirebaseGoogle(
    idToken: string,
    clientMeta?: { userAgent?: string | null; approximateLocation?: string | null }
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
    const fullName = claims.name || claims.email.split('@')[0] || 'SMART SWITCH User';

    // Ensure a verified Supabase Auth account exists for this Google user
    const { error: createErr } = await admin.auth.admin.createUser({
      email: claims.email,
      email_confirm: true,
      user_metadata: {
        full_name: fullName,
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

    const { data: linkData, error: linkErr } = await admin.auth.admin.generateLink({
      type: 'magiclink',
      email: claims.email,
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

    await recordUserAuthSession({
      userId: verified.user.id,
      accessToken: verified.session.access_token,
      loginMethod: 'google',
      userAgent: clientMeta?.userAgent,
      approximateLocation: clientMeta?.approximateLocation,
    });

    await notificationDispatcherService
      .dispatch({
        userId: verified.user.id,
        eventType: 'new_login_detected',
        sourceEventId: `google_login_${verified.user.id}_${Date.now()}`,
        metadata: { clientSummary: 'Google Sign-In (Firebase OAuth)' },
      })
      .catch(() => undefined);

    return {
      accessToken: verified.session.access_token,
      refreshToken: verified.session.refresh_token,
      expiresAt: verified.session.expires_at ?? Math.floor(Date.now() / 1000) + 3600,
      user: {
        id: verified.user.id,
        email: verified.user.email ?? claims.email,
        fullName: String(verified.user.user_metadata?.full_name ?? fullName),
        timezone: String(verified.user.user_metadata?.timezone ?? 'UTC'),
        emailVerified: true,
        createdAt: verified.user.created_at ?? new Date().toISOString(),
        lastLoginAt: new Date().toISOString(),
      },
    };
  },

  async register(input: { fullName: string; email: string; password: string; timezone?: string }) {
    if (!isSupabaseConfigured()) {
      throw new ApiError(503, 'SERVICE_UNAVAILABLE', 'Supabase Auth is not configured.');
    }
    const client = createUserScopedSupabaseClient('');
    const { data, error } = await client.auth.signUp({
      email: input.email,
      password: input.password,
      options: {
        data: {
          full_name: input.fullName,
          timezone: input.timezone ?? 'UTC',
        },
      },
    });

    if (error) {
      throw new ApiError(400, 'REGISTRATION_FAILED', error.message);
    }

    const requiresEmailVerification = !data.session;
    if (data.user?.id) {
      await notificationDispatcherService
        .dispatch({
          userId: data.user.id,
          eventType: requiresEmailVerification ? 'email_verification' : 'welcome_email',
          sourceEventId: `register_${data.user.id}`,
          metadata: { reason: 'New Smart Switch account registration.' },
        })
        .catch(() => undefined);
    }
    return {
      message: requiresEmailVerification
        ? 'Account created. Please check your email to verify your address.'
        : 'Account created and active.',
      requiresEmailVerification,
    };
  },

  async resendVerification(email: string) {
    if (!isSupabaseConfigured()) {
      throw new ApiError(503, 'SERVICE_UNAVAILABLE', 'Supabase Auth is not configured.');
    }
    const client = createUserScopedSupabaseClient('');
    const { error } = await client.auth.resend({ type: 'signup', email });
    if (error) {
      throw new ApiError(400, 'RESEND_FAILED', error.message);
    }
    return { message: 'Verification email sent if account is pending confirmation.' };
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

    await recordUserAuthSession({
      userId: data.session.user.id,
      accessToken: data.session.access_token,
      loginMethod: 'refresh',
      userAgent: clientMeta?.userAgent,
      approximateLocation: clientMeta?.approximateLocation,
    });

    return {
      accessToken: data.session.access_token,
      refreshToken: data.session.refresh_token,
      expiresAt: data.session.expires_at ?? Math.floor(Date.now() / 1000) + 3600,
      user: {
        id: data.session.user.id,
        email: data.session.user.email ?? '',
        environment: env.NODE_ENV,
      },
    };
  },

  async requestPasswordRecovery(email: string) {
    if (!isSupabaseConfigured()) {
      throw new ApiError(503, 'SERVICE_UNAVAILABLE', 'Supabase Auth is not configured.');
    }
    const client = createUserScopedSupabaseClient('');
    const { error } = await client.auth.resetPasswordForEmail(email);
    if (error) {
      throw new ApiError(400, 'PASSWORD_RECOVERY_FAILED', 'Unable to initiate password recovery.');
    }
    try {
      const admin = createSupabaseAdminClient();
      const { data: profile } = await admin
        .from('profiles')
        .select('id')
        .eq('email', email.trim())
        .maybeSingle();
      if (profile?.id) {
        await notificationDispatcherService.dispatch({
          userId: profile.id as string,
          eventType: 'password_reset_requested',
          sourceEventId: `pw_req_${profile.id}_${Date.now()}`,
        });
      }
    } catch {
      // Never disclose whether account exists on password recovery errors
    }
    return {
      message: 'If an account matches that email address, recovery instructions have been sent.',
    };
  },
};
