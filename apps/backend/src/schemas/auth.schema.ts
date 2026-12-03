import { z } from 'zod';

export const loginSchema = z.object({
  email: z.string().email('Valid email address is required.'),
  password: z.string().min(6, 'Password is required.'),
});

export const firebaseGoogleLoginSchema = z.object({
  idToken: z.string().trim().min(20, 'Valid Firebase ID token is required.'),
});

export const registerSchema = z.object({
  fullName: z.string().trim().min(1).max(120),
  email: z.string().email('Valid email address is required.'),
  password: z.string().min(8, 'Password must be at least 8 characters.'),
  timezone: z.string().trim().min(1).max(64).optional(),
});

export const refreshTokenSchema = z.object({
  refreshToken: z.string().min(10, 'Refresh token is required.'),
});

export const passwordRecoverySchema = z.object({
  email: z.string().email('Valid email address is required.'),
});

export const resetPasswordSchema = z.object({
  newPassword: z.string().min(8, 'New password must be at least 8 characters.'),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required.'),
  newPassword: z.string().min(12, 'New password must be at least 12 characters.'),
  confirmPassword: z.string().min(12, 'Confirmation password is required.').optional(),
});

export const requestPasswordOtpSchema = z.object({
  email: z.string().trim().email('Valid email address is required.'),
});

export const resendPasswordOtpSchema = z.object({
  email: z.string().trim().email('Valid email address is required.'),
  challengeToken: z.string().trim().min(32, 'Valid challenge token is required.'),
});

export const verifyPasswordOtpSchema = z.object({
  email: z.string().trim().email('Valid email address is required.'),
  challengeToken: z.string().trim().min(32, 'Valid challenge token is required.'),
  otp: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Verification code must be 6 numeric digits.'),
});

export const completePasswordResetSchema = z.object({
  resetToken: z.string().trim().min(32, 'Valid reset token is required.'),
  newPassword: z.string().min(12, 'Password must be at least 12 characters.'),
  confirmPassword: z.string().min(12, 'Confirmation password must match.'),
});

export const updateProfileSchema = z
  .object({
    full_name: z.string().trim().min(1).max(120).optional(),
    fullName: z.string().trim().min(1).max(120).optional(),
    phone_number: z.string().trim().min(7).max(20).nullable().optional(),
    avatar_url: z.string().url().nullable().optional(),
    timezone: z.string().trim().min(1).max(64).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one profile field must be provided.',
  });
