import { Router } from 'express';
import { z } from 'zod';
import { authenticateUser } from '../middleware/authenticate.js';
import { authenticateDeviceGateway } from '../middleware/authorize.js';
import { commandRateLimiter } from '../middleware/rateLimiter.js';
import { validateBody, validateParams } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import { firmwareService } from '../modules/firmware/services/firmware.service.js';

const deviceParamSchema = z.object({ deviceId: z.string().uuid() });
const jobParamSchema = z.object({ deviceId: z.string().uuid(), jobId: z.string().uuid() });

const startUpdateSchema = z.object({
  releaseId: z.string().uuid(),
  method: z.enum(['wifi', 'ble']),
  idempotencyKey: z.string().trim().min(4).max(120).optional(),
});

const cancelSchema = z.object({
  reason: z.string().trim().min(2).max(300).optional(),
});

const bleProgressSchema = z.object({
  stage: z.enum(['downloading', 'transferring', 'verifying', 'installing', 'failed']),
  progressPercent: z.coerce.number().min(0).max(100),
  bytesTransferred: z.coerce.number().int().min(0),
  failureReason: z.string().trim().max(400).optional(),
});

const controllerProgressSchema = z.object({
  status: z.enum([
    'downloading',
    'verifying',
    'transferring',
    'installing',
    'rebooting',
    'verifying_installation',
    'completed',
    'failed',
    'recovery_required',
  ]),
  progressPercent: z.coerce.number().min(0).max(100).optional(),
  bytesTransferred: z.coerce.number().int().min(0).optional(),
  reportedVersion: z.string().trim().max(40).optional(),
  checksumVerified: z.boolean().optional(),
  signatureVerified: z.boolean().optional(),
  activePartition: z.string().trim().max(32).optional(),
  rollbackResult: z.enum(['none', 'rolled_back', 'recovery_mode', 'failed']).optional(),
  failureReason: z.string().trim().max(500).optional(),
});

export const firmwarePublicRouter = Router();

firmwarePublicRouter.get(
  '/public-key',
  asyncHandler(async (_req, res) => {
    sendSuccess(res, firmwareService.getSigningPublicKey(), 'Ed25519 firmware verification public key retrieved.');
  })
);

firmwarePublicRouter.get(
  '/history',
  authenticateUser,
  asyncHandler(async (req, res) => {
    const items = await firmwareService.listUserHistory(req.auth!);
    sendSuccess(res, items, 'Firmware update history retrieved.');
  })
);

export const deviceFirmwareRouter = Router({ mergeParams: true });

// Hardware-authenticated endpoints (HMAC-SHA256 device gateway auth)
deviceFirmwareRouter.post(
  '/jobs/:jobId/package-url',
  authenticateDeviceGateway,
  validateParams(jobParamSchema),
  asyncHandler(async (req, res) => {
    const data = await firmwareService.issueHardwarePackageUrl(req.params.deviceId, req.params.jobId);
    sendSuccess(res, data, 'Signed firmware package URL issued for controller.');
  })
);

deviceFirmwareRouter.post(
  '/jobs/:jobId/progress',
  authenticateDeviceGateway,
  validateParams(jobParamSchema),
  validateBody(controllerProgressSchema),
  asyncHandler(async (req, res) => {
    const data = await firmwareService.recordControllerProgress(req.params.deviceId, req.params.jobId, req.body);
    sendSuccess(res, data, 'Controller OTA status recorded.');
  })
);

// User-authenticated endpoints (strictly owner-scoped)
deviceFirmwareRouter.use(authenticateUser);

deviceFirmwareRouter.get(
  '/check',
  validateParams(deviceParamSchema),
  asyncHandler(async (req, res) => {
    const ch =
      typeof req.query.channel === 'string' &&
      ['development', 'beta', 'stable', 'emergency'].includes(req.query.channel)
        ? (req.query.channel as 'development' | 'beta' | 'stable' | 'emergency')
        : undefined;
    const data = await firmwareService.checkDeviceUpdate(req.auth!, req.params.deviceId, ch);
    sendSuccess(res, data, 'Device firmware update eligibility evaluated.');
  })
);

deviceFirmwareRouter.post(
  '/update',
  commandRateLimiter,
  validateParams(deviceParamSchema),
  validateBody(startUpdateSchema),
  asyncHandler(async (req, res) => {
    const data = await firmwareService.startDeviceUpdate(req.auth!, req.params.deviceId, req.body);
    sendSuccess(res, data, 'Firmware update job initialized.', 201);
  })
);

deviceFirmwareRouter.get(
  '/jobs/:jobId',
  validateParams(jobParamSchema),
  asyncHandler(async (req, res) => {
    const detail = await firmwareService.getUpdateJobDetail(
      req.auth!,
      req.params.deviceId,
      req.params.jobId
    );
    sendSuccess(res, detail, 'Firmware update job detail retrieved.');
  })
);

deviceFirmwareRouter.post(
  '/jobs/:jobId/cancel',
  validateParams(jobParamSchema),
  validateBody(cancelSchema),
  asyncHandler(async (req, res) => {
    const data = await firmwareService.cancelUpdateJob(
      req.auth!,
      req.params.deviceId,
      req.params.jobId,
      req.body.reason ?? 'Cancelled by user'
    );
    sendSuccess(res, data, 'Firmware update job cancelled.');
  })
);

deviceFirmwareRouter.post(
  '/jobs/:jobId/ble-progress',
  validateParams(jobParamSchema),
  validateBody(bleProgressSchema),
  asyncHandler(async (req, res) => {
    const data = await firmwareService.reportBleTransferProgress(
      req.auth!,
      req.params.deviceId,
      req.params.jobId,
      req.body
    );
    sendSuccess(res, data, 'BLE transfer status recorded.');
  })
);

deviceFirmwareRouter.get(
  '/history',
  validateParams(deviceParamSchema),
  asyncHandler(async (req, res) => {
    const items = await firmwareService.listDeviceHistory(req.auth!, req.params.deviceId);
    sendSuccess(res, items, 'Device firmware update history retrieved.');
  })
);
