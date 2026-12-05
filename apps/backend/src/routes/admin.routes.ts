import { Router } from 'express';
import { z } from 'zod';
import { authenticateUser } from '../middleware/authenticate.js';
import { adminRateLimiter, authRateLimiter } from '../middleware/rateLimiter.js';
import { requireAdminPermission } from '../middleware/requireAdmin.js';
import { validateBody, validateParams } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import { createSupabaseAdminClient } from '../config/supabase.js';
import { ApiError } from '../utils/ApiError.js';
import { extractTrustedGeoLocation } from '../utils/clientSessionMeta.js';
import { notificationService } from '../services/notification.service.js';
import { adminPortalService } from '../modules/admin/services/admin-portal.service.js';
import { adminOperationsService } from '../modules/admin/services/admin-operations.service.js';
import { recordAdminAudit } from '../modules/admin/services/admin-auth.service.js';
import { supportService } from '../modules/support/services/support.service.js';
import { firmwareService } from '../modules/firmware/services/firmware.service.js';
import { safetyPolicyService } from '../modules/monitoring/services/safety-policy.service.js';
import simulatorRouter from './simulator.routes.js';

const adminLoginSchema = z.object({
  email: z.string().trim().email().max(180),
  password: z.string().min(6).max(200),
});

const userIdParamSchema = z.object({ userId: z.string().uuid() });
const deviceIdParamSchema = z.object({ deviceId: z.string().uuid() });
const ticketIdParamSchema = z.object({ ticketId: z.string().uuid() });
const settingKeyParamSchema = z.object({ key: z.string().trim().min(1).max(80) });

const reasonBodySchema = z.object({
  reason: z.string().trim().min(3).max(400),
  notifyUser: z.boolean().optional(),
});

const metadataPatchSchema = z.object({
  firmwareVersion: z.string().trim().min(1).max(40).optional(),
  reason: z.string().trim().min(3).max(400),
});

const roleUpsertSchema = z.object({
  role: z.enum(['super_admin', 'admin', 'support_admin', 'read_only_admin']),
  permissions: z
    .array(
      z.enum([
        'users:read',
        'users:manage',
        'users:delete',
        'devices:read',
        'devices:manage',
        'devices:command_emergency_off',
        'charging:read',
        'notifications:read',
        'notifications:manage',
        'support:read',
        'support:manage',
        'audit:read',
        'firmware:manage',
        'settings:read',
        'settings:manage',
        'roles:manage',
      ])
    )
    .optional(),
  isActive: z.boolean().optional(),
  reason: z.string().trim().min(3).max(400),
});

const ticketUpdateSchema = z.object({
  status: z.enum(['submitted', 'open', 'in_progress', 'waiting_user', 'escalated', 'resolved', 'closed']).optional(),
  priority: z.enum(['low', 'normal', 'high', 'critical']).optional(),
  assignedAdminId: z.string().uuid().nullable().optional(),
  escalatedSafety: z.boolean().optional(),
  reason: z.string().trim().min(2).max(400).optional(),
});

const adminAttachmentParamSchema = z.object({
  ticketId: z.string().uuid(),
  attachmentId: z.string().uuid(),
});

const ticketMessageSchema = z.object({
  message: z.string().trim().min(1).max(4000),
  isInternalNote: z.boolean().default(false),
});

const settingUpdateSchema = z.object({
  value: z.unknown(),
  reason: z.string().trim().min(3).max(400),
});

const firmwareReleaseCreateSchema = z.object({
  version: z.string().trim().min(5).max(40),
  buildIdentifier: z.string().trim().min(1).max(80),
  hardwareModel: z.string().trim().min(2).max(80),
  compatibleRevisions: z.array(z.string().trim().min(1).max(40)).default(['*']),
  minBootloaderVersion: z.string().trim().max(40).nullable().optional(),
  minCurrentVersion: z.string().trim().max(40).nullable().optional(),
  requiredFlashKb: z.coerce.number().int().min(128).max(65536).nullable().optional(),
  requiredFeatures: z.array(z.string().trim().min(1).max(60)).optional(),
  isMandatory: z.boolean().optional(),
  releaseChannel: z.enum(['development', 'beta', 'stable', 'emergency']),
  releaseNotes: z.string().trim().min(3).max(4000),
  binaryBase64: z.string().min(4).max(23_000_000),
  allowDowngrade: z.boolean().optional(),
  supportsWifiOta: z.boolean().optional(),
  supportsBleOta: z.boolean().optional(),
  securityEpoch: z.coerce.number().int().min(1).optional(),
  rolloutPolicy: z
    .object({
      stage: z.enum(['internal', 'beta', 'percentage', 'full']),
      percentage: z.coerce.number().int().min(0).max(100),
      betaDeviceIds: z.array(z.string().uuid()).optional(),
      requireOutputOff: z.boolean().optional(),
    })
    .optional(),
});

const firmwareReleasePatchSchema = z.object({
  releaseNotes: z.string().trim().min(3).max(4000).optional(),
  releaseStatus: z
    .enum(['draft', 'published', 'paused', 'stopped', 'deprecated', 'withdrawn'])
    .optional(),
  rolloutPolicy: z
    .object({
      stage: z.enum(['internal', 'beta', 'percentage', 'full']),
      percentage: z.coerce.number().int().min(0).max(100),
      betaDeviceIds: z.array(z.string().uuid()).optional(),
      requireOutputOff: z.boolean().optional(),
    })
    .optional(),
  reason: z.string().trim().min(3).max(400),
});

const releaseIdParamSchema = z.object({ releaseId: z.string().uuid() });

const safetyPolicyCreateSchema = z.object({
  policyVersion: z.string().trim().min(2).max(40),
  isActive: z.boolean().default(true),
  maxPowerEnvelopeW: z.coerce.number().min(1).max(240),
  thermalWarningC: z.coerce.number().min(20).max(120),
  thermalCriticalC: z.coerce.number().min(30).max(140),
  voltageWarningPct: z.coerce.number().min(101).max(150),
  voltageCriticalPct: z.coerce.number().min(102).max(160),
  undervoltageCriticalPct: z.coerce.number().min(10).max(99),
  currentWarningPct: z.coerce.number().min(50).max(120),
  currentCriticalPct: z.coerce.number().min(80).max(150),
  powerWarningPct: z.coerce.number().min(50).max(120),
  powerCriticalPct: z.coerce.number().min(80).max(150),
  staleSensorTimeoutSeconds: z.coerce.number().int().min(10).max(3600),
  staleSensorAction: z.enum(['BLOCK_ON_ONLY', 'BLOCK_AND_SHUTDOWN']).default('BLOCK_AND_SHUTDOWN'),
});

const router = Router();
router.use(adminRateLimiter);

router.post(
  '/auth/login',
  authRateLimiter,
  validateBody(adminLoginSchema),
  asyncHandler(async (req, res) => {
    const result = await adminPortalService.loginAdmin(req.body, {
      userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
      approximateLocation: extractTrustedGeoLocation(req.headers as Record<string, unknown>),
    });
    sendSuccess(res, result, 'Administrative session verified.');
  })
);

router.use(authenticateUser);

router.get(
  '/session',
  requireAdminPermission('users:read'),
  asyncHandler(async (req, res) => {
    sendSuccess(
      res,
      {
        ...req.adminAuth!,
        fullName: req.adminAuth!.email,
      },
      'Active administrative session confirmed.'
    );
  })
);

router.get(
  '/dashboard/overview',
  requireAdminPermission('users:read'),
  asyncHandler(async (_req, res) => {
    const data = await adminPortalService.getDashboardOverview();
    sendSuccess(res, data, 'Platform overview retrieved.');
  })
);

router.get(
  '/system-health',
  requireAdminPermission('settings:read'),
  asyncHandler(async (_req, res) => {
    const data = await adminPortalService.getSystemHealth();
    sendSuccess(res, data, 'System health snapshot retrieved.');
  })
);

router.get(
  '/users',
  requireAdminPermission('users:read'),
  asyncHandler(async (req, res) => {
    const data = await adminPortalService.listUsers(req.query);
    sendSuccess(res, data, 'Users directory retrieved.');
  })
);

router.get(
  '/users/:userId',
  requireAdminPermission('users:read'),
  validateParams(userIdParamSchema),
  asyncHandler(async (req, res) => {
    const data = await adminPortalService.getUserDetail(req.params.userId);
    sendSuccess(res, data, 'User detail retrieved.');
  })
);

router.post(
  '/users/:userId/suspend',
  requireAdminPermission('users:manage'),
  validateParams(userIdParamSchema),
  validateBody(reasonBodySchema),
  asyncHandler(async (req, res) => {
    const data = await adminPortalService.suspendUser(req.adminAuth!, req.params.userId, req.body);
    sendSuccess(res, data, 'User account suspended.');
  })
);

router.post(
  '/users/:userId/restore',
  requireAdminPermission('users:manage'),
  validateParams(userIdParamSchema),
  validateBody(reasonBodySchema),
  asyncHandler(async (req, res) => {
    const data = await adminPortalService.restoreUser(req.adminAuth!, req.params.userId, req.body);
    sendSuccess(res, data, 'User account restored.');
  })
);

router.delete(
  '/users/:userId',
  requireAdminPermission('users:delete'),
  validateParams(userIdParamSchema),
  validateBody(reasonBodySchema),
  asyncHandler(async (req, res) => {
    if (req.params.userId === req.adminAuth!.userId) {
      throw new ApiError(400, 'INVALID_OPERATION', 'Super Admins cannot delete their own account from the admin portal.');
    }
    const admin = createSupabaseAdminClient();
    const { data: target } = await admin.from('profiles').select('id, email').eq('id', req.params.userId).maybeSingle();
    if (!target) {
      throw new ApiError(404, 'NOT_FOUND', 'User not found.');
    }
    const { error } = await admin.auth.admin.deleteUser(req.params.userId);
    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to permanently delete user from Supabase Auth.');
    }
    await recordAdminAudit({
      actorUserId: req.adminAuth!.userId,
      action: 'ADMIN_USER_PERMANENTLY_DELETED',
      resourceType: 'user_account',
      resourceId: req.params.userId,
      result: 'success',
      reason: req.body.reason,
      metadata: { targetEmail: target.email },
    });
    sendSuccess(res, { deleted: true, userId: req.params.userId }, 'User account permanently deleted.');
  })
);

router.get(
  '/devices',
  requireAdminPermission('devices:read'),
  asyncHandler(async (req, res) => {
    const data = await adminOperationsService.listDevices(req.query);
    sendSuccess(res, data, 'Devices fleet retrieved.');
  })
);

router.get(
  '/devices/:deviceId',
  requireAdminPermission('devices:read'),
  validateParams(deviceIdParamSchema),
  asyncHandler(async (req, res) => {
    const data = await adminOperationsService.getDeviceDetail(req.params.deviceId);
    sendSuccess(res, data, 'Device diagnostic profile retrieved.');
  })
);

router.patch(
  '/devices/:deviceId/metadata',
  requireAdminPermission('firmware:manage'),
  validateParams(deviceIdParamSchema),
  validateBody(metadataPatchSchema),
  asyncHandler(async (req, res) => {
    const data = await adminOperationsService.updateDeviceMetadata(req.adminAuth!, req.params.deviceId, req.body);
    sendSuccess(res, data, 'Device metadata updated.');
  })
);

router.post(
  '/devices/:deviceId/emergency-off',
  requireAdminPermission('devices:command_emergency_off'),
  validateParams(deviceIdParamSchema),
  validateBody(reasonBodySchema),
  asyncHandler(async (req, res) => {
    const data = await adminOperationsService.issueEmergencyOff(req.adminAuth!, req.params.deviceId, req.body);
    sendSuccess(res, data, data.message);
  })
);

router.get(
  '/charging',
  requireAdminPermission('charging:read'),
  asyncHandler(async (req, res) => {
    const data = await adminOperationsService.listChargingActivity(req.query);
    sendSuccess(res, data, 'Platform charging activity retrieved.');
  })
);

router.get(
  '/email-monitoring',
  requireAdminPermission('notifications:read'),
  asyncHandler(async (req, res) => {
    const data = await notificationService.getAdminEmailMonitoring(req.auth!, req.query, req.adminAuth!);
    sendSuccess(res, data, 'Admin email monitoring metrics retrieved.');
  })
);

router.post(
  '/email-monitoring/retry',
  requireAdminPermission('notifications:manage'),
  asyncHandler(async (req, res) => {
    const data = await notificationService.retryFailedEmails(req.auth!, req.adminAuth!);
    await recordAdminAudit({
      actorUserId: req.adminAuth!.userId,
      action: 'ADMIN_NOTIFICATION_RETRIES_TRIGGERED',
      resourceType: 'notification_delivery',
      result: 'success',
      metadata: { retried: (data as { retried?: number })?.retried ?? 0 },
    });
    sendSuccess(res, data, 'Pending failed email delivery retries processed.');
  })
);

router.get(
  '/support/tickets',
  requireAdminPermission('support:read'),
  asyncHandler(async (req, res) => {
    const data = await supportService.adminListTickets(req.query);
    sendSuccess(res, data, 'Support tickets retrieved.');
  })
);

router.get(
  '/support/tickets/:ticketId',
  requireAdminPermission('support:read'),
  validateParams(ticketIdParamSchema),
  asyncHandler(async (req, res) => {
    const data = await supportService.adminGetTicketDetail(req.params.ticketId);
    sendSuccess(res, data, 'Support ticket detail retrieved.');
  })
);

router.patch(
  '/support/tickets/:ticketId',
  requireAdminPermission('support:manage'),
  validateParams(ticketIdParamSchema),
  validateBody(ticketUpdateSchema),
  asyncHandler(async (req, res) => {
    const data = await supportService.adminUpdateTicket(req.adminAuth!, req.params.ticketId, req.body);
    sendSuccess(res, data, 'Support ticket updated.');
  })
);

router.post(
  '/support/tickets/:ticketId/messages',
  requireAdminPermission('support:manage'),
  validateParams(ticketIdParamSchema),
  validateBody(ticketMessageSchema),
  asyncHandler(async (req, res) => {
    const data = await supportService.adminAddMessage(req.adminAuth!, req.params.ticketId, req.body);
    sendSuccess(res, data, 'Support ticket message recorded.', 201);
  })
);

router.get(
  '/support/tickets/:ticketId/attachments/:attachmentId/url',
  requireAdminPermission('support:read'),
  validateParams(adminAttachmentParamSchema),
  asyncHandler(async (req, res) => {
    const data = await supportService.getAttachmentSignedUrl(
      { userId: req.adminAuth!.userId, isAdmin: true },
      req.params.ticketId,
      req.params.attachmentId
    );
    sendSuccess(res, data, 'Signed support attachment URL issued.');
  })
);

router.get(
  '/activity',
  requireAdminPermission('devices:read'),
  asyncHandler(async (req, res) => {
    const data = await adminOperationsService.listActivityFeed(req.query.limit);
    sendSuccess(res, data, 'Platform activity feed retrieved.');
  })
);

router.get(
  '/audit-logs',
  requireAdminPermission('audit:read'),
  asyncHandler(async (req, res) => {
    const data = await adminOperationsService.listAuditLogs(req.query);
    sendSuccess(res, data, 'Audit logs retrieved.');
  })
);

router.get(
  '/roles',
  requireAdminPermission('settings:read'),
  asyncHandler(async (_req, res) => {
    const data = await adminOperationsService.listAdminRoles();
    sendSuccess(res, data, 'Administrative role assignments retrieved.');
  })
);

router.put(
  '/roles/:userId',
  requireAdminPermission('roles:manage'),
  validateParams(userIdParamSchema),
  validateBody(roleUpsertSchema),
  asyncHandler(async (req, res) => {
    const data = await adminOperationsService.upsertAdminRole(req.adminAuth!, req.params.userId, req.body);
    sendSuccess(res, data, 'Administrative role updated.');
  })
);

router.delete(
  '/roles/:userId',
  requireAdminPermission('roles:manage'),
  validateParams(userIdParamSchema),
  validateBody(reasonBodySchema),
  asyncHandler(async (req, res) => {
    const data = await adminOperationsService.revokeAdminRole(req.adminAuth!, req.params.userId, req.body.reason);
    sendSuccess(res, data, 'Administrative role revoked.');
  })
);

router.get(
  '/settings',
  requireAdminPermission('settings:read'),
  asyncHandler(async (_req, res) => {
    const data = await adminOperationsService.listSystemSettings();
    sendSuccess(res, data, 'Platform settings retrieved.');
  })
);

router.put(
  '/settings/:key',
  requireAdminPermission('settings:manage'),
  validateParams(settingKeyParamSchema),
  validateBody(settingUpdateSchema),
  asyncHandler(async (req, res) => {
    const data = await adminOperationsService.updateSystemSetting(req.adminAuth!, req.params.key, req.body);
    sendSuccess(res, data, 'Platform setting updated.');
  })
);

router.get(
  '/firmware/releases',
  requireAdminPermission('settings:read'),
  asyncHandler(async (req, res) => {
    const data = await firmwareService.adminListReleases(req.query);
    sendSuccess(res, data, 'Firmware releases retrieved.');
  })
);

router.post(
  '/firmware/releases',
  requireAdminPermission('firmware:manage'),
  validateBody(firmwareReleaseCreateSchema),
  asyncHandler(async (req, res) => {
    const data = await firmwareService.adminCreateRelease(req.adminAuth!, req.body);
    sendSuccess(res, data, `Signed firmware release ${data.version} created.`, 201);
  })
);

router.patch(
  '/firmware/releases/:releaseId',
  requireAdminPermission('firmware:manage'),
  validateParams(releaseIdParamSchema),
  validateBody(firmwareReleasePatchSchema),
  asyncHandler(async (req, res) => {
    const data = await firmwareService.adminUpdateRelease(req.adminAuth!, req.params.releaseId, req.body);
    sendSuccess(res, data, `Firmware release updated (${data.releaseStatus}).`);
  })
);

router.get(
  '/firmware/history',
  requireAdminPermission('audit:read'),
  asyncHandler(async (req, res) => {
    const data = await firmwareService.adminListHistory(req.query);
    sendSuccess(res, data, 'Platform-wide firmware update history retrieved.');
  })
);

router.get(
  '/safety/policies',
  requireAdminPermission('settings:read'),
  asyncHandler(async (_req, res) => {
    const data = await safetyPolicyService.listPolicies();
    sendSuccess(res, data, 'Safety threshold policies retrieved.');
  })
);

router.post(
  '/safety/policies',
  requireAdminPermission('settings:manage'),
  validateBody(safetyPolicyCreateSchema),
  asyncHandler(async (req, res) => {
    const data = await safetyPolicyService.createPolicy(req.adminAuth!.userId, req.body);
    sendSuccess(res, data, `Safety policy ${data.policyVersion} created.`, 201);
  })
);

router.use('/simulator', simulatorRouter);

export default router;
