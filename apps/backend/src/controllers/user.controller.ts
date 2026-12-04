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

  uploadAvatar: asyncHandler(async (req: Request, res: Response) => {
    const result = await userService.uploadAvatar(req.auth!, req.body);
    sendSuccess(res, result, 'Profile photo uploaded.');
  }),

  removeAvatar: asyncHandler(async (req: Request, res: Response) => {
    const result = await userService.removeAvatar(req.auth!);
    sendSuccess(res, result, 'Profile photo removed.');
  }),

  requestEmailChange: asyncHandler(async (req: Request, res: Response) => {
    const result = await userService.requestEmailChange(req.auth!, req.body);
    sendSuccess(res, result, 'Email change verification initiated.');
  }),

  changePassword: asyncHandler(async (req: Request, res: Response) => {
    const result = await userService.changePassword(req.auth!, req.body);
    sendSuccess(res, result, 'Password updated.');
  }),

  getSecurityOverview: asyncHandler(async (req: Request, res: Response) => {
    const overview = await userService.getSecurityOverview(req.auth!);
    sendSuccess(res, overview, 'Security overview retrieved.');
  }),

  listSessions: asyncHandler(async (req: Request, res: Response) => {
    const sessions = await userService.listSecuritySessions(req.auth!);
    sendSuccess(res, sessions, 'Security sessions retrieved.');
  }),

  revokeSession: asyncHandler(async (req: Request, res: Response) => {
    const result = await userService.revokeSecuritySession(req.auth!, req.params.sessionId);
    sendSuccess(res, result, 'Security session revoked.');
  }),

  revokeOtherSessions: asyncHandler(async (req: Request, res: Response) => {
    const result = await userService.revokeOtherSessions(req.auth!);
    sendSuccess(res, result, 'Other active sessions revoked.');
  }),

  revokeAllSessions: asyncHandler(async (req: Request, res: Response) => {
    const result = await userService.revokeAllSessions(req.auth!);
    sendSuccess(res, result, 'All active sessions revoked.');
  }),

  getPreferences: asyncHandler(async (req: Request, res: Response) => {
    const prefs = await userService.getPreferences(req.auth!);
    sendSuccess(res, prefs, 'Preferences retrieved.');
  }),

  updatePreferences: asyncHandler(async (req: Request, res: Response) => {
    const prefs = await userService.updatePreferences(req.auth!, req.body);
    sendSuccess(res, prefs, 'Preferences updated.');
  }),

  exportMyData: asyncHandler(async (req: Request, res: Response) => {
    const exported = await userService.exportPersonalData(req.auth!);
    sendSuccess(res, exported, 'Personal account data export generated.');
  }),

  deleteSelectedData: asyncHandler(async (req: Request, res: Response) => {
    const result = await userService.deleteSelectedData(req.auth!, req.body);
    sendSuccess(res, result, 'Selected personal data deleted.');
  }),

  deleteMe: asyncHandler(async (req: Request, res: Response) => {
    const result = await userService.deleteAccount(req.auth!, req.body);
    sendSuccess(res, result, 'Account deleted according to data retention policy.');
  }),
};
