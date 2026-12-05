import { Router } from 'express';
import { automationController } from '../controllers/automation.controller.js';
import { authenticateUser } from '../middleware/authenticate.js';
import { requireDeviceOwnership } from '../middleware/authorize.js';
import { commandRateLimiter } from '../middleware/rateLimiter.js';
import { validateBody, validateParams } from '../middleware/validate.js';
import { deviceIdParamSchema } from '../schemas/device.schema.js';
import {
  createAutomationRuleSchema,
  ruleIdParamSchema,
  updateAutomationRuleSchema,
} from '../schemas/automation.schema.js';
import {
  manualOverrideSchema,
  updateAutomationConfigSchema,
} from '../modules/automation/validators/automation-request.validator.js';

export const deviceAutomationRouter = Router({ mergeParams: true });
deviceAutomationRouter.use(authenticateUser, validateParams(deviceIdParamSchema), requireDeviceOwnership);
deviceAutomationRouter.get('/', automationController.getBundle);
deviceAutomationRouter.put('/', validateBody(updateAutomationConfigSchema), automationController.updateConfig);
deviceAutomationRouter.post('/', validateBody(createAutomationRuleSchema), automationController.create);
deviceAutomationRouter.post('/evaluate', commandRateLimiter, automationController.evaluate);
deviceAutomationRouter.post(
  '/manual-override',
  commandRateLimiter,
  validateBody(manualOverrideSchema),
  automationController.setManualOverride
);
deviceAutomationRouter.delete('/manual-override', automationController.clearManualOverride);
deviceAutomationRouter.get('/status', automationController.getStatus);
deviceAutomationRouter.get('/history', automationController.history);
deviceAutomationRouter.get('/rules', automationController.list);
deviceAutomationRouter.get('/rules/executions', automationController.listExecutions);
deviceAutomationRouter.post('/rules', validateBody(createAutomationRuleSchema), automationController.create);

export const automationRuleRouter = Router();
automationRuleRouter.use(authenticateUser);
automationRuleRouter.patch(
  '/:ruleId',
  validateParams(ruleIdParamSchema),
  validateBody(updateAutomationRuleSchema),
  automationController.update
);
automationRuleRouter.post('/:ruleId/archive', validateParams(ruleIdParamSchema), automationController.archive);
automationRuleRouter.delete('/:ruleId', validateParams(ruleIdParamSchema), automationController.remove);
automationRuleRouter.post('/:ruleId/enable', validateParams(ruleIdParamSchema), automationController.enable);
automationRuleRouter.post('/:ruleId/disable', validateParams(ruleIdParamSchema), automationController.disable);

export default automationRuleRouter;
