import { Router } from 'express';
import { chargingController } from '../controllers/charging.controller.js';
import { authenticateUser } from '../middleware/authenticate.js';
import { requireDeviceOwnership } from '../middleware/authorize.js';
import { commandRateLimiter } from '../middleware/rateLimiter.js';
import { validateBody, validateParams } from '../middleware/validate.js';
import { deviceIdParamSchema } from '../schemas/device.schema.js';
import {
  chargingCommandBodySchema,
  updateChargingConfigurationSchema,
} from '../schemas/charging.schema.js';
import { startDurationChargingSchema } from '../modules/automation/validators/automation-request.validator.js';

const router = Router({ mergeParams: true });

router.use(authenticateUser, validateParams(deviceIdParamSchema), requireDeviceOwnership);

router.get('/', chargingController.getSummary);
router.post('/on', commandRateLimiter, validateBody(chargingCommandBodySchema), chargingController.turnOn);
router.post('/off', commandRateLimiter, validateBody(chargingCommandBodySchema), chargingController.turnOff);
router.post('/auto', commandRateLimiter, validateBody(chargingCommandBodySchema), chargingController.setAuto);
router.put(
  '/configuration',
  validateBody(updateChargingConfigurationSchema),
  chargingController.updateConfiguration
);
router.post(
  '/duration',
  commandRateLimiter,
  validateBody(startDurationChargingSchema),
  chargingController.startDuration
);
router.delete('/duration', commandRateLimiter, chargingController.cancelDuration);

export default router;
