import { createSupabaseAdminClient } from '../config/supabase.js';
import { getEnv } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';
import { timingSafeCompareHex } from '../utils/commandId.js';
import { decodeJwtSessionId, recordUserAuthSession } from '../utils/clientSessionMeta.js';
import { maskEmailAddress } from '../utils/passwordPolicy.js';
import {
  decryptTransientSecret,
  encryptTransientSecret,
  generateNumericOtp,
  generateOpaqueToken,
  hashOtpForChallenge,
  hashToken,
  MAX_ATTEMPTS_PER_CHALLENGE,
  MAX_RESENDS_PER_CHALLENGE,
  OTP_EXPIRY_SECONDS,
  RESEND_COOLDOWN_SECONDS,
} from '../utils/otpHelpers.js';
import { brevoEmailService } from '../modules/notifications/services/brevo-email.service.js';
import { emailChannel } from '../modules/notifications/channels/email.channel.js';
import { notificationDispatcherService } from '../modules/notifications/services/notification-dispatcher.service.js';

interface SealedLoginSessionPayload {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  user: {
    id: string;
    email: string;
    fullName: string;
    timezone: string;
    emailVerified: boolean;
    createdAt: string;
    lastLoginAt: string;
  };
}

function buildLoginOtpBinding(challengeTokenHash: string, userId: string): string {
  return `${challengeTokenHash}:${userId}:login`;
}

export const loginOtpService = {
  async initiateLoginChallenge(input: {
    userId: string;
    email: string;
    fullName: string;
    timezone: string;
    loginMethod: 'password' | 'google';
    session: SealedLoginSessionPayload;
    requestIp?: string | null;
  }) {
    if (!brevoEmailService.isConfigured() && !getEnv().EMAIL_ALERT_WEBHOOK_URL?.trim()) {
      throw new ApiError(
        503,
        'EMAIL_DELIVERY_UNAVAILABLE',
        'Verification email service is currently unavailable. Please try again shortly.'
      );
    }

    const normalizedEmail = input.email.trim().toLowerCase();
    const maskedEmail = maskEmailAddress(normalizedEmail);
    const admin = createSupabaseAdminClient();

    // Background GC for stale challenges >24h old
    void Promise.resolve(
      admin
        .from('login_otp_challenges')
        .delete()
        .lt('expires_at', new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString())
    ).catch(() => {});

    // Supersede any existing pending challenges for this user cleanly
    await admin
      .from('login_otp_challenges')
      .update({ status: 'superseded', encrypted_session_payload: null })
      .eq('user_id', input.userId)
      .eq('status', 'pending');

    const challengeToken = generateOpaqueToken();
    const challengeTokenHash = hashToken(challengeToken);
    const otp = generateNumericOtp();
    const otpHash = hashOtpForChallenge(buildLoginOtpBinding(challengeTokenHash, input.userId), otp);
    const expiresAtIso = new Date(Date.now() + OTP_EXPIRY_SECONDS * 1000).toISOString();
    const encryptedSessionPayload = encryptTransientSecret(JSON.stringify(input.session));
    const authSessionId = decodeJwtSessionId(input.session.accessToken);

    const { data: inserted, error: insertErr } = await admin
      .from('login_otp_challenges')
      .insert({
        user_id: input.userId,
        email: normalizedEmail,
        login_method: input.loginMethod,
        otp_hash: otpHash,
        challenge_token_hash: challengeTokenHash,
        auth_session_id: authSessionId,
        encrypted_session_payload: encryptedSessionPayload,
        expires_at: expiresAtIso,
        attempts: 0,
        max_attempts: MAX_ATTEMPTS_PER_CHALLENGE,
        resend_count: 0,
        status: 'pending',
        request_ip: input.requestIp ?? null,
      })
      .select('id')
      .single();

    if (insertErr || !inserted) {
      throw new ApiError(500, 'OTP_CHALLENGE_FAILED', 'Unable to initiate sign-in verification challenge.');
    }

    const clientSummary =
      input.loginMethod === 'google' ? 'Google Sign-In verification OTP' : 'Email & password sign-in OTP';

    const emailOutcome = await emailChannel.sendDirectTransactional({
      userId: input.userId,
      recipientEmail: normalizedEmail,
      userName: input.fullName,
      timezone: input.timezone,
      eventType: 'login_otp',
      sourceEventId: `login_otp_${inserted.id}`,
      deferDeliveryLog: true,
      metadata: {
        otpCode: otp,
        maskedEmail,
        clientSummary,
      },
    });

    if (emailOutcome.status !== 'ACCEPTED_BY_BREVO' && emailOutcome.status !== 'SENT') {
      await admin
        .from('login_otp_challenges')
        .update({ status: 'expired', encrypted_session_payload: null })
        .eq('id', inserted.id);

      throw new ApiError(
        503,
        'EMAIL_DELIVERY_UNAVAILABLE',
        'Unable to send login verification code right now. Please try again shortly.'
      );
    }

    return {
      requiresOtp: true as const,
      otpVerified: false as const,
      challengeToken,
      email: normalizedEmail,
      maskedEmail,
      loginMethod: input.loginMethod,
      expiresInSeconds: OTP_EXPIRY_SECONDS,
      resendCooldownSeconds: RESEND_COOLDOWN_SECONDS,
      message: `A 6-digit verification code was sent to ${maskedEmail}. Enter it below to access your dashboard.`,
    };
  },

  async resendLoginOtp(input: { email: string; challengeToken: string; requestIp?: string | null }) {
    const normalizedEmail = input.email.trim().toLowerCase();
    const maskedEmail = maskEmailAddress(normalizedEmail);
    const admin = createSupabaseAdminClient();
    const challengeTokenHash = hashToken(input.challengeToken);

    const { data: existing } = await admin
      .from('login_otp_challenges')
      .select('*')
      .eq('challenge_token_hash', challengeTokenHash)
      .eq('email', normalizedEmail)
      .maybeSingle();

    if (!existing) {
      throw new ApiError(400, 'CHALLENGE_INVALID', 'Sign-in verification session was not found. Please sign in again.');
    }
    if (existing.status === 'completed' || existing.status === 'superseded') {
      throw new ApiError(400, 'CHALLENGE_INVALID', 'This verification session is no longer active. Please sign in again.');
    }
    if (!existing.encrypted_session_payload) {
      throw new ApiError(400, 'CHALLENGE_INVALID', 'Verification session expired. Please sign in again.');
    }

    const lastSentIso = (existing.last_resent_at as string | null) ?? (existing.created_at as string);
    const elapsedMs = Date.now() - new Date(lastSentIso).getTime();
    if (elapsedMs < RESEND_COOLDOWN_SECONDS * 1000) {
      const waitSec = Math.ceil((RESEND_COOLDOWN_SECONDS * 1000 - elapsedMs) / 1000);
      throw new ApiError(
        429,
        'RESEND_COOLDOWN_ACTIVE',
        `Please wait ${waitSec} second(s) before requesting a new verification code.`
      );
    }

    if (Number(existing.resend_count) >= MAX_RESENDS_PER_CHALLENGE) {
      throw new ApiError(
        429,
        'MAX_RESENDS_EXCEEDED',
        'Maximum verification code resend limit reached. Please sign in again.'
      );
    }

    const userId = String(existing.user_id);
    const loginMethod = (existing.login_method === 'google' ? 'google' : 'password') as 'password' | 'google';
    const sealedPayload = String(existing.encrypted_session_payload);

    await admin
      .from('login_otp_challenges')
      .update({ status: 'superseded', encrypted_session_payload: null })
      .eq('id', existing.id);

    const newChallengeToken = generateOpaqueToken();
    const newChallengeHash = hashToken(newChallengeToken);
    const otp = generateNumericOtp();
    const otpHash = hashOtpForChallenge(buildLoginOtpBinding(newChallengeHash, userId), otp);
    const nowIso = new Date().toISOString();
    const expiresAtIso = new Date(Date.now() + OTP_EXPIRY_SECONDS * 1000).toISOString();

    const { data: inserted, error: insertErr } = await admin
      .from('login_otp_challenges')
      .insert({
        user_id: userId,
        email: normalizedEmail,
        login_method: loginMethod,
        otp_hash: otpHash,
        challenge_token_hash: newChallengeHash,
        auth_session_id: (existing.auth_session_id as string | null) ?? null,
        encrypted_session_payload: sealedPayload,
        expires_at: expiresAtIso,
        attempts: 0,
        max_attempts: MAX_ATTEMPTS_PER_CHALLENGE,
        resend_count: Number(existing.resend_count) + 1,
        last_resent_at: nowIso,
        status: 'pending',
        request_ip: input.requestIp ?? null,
      })
      .select('id')
      .single();

    if (insertErr || !inserted) {
      throw new ApiError(500, 'OTP_RESEND_FAILED', 'Unable to resend sign-in verification code.');
    }

    const emailOutcome = await emailChannel.sendDirectTransactional({
      userId,
      recipientEmail: normalizedEmail,
      eventType: 'login_otp',
      sourceEventId: `login_otp_${inserted.id}`,
      deferDeliveryLog: true,
      metadata: {
        otpCode: otp,
        maskedEmail,
        clientSummary: loginMethod === 'google' ? 'Google Sign-In verification OTP' : 'Email & password sign-in OTP',
      },
    });

    if (emailOutcome.status !== 'ACCEPTED_BY_BREVO' && emailOutcome.status !== 'SENT') {
      await admin
        .from('login_otp_challenges')
        .update({ status: 'expired', encrypted_session_payload: null })
        .eq('id', inserted.id);
      throw new ApiError(
        503,
        'EMAIL_DELIVERY_UNAVAILABLE',
        'Unable to send login verification code right now. Please try again shortly.'
      );
    }

    return {
      requiresOtp: true as const,
      otpVerified: false as const,
      challengeToken: newChallengeToken,
      email: normalizedEmail,
      maskedEmail,
      loginMethod,
      expiresInSeconds: OTP_EXPIRY_SECONDS,
      resendCooldownSeconds: RESEND_COOLDOWN_SECONDS,
      message: `A new 6-digit verification code was sent to ${maskedEmail}.`,
    };
  },

  async verifyLoginOtp(input: {
    email: string;
    challengeToken: string;
    otp: string;
    userAgent?: string | null;
    approximateLocation?: string | null;
  }) {
    const normalizedEmail = input.email.trim().toLowerCase();
    const otp = input.otp.trim();
    if (!/^\d{6}$/.test(otp)) {
      throw new ApiError(400, 'INVALID_OTP_FORMAT', 'Verification code must be exactly 6 numeric digits.');
    }

    const admin = createSupabaseAdminClient();
    const challengeTokenHash = hashToken(input.challengeToken);

    const { data: challenge } = await admin
      .from('login_otp_challenges')
      .select('*')
      .eq('challenge_token_hash', challengeTokenHash)
      .eq('email', normalizedEmail)
      .maybeSingle();

    if (!challenge) {
      throw new ApiError(400, 'INVALID_OTP', 'Invalid or expired verification code.');
    }
    if (challenge.status === 'superseded') {
      throw new ApiError(400, 'OTP_SUPERSEDED', 'A newer sign-in code was requested. Please use the latest code.');
    }
    if (challenge.status === 'completed' || challenge.consumed_at) {
      throw new ApiError(409, 'OTP_ALREADY_USED', 'This verification code has already been used.');
    }
    if (challenge.status === 'locked' || Number(challenge.attempts) >= Number(challenge.max_attempts)) {
      throw new ApiError(429, 'OTP_MAX_ATTEMPTS', 'Too many incorrect attempts. Please sign in again.');
    }
    if (new Date(challenge.expires_at as string).getTime() <= Date.now()) {
      await admin
        .from('login_otp_challenges')
        .update({ status: 'expired', encrypted_session_payload: null })
        .eq('id', challenge.id);
      throw new ApiError(410, 'OTP_EXPIRED', 'Verification code has expired. Please sign in or request a new code.');
    }
    if (!challenge.encrypted_session_payload) {
      throw new ApiError(400, 'CHALLENGE_INVALID', 'Sign-in verification session is no longer valid.');
    }

    const userId = String(challenge.user_id);
    const candidateHash = hashOtpForChallenge(buildLoginOtpBinding(challengeTokenHash, userId), otp);
    const valid = timingSafeCompareHex(String(challenge.otp_hash), candidateHash);

    if (!valid) {
      const nextAttempts = Number(challenge.attempts) + 1;
      const locked = nextAttempts >= Number(challenge.max_attempts);
      await admin
        .from('login_otp_challenges')
        .update({
          attempts: nextAttempts,
          ...(locked ? { status: 'locked', encrypted_session_payload: null } : {}),
        })
        .eq('id', challenge.id);

      if (locked) {
        throw new ApiError(
          429,
          'OTP_MAX_ATTEMPTS',
          'Too many incorrect verification attempts. Please start sign-in again.'
        );
      }

      const remaining = Number(challenge.max_attempts) - nextAttempts;
      throw new ApiError(
        400,
        'INVALID_OTP',
        `Incorrect verification code. ${remaining} attempt(s) remaining.`,
        { attemptsRemaining: String(remaining) }
      );
    }

    const sealedEncryptedPayload = String(challenge.encrypted_session_payload);

    // Consume challenge atomically before unsealing tokens
    const nowIso = new Date().toISOString();
    const { data: consumed } = await admin
      .from('login_otp_challenges')
      .update({
        status: 'completed',
        consumed_at: nowIso,
        encrypted_session_payload: null,
      })
      .eq('id', challenge.id)
      .eq('status', 'pending')
      .is('consumed_at', null)
      .select('id')
      .maybeSingle();

    if (!consumed) {
      throw new ApiError(409, 'OTP_ALREADY_USED', 'This verification code has already been used.');
    }

    const sealed = JSON.parse(decryptTransientSecret(sealedEncryptedPayload)) as SealedLoginSessionPayload;
    const loginMethod = (challenge.login_method === 'google' ? 'google' : 'password') as 'password' | 'google';

    // Re-check account is active before completing login
    const { data: prof } = await admin
      .from('profiles')
      .select('account_status')
      .eq('id', userId)
      .maybeSingle();

    if (prof?.account_status === 'suspended') {
      throw new ApiError(403, 'ACCOUNT_SUSPENDED', 'Your account has been suspended by an administrator.');
    }
    if (prof?.account_status === 'deleted') {
      throw new ApiError(401, 'ACCOUNT_DELETED', 'This account has been deleted.');
    }

    await recordUserAuthSession({
      userId,
      accessToken: sealed.accessToken,
      loginMethod,
      userAgent: input.userAgent,
      approximateLocation: input.approximateLocation,
    });

    // Stamp OTP verification metadata on user_auth_sessions (safe best-effort on older schemas)
    const sid = decodeJwtSessionId(sealed.accessToken);
    if (sid) {
      void Promise.resolve(
        admin
          .from('user_auth_sessions')
          .update({
            otp_verified: true,
            otp_verified_at: nowIso,
            otp_challenge_id: consumed.id,
          })
          .eq('user_id', userId)
          .eq('auth_session_id', sid)
      ).catch(() => {});
    }

    void notificationDispatcherService
      .dispatch({
        userId,
        eventType: 'new_login_detected',
        sourceEventId: `login_otp_${consumed.id}`,
        metadata: {
          clientSummary: loginMethod === 'google' ? 'Google Sign-In (OTP Verified)' : 'Email & Password Sign-In (OTP Verified)',
        },
      })
      .catch(() => undefined);

    void Promise.resolve(
      admin.from('security_audit_logs').insert({
        user_id: userId,
        action: 'LOGIN_OTP_VERIFIED',
        resource_type: 'login_otp_challenge',
        resource_id: consumed.id,
        result: 'success',
        metadata: { login_method: loginMethod },
      })
    ).catch(() => {});

    return {
      accessToken: sealed.accessToken,
      refreshToken: sealed.refreshToken,
      expiresAt: sealed.expiresAt,
      user: {
        ...sealed.user,
        lastLoginAt: nowIso,
      },
      otpVerified: true as const,
    };
  },
};
