import { Router } from 'express';
import { pairingController } from '../controllers/pairing.controller.js';
import { authenticateUser } from '../middleware/authenticate.js';
import { pairingRateLimiter } from '../middleware/rateLimiter.js';
import { validateBody, validateParams } from '../middleware/validate.js';
import {
  bleVerifySchema,
  completePairingSchema,
  createPairingSessionSchema,
  pairingSessionParamSchema,
  qrValidateSchema,
  wifiStatusReportSchema,
} from '../schemas/pairing.schema.js';

const router = Router();

router.use(authenticateUser, pairingRateLimiter);
router.post('/validate-qr', validateBody(qrValidateSchema), pairingController.validateQr);
router.post('/sessions', validateBody(createPairingSessionSchema), pairingController.createSession);
router.get('/sessions/:sessionId', validateParams(pairingSessionParamSchema), pairingController.getSession);
router.post(
  '/sessions/:sessionId/ble-verify',
  validateParams(pairingSessionParamSchema),
  validateBody(bleVerifySchema),
  pairingController.verifyBle
);
router.post(
  '/sessions/:sessionId/wifi-status',
  validateParams(pairingSessionParamSchema),
  validateBody(wifiStatusReportSchema),
  pairingController.reportWifiStatus
);
router.post(
  '/sessions/:sessionId/complete',
  validateParams(pairingSessionParamSchema),
  validateBody(completePairingSchema),
  pairingController.completeSession
);
router.post(
  '/sessions/:sessionId/cancel',
  validateParams(pairingSessionParamSchema),
  pairingController.cancelSession
);

export default router;
