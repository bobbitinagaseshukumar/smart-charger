import { z } from 'zod';

export const loginSchema = z.object({
  email: z.string().email('Valid email address is required.'),
  password: z.string().min(6, 'Password is required.'),
});

export const firebaseGoogleLoginSchema = z.object({
  idToken: z.string().trim().min(20, 'Valid Firebase ID token is required.'),
});

export const registerSchema = z.object({
  fullName: z.string().trim().min(1, 'Full name is required.').max(120),
  email: z.string().trim().email('Valid email address is required.'),
  password: z
    .string()
    .min(6, 'Password must be at least 6 characters.')
    .max(128, 'Password cannot exceed 128 characters.'),
  timezone: z.string().trim().min(1).max(64).optional(),
});

export const verifyRegistrationOtpSchema = z.object({
  email: z.string().trim().email('Valid email address is required.'),
  challengeToken: z.string().trim().min(32, 'Valid challenge token is required.'),
  otp: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Verification code must be 6 numeric digits.'),
});

export const resendRegistrationOtpSchema = z.object({
  email: z.string().trim().email('Valid email address is required.'),
  challengeToken: z.string().trim().min(32, 'Valid challenge token is required.'),
});

export const verifyLoginOtpSchema = z.object({
  email: z.string().trim().email('Valid email address is required.'),
  challengeToken: z.string().trim().min(32, 'Valid challenge token is required.'),
  otp: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Verification code must be 6 numeric digits.'),
});

export const resendLoginOtpSchema = z.object({
  email: z.string().trim().email('Valid email address is required.'),
  challengeToken: z.string().trim().min(32, 'Valid challenge token is required.'),
});

export const resendVerificationSchema = z.object({
  email: z.string().trim().email('Valid email address is required.'),
  challengeToken: z.string().trim().min(32).optional(),
});

export const refreshTokenSchema = z.object({
  refreshToken: z.string().min(10, 'Refresh token is required.'),
});

export const passwordRecoverySchema = z.object({
  email: z.string().trim().email('Valid email address is required.'),
});

export const resetPasswordSchema = z.object({
  newPassword: z
    .string()
    .min(6, 'New password must be at least 6 characters.')
    .max(128, 'Password cannot exceed 128 characters.'),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required.'),
  newPassword: z
    .string()
    .min(6, 'New password must be at least 6 characters.')
    .max(128, 'Password cannot exceed 128 characters.'),
  confirmPassword: z
    .string()
    .min(6, 'Confirmation password must be at least 6 characters.')
    .max(128, 'Password cannot exceed 128 characters.')
    .optional(),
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
  newPassword: z
    .string()
    .min(6, 'Password must be at least 6 characters.')
    .max(128, 'Password cannot exceed 128 characters.'),
  confirmPassword: z
    .string()
    .min(6, 'Confirmation password must be at least 6 characters.')
    .max(128, 'Password cannot exceed 128 characters.'),
});

export const SUPPORTED_LANGUAGES = ['en', 'es', 'hi', 'fr', 'de'] as const;
export const SUPPORTED_THEMES = ['light', 'dark', 'system'] as const;
export const SUPPORTED_DATE_FORMATS = ['YYYY-MM-DD', 'MM/DD/YYYY', 'DD/MM/YYYY'] as const;
export const SUPPORTED_TIME_FORMATS = ['12h', '24h'] as const;
export const SUPPORTED_DASHBOARD_VIEWS = [
  'overview',
  'devices',
  'control',
  'automation',
  'history',
] as const;

export const updateProfileSchema = z
  .object({
    full_name: z.string().trim().min(1).max(120).optional(),
    fullName: z.string().trim().min(1).max(120).optional(),
    phone_number: z
      .string()
      .trim()
      .regex(/^\+?[0-9\s\-()]{7,20}$/, 'Phone number must be 7-20 valid characters.')
      .nullable()
      .optional(),
    phoneNumber: z
      .string()
      .trim()
      .regex(/^\+?[0-9\s\-()]{7,20}$/, 'Phone number must be 7-20 valid characters.')
      .nullable()
      .optional(),
    avatar_url: z
      .string()
      .url()
      .refine((v) => v.startsWith('https://'), { message: 'Avatar URL must use HTTPS.' })
      .nullable()
      .optional(),
    timezone: z.string().trim().min(1).max(64).optional(),
    language: z.enum(SUPPORTED_LANGUAGES).optional(),
    themePreference: z.enum(SUPPORTED_THEMES).optional(),
    theme_preference: z.enum(SUPPORTED_THEMES).optional(),
    dateFormat: z.enum(SUPPORTED_DATE_FORMATS).optional(),
    date_format: z.enum(SUPPORTED_DATE_FORMATS).optional(),
    timeFormat: z.enum(SUPPORTED_TIME_FORMATS).optional(),
    time_format: z.enum(SUPPORTED_TIME_FORMATS).optional(),
    defaultDashboardView: z.enum(SUPPORTED_DASHBOARD_VIEWS).optional(),
    default_dashboard_view: z.enum(SUPPORTED_DASHBOARD_VIEWS).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one profile field must be provided.',
  });

export const uploadAvatarSchema = z
  .object({
    dataUrl: z.string().min(20).max(3_200_000).optional(),
    base64: z.string().min(16).max(3_000_000).optional(),
    mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp']).optional(),
    fileName: z.string().trim().max(120).optional(),
  })
  .refine((data) => Boolean(data.dataUrl || data.base64), {
    message: 'Either dataUrl or base64 image data is required.',
  });

export const requestEmailChangeSchema = z.object({
  newEmail: z.string().trim().email('Please enter a valid new email address.'),
  currentPassword: z.string().min(1).max(128).optional(),
});

export const updateAccountPreferencesSchema = z
  .object({
    themePreference: z.enum(SUPPORTED_THEMES).optional(),
    language: z.enum(SUPPORTED_LANGUAGES).optional(),
    timezone: z.string().trim().min(1).max(64).optional(),
    dateFormat: z.enum(SUPPORTED_DATE_FORMATS).optional(),
    timeFormat: z.enum(SUPPORTED_TIME_FORMATS).optional(),
    defaultDashboardView: z.enum(SUPPORTED_DASHBOARD_VIEWS).optional(),
    notifications: z.record(z.unknown()).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one preference must be provided.',
  });

export const deleteAccountSchema = z.object({
  currentPassword: z.string().min(1).max(128).optional(),
  confirmEmail: z.string().trim().email().optional(),
  confirmationText: z
    .string()
    .trim()
    .refine((val) => val === 'DELETE' || val === 'DELETE MY ACCOUNT', {
      message: 'Please type DELETE to confirm permanent account deletion.',
    }),
});

export const deleteSelectedDataSchema = z.object({
  categories: z
    .array(
      z.enum([
        'charging_history',
        'notifications',
        'device_events',
        'automation_schedules',
        'automation_rules',
      ])
    )
    .min(1, 'Select at least one personal data category to delete.')
    .max(5),
  confirm: z.literal(true, {
    errorMap: () => ({ message: 'Confirmation is required before deleting personal data.' }),
  }),
});
