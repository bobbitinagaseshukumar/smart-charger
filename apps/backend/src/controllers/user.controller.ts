import type { Request, Response } from 'express';
import { userService } from '../services/user.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';

export const userController = {
  getMe: asyncHandler(async (req: Request, res: Response) => {
    const profile = await userService.getProfile(req.auth!);
    sendSuccess(res, profile, 'Profile retrieved.');
  }),

  updateMe: asyncHandler(async (req: Request, res: Response) => {
    const profile = await userService.updateProfile(req.auth!, req.body);
    sendSuccess(res, profile, 'Profile updated.');
  }),

  changePassword: asyncHandler(async (req: Request, res: Response) => {
    const result = await userService.changePassword(req.auth!, req.body.newPassword);
    sendSuccess(res, result, 'Password updated.');
  }),

  listSessions: asyncHandler(async (req: Request, res: Response) => {
    const sessions = await userService.listSecuritySessions(req.auth!);
    sendSuccess(res, sessions, 'Security sessions retrieved.');
  }),

  revokeSession: asyncHandler(async (req: Request, res: Response) => {
    const result = await userService.revokeSecuritySession(req.auth!, req.params.sessionId);
    sendSuccess(res, result, 'Security session revoked.');
  }),

  deleteMe: asyncHandler(async (req: Request, res: Response) => {
    const result = await userService.deleteAccount(req.auth!);
    sendSuccess(res, result, 'Account deleted according to data retention policy.');
  }),
};
