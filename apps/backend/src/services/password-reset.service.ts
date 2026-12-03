import crypto from 'node:crypto';
import { createSupabaseAdminClient, createUserScopedSupabaseClient } from '../config/supabase.js';
import { getEnv } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';
import { timingSafeCompareHex } from '../utils/commandId.js';
import { evaluatePasswordPolicy, maskEmailAddress } from '../utils/passwordPolicy.js';
import { brevoEmailService } from '../modules/notifications/services/brevo-email.service.js';
import { emailChannel } from '../modules/notifications/channels/email.channel.js';
import type { AuthenticatedUserContext } from '../types/express.js';

const OTP_EXPIRY_SECONDS = 5 * 60; // 5 minutes
const RESEND_COOLDOWN_SECONDS = 30;
const MAX_ATTEMPTS_PER_CHALLENGE = 5;
const MAX_RESENDS_PER_CHALLENGE = 3;

function getOtpSigningKey(): string {
  const env = getEnv();
  const key = env.DEVICE_COMMAND_HMAC_SECRET?.trim() || env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (key) return key;
  if (env.NODE_ENV === 'production') {
    throw new ApiError(503, 'SECURITY_MISCONFIGURATION', 'OTP signing secret is not configured.');
  }
  return 'smart-switch-otp-dev-key';
}

function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

function hashOtpForChallenge(challengeTokenHash: string, otp: string): string {
  return crypto
    .createHmac('sha256', getOtpSigningKey())
    .update(`${challengeTokenHash}:${otp}`)
    .digest('hex');
}

function generateNumericOtp(): string {
  return crypto.randomInt(100_000, 1_000_000).toString();
}

function generateOpaqueToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

function assertStrongPassword(password: string): void {
  const policy = evaluatePasswordPolicy(password);
  if (!policy.valid) {
    throw new ApiError(
      400,
      'WEAK_PASSWORD',
      `Password does not meet security requirements: ${policy.errors.join(', ')}.`
    );
  }
}

export const passwordResetService = {
  async requestOtp(input: { email: string; requestIp?: string }) {
    const normalizedEmail = input.email.trim().toLowerCase();
    const maskedEmail = maskEmailAddress(normalizedEmail);

    if (!brevoEmailService.isConfigured() && !getEnv().EMAIL_ALERT_WEBHOOK_URL?.trim()) {
      throw new ApiError(
        503,
        'EMAIL_DELIVERY_UNAVAILABLE',
        'Verification email service is currently unavailable. Please try again later.'
      );
    }

    const admin = createSupabaseAdminClient();
    const challengeToken = generateOpaqueToken();
    const challengeTokenHash = hashToken(challengeToken);
    const expiresAtIso = new Date(Date.now() + OTP_EXPIRY_SECONDS * 1000).toISOString();

    // Opportunistic cleanup of stale expired challenges older than 24h
    await admin
      .from('password_reset_challenges')
      .delete()
      .lt('expires_at', new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString());

    const { data: profile } = await admin
      .from('profiles')
      .select('id, email, full_name, timezone, account_status')
      .eq('email', normalizedEmail)
      .maybeSingle();

    if (!profile || profile.account_status !== 'active') {
      // Return identical non-enumerating response shape without exposing account absence
      return {
        accepted: true,
        challengeToken,
        maskedEmail,
        expiresInSeconds: OTP_EXPIRY_SECONDS,
        resendCooldownSeconds: RESEND_COOLDOWN_SECONDS,
        message:
          'If an active account matches that email address, a 6-digit verification code has been sent.',
      };
    }

    // Supersede any prior pending challenges for this user
    await admin
      .from('password_reset_challenges')
      .update({ status: 'superseded' })
      .eq('user_id', profile.id)
      .eq('status', 'pending');

    const otp = generateNumericOtp();
    const otpHash = hashOtpForChallenge(challengeTokenHash, otp);

    const { data: inserted, error: insertErr } = await admin
      .from('password_reset_challenges')
      .insert({
        user_id: profile.id,
        email: normalizedEmail,
        otp_hash: otpHash,
        challenge_token_hash: challengeTokenHash,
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
      throw new ApiError(500, 'OTP_CHALLENGE_FAILED', 'Unable to initiate password reset request.');
    }

    const emailOutcome = await emailChannel.sendDirectTransactional({
      userId: profile.id as string,
      recipientEmail: (profile.email as string) || normalizedEmail,
      userName: (profile.full_name as string | null) ?? null,
      timezone: (profile.timezone as string | null) ?? 'UTC',
      eventType: 'password_reset_otp',
      sourceEventId: `pw_otp_${inserted.id}`,
      metadata: {
        otpCode: otp,
        maskedEmail,
      },
    });

    if (emailOutcome.status !== 'ACCEPTED_BY_BREVO' && emailOutcome.status !== 'SENT') {
      await admin
        .from('password_reset_challenges')
        .update({ status: 'expired' })
        .eq('id', inserted.id);

      throw new ApiError(
        503,
        'EMAIL_DELIVERY_UNAVAILABLE',
        'Unable to send verification code right now. Please try again shortly.'
      );
    }

    await admin.from('security_audit_logs').insert({
      user_id: profile.id,
      action: 'PASSWORD_RESET_OTP_ISSUED',
      resource_type: 'password_reset_challenge',
      resource_id: inserted.id,
      result: 'success',
      metadata: { expires_in_sec: OTP_EXPIRY_SECONDS },
    });

    return {
      accepted: true,
      challengeToken,
      maskedEmail,
      expiresInSeconds: OTP_EXPIRY_SECONDS,
      resendCooldownSeconds: RESEND_COOLDOWN_SECONDS,
      message:
        'If an active account matches that email address, a 6-digit verification code has been sent.',
    };
  },

  async resendOtp(input: { email: string; challengeToken: string; requestIp?: string }) {
    const normalizedEmail = input.email.trim().toLowerCase();
    const maskedEmail = maskEmailAddress(normalizedEmail);
    const admin = createSupabaseAdminClient();
    const challengeTokenHash = hashToken(input.challengeToken);

    const { data: existing } = await admin
      .from('password_reset_challenges')
      .select('*')
      .eq('challenge_token_hash', challengeTokenHash)
      .eq('email', normalizedEmail)
      .maybeSingle();

    if (!existing) {
      return {
        accepted: true,
        challengeToken: generateOpaqueToken(),
        maskedEmail,
        expiresInSeconds: OTP_EXPIRY_SECONDS,
        resendCooldownSeconds: RESEND_COOLDOWN_SECONDS,
        message:
          'If an active account matches that email address, a new 6-digit verification code has been sent.',
      };
    }

    if (existing.status === 'completed' || existing.status === 'superseded') {
      throw new ApiError(400, 'CHALLENGE_INVALID', 'This password reset session is no longer active. Please start again.');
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
        'Maximum verification code resend limit reached. Start a new password reset request.'
      );
    }

    // Supersede old challenge & create fresh challenge with new 5-minute OTP
    await admin
      .from('password_reset_challenges')
      .update({ status: 'superseded' })
      .eq('id', existing.id);

    const newChallengeToken = generateOpaqueToken();
    const newChallengeHash = hashToken(newChallengeToken);
    const otp = generateNumericOtp();
    const otpHash = hashOtpForChallenge(newChallengeHash, otp);
    const nowIso = new Date().toISOString();
    const expiresAtIso = new Date(Date.now() + OTP_EXPIRY_SECONDS * 1000).toISOString();

    const { data: profile } = await admin
      .from('profiles')
      .select('full_name, timezone')
      .eq('id', existing.user_id)
      .maybeSingle();

    const { data: inserted, error: insertErr } = await admin
      .from('password_reset_challenges')
      .insert({
        user_id: existing.user_id,
        email: normalizedEmail,
        otp_hash: otpHash,
        challenge_token_hash: newChallengeHash,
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
      throw new ApiError(500, 'OTP_RESEND_FAILED', 'Unable to resend verification code.');
    }

    const emailOutcome = await emailChannel.sendDirectTransactional({
      userId: existing.user_id as string,
      recipientEmail: normalizedEmail,
      userName: (profile?.full_name as string | null) ?? null,
      timezone: (profile?.timezone as string | null) ?? 'UTC',
      eventType: 'password_reset_otp',
      sourceEventId: `pw_otp_${inserted.id}`,
      metadata: {
        otpCode: otp,
        maskedEmail,
      },
    });

    if (emailOutcome.status !== 'ACCEPTED_BY_BREVO' && emailOutcome.status !== 'SENT') {
      await admin
        .from('password_reset_challenges')
        .update({ status: 'expired' })
        .eq('id', inserted.id);
      throw new ApiError(
        503,
        'EMAIL_DELIVERY_UNAVAILABLE',
        'Unable to send verification code right now. Please try again shortly.'
      );
    }

    return {
      accepted: true,
      challengeToken: newChallengeToken,
      maskedEmail,
      expiresInSeconds: OTP_EXPIRY_SECONDS,
      resendCooldownSeconds: RESEND_COOLDOWN_SECONDS,
      message: 'A new 6-digit verification code has been sent to your registered email.',
    };
  },

  async verifyOtp(input: { email: string; challengeToken: string; otp: string }) {
    const normalizedEmail = input.email.trim().toLowerCase();
    const otp = input.otp.trim();
    if (!/^\d{6}$/.test(otp)) {
      throw new ApiError(400, 'INVALID_OTP_FORMAT', 'Verification code must be exactly 6 numeric digits.');
    }

    const admin = createSupabaseAdminClient();
    const challengeTokenHash = hashToken(input.challengeToken);

    const { data: challenge } = await admin
      .from('password_reset_challenges')
      .select('*')
      .eq('challenge_token_hash', challengeTokenHash)
      .eq('email', normalizedEmail)
      .maybeSingle();

    if (!challenge) {
      throw new ApiError(400, 'INVALID_OTP', 'Invalid or expired verification code.');
    }

    if (challenge.status === 'superseded') {
      throw new ApiError(400, 'OTP_SUPERSEDED', 'A newer verification code was issued. Please use the latest code.');
    }

    if (challenge.status === 'completed' || challenge.status === 'verified') {
      throw new ApiError(409, 'OTP_ALREADY_USED', 'This verification code has already been used.');
    }

    if (challenge.status === 'locked' || Number(challenge.attempts) >= Number(challenge.max_attempts)) {
      throw new ApiError(429, 'OTP_MAX_ATTEMPTS', 'Too many incorrect verification attempts. Request a new code.');
    }

    if (new Date(challenge.expires_at as string).getTime() <= Date.now()) {
      await admin
        .from('password_reset_challenges')
        .update({ status: 'expired' })
        .eq('id', challenge.id);
      throw new ApiError(410, 'OTP_EXPIRED', 'Verification code has expired. Please request a new code.');
    }

    const candidateHash = hashOtpForChallenge(challengeTokenHash, otp);
    const valid = timingSafeCompareHex(challenge.otp_hash as string, candidateHash);

    if (!valid) {
      const nextAttempts = Number(challenge.attempts) + 1;
      const locked = nextAttempts >= Number(challenge.max_attempts);
      await admin
        .from('password_reset_challenges')
        .update({
          attempts: nextAttempts,
          ...(locked ? { status: 'locked' } : {}),
        })
        .eq('id', challenge.id);

      await admin.from('security_audit_logs').insert({
        user_id: challenge.user_id,
        action: 'PASSWORD_RESET_OTP_FAILED',
        resource_type: 'password_reset_challenge',
        resource_id: challenge.id,
        result: 'denied',
        metadata: { attempts: nextAttempts, locked },
      });

      if (locked) {
        throw new ApiError(
          429,
          'OTP_MAX_ATTEMPTS',
          'Maximum verification attempts exceeded. Please request a new code.'
        );
      }

      throw new ApiError(400, 'INVALID_OTP', 'Incorrect verification code. Please check your email and retry.');
    }

    const resetToken = generateOpaqueToken();
    const resetTokenHash = hashToken(resetToken);
    const nowIso = new Date().toISOString();

    const { data: verifiedRow } = await admin
      .from('password_reset_challenges')
      .update({
        status: 'verified',
        verified_at: nowIso,
        verified_session_token_hash: resetTokenHash,
      })
      .eq('id', challenge.id)
      .eq('status', 'pending')
      .select('id')
      .maybeSingle();

    if (!verifiedRow) {
      throw new ApiError(409, 'OTP_ALREADY_USED', 'Verification code was already consumed.');
    }

    await admin.from('security_audit_logs').insert({
      user_id: challenge.user_id,
      action: 'PASSWORD_RESET_OTP_VERIFIED',
      resource_type: 'password_reset_challenge',
      resource_id: challenge.id,
      result: 'success',
      metadata: {},
    });

    return {
      verified: true,
      resetToken,
      expiresAt: challenge.expires_at as string,
      message: 'Verification code confirmed. You may now set a new password.',
    };
  },

  async completeReset(input: {
    resetToken: string;
    newPassword: string;
    confirmPassword: string;
  }) {
    if (input.newPassword !== input.confirmPassword) {
      throw new ApiError(400, 'PASSWORD_MISMATCH', 'New password and confirmation password do not match.');
    }
    assertStrongPassword(input.newPassword);

    const admin = createSupabaseAdminClient();
    const resetTokenHash = hashToken(input.resetToken);

    const { data: challenge } = await admin
      .from('password_reset_challenges')
      .select('*')
      .eq('verified_session_token_hash', resetTokenHash)
      .maybeSingle();

    if (!challenge) {
      throw new ApiError(401, 'INVALID_RESET_SESSION', 'Password reset session is invalid or expired.');
    }

    if (challenge.status !== 'verified' || challenge.consumed_at) {
      throw new ApiError(409, 'RESET_SESSION_USED', 'This password reset session has already been used or invalidated.');
    }

    if (new Date(challenge.expires_at as string).getTime() <= Date.now()) {
      await admin
        .from('password_reset_challenges')
        .update({ status: 'expired' })
        .eq('id', challenge.id);
      throw new ApiError(410, 'RESET_SESSION_EXPIRED', 'Password reset session has expired. Request a new verification code.');
    }

    // Reject reusing the exact current password via official Supabase Auth sign-in check before consuming challenge
    try {
      const probeClient = createUserScopedSupabaseClient('');
      const { data: sameCheck, error: sameErr } = await probeClient.auth.signInWithPassword({
        email: challenge.email as string,
        password: input.newPassword,
      });
      if (!sameErr && sameCheck?.session?.access_token) {
        await admin.auth.admin.signOut(sameCheck.session.access_token, 'local').catch(() => undefined);
        throw new ApiError(
          400,
          'PASSWORD_REUSE_REJECTED',
          'New password cannot be the same as your current password.'
        );
      }
    } catch (err) {
      if (err instanceof ApiError) throw err;
    }

    const nowIso = new Date().toISOString();
    // Consume challenge atomically so concurrent requests cannot update twice
    const { data: consumed } = await admin
      .from('password_reset_challenges')
      .update({
        status: 'completed',
        consumed_at: nowIso,
      })
      .eq('id', challenge.id)
      .eq('status', 'verified')
      .is('consumed_at', null)
      .select('*')
      .maybeSingle();

    if (!consumed) {
      throw new ApiError(409, 'RESET_SESSION_USED', 'This password reset session has already been consumed.');
    }

    // Update the authoritative password inside Supabase Auth
    const { error: updateErr } = await admin.auth.admin.updateUserById(challenge.user_id as string, {
      password: input.newPassword,
    });

    if (updateErr) {
      throw new ApiError(
        500,
        'SUPABASE_PASSWORD_UPDATE_FAILED',
        updateErr.message || 'Unable to update password in authentication provider.'
      );
    }

    // Revoke all existing sessions globally after reset
    let sessionsRevoked = false;
    try {
      const postClient = createUserScopedSupabaseClient('');
      const { data: revSignIn } = await postClient.auth.signInWithPassword({
        email: challenge.email as string,
        password: input.newPassword,
      });
      if (revSignIn?.session?.access_token) {
        const { error: signOutErr } = await admin.auth.admin.signOut(
          revSignIn.session.access_token,
          'global'
        );
        sessionsRevoked = !signOutErr;
      }
    } catch {
      sessionsRevoked = false;
    }

    await admin
      .from('push_device_tokens')
      .update({ active: false, updated_at: nowIso })
      .eq('user_id', challenge.user_id);

    await admin
      .from('password_reset_challenges')
      .update({ completed_at: nowIso })
      .eq('id', challenge.id);

    await admin.from('security_audit_logs').insert({
      user_id: challenge.user_id,
      action: 'PASSWORD_RESET_COMPLETED',
      resource_type: 'auth_user',
      resource_id: challenge.user_id,
      result: 'success',
      metadata: { sessions_revoked: sessionsRevoked },
    });

    const { data: profile } = await admin
      .from('profiles')
      .select('email, full_name, timezone')
      .eq('id', challenge.user_id)
      .maybeSingle();

    const recipientEmail = (profile?.email as string | null) ?? (challenge.email as string);
    await emailChannel
      .sendDirectTransactional({
        userId: challenge.user_id as string,
        recipientEmail,
        userName: (profile?.full_name as string | null) ?? null,
        timezone: (profile?.timezone as string | null) ?? 'UTC',
        eventType: 'password_changed',
        sourceEventId: `pw_changed_reset_${challenge.id}`,
        metadata: {
          maskedEmail: maskEmailAddress(recipientEmail),
        },
      })
      .catch(() => undefined);

    return {
      passwordUpdated: true,
      sessionsRevoked,
      message: 'Your password has been updated. Please sign in with your new password.',
    };
  },

  async changePassword(
    auth: AuthenticatedUserContext,
    input: {
      currentPassword?: string;
      newPassword: string;
      confirmPassword?: string;
    }
  ) {
    if (!input.currentPassword || !input.currentPassword.trim()) {
      throw new ApiError(400, 'CURRENT_PASSWORD_REQUIRED', 'Current password is required.');
    }
    if (input.confirmPassword !== undefined && input.newPassword !== input.confirmPassword) {
      throw new ApiError(400, 'PASSWORD_MISMATCH', 'New password and confirmation password do not match.');
    }
    if (input.currentPassword === input.newPassword) {
      throw new ApiError(400, 'PASSWORD_REUSE_REJECTED', 'New password must be different from your current password.');
    }
    assertStrongPassword(input.newPassword);

    const admin = createSupabaseAdminClient();
    const { data: profile } = await admin
      .from('profiles')
      .select('email, full_name, timezone')
      .eq('id', auth.userId)
      .maybeSingle();

    const userEmail = (profile?.email as string | null) ?? auth.email ?? '';
    if (!userEmail) {
      throw new ApiError(400, 'EMAIL_MISSING', 'Account email address could not be verified.');
    }

    // Verify current password against Supabase Auth
    const verifier = createUserScopedSupabaseClient('');
    const { data: verifiedLogin, error: verifyErr } = await verifier.auth.signInWithPassword({
      email: userEmail,
      password: input.currentPassword,
    });
    if (verifyErr || !verifiedLogin?.session) {
      await admin.from('security_audit_logs').insert({
        user_id: auth.userId,
        action: 'PASSWORD_CHANGE_DENIED',
        resource_type: 'auth_user',
        resource_id: auth.userId,
        result: 'denied',
        metadata: { reason: 'invalid_current_password' },
      });
      throw new ApiError(401, 'INVALID_CURRENT_PASSWORD', 'Current password is incorrect.');
    }

    const { error: updateErr } = await admin.auth.admin.updateUserById(auth.userId, {
      password: input.newPassword,
    });
    if (updateErr) {
      throw new ApiError(
        400,
        'PASSWORD_CHANGE_FAILED',
        updateErr.message || 'Unable to update password in Supabase Auth.'
      );
    }

    // Revoke other active sessions cleanly while keeping or refreshing current session token
    await admin.auth.admin
      .signOut(verifiedLogin.session.access_token, 'others')
      .catch(() => undefined);

    await admin.from('security_audit_logs').insert({
      user_id: auth.userId,
      action: 'PASSWORD_CHANGED',
      resource_type: 'auth_user',
      resource_id: auth.userId,
      result: 'success',
      metadata: {},
    });

    await emailChannel
      .sendDirectTransactional({
        userId: auth.userId,
        recipientEmail: userEmail,
        userName: (profile?.full_name as string | null) ?? null,
        timezone: (profile?.timezone as string | null) ?? 'UTC',
        eventType: 'password_changed',
        sourceEventId: `pw_chg_${auth.userId}_${Date.now()}`,
        metadata: {
          maskedEmail: maskEmailAddress(userEmail),
        },
      })
      .catch(() => undefined);

    return { message: 'Password updated successfully.' };
  },
};
