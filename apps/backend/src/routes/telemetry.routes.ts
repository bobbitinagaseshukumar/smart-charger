import { Router } from 'express';
import { telemetryController } from '../controllers/telemetry.controller.js';
import { authenticateUser } from '../middleware/authenticate.js';
import { authenticateDeviceGateway, requireDeviceOwnership } from '../middleware/authorize.js';
import { telemetryRateLimiter } from '../middleware/rateLimiter.js';
import { validateBody, validateParams } from '../middleware/validate.js';
import { deviceIdParamSchema } from '../schemas/device.schema.js';
import {
  mobileTelemetryIngestSchema,
  telemetryIngestSchema,
} from '../schemas/charging.schema.js';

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

export const mobileTelemetryRouter = Router({ mergeParams: true });

mobileTelemetryRouter.post(
  '/',
  authenticateUser,
  validateParams(deviceIdParamSchema),
  requireDeviceOwnership,
  telemetryRateLimiter,
  validateBody(mobileTelemetryIngestSchema),
  telemetryController.ingestMobileTelemetry
);

export default router;
