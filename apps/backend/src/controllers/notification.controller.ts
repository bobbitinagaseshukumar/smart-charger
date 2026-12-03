import type { Request, Response } from 'express';
import { notificationService } from '../services/notification.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';

export const notificationController = {
  list: asyncHandler(async (req: Request, res: Response) => {
    const data = await notificationService.listNotifications(req.auth!, req.query);
    sendSuccess(res, data, 'Notifications retrieved.');
  }),

  unreadCount: asyncHandler(async (req: Request, res: Response) => {
    const unreadCount = await notificationService.getUnreadCount(req.auth!);
    sendSuccess(res, { unreadCount }, 'Unread notification count retrieved.');
  }),

  getOne: asyncHandler(async (req: Request, res: Response) => {
    const data = await notificationService.getNotificationById(req.auth!, req.params.notificationId);
    sendSuccess(res, data, 'Notification detail retrieved.');
  }),

  markRead: asyncHandler(async (req: Request, res: Response) => {
    const data = await notificationService.markRead(req.auth!, req.params.notificationId);
    sendSuccess(res, data, 'Notification marked as read.');
  }),

  markAllRead: asyncHandler(async (req: Request, res: Response) => {
    const data = await notificationService.markAllRead(req.auth!);
    sendSuccess(res, data, 'All notifications marked as read.');
  }),

  remove: asyncHandler(async (req: Request, res: Response) => {
    const data = await notificationService.deleteNotification(req.auth!, req.params.notificationId);
    sendSuccess(res, data, 'Notification deleted.');
  }),

  clearAll: asyncHandler(async (req: Request, res: Response) => {
    const data = await notificationService.clearAllNotifications(req.auth!);
    sendSuccess(res, data, 'Notifications cleared.');
  }),

  getPreferences: asyncHandler(async (req: Request, res: Response) => {
    const data = await notificationService.getPreferences(req.auth!);
    sendSuccess(res, data, 'Notification preferences retrieved.');
  }),

  updatePreferences: asyncHandler(async (req: Request, res: Response) => {
    const data = await notificationService.updatePreferences(req.auth!, req.body);
    sendSuccess(res, data, 'Notification preferences updated.');
  }),

  sendTestEmail: asyncHandler(async (req: Request, res: Response) => {
    const data = await notificationService.sendTestEmail(req.auth!);
    sendSuccess(res, data, 'Test email submitted to Brevo.');
  }),

  listEmailDeliveries: asyncHandler(async (req: Request, res: Response) => {
    const data = await notificationService.listEmailDeliveries(req.auth!, req.query);
    sendSuccess(res, data, 'Email delivery status retrieved.');
  }),

  triggerSummary: asyncHandler(async (req: Request, res: Response) => {
    const data = await notificationService.triggerSummaryEmail(req.auth!, req.body ?? {});
    sendSuccess(res, data, 'Charging summary notification processed.');
  }),

  registerPushToken: asyncHandler(async (req: Request, res: Response) => {
    const data = await notificationService.registerPushToken(req.auth!, req.body);
    sendSuccess(res, data, 'Push device token registered.', 201);
  }),

  revokePushToken: asyncHandler(async (req: Request, res: Response) => {
    const token = typeof req.body?.token === 'string' ? req.body.token : undefined;
    const data = await notificationService.revokePushToken(req.auth!, token);
    sendSuccess(res, data, 'Push device token deactivated.');
  }),
};
