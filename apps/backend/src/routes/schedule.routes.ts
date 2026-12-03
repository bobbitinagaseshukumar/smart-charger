import { Router } from 'express';
import { scheduleController } from '../controllers/schedule.controller.js';
import { authenticateUser } from '../middleware/authenticate.js';
import { requireDeviceOwnership } from '../middleware/authorize.js';
import { validateBody, validateParams } from '../middleware/validate.js';
import { deviceIdParamSchema } from '../schemas/device.schema.js';
import {
  createScheduleSchema,
  scheduleIdParamSchema,
  updateScheduleSchema,
} from '../schemas/schedule.schema.js';
import { upsertScheduleSchema } from '../modules/automation/validators/automation-request.validator.js';

export const deviceScheduleRouter = Router({ mergeParams: true });
deviceScheduleRouter.use(authenticateUser, validateParams(deviceIdParamSchema), requireDeviceOwnership);
deviceScheduleRouter.get('/', scheduleController.list);
deviceScheduleRouter.post('/', validateBody(upsertScheduleSchema), scheduleController.create);
deviceScheduleRouter.put(
  '/:scheduleId',
  validateParams(scheduleIdParamSchema),
  validateBody(upsertScheduleSchema),
  scheduleController.replace
);
deviceScheduleRouter.patch(
  '/:scheduleId',
  validateParams(scheduleIdParamSchema),
  validateBody(updateScheduleSchema),
  scheduleController.update
);
deviceScheduleRouter.delete(
  '/:scheduleId',
  validateParams(scheduleIdParamSchema),
  scheduleController.remove
);

export const scheduleItemRouter = Router();
scheduleItemRouter.use(authenticateUser);
scheduleItemRouter.patch(
  '/:scheduleId',
  validateParams(scheduleIdParamSchema),
  validateBody(updateScheduleSchema),
  scheduleController.update
);
scheduleItemRouter.delete('/:scheduleId', validateParams(scheduleIdParamSchema), scheduleController.remove);

// Keep createScheduleSchema referenced cleanly for backward-compatible schema imports
export { createScheduleSchema };
export default scheduleItemRouter;
