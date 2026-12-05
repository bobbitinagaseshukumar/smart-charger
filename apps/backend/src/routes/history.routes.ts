import { Router } from 'express';
import { z } from 'zod';
import { historyController } from '../controllers/history.controller.js';
import { chargingService } from '../services/charging.service.js';
import { automationEngineService } from '../modules/automation/services/automation.service.js';
import { faultMonitorService } from '../modules/monitoring/services/fault-monitor.service.js';
import { safetyPolicyService } from '../modules/monitoring/services/safety-policy.service.js';
import { usbPdNegotiationService } from '../modules/device-cloud/services/usb-pd-negotiation.service.js';
import { chargingProtocolCompatibilityService } from '../modules/device-cloud/services/charging-protocol-compatibility.service.js';
import {
  adaptiveChargingOptimizationService,
  updateOptimizationPreferenceSchema,
} from '../modules/automation/services/adaptive-charging-optimization.service.js';
import {
  acceptPlanSchema,
  cancelPlanSchema,
  generateTariffPlanSchema,
  tariffAwareChargingPlannerService,
} from '../modules/automation/services/tariff-aware-charging-planner.service.js';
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

const faultParamsSchema = deviceIdParamSchema.extend({
  faultId: z.string().uuid('Invalid fault UUID.'),
});

const acknowledgeFaultSchema = z.object({
  investigationStatus: z.enum(['ACKNOWLEDGED', 'INVESTIGATING']).optional(),
  note: z.string().trim().max(400).optional(),
});

const recoveryRequestSchema = z.object({
  physicalInspectionConfirmed: z.boolean().optional(),
  notes: z.string().trim().max(400).optional(),
});

const manualSafetyLockSchema = z.object({
  reason: z.string().trim().min(3).max(400),
});

const usbPdPowerTargetSchema = z.object({
  requestedPowerW: z.coerce.number().min(1).max(240).optional(),
  requestedVoltageV: z.coerce.number().min(3.3).max(48).optional(),
  requestedCurrentA: z.coerce.number().min(0.1).max(5).optional(),
  mode: z.enum(['AUTO', 'FIXED_PDO', 'PPS_APDO', 'EPR_FIXED_PDO', 'EPR_AVS']).optional(),
  requestEpr: z.boolean().optional(),
});

const assessProtocolSchema = z.object({
  requestedProtocolId: z.string().trim().min(2).max(64).optional(),
  requestedPowerW: z.coerce.number().min(1).max(240).optional(),
});

const selectProtocolSchema = z.object({
  protocolId: z.string().trim().min(2).max(64),
  requestedPowerW: z.coerce.number().min(1).max(240).optional(),
});

const assessOptimizationSchema = z.object({
  executeDecision: z.boolean().optional(),
  forceMode: z
    .enum([
      'STANDARD',
      'BATTERY_LONGEVITY',
      'FULL_CHARGE',
      'OVERNIGHT_OPTIMIZATION',
      'SCHEDULE',
      'MANUAL',
    ])
    .optional(),
});

const toggleProfileOptimizationSchema = z.object({
  targetProfileId: z.string().uuid().nullable(),
  enabled: z.boolean(),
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
  '/safety',
  ...guard,
  asyncHandler(async (req, res) => {
    const data = await safetyPolicyService.getDeviceSafetyOverview(req.auth!, req.params.deviceId);
    sendSuccess(res, data, 'Device safety overview retrieved.');
  })
);

router.get(
  '/safety/faults',
  ...guard,
  asyncHandler(async (req, res) => {
    const data = await faultMonitorService.listDeviceFaults(
      req.auth!,
      req.params.deviceId,
      req.query as Record<string, unknown>
    );
    sendSuccess(res, data, 'Device fault history retrieved.');
  })
);

router.get(
  '/safety/faults/:faultId',
  authenticateUser,
  validateParams(faultParamsSchema),
  requireDeviceOwnership,
  asyncHandler(async (req, res) => {
    const data = await faultMonitorService.getFaultDetail(
      req.auth!,
      req.params.deviceId,
      req.params.faultId
    );
    sendSuccess(res, data, 'Fault detail retrieved.');
  })
);

router.post(
  '/safety/faults/:faultId/acknowledge',
  authenticateUser,
  validateParams(faultParamsSchema),
  requireDeviceOwnership,
  validateBody(acknowledgeFaultSchema),
  asyncHandler(async (req, res) => {
    const data = await faultMonitorService.acknowledgeFault(
      req.auth!,
      req.params.deviceId,
      req.params.faultId,
      req.body
    );
    sendSuccess(res, data, 'Fault acknowledged; safety protections remain active.');
  })
);

router.get(
  '/safety/recovery-eligibility',
  ...guard,
  asyncHandler(async (req, res) => {
    const data = await safetyPolicyService.evaluateRecoveryEligibility(req.params.deviceId);
    sendSuccess(res, data, 'Recovery eligibility evaluated.');
  })
);

router.post(
  '/safety/recover',
  ...guard,
  commandRateLimiter,
  validateBody(recoveryRequestSchema),
  asyncHandler(async (req, res) => {
    const data = await safetyPolicyService.requestSafetyRecovery(
      req.auth!,
      req.params.deviceId,
      req.body
    );
    sendSuccess(res, data, 'Safety lock released cleanly; charging remains OFF until a new validated request.');
  })
);

router.post(
  '/safety/lock',
  ...guard,
  commandRateLimiter,
  validateBody(manualSafetyLockSchema),
  asyncHandler(async (req, res) => {
    const data = await safetyPolicyService.activateManualSafetyLock(
      req.auth!,
      req.params.deviceId,
      req.body.reason
    );
    sendSuccess(res, data, 'Manual safety lock activated.');
  })
);

router.get(
  '/usb-pd/capabilities',
  ...guard,
  asyncHandler(async (req, res) => {
    const data = await usbPdNegotiationService.getDeviceCapabilitiesOverview(
      req.auth!,
      req.params.deviceId
    );
    sendSuccess(res, data, 'USB-PD capability overview retrieved.');
  })
);

router.get(
  '/usb-pd/contract',
  ...guard,
  asyncHandler(async (req, res) => {
    const data = await usbPdNegotiationService.getCurrentContract(req.auth!, req.params.deviceId);
    sendSuccess(res, data, 'Current USB-PD contract retrieved.');
  })
);

router.get(
  '/usb-pd/negotiations',
  ...guard,
  asyncHandler(async (req, res) => {
    const data = await usbPdNegotiationService.listNegotiationHistory(
      req.auth!,
      req.params.deviceId,
      req.query as Record<string, unknown>
    );
    sendSuccess(res, data, 'USB-PD negotiation history retrieved.');
  })
);

router.post(
  '/usb-pd/power-target',
  ...guard,
  commandRateLimiter,
  validateBody(usbPdPowerTargetSchema),
  asyncHandler(async (req, res) => {
    const data = await usbPdNegotiationService.requestPowerTarget(
      req.auth!,
      req.params.deviceId,
      req.body
    );
    sendSuccess(res, data, 'Power target evaluated against verified USB-PD component limits.');
  })
);

router.get(
  '/usb-pd/power-limit',
  ...guard,
  asyncHandler(async (req, res) => {
    const reqW =
      req.query.requestedPowerW !== undefined ? Number(req.query.requestedPowerW) : undefined;
    const data = await usbPdNegotiationService.getPowerLimitExplanation(
      req.auth!,
      req.params.deviceId,
      Number.isFinite(reqW) ? reqW : undefined
    );
    sendSuccess(res, data, 'Authoritative USB-PD power limit calculated.');
  })
);

router.get(
  '/protocols/compatibility',
  ...guard,
  asyncHandler(async (req, res) => {
    const data = await chargingProtocolCompatibilityService.getCompatibilityOverview(
      req.auth!,
      req.params.deviceId
    );
    sendSuccess(res, data, 'Protocol compatibility matrix retrieved.');
  })
);

router.post(
  '/protocols/assess',
  ...guard,
  commandRateLimiter,
  validateBody(assessProtocolSchema),
  asyncHandler(async (req, res) => {
    const data = await chargingProtocolCompatibilityService.evaluateCompatibility({
      deviceId: req.params.deviceId,
      requestedProtocolId: req.body.requestedProtocolId ?? null,
      requestedPowerW: req.body.requestedPowerW ?? null,
      persistSnapshot: true,
    });
    sendSuccess(res, data, 'Protocol compatibility assessed.');
  })
);

router.post(
  '/protocols/select',
  ...guard,
  commandRateLimiter,
  validateBody(selectProtocolSchema),
  asyncHandler(async (req, res) => {
    const data = await chargingProtocolCompatibilityService.requestProtocolSelection(
      req.auth!,
      req.params.deviceId,
      req.body
    );
    sendSuccess(
      res,
      data,
      data.fallbackActivated
        ? `Safe fallback activated: ${data.fallbackReason ?? data.selectedProtocolId}`
        : `Protocol selection applied: ${data.selectedProtocolId}`
    );
  })
);

router.get(
  '/protocols/fallback-history',
  ...guard,
  asyncHandler(async (req, res) => {
    const data = await chargingProtocolCompatibilityService.listFallbackHistory(
      req.auth!,
      req.params.deviceId,
      req.query as Record<string, unknown>
    );
    sendSuccess(res, data, 'Protocol fallback history retrieved.');
  })
);

router.get(
  '/optimization/overview',
  ...guard,
  asyncHandler(async (req, res) => {
    const data = await adaptiveChargingOptimizationService.getOverview(
      req.auth!,
      req.params.deviceId
    );
    sendSuccess(res, data, 'Charging optimization overview retrieved.');
  })
);

router.put(
  '/optimization/preferences',
  ...guard,
  commandRateLimiter,
  validateBody(updateOptimizationPreferenceSchema),
  asyncHandler(async (req, res) => {
    const data = await adaptiveChargingOptimizationService.updatePreferences(
      req.auth!,
      req.params.deviceId,
      req.body
    );
    sendSuccess(res, data, 'Charging optimization preferences updated.');
  })
);

router.post(
  '/optimization/assess',
  ...guard,
  commandRateLimiter,
  validateBody(assessOptimizationSchema),
  asyncHandler(async (req, res) => {
    const resEval = await adaptiveChargingOptimizationService.evaluateOptimizationForDevice({
      deviceId: req.params.deviceId,
      ownerId: req.auth!.userId,
      forceMode: req.body.forceMode,
      executeDecision: Boolean(req.body.executeDecision),
      persistArtifacts: true,
    });
    sendSuccess(res, resEval.overview.decision, 'Adaptive optimization plan evaluated.');
  })
);

router.get(
  '/optimization/decisions',
  ...guard,
  asyncHandler(async (req, res) => {
    const data = await adaptiveChargingOptimizationService.listDecisions(
      req.auth!,
      req.params.deviceId,
      req.query as Record<string, unknown>
    );
    sendSuccess(res, data, 'Optimization decision history retrieved.');
  })
);

router.get(
  '/optimization/rate-estimate',
  ...guard,
  asyncHandler(async (req, res) => {
    const overview = await adaptiveChargingOptimizationService.getOverview(
      req.auth!,
      req.params.deviceId
    );
    sendSuccess(res, overview.rateEstimate, 'Charging rate estimate computed.');
  })
);

router.get(
  '/optimization/insights',
  ...guard,
  asyncHandler(async (req, res) => {
    const overview = await adaptiveChargingOptimizationService.getOverview(
      req.auth!,
      req.params.deviceId
    );
    sendSuccess(
      res,
      {
        insights: overview.insights,
        healthAndCycleDisclaimer: overview.healthAndCycleDisclaimer,
      },
      'Battery longevity insights generated.'
    );
  })
);

router.post(
  '/optimization/profile-toggle',
  ...guard,
  commandRateLimiter,
  validateBody(toggleProfileOptimizationSchema),
  asyncHandler(async (req, res) => {
    const data = await adaptiveChargingOptimizationService.setProfileOptimizationEnabled(
      req.auth!,
      req.params.deviceId,
      req.body
    );
    sendSuccess(res, data, 'Target profile optimization setting updated.');
  })
);

const planParamsSchema = deviceIdParamSchema.extend({
  planId: z.string().uuid('Invalid charging plan UUID.'),
});

router.post(
  '/charging-plans/generate',
  ...guard,
  commandRateLimiter,
  validateBody(generateTariffPlanSchema),
  asyncHandler(async (req, res) => {
    const data = await tariffAwareChargingPlannerService.generatePlan(
      req.auth!,
      req.params.deviceId,
      req.body
    );
    sendSuccess(res, data, 'Tariff-aware charging plan generated.', 201);
  })
);

router.get(
  '/charging-plans',
  ...guard,
  asyncHandler(async (req, res) => {
    const limit = req.query.limit ? Number(req.query.limit) : 20;
    const data = await tariffAwareChargingPlannerService.listPlans(
      req.auth!,
      req.params.deviceId,
      Number.isFinite(limit) ? limit : 20
    );
    sendSuccess(res, data, 'Charging plans retrieved.');
  })
);

router.get(
  '/charging-plans/:planId',
  authenticateUser,
  validateParams(planParamsSchema),
  requireDeviceOwnership,
  asyncHandler(async (req, res) => {
    const data = await tariffAwareChargingPlannerService.getPlanDetail(
      req.auth!,
      req.params.deviceId,
      req.params.planId
    );
    sendSuccess(res, data, 'Charging plan details retrieved.');
  })
);

router.post(
  '/charging-plans/:planId/accept',
  authenticateUser,
  validateParams(planParamsSchema),
  requireDeviceOwnership,
  commandRateLimiter,
  validateBody(acceptPlanSchema),
  asyncHandler(async (req, res) => {
    const data = await tariffAwareChargingPlannerService.acceptPlan(
      req.auth!,
      req.params.deviceId,
      req.params.planId,
      req.body
    );
    sendSuccess(res, data, 'Charging plan accepted and linked to device schedule.');
  })
);

router.post(
  '/charging-plans/:planId/cancel',
  authenticateUser,
  validateParams(planParamsSchema),
  requireDeviceOwnership,
  commandRateLimiter,
  validateBody(cancelPlanSchema),
  asyncHandler(async (req, res) => {
    const data = await tariffAwareChargingPlannerService.cancelPlan(
      req.auth!,
      req.params.deviceId,
      req.params.planId,
      req.body.reason
    );
    sendSuccess(res, data, 'Charging plan cancelled.');
  })
);

router.post(
  '/charging-plans/:planId/refresh',
  authenticateUser,
  validateParams(planParamsSchema),
  requireDeviceOwnership,
  commandRateLimiter,
  asyncHandler(async (req, res) => {
    const data = await tariffAwareChargingPlannerService.refreshPlan(
      req.auth!,
      req.params.deviceId,
      req.params.planId
    );
    sendSuccess(res, data, 'Charging plan refreshed with latest tariff and telemetry state.');
  })
);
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
