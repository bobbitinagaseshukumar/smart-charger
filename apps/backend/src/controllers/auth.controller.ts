import type { Request, Response } from 'express';
import { authService } from '../services/auth.service.js';
import { loginOtpService } from '../services/login-otp.service.js';
import { passwordResetService } from '../services/password-reset.service.js';
import { registrationOtpService } from '../services/registration-otp.service.js';
import { moduleNotificationService } from '../modules/notifications/services/notification.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import { extractTrustedGeoLocation } from '../utils/clientSessionMeta.js';

function readClientMeta(req: Request) {
  return {
    userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
    approximateLocation: extractTrustedGeoLocation(req.headers as Record<string, unknown>),
    requestIp: req.ip ?? null,
  };
}

export const authController = {
  login: asyncHandler(async (req: Request, res: Response) => {
    const data = await authService.login(req.body, readClientMeta(req));
    const msg =
      'requiresOtp' in data && data.requiresOtp
        ? 'Verification code sent to your email.'
        : 'Signed in successfully.';
    sendSuccess(res, data, msg);
  }),

  firebaseGoogleLogin: asyncHandler(async (req: Request, res: Response) => {
    const data = await authService.loginWithFirebaseGoogle(req.body.idToken, readClientMeta(req));
    const msg =
      'requiresOtp' in data && data.requiresOtp
        ? 'Google sign-in verified; email OTP sent.'
        : 'Google sign-in verified.';
    sendSuccess(res, data, msg);
  }),

  verifyLoginOtp: asyncHandler(async (req: Request, res: Response) => {
    const meta = readClientMeta(req);
    const data = await loginOtpService.verifyLoginOtp({
      email: req.body.email,
      challengeToken: req.body.challengeToken,
      otp: req.body.otp,
      userAgent: meta.userAgent,
      approximateLocation: meta.approximateLocation,
    });
    sendSuccess(res, data, 'Sign-in OTP verified.');
  }),

  resendLoginOtp: asyncHandler(async (req: Request, res: Response) => {
    const data = await loginOtpService.resendLoginOtp({
      email: req.body.email,
      challengeToken: req.body.challengeToken,
      requestIp: req.ip ?? null,
    });
    sendSuccess(res, data, 'Sign-in verification code resent.');
  }),

  register: asyncHandler(async (req: Request, res: Response) => {
    const data = await authService.register(req.body, req.ip);
    sendSuccess(res, data, 'Verification code sent.', 201);
  }),

  verifyRegistrationOtp: asyncHandler(async (req: Request, res: Response) => {
    const meta = readClientMeta(req);
    const data = await registrationOtpService.verifyRegistrationOtp({
      email: req.body.email,
      challengeToken: req.body.challengeToken,
      otp: req.body.otp,
      userAgent: meta.userAgent,
      approximateLocation: meta.approximateLocation,
    });
    sendSuccess(res, data, 'Registration verified and signed in.', 201);
  }),

  resendRegistrationOtp: asyncHandler(async (req: Request, res: Response) => {
    const data = await registrationOtpService.resendRegistrationOtp({
      email: req.body.email,
      challengeToken: req.body.challengeToken,
      requestIp: req.ip,
    });
    sendSuccess(res, data, 'Verification code resent.');
  }),

  resendVerification: asyncHandler(async (req: Request, res: Response) => {
    const data = await authService.resendVerification(req.body.email, req.body.challengeToken, req.ip);
    sendSuccess(res, data, 'Verification check processed.');
  }),

  resetPassword: asyncHandler(async (req: Request, res: Response) => {
    const data = await authService.resetPassword(req.auth!, req.body.newPassword);
    sendSuccess(res, data, 'Password updated.');
  }),

  me: asyncHandler(async (req: Request, res: Response) => {
    const profile = await authService.getCurrentUser(req.auth!);
    sendSuccess(res, profile, 'Authenticated user retrieved.');
  }),

  logout: asyncHandler(async (req: Request, res: Response) => {
    await moduleNotificationService.revokePushToken(req.auth!).catch(() => undefined);
    const data = await authService.logout(req.auth!);
    sendSuccess(res, data, 'Session signed out.');
  }),

  refresh: asyncHandler(async (req: Request, res: Response) => {
    const data = await authService.refreshSession(req.body.refreshToken, readClientMeta(req));
    sendSuccess(res, data, 'Session refreshed.');
  }),

  passwordRecovery: asyncHandler(async (req: Request, res: Response) => {
    const data = await authService.requestPasswordRecovery(req.body.email, req.ip);
    sendSuccess(res, data, 'Password recovery processed.');
  }),

  requestPasswordOtp: asyncHandler(async (req: Request, res: Response) => {
    const data = await passwordResetService.requestOtp({
      email: req.body.email,
      requestIp: req.ip,
    });
    sendSuccess(res, data, 'Verification code request processed.');
  }),

  resendPasswordOtp: asyncHandler(async (req: Request, res: Response) => {
    const data = await passwordResetService.resendOtp({
      email: req.body.email,
      challengeToken: req.body.challengeToken,
      requestIp: req.ip,
    });
    sendSuccess(res, data, 'Verification code resent.');
  }),

  verifyPasswordOtp: asyncHandler(async (req: Request, res: Response) => {
    const data = await passwordResetService.verifyOtp({
      email: req.body.email,
      challengeToken: req.body.challengeToken,
      otp: req.body.otp,
    });
    sendSuccess(res, data, 'Verification code accepted.');
  }),

  completePasswordReset: asyncHandler(async (req: Request, res: Response) => {
    const meta = readClientMeta(req);
    const data = await passwordResetService.completeReset({
      resetToken: req.body.resetToken,
      newPassword: req.body.newPassword,
      confirmPassword: req.body.confirmPassword,
      userAgent: meta.userAgent,
      approximateLocation: meta.approximateLocation,
    });
    sendSuccess(res, data, 'Password reset completed.');
  }),

  changePassword: asyncHandler(async (req: Request, res: Response) => {
    const data = await passwordResetService.changePassword(req.auth!, {
      currentPassword: req.body.currentPassword,
      newPassword: req.body.newPassword,
      confirmPassword: req.body.confirmPassword,
    });
    sendSuccess(res, data, 'Password updated successfully.');
  }),
};
