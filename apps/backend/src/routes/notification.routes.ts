import { Router } from 'express';
import { z } from 'zod';
import { notificationController } from '../controllers/notification.controller.js';
import { authenticateUser } from '../middleware/authenticate.js';
import { pushTokenRateLimiter } from '../middleware/rateLimiter.js';
import { validateBody, validateParams } from '../middleware/validate.js';

const notificationIdParam = z.object({
  notificationId: z.string().uuid('Invalid notification UUID.'),
});

const faultIdParam = z.object({
  faultId: z.string().uuid('Invalid fault UUID.'),
});

const bulkDeleteSchema = z.object({
  ids: z.array(z.string().uuid()).min(1).max(100),
});

const perDevicePrefSchema = z.object({
  email_enabled: z.boolean().optional(),
  charging_events: z.boolean().optional(),
  warning_emails: z.boolean().optional(),
  critical_alerts: z.boolean().optional(),
});

export const preferencesSchema = z.object({
  charging_events: z.boolean().optional(),
  automation_events: z.boolean().optional(),
  device_connectivity: z.boolean().optional(),
  safety_warnings: z.boolean().optional(),
  fault_notifications: z.boolean().optional(),
  push_enabled: z.boolean().optional(),
  email_alerts_enabled: z.boolean().optional(),
  in_app_enabled: z.boolean().optional(),
  informational_emails: z.boolean().optional(),
  warning_emails: z.boolean().optional(),
  account_security_emails: z.boolean().optional(),
  daily_summary_enabled: z.boolean().optional(),
  monthly_summary_enabled: z.boolean().optional(),
  device_preferences: z.record(perDevicePrefSchema).optional(),
  // CamelCase frontend aliases
  pushEnabled: z.boolean().optional(),
  emailAlertsEnabled: z.boolean().optional(),
  inAppEnabled: z.boolean().optional(),
  chargingUpdatesEnabled: z.boolean().optional(),
  automationUpdatesEnabled: z.boolean().optional(),
  deviceConnectivityEnabled: z.boolean().optional(),
  informationalEmails: z.boolean().optional(),
  warningEmails: z.boolean().optional(),
  accountSecurityEmails: z.boolean().optional(),
  dailySummaryEnabled: z.boolean().optional(),
  monthlySummaryEnabled: z.boolean().optional(),
  devicePreferences: z.record(perDevicePrefSchema).optional(),
  categories: z.record(z.boolean()).optional(),
  channel_matrix: z
    .record(
      z.object({
        in_app: z.boolean().optional(),
        push: z.boolean().optional(),
        email: z.boolean().optional(),
      })
    )
    .optional(),
});

const pushTokenSchema = z.object({
  token: z
    .string()
    .trim()
    .min(16, 'Push token must be at least 16 characters.')
    .max(512)
    .regex(/^[^\s]+$/, 'Push token cannot contain whitespace.'),
  platform: z.enum(['android', 'ios', 'web']),
  provider: z.enum(['expo', 'fcm', 'apns']).optional(),
  deviceLabel: z.string().trim().max(120).optional(),
  installationId: z.string().trim().min(4).max(128).optional(),
});

const revokePushTokenSchema = z
  .object({
    token: z.string().trim().min(16).max(512).optional(),
    installationId: z.string().trim().min(4).max(128).optional(),
  })
  .optional();

const summaryTriggerSchema = z.object({
  period: z.enum(['daily', 'monthly']).optional(),
  deviceId: z.string().uuid().nullable().optional(),
});

const router = Router();
router.use(authenticateUser);

router.get('/', notificationController.list);
router.delete('/', notificationController.clearAll);
router.post('/bulk-delete', validateBody(bulkDeleteSchema), notificationController.bulkDelete);
router.get('/unread-count', notificationController.unreadCount);
router.get('/critical-alerts', notificationController.listCriticalAlerts);
router.post(
  '/critical-alerts/:faultId/acknowledge',
  validateParams(faultIdParam),
  notificationController.acknowledgeCriticalAlert
);
router.get('/history', notificationController.listHistory);
router.patch('/read-all', notificationController.markAllRead);
router.post('/read-all', notificationController.markAllRead);
router.get('/preferences', notificationController.getPreferences);
router.put('/preferences', validateBody(preferencesSchema), notificationController.updatePreferences);
router.post('/test-email', notificationController.sendTestEmail);
router.get('/email-deliveries', notificationController.listEmailDeliveries);
router.post('/summaries/trigger', validateBody(summaryTriggerSchema), notificationController.triggerSummary);
router.post(
  '/push-tokens',
  pushTokenRateLimiter,
  validateBody(pushTokenSchema),
  notificationController.registerPushToken
);
router.delete(
  '/push-tokens',
  pushTokenRateLimiter,
  validateBody(revokePushTokenSchema),
  notificationController.revokePushToken
);

router.get('/:notificationId', validateParams(notificationIdParam), notificationController.getOne);
router.patch('/:notificationId/read', validateParams(notificationIdParam), notificationController.markRead);
router.post('/:notificationId/read', validateParams(notificationIdParam), notificationController.markRead);
router.patch('/:notificationId/unread', validateParams(notificationIdParam), notificationController.markUnread);
router.delete('/:notificationId', validateParams(notificationIdParam), notificationController.remove);

export default router;
