import { Router } from 'express';
import { telemetryController } from '../controllers/telemetry.controller.js';
import { authenticateUser } from '../middleware/authenticate.js';
import { authenticateDeviceGateway, requireDeviceOwnership } from '../middleware/authorize.js';
import { validateBody, validateParams } from '../middleware/validate.js';
import { deviceIdParamSchema } from '../schemas/device.schema.js';
import { telemetryIngestSchema } from '../schemas/charging.schema.js';

const router = Router({ mergeParams: true });

router.get(
  '/',
  authenticateUser,
  validateParams(deviceIdParamSchema),
  requireDeviceOwnership,
  telemetryController.list
);

router.post(
  '/',
  validateParams(deviceIdParamSchema),
  authenticateDeviceGateway,
  validateBody(telemetryIngestSchema),
  telemetryController.ingest
);

export default router;
