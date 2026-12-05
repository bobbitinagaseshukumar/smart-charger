import { Router } from 'express';
import { deviceController } from '../controllers/device.controller.js';
import { authenticateUser } from '../middleware/authenticate.js';
import { requireDeviceOwnership } from '../middleware/ownershipVerification.js';
import { pairingRateLimiter } from '../middleware/rateLimiter.js';
import { validateBody, validateParams } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import { pairingService } from '../services/pairing.service.js';
import { deviceService } from '../services/device.service.js';
import {
  activateTargetProfileSchema,
  commandIdParamSchema,
  createTargetProfileSchema,
  deviceIdParamSchema,
  pairingClaimIntentSchema,
  pairingConfirmSchema,
  profileIdParamSchema,
  registerDeviceSchema,
  transferOwnershipSchema,
  updateDeviceSchema,
  updateTargetProfileSchema,
} from '../schemas/device.schema.js';

const router = Router();

router.post(
  '/pairing/claim-intent',
  authenticateUser,
  pairingRateLimiter,
  validateBody(pairingClaimIntentSchema),
  asyncHandler(async (req, res) => {
    const parsedQr = req.body.qrRawPayload
      ? pairingService.validateQr(String(req.body.qrRawPayload))
      : null;
    const deviceIdentifier = String(
      parsedQr?.publicDeviceId ?? req.body.publicDeviceId ?? ''
    ).trim();
    const claimCode = String(parsedQr?.claimCode ?? req.body.claimCode ?? '').trim();

    const result = await pairingService.createSession(req.auth!, {
      device_identifier: deviceIdentifier,
      claim_code: claimCode,
      pairing_method: 'qr',
      ttl_seconds: 600,
      provisioning_reference: parsedQr?.pairingReference,
    });
    sendSuccess(
      res,
      {
        pairingToken: result.session.id,
        deviceId: result.session.device_id,
        publicDeviceId: deviceIdentifier,
        expiresAt: result.session.expires_at,
      },
      'Pairing claim intent registered.',
      201
    );
  })
);

router.post(
  '/pairing/confirm',
  authenticateUser,
  pairingRateLimiter,
  validateBody(pairingConfirmSchema),
  asyncHandler(async (req, res) => {
    const reg = await deviceService.registerDevice(req.auth!, {
      device_identifier: req.body.publicDeviceId ?? req.body.device_identifier,
      device_name: req.body.deviceName ?? 'SMART SWITCH',
      claim_code: req.body.claimCode ?? req.body.pairingToken,
    });
    sendSuccess(res, reg, 'Device pairing confirmed.');
  })
);

router.get('/', authenticateUser, deviceController.list);
router.post('/', authenticateUser, pairingRateLimiter, validateBody(registerDeviceSchema), deviceController.register);
router.get(
  '/:deviceId',
  authenticateUser,
  validateParams(deviceIdParamSchema),
  requireDeviceOwnership,
  deviceController.getOne
);
router.get(
  '/:deviceId/detail',
  authenticateUser,
  validateParams(deviceIdParamSchema),
  requireDeviceOwnership,
  deviceController.getDetail
);
router.patch(
  '/:deviceId',
  authenticateUser,
  validateParams(deviceIdParamSchema),
  requireDeviceOwnership,
  validateBody(updateDeviceSchema),
  deviceController.update
);
router.delete(
  '/:deviceId',
  authenticateUser,
  validateParams(deviceIdParamSchema),
  requireDeviceOwnership,
  deviceController.remove
);
router.get(
  '/:deviceId/status',
  authenticateUser,
  validateParams(deviceIdParamSchema),
  requireDeviceOwnership,
  deviceController.status
);
router.post(
  '/:deviceId/refresh-status',
  authenticateUser,
  validateParams(deviceIdParamSchema),
  requireDeviceOwnership,
  deviceController.refreshStatus
);
router.get(
  '/:deviceId/commands',
  authenticateUser,
  validateParams(deviceIdParamSchema),
  requireDeviceOwnership,
  deviceController.listCommands
);
router.post(
  '/:deviceId/commands/:commandId/cancel',
  authenticateUser,
  validateParams(commandIdParamSchema),
  requireDeviceOwnership,
  deviceController.cancelCommand
);
router.get(
  '/:deviceId/activity',
  authenticateUser,
  validateParams(deviceIdParamSchema),
  requireDeviceOwnership,
  deviceController.listActivity
);
router.get(
  '/:deviceId/pairing-history',
  authenticateUser,
  validateParams(deviceIdParamSchema),
  requireDeviceOwnership,
  deviceController.pairingHistory
);
router.post(
  '/:deviceId/transfer-ownership',
  authenticateUser,
  pairingRateLimiter,
  validateParams(deviceIdParamSchema),
  requireDeviceOwnership,
  validateBody(transferOwnershipSchema),
  deviceController.transferOwnership
);
router.post(
  '/:deviceId/revoke',
  authenticateUser,
  pairingRateLimiter,
  validateParams(deviceIdParamSchema),
  requireDeviceOwnership,
  deviceController.revokeAccess
);
router.post(
  '/:deviceId/rotate-credentials',
  authenticateUser,
  pairingRateLimiter,
  validateParams(deviceIdParamSchema),
  requireDeviceOwnership,
  deviceController.rotateCredentials
);
router.post(
  '/:deviceId/cloud/reconcile',
  authenticateUser,
  validateParams(deviceIdParamSchema),
  requireDeviceOwnership,
  deviceController.reconcileCloud
);

router.get(
  '/:deviceId/profiles',
  authenticateUser,
  validateParams(deviceIdParamSchema),
  requireDeviceOwnership,
  deviceController.listTargetProfiles
);
router.post(
  '/:deviceId/profiles',
  authenticateUser,
  validateParams(deviceIdParamSchema),
  requireDeviceOwnership,
  validateBody(createTargetProfileSchema),
  deviceController.createTargetProfile
);
router.patch(
  '/:deviceId/profiles/:profileId',
  authenticateUser,
  validateParams(profileIdParamSchema),
  requireDeviceOwnership,
  validateBody(updateTargetProfileSchema),
  deviceController.updateTargetProfile
);
router.post(
  '/:deviceId/profiles/:profileId/activate',
  authenticateUser,
  validateParams(profileIdParamSchema),
  requireDeviceOwnership,
  validateBody(activateTargetProfileSchema),
  deviceController.activateTargetProfile
);
router.delete(
  '/:deviceId/profiles/:profileId',
  authenticateUser,
  validateParams(profileIdParamSchema),
  requireDeviceOwnership,
  deviceController.archiveTargetProfile
);

export default router;
