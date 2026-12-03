import type { Request, Response } from 'express';
import { authService } from '../services/auth.service.js';
import { moduleNotificationService } from '../modules/notifications/services/notification.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';

export const authController = {
  login: asyncHandler(async (req: Request, res: Response) => {
    const data = await authService.login(req.body);
    sendSuccess(res, data, 'Signed in successfully.');
  }),

  firebaseGoogleLogin: asyncHandler(async (req: Request, res: Response) => {
    const data = await authService.loginWithFirebaseGoogle(req.body.idToken);
    sendSuccess(res, data, 'Signed in with Google successfully.');
  }),

  register: asyncHandler(async (req: Request, res: Response) => {
    const data = await authService.register(req.body);
    sendSuccess(res, data, 'Registration processed.', 201);
  }),

  resendVerification: asyncHandler(async (req: Request, res: Response) => {
    const data = await authService.resendVerification(req.body.email);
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
    const data = await authService.refreshSession(req.body.refreshToken);
    sendSuccess(res, data, 'Session refreshed.');
  }),

  passwordRecovery: asyncHandler(async (req: Request, res: Response) => {
    const data = await authService.requestPasswordRecovery(req.body.email);
    sendSuccess(res, data, 'Password recovery processed.');
  }),
};
