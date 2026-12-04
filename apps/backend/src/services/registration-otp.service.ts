import {
  createSupabaseAdminClient,
  createUserScopedSupabaseClient,
  isSupabaseConfigured,
} from '../config/supabase.js';
import { getEnv } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';
import { decodeJwtSessionId, recordUserAuthSession } from '../utils/clientSessionMeta.js';
import { timingSafeCompareHex } from '../utils/commandId.js';
import { maskEmailAddress } from '../utils/passwordPolicy.js';
import {
  assertValidPassword,
  decryptTransientSecret,
  encryptTransientSecret,
  findAuthUserByEmail,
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

export const registrationOtpService = {
  async requestRegistrationOtp(input: {
    fullName: string;
    email: string;
    password: string;
    timezone?: string;
    requestIp?: string;
  }) {
    if (!isSupabaseConfigured()) {
      throw new ApiError(503, 'SERVICE_UNAVAILABLE', 'Supabase Auth is not configured.');
    }
    const cleanName = input.fullName.trim();
    if (!cleanName) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Full name is required.');
    }
    assertValidPassword(input.password);

    const normalizedEmail = input.email.trim().toLowerCase();
    const maskedEmail = maskEmailAddress(normalizedEmail);
    const timezone = input.timezone?.trim() || 'UTC';

    if (!brevoEmailService.isConfigured() && !getEnv().EMAIL_ALERT_WEBHOOK_URL?.trim()) {
      throw new ApiError(
        503,
        'EMAIL_DELIVERY_UNAVAILABLE',
        'Verification email service is currently unavailable. Please try again shortly.'
      );
    }

    const admin = createSupabaseAdminClient();
    const [profileResult, existingAuthUser] = await Promise.all([
      admin
        .from('profiles')
        .select('id, account_status')
        .eq('email', normalizedEmail)
        .maybeSingle(),
      findAuthUserByEmail(normalizedEmail),
      admin
        .from('registration_otp_challenges')
        .update({ status: 'superseded', encrypted_password_payload: null })
        .eq('email', normalizedEmail)
        .eq('status', 'pending'),
    ]);

    const existingProfile = profileResult.data;
    if (existingProfile?.id && existingProfile.account_status !== 'pending_verification') {
      throw new ApiError(
        409,
        'EMAIL_ALREADY_REGISTERED',
        'An account with this email address already exists. Please sign in or reset your password.'
      );
    }

    if (existingAuthUser?.email_confirmed_at) {
      throw new ApiError(
        409,
        'EMAIL_ALREADY_REGISTERED',
        'An account with this email address already exists. Please sign in or reset your password.'
      );
    }

    // Background garbage-collection for expired challenges >24h old
    void Promise.resolve(
      admin
        .from('registration_otp_challenges')
        .delete()
        .lt('expires_at', new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString())
    ).catch(() => {});

    const challengeToken = generateOpaqueToken();
    const challengeTokenHash = hashToken(challengeToken);
    const otp = generateNumericOtp();
    const otpHash = hashOtpForChallenge(challengeTokenHash, otp);
    const expiresAtIso = new Date(Date.now() + OTP_EXPIRY_SECONDS * 1000).toISOString();
    const encryptedPasswordPayload = encryptTransientSecret(input.password);

    const { data: inserted, error: insertErr } = await admin
      .from('registration_otp_challenges')
      .insert({
        email: normalizedEmail,
        full_name: cleanName,
        timezone,
        encrypted_password_payload: encryptedPasswordPayload,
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
      throw new ApiError(500, 'OTP_CHALLENGE_FAILED', 'Unable to initiate email verification challenge.');
    }

    const emailOutcome = await emailChannel.sendDirectTransactional({
      userId: null,
      recipientEmail: normalizedEmail,
      userName: cleanName,
      timezone,
      eventType: 'registration_otp',
      sourceEventId: `reg_otp_${inserted.id}`,
      deferDeliveryLog: true,
      metadata: {
        otpCode: otp,
        maskedEmail,
      },
    });

    if (emailOutcome.status !== 'ACCEPTED_BY_BREVO' && emailOutcome.status !== 'SENT') {
      await admin
        .from('registration_otp_challenges')
        .update({ status: 'expired', encrypted_password_payload: null })
        .eq('id', inserted.id);

      throw new ApiError(
        503,
        'EMAIL_DELIVERY_UNAVAILABLE',
        'Unable to send verification code email right now. Please try again shortly.'
      );
    }

    return {
      accepted: true,
      requiresEmailVerification: true,
      requiresOtp: true,
      challengeToken,
      maskedEmail,
      expiresInSeconds: OTP_EXPIRY_SECONDS,
      resendCooldownSeconds: RESEND_COOLDOWN_SECONDS,
      message: `A 6-digit verification code was sent to ${maskedEmail}. Enter it below to activate your account.`,
    };
  },

  async resendRegistrationOtp(input: { email: string; challengeToken: string; requestIp?: string }) {
    const normalizedEmail = input.email.trim().toLowerCase();
    const maskedEmail = maskEmailAddress(normalizedEmail);
    const admin = createSupabaseAdminClient();
    const challengeTokenHash = hashToken(input.challengeToken);

    const { data: existing } = await admin
      .from('registration_otp_challenges')
      .select('*')
      .eq('challenge_token_hash', challengeTokenHash)
      .eq('email', normalizedEmail)
      .maybeSingle();

    if (!existing) {
      throw new ApiError(400, 'CHALLENGE_INVALID', 'Registration verification session was not found. Please start again.');
    }

    if (existing.status === 'completed' || existing.status === 'superseded') {
      throw new ApiError(400, 'CHALLENGE_INVALID', 'This verification session is no longer active. Please register again.');
    }

    if (!existing.encrypted_password_payload) {
      throw new ApiError(400, 'CHALLENGE_INVALID', 'Verification session expired. Please submit your registration again.');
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
        'Maximum verification code resend limit reached. Please start registration again.'
      );
    }

    const encryptedPayload = String(existing.encrypted_password_payload);

    await admin
      .from('registration_otp_challenges')
      .update({ status: 'superseded', encrypted_password_payload: null })
      .eq('id', existing.id);

    const newChallengeToken = generateOpaqueToken();
    const newChallengeHash = hashToken(newChallengeToken);
    const otp = generateNumericOtp();
    const otpHash = hashOtpForChallenge(newChallengeHash, otp);
    const nowIso = new Date().toISOString();
    const expiresAtIso = new Date(Date.now() + OTP_EXPIRY_SECONDS * 1000).toISOString();

    const { data: inserted, error: insertErr } = await admin
      .from('registration_otp_challenges')
      .insert({
        email: normalizedEmail,
        full_name: String(existing.full_name),
        timezone: String(existing.timezone ?? 'UTC'),
        encrypted_password_payload: encryptedPayload,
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
      throw new ApiError(500, 'OTP_RESEND_FAILED', 'Unable to resend registration verification code.');
    }

    const emailOutcome = await emailChannel.sendDirectTransactional({
      userId: null,
      recipientEmail: normalizedEmail,
      userName: String(existing.full_name),
      timezone: String(existing.timezone ?? 'UTC'),
      eventType: 'registration_otp',
      sourceEventId: `reg_otp_${inserted.id}`,
      deferDeliveryLog: true,
      metadata: {
        otpCode: otp,
        maskedEmail,
      },
    });

    if (emailOutcome.status !== 'ACCEPTED_BY_BREVO' && emailOutcome.status !== 'SENT') {
      await admin
        .from('registration_otp_challenges')
        .update({ status: 'expired', encrypted_password_payload: null })
        .eq('id', inserted.id);
      throw new ApiError(
        503,
        'EMAIL_DELIVERY_UNAVAILABLE',
        'Unable to send verification code email right now. Please try again shortly.'
      );
    }

    return {
      accepted: true,
      requiresEmailVerification: true,
      requiresOtp: true,
      challengeToken: newChallengeToken,
      maskedEmail,
      expiresInSeconds: OTP_EXPIRY_SECONDS,
      resendCooldownSeconds: RESEND_COOLDOWN_SECONDS,
      message: `A new 6-digit verification code was sent to ${maskedEmail}.`,
    };
  },

  async verifyRegistrationOtp(input: {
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
      .from('registration_otp_challenges')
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

    if (challenge.status === 'completed' || challenge.status === 'verified' || challenge.consumed_at) {
      throw new ApiError(409, 'OTP_ALREADY_USED', 'This verification code has already been used.');
    }

    if (challenge.status === 'locked' || Number(challenge.attempts) >= Number(challenge.max_attempts)) {
      throw new ApiError(429, 'OTP_MAX_ATTEMPTS', 'Too many incorrect attempts. Request a new verification code.');
    }

    if (new Date(challenge.expires_at as string).getTime() <= Date.now()) {
      await admin
        .from('registration_otp_challenges')
        .update({ status: 'expired', encrypted_password_payload: null })
        .eq('id', challenge.id);
      throw new ApiError(410, 'OTP_EXPIRED', 'Verification code has expired. Please request a new code.');
    }

    const candidateHash = hashOtpForChallenge(challengeTokenHash, otp);
    const valid = timingSafeCompareHex(challenge.otp_hash as string, candidateHash);

    if (!valid) {
      const nextAttempts = Number(challenge.attempts) + 1;
      const locked = nextAttempts >= Number(challenge.max_attempts);
      await admin
        .from('registration_otp_challenges')
        .update({
          attempts: nextAttempts,
          ...(locked ? { status: 'locked', encrypted_password_payload: null } : {}),
        })
        .eq('id', challenge.id);

      if (locked) {
        throw new ApiError(
          429,
          'OTP_MAX_ATTEMPTS',
          'Maximum verification attempts exceeded. Please restart registration.'
        );
      }

      throw new ApiError(400, 'INVALID_OTP', 'Incorrect verification code. Please check your email and retry.');
    }

    if (!challenge.encrypted_password_payload) {
      throw new ApiError(400, 'CHALLENGE_INVALID', 'Registration payload expired. Please register again.');
    }

    const nowIso = new Date().toISOString();
    const { data: claimed } = await admin
      .from('registration_otp_challenges')
      .update({
        status: 'verified',
        verified_at: nowIso,
      })
      .eq('id', challenge.id)
      .eq('status', 'pending')
      .is('consumed_at', null)
      .select('*')
      .maybeSingle();

    if (!claimed) {
      throw new ApiError(409, 'OTP_ALREADY_USED', 'Verification code was already consumed.');
    }

    const plainPassword = decryptTransientSecret(String(claimed.encrypted_password_payload));
    assertValidPassword(plainPassword);

    const fullName = String(claimed.full_name);
    const timezone = String(claimed.timezone ?? 'UTC');

    // Create verified Supabase Auth account directly (never triggers Supabase confirmation link emails)
    let createdUserId: string | null = null;
    const { data: created, error: createErr } = await admin.auth.admin.createUser({
      email: normalizedEmail,
      password: plainPassword,
      email_confirm: true,
      user_metadata: {
        full_name: fullName,
        timezone,
      },
    });

    if (created?.user?.id) {
      createdUserId = created.user.id;
    } else if (createErr) {
      const existingAuth = await findAuthUserByEmail(normalizedEmail);
      if (existingAuth && !existingAuth.email_confirmed_at) {
        const { data: upgraded, error: upgErr } = await admin.auth.admin.updateUserById(existingAuth.id, {
          password: plainPassword,
          email_confirm: true,
          user_metadata: {
            full_name: fullName,
            timezone,
          },
        });
        if (upgErr || !upgraded.user) {
          throw new ApiError(500, 'REGISTRATION_FAILED', upgErr?.message ?? 'Unable to complete account activation.');
        }
        createdUserId = upgraded.user.id;
      } else if (
        createErr.message.toLowerCase().includes('already') ||
        createErr.message.toLowerCase().includes('exists')
      ) {
        await admin
          .from('registration_otp_challenges')
          .update({ status: 'completed', consumed_at: nowIso, encrypted_password_payload: null })
          .eq('id', claimed.id);
        throw new ApiError(409, 'EMAIL_ALREADY_REGISTERED', 'An account with this email address already exists.');
      } else {
        throw new ApiError(500, 'REGISTRATION_FAILED', createErr.message || 'Unable to create verified account.');
      }
    }

    if (!createdUserId) {
      throw new ApiError(500, 'REGISTRATION_FAILED', 'Unable to activate verified account.');
    }

    try {
      await admin.from('profiles').upsert(
        {
          id: createdUserId,
          email: normalizedEmail,
          full_name: fullName,
          timezone,
          account_status: 'active',
          updated_at: nowIso,
        },
        { onConflict: 'id' }
      );
    } catch {
      // Trigger or profile row already synced
    }

    await admin
      .from('registration_otp_challenges')
      .update({
        status: 'completed',
        consumed_at: nowIso,
        created_user_id: createdUserId,
        encrypted_password_payload: null,
      })
      .eq('id', claimed.id);

    try {
      await admin.from('security_audit_logs').insert({
        user_id: createdUserId,
        action: 'REGISTRATION_OTP_VERIFIED',
        resource_type: 'auth_user',
        resource_id: createdUserId,
        result: 'success',
        metadata: { verificationMethod: 'brevo_numeric_otp' },
      });
    } catch {
      // Non-blocking audit log insert
    }

    void emailChannel
      .sendDirectTransactional({
        userId: createdUserId,
        recipientEmail: normalizedEmail,
        userName: fullName,
        timezone,
        eventType: 'account_registration_confirmed',
        sourceEventId: `reg_confirmed_${createdUserId}`,
        deferDeliveryLog: true,
        metadata: {
          maskedEmail: maskEmailAddress(normalizedEmail),
        },
      })
      .catch(() => undefined);

    // Immediately establish authenticated Supabase session so the user enters the dashboard without a second login
    let accessToken: string | undefined;
    let refreshToken: string | undefined;
    let expiresAt: number | undefined;
    let createdAt = nowIso;

    try {
      const authClient = createUserScopedSupabaseClient('');
      if (typeof authClient.auth?.signInWithPassword === 'function') {
        const { data: signedIn } = await authClient.auth.signInWithPassword({
          email: normalizedEmail,
          password: plainPassword,
        });
        if (signedIn?.session?.access_token && signedIn?.session?.refresh_token) {
          accessToken = signedIn.session.access_token;
          refreshToken = signedIn.session.refresh_token;
          expiresAt = signedIn.session.expires_at ?? Math.floor(Date.now() / 1000) + 3600;
          createdAt = signedIn.user?.created_at ?? nowIso;

          await recordUserAuthSession({
            userId: createdUserId,
            accessToken,
            loginMethod: 'password',
            userAgent: input.userAgent,
            approximateLocation: input.approximateLocation,
          });

          const sid = decodeJwtSessionId(accessToken);
          if (sid) {
            void Promise.resolve(
              admin
                .from('user_auth_sessions')
                .update({ otp_verified: true, otp_verified_at: nowIso })
                .eq('user_id', createdUserId)
                .eq('auth_session_id', sid)
            ).catch(() => {});
          }
        }
      }
    } catch {
      // Session tokens omitted cleanly if auth client unavailable
    }

    return {
      verified: true,
      registrationCompleted: true,
      otpVerified: true,
      ...(accessToken ? { accessToken, refreshToken, expiresAt } : {}),
      message: 'Email verified and account activated.',
      user: {
        id: createdUserId,
        email: normalizedEmail,
        fullName,
        timezone,
        emailVerified: true,
        createdAt,
        lastLoginAt: nowIso,
      },
    };
  },
};
