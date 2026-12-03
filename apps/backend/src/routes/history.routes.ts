import { Router } from 'express';
import { z } from 'zod';
import { historyController } from '../controllers/history.controller.js';
import { chargingService } from '../services/charging.service.js';
import { automationEngineService } from '../modules/automation/services/automation.service.js';
import { authenticateUser } from '../middleware/authenticate.js';
import { requireDeviceOwnership } from '../middleware/authorize.js';
import { commandRateLimiter } from '../middleware/rateLimiter.js';
import { validateBody, validateParams } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import { deviceIdParamSchema } from '../schemas/device.schema.js';

const sessionParamsSchema = deviceIdParamSchema.extend({
  sessionId: z.string().uuid('Invalid session UUID.'),
});

const clientCommandSchema = z.object({
  commandType: z.enum(['POWER_ON', 'POWER_OFF', 'SET_MODE', 'SET_AUTO_MODE']),
  mode: z.string().optional(),
  durationMinutes: z.number().int().min(1).max(720).optional(),
  commandIdentifier: z.string().trim().min(4).max(128).optional(),
});

const router = Router({ mergeParams: true });
const guard = [authenticateUser, validateParams(deviceIdParamSchema), requireDeviceOwnership];

router.get('/history', ...guard, historyController.history);
router.get('/charging-history', ...guard, historyController.history);
router.get('/sessions', ...guard, historyController.sessions);
router.get(
  '/charging-sessions/:sessionId',
  authenticateUser,
  validateParams(sessionParamsSchema),
  requireDeviceOwnership,
  historyController.sessionDetail
);
router.get('/events', ...guard, historyController.events);
router.get('/health', ...guard, historyController.health);
router.get('/telemetry-history', ...guard, historyController.telemetryHistory);
router.get('/faults', ...guard, historyController.faults);
router.get(
  '/rules',
  ...guard,
  asyncHandler(async (req, res) => {
    const bundle = await automationEngineService.getAutomationBundle(req.auth!, req.params.deviceId);
    const cfg = bundle.configuration;
    sendSuccess(
      res,
      cfg
        ? {
            deviceId: req.params.deviceId,
            mode: cfg.charging_mode,
            startPercent: cfg.start_percentage,
            stopPercent: cfg.stop_percentage,
            durationMinutes: cfg.duration_minutes,
            autoRevertToAuto: cfg.auto_revert_to_auto,
            maxContinuousOnSec: 14400,
            staleTelemetryTimeoutSec: 900,
            ruleVersion: cfg.configuration_version,
            updatedAt: cfg.updated_at,
          }
        : null,
      'Charging rule retrieved.'
    );
  })
);
router.post(
  '/commands',
  ...guard,
  commandRateLimiter,
  validateBody(clientCommandSchema),
  asyncHandler(async (req, res) => {
    const mappedType =
      req.body.commandType === 'SET_MODE' ? 'SET_AUTO_MODE' : req.body.commandType;
    const result = await chargingService.dispatchCommand(req.auth!, req.params.deviceId, {
      commandType: mappedType,
      commandIdentifier: req.body.commandIdentifier,
      commandPayload: {
        ...(req.body.mode ? { mode: req.body.mode } : {}),
        ...(req.body.durationMinutes ? { duration_minutes: req.body.durationMinutes } : {}),
      },
    });
    sendSuccess(
      res,
      {
        commandId: result.commandId,
        deviceId: result.deviceId,
        status: result.status,
        confirmedRelayState: null,
        stateSeq: null,
        acknowledgedAt: result.acknowledgedAt,
        message: result.message,
      },
      result.message,
      202
    );
  })
);

export default router;
