import { Router, type Response } from 'express';
import { z } from 'zod';
import { authenticateUser } from '../middleware/authenticate.js';
import { commandRateLimiter } from '../middleware/rateLimiter.js';
import { validateBody, validateParams, validateQuery } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import { analyticsService } from '../modules/analytics/services/analytics.service.js';
import { chargingHistoryService } from '../modules/charging-history/services/charging-history.service.js';
import { reportGenerationService } from '../modules/analytics/services/report-generation.service.js';
import { summaryReportService } from '../modules/notifications/services/summary-report.service.js';
import {
  ENERGY_COST_DISCLAIMER,
  energyConsumptionAnalyticsService,
} from '../modules/analytics/services/energy-consumption-analytics.service.js';
import {
  chargingCostCalculationService,
  createTariffProfileSchema,
  updateTariffProfileSchema,
} from '../modules/analytics/services/charging-cost-calculation.service.js';

const analyticsFilterSchema = z.object({
  deviceId: z.string().uuid().optional(),
  roomId: z.string().uuid().optional(),
  groupId: z.string().uuid().optional(),
  timezone: z.string().trim().max(64).optional(),
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
  granularity: z.enum(['daily', 'weekly', 'monthly']).optional(),
  limit: z.coerce.number().int().min(1).max(1000).optional(),
});

const reportQuerySchema = z.object({
  deviceId: z.string().uuid().optional(),
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
  timezone: z.string().trim().max(64).optional(),
  format: z.enum(['csv', 'json', 'pdf']).optional(),
  limit: z.coerce.number().int().min(1).max(2000).optional(),
});

const sessionDetailParamSchema = z.object({
  deviceId: z.string().uuid('Invalid device UUID.'),
  sessionId: z.string().uuid('Invalid session UUID.'),
});

const reportSettingsSchema = z.object({
  reportFrequency: z.enum(['none', 'daily', 'weekly', 'monthly']).optional(),
  dailySummaryEnabled: z.boolean().optional(),
  weeklySummaryEnabled: z.boolean().optional(),
  monthlySummaryEnabled: z.boolean().optional(),
  reportDeliveryEmail: z.string().email().nullable().optional(),
  reportTimezone: z.string().trim().min(1).max(64).optional(),
  reportDeviceId: z.string().uuid().nullable().optional(),
  electricityRatePerKwh: z.coerce.number().min(0).max(1000).nullable().optional(),
  electricityCurrency: z.string().trim().min(3).max(8).optional(),
});

const triggerReportSchema = z.object({
  period: z.enum(['daily', 'weekly', 'monthly']).default('monthly'),
  deviceId: z.string().uuid().nullable().optional(),
  force: z.boolean().optional(),
});

function sendExportResponse(
  res: Response,
  result:
    | { format: 'csv'; filename: string; contentType: string; body: string }
    | { format: 'pdf'; filename: string; contentType: string; body: Buffer }
    | { format: 'json'; [key: string]: unknown },
  jsonMessage: string
) {
  if (result.format === 'csv' || result.format === 'pdf') {
    res.setHeader('Content-Type', result.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
    res.status(200).send(result.body);
    return;
  }
  sendSuccess(res, result, jsonMessage);
}

export const analyticsRouter = Router();
analyticsRouter.use(authenticateUser);

analyticsRouter.get(
  '/overview',
  validateQuery(analyticsFilterSchema),
  asyncHandler(async (req, res) => {
    const data = await analyticsService.getOverview(req.auth!, {
      deviceId: typeof req.query.deviceId === 'string' ? req.query.deviceId : undefined,
      roomId: typeof req.query.roomId === 'string' ? req.query.roomId : undefined,
      groupId: typeof req.query.groupId === 'string' ? req.query.groupId : undefined,
      timezone: typeof req.query.timezone === 'string' ? req.query.timezone : undefined,
      from: typeof req.query.from === 'string' ? req.query.from : undefined,
      to: typeof req.query.to === 'string' ? req.query.to : undefined,
    });
    sendSuccess(res, data, 'Analytics overview computed.');
  })
);

analyticsRouter.get(
  '/charging-trends',
  validateQuery(analyticsFilterSchema),
  asyncHandler(async (req, res) => {
    const data = await analyticsService.getChargingTrends(req.auth!, {
      granularity:
        req.query.granularity === 'weekly' || req.query.granularity === 'monthly'
          ? req.query.granularity
          : 'daily',
      deviceId: typeof req.query.deviceId === 'string' ? req.query.deviceId : undefined,
      roomId: typeof req.query.roomId === 'string' ? req.query.roomId : undefined,
      groupId: typeof req.query.groupId === 'string' ? req.query.groupId : undefined,
      timezone: typeof req.query.timezone === 'string' ? req.query.timezone : undefined,
      from: typeof req.query.from === 'string' ? req.query.from : undefined,
      to: typeof req.query.to === 'string' ? req.query.to : undefined,
    });
    sendSuccess(res, data, 'Charging trends computed.');
  })
);

analyticsRouter.get(
  '/automation',
  validateQuery(analyticsFilterSchema),
  asyncHandler(async (req, res) => {
    const data = await analyticsService.getAutomationAnalytics(req.auth!, {
      deviceId: typeof req.query.deviceId === 'string' ? req.query.deviceId : undefined,
      from: typeof req.query.from === 'string' ? req.query.from : undefined,
      to: typeof req.query.to === 'string' ? req.query.to : undefined,
    });
    sendSuccess(res, data, 'Automation analytics computed.');
  })
);

analyticsRouter.get(
  '/devices',
  validateQuery(analyticsFilterSchema),
  asyncHandler(async (req, res) => {
    const data = await analyticsService.getDeviceAnalytics(req.auth!, {
      deviceId: typeof req.query.deviceId === 'string' ? req.query.deviceId : undefined,
      roomId: typeof req.query.roomId === 'string' ? req.query.roomId : undefined,
      groupId: typeof req.query.groupId === 'string' ? req.query.groupId : undefined,
      timezone: typeof req.query.timezone === 'string' ? req.query.timezone : undefined,
      from: typeof req.query.from === 'string' ? req.query.from : undefined,
      to: typeof req.query.to === 'string' ? req.query.to : undefined,
    });
    sendSuccess(res, data, 'Device analytics computed.');
  })
);

analyticsRouter.get(
  '/electrical',
  validateQuery(analyticsFilterSchema),
  asyncHandler(async (req, res) => {
    const data = await analyticsService.getElectricalAnalytics(req.auth!, {
      deviceId: typeof req.query.deviceId === 'string' ? req.query.deviceId : undefined,
      timezone: typeof req.query.timezone === 'string' ? req.query.timezone : undefined,
      from: typeof req.query.from === 'string' ? req.query.from : undefined,
      to: typeof req.query.to === 'string' ? req.query.to : undefined,
      limit: req.query.limit ? Number(req.query.limit) : undefined,
    });
    sendSuccess(res, data, 'Electrical telemetry analytics computed.');
  })
);

analyticsRouter.get(
  '/sessions',
  asyncHandler(async (req, res) => {
    const deviceId = typeof req.query.deviceId === 'string' ? req.query.deviceId : undefined;
    const data = await chargingHistoryService.listDeviceSessions(req.auth!, deviceId, req.query);
    sendSuccess(res, data, 'Charging sessions retrieved.');
  })
);

analyticsRouter.get(
  '/sessions/:deviceId/:sessionId',
  validateParams(sessionDetailParamSchema),
  asyncHandler(async (req, res) => {
    const data = await chargingHistoryService.getSessionDetail(
      req.auth!,
      req.params.deviceId,
      req.params.sessionId
    );
    sendSuccess(res, data, 'Charging session details retrieved.');
  })
);

analyticsRouter.get(
  '/report-settings',
  asyncHandler(async (req, res) => {
    const data = await analyticsService.getReportSettings(req.auth!);
    sendSuccess(res, data, 'Report & electricity settings retrieved.');
  })
);

analyticsRouter.put(
  '/report-settings',
  validateBody(reportSettingsSchema),
  asyncHandler(async (req, res) => {
    const data = await analyticsService.updateReportSettings(req.auth!, req.body);
    sendSuccess(res, data, 'Report & electricity settings updated.');
  })
);

analyticsRouter.post(
  '/reports/trigger',
  commandRateLimiter,
  validateBody(triggerReportSchema),
  asyncHandler(async (req, res) => {
    const data = await summaryReportService.sendUserActivitySummary(
      req.auth!,
      req.body.period,
      req.body.deviceId ?? null,
      { force: Boolean(req.body.force) }
    );
    sendSuccess(res, data, 'Scheduled charging summary report processed.');
  })
);

analyticsRouter.get(
  '/energy/dashboard',
  validateQuery(analyticsFilterSchema),
  asyncHandler(async (req, res) => {
    const data = await energyConsumptionAnalyticsService.getDashboardOverview(req.auth!, {
      deviceId: typeof req.query.deviceId === 'string' ? req.query.deviceId : undefined,
      from: typeof req.query.from === 'string' ? req.query.from : undefined,
      to: typeof req.query.to === 'string' ? req.query.to : undefined,
      timezone: typeof req.query.timezone === 'string' ? req.query.timezone : undefined,
    });
    sendSuccess(res, data, 'Energy consumption & cost dashboard retrieved.');
  })
);

analyticsRouter.get(
  '/energy/sessions/:sessionId',
  validateParams(z.object({ sessionId: z.string().uuid('Invalid session UUID.') })),
  asyncHandler(async (req, res) => {
    const data = await energyConsumptionAnalyticsService.getSessionBreakdown(
      req.auth!,
      req.params.sessionId
    );
    sendSuccess(res, data, 'Session energy & cost breakdown retrieved.');
  })
);

analyticsRouter.get(
  '/energy/consumption',
  validateQuery(
    analyticsFilterSchema.extend({
      granularity: z.enum(['daily', 'weekly', 'monthly', 'yearly']).optional(),
    })
  ),
  asyncHandler(async (req, res) => {
    const gran =
      req.query.granularity === 'weekly' ||
      req.query.granularity === 'monthly' ||
      req.query.granularity === 'yearly'
        ? req.query.granularity
        : 'daily';
    const ov = await energyConsumptionAnalyticsService.getDashboardOverview(req.auth!, {
      deviceId: typeof req.query.deviceId === 'string' ? req.query.deviceId : undefined,
      from: typeof req.query.from === 'string' ? req.query.from : undefined,
      to: typeof req.query.to === 'string' ? req.query.to : undefined,
      timezone: typeof req.query.timezone === 'string' ? req.query.timezone : undefined,
    });
    const buckets =
      gran === 'weekly'
        ? ov.weeklyBuckets
        : gran === 'monthly'
        ? ov.monthlyBuckets
        : gran === 'yearly'
        ? ov.yearlyBuckets
        : ov.dailyBuckets;
    sendSuccess(
      res,
      { granularity: gran, buckets, missingDataExplanation: ov.missingDataExplanation },
      'Energy consumption aggregates computed.'
    );
  })
);

analyticsRouter.get(
  '/energy/tariffs',
  asyncHandler(async (req, res) => {
    const data = await chargingCostCalculationService.listTariffs(req.auth!);
    sendSuccess(res, data, 'Electricity tariff profiles retrieved.');
  })
);

analyticsRouter.post(
  '/energy/tariffs',
  commandRateLimiter,
  validateBody(createTariffProfileSchema),
  asyncHandler(async (req, res) => {
    const data = await chargingCostCalculationService.createTariff(req.auth!, req.body);
    sendSuccess(res, data, 'Electricity tariff profile created.', 201);
  })
);

analyticsRouter.put(
  '/energy/tariffs/:tariffId',
  commandRateLimiter,
  validateParams(z.object({ tariffId: z.string().uuid('Invalid tariff UUID.') })),
  validateBody(updateTariffProfileSchema),
  asyncHandler(async (req, res) => {
    const data = await chargingCostCalculationService.updateTariff(
      req.auth!,
      req.params.tariffId,
      req.body
    );
    sendSuccess(res, data, 'Electricity tariff profile updated.');
  })
);

analyticsRouter.get(
  '/energy/cost-reports',
  validateQuery(analyticsFilterSchema),
  asyncHandler(async (req, res) => {
    const ov = await energyConsumptionAnalyticsService.getDashboardOverview(req.auth!, {
      deviceId: typeof req.query.deviceId === 'string' ? req.query.deviceId : undefined,
      from: typeof req.query.from === 'string' ? req.query.from : undefined,
      to: typeof req.query.to === 'string' ? req.query.to : undefined,
      timezone: typeof req.query.timezone === 'string' ? req.query.timezone : undefined,
    });
    const limit = req.query.limit ? Number(req.query.limit) : 30;
    sendSuccess(
      res,
      { items: ov.recentSessionCosts.slice(0, limit), disclaimer: ENERGY_COST_DISCLAIMER },
      'Charging cost reports retrieved.'
    );
  })
);

analyticsRouter.get(
  '/energy/insights',
  validateQuery(analyticsFilterSchema),
  asyncHandler(async (req, res) => {
    const ov = await energyConsumptionAnalyticsService.getDashboardOverview(req.auth!, {
      deviceId: typeof req.query.deviceId === 'string' ? req.query.deviceId : undefined,
    });
    sendSuccess(
      res,
      { insights: ov.insights, disclaimer: ENERGY_COST_DISCLAIMER },
      'Energy saving insights generated.'
    );
  })
);

export const reportsRouter = Router();
reportsRouter.use(authenticateUser);

const parseReportOpts = (req: { query: Record<string, unknown> }) => ({
  deviceId: typeof req.query.deviceId === 'string' ? req.query.deviceId : undefined,
  from: typeof req.query.from === 'string' ? req.query.from : undefined,
  to: typeof req.query.to === 'string' ? req.query.to : undefined,
  timezone: typeof req.query.timezone === 'string' ? req.query.timezone : 'UTC',
  format:
    req.query.format === 'csv' || req.query.format === 'pdf'
      ? (req.query.format as 'csv' | 'pdf')
      : ('json' as const),
  limit: req.query.limit ? Number(req.query.limit) : undefined,
});

reportsRouter.get(
  '/charging-history',
  commandRateLimiter,
  validateQuery(reportQuerySchema),
  asyncHandler(async (req, res) => {
    const result = await reportGenerationService.exportChargingHistory(req.auth!, parseReportOpts(req));
    sendExportResponse(res, result, 'Charging history report exported.');
  })
);

reportsRouter.get(
  '/energy-measurements',
  commandRateLimiter,
  validateQuery(reportQuerySchema),
  asyncHandler(async (req, res) => {
    const result = await reportGenerationService.exportEnergyMeasurements(req.auth!, parseReportOpts(req));
    sendExportResponse(res, result, 'Energy measurements report exported.');
  })
);

reportsRouter.get(
  '/automation-history',
  commandRateLimiter,
  validateQuery(reportQuerySchema),
  asyncHandler(async (req, res) => {
    const result = await reportGenerationService.exportAutomationHistory(req.auth!, parseReportOpts(req));
    sendExportResponse(res, result, 'Automation history report exported.');
  })
);

reportsRouter.get(
  '/fault-history',
  commandRateLimiter,
  validateQuery(reportQuerySchema),
  asyncHandler(async (req, res) => {
    const result = await reportGenerationService.exportFaultHistory(req.auth!, parseReportOpts(req));
    sendExportResponse(res, result, 'Fault history report exported.');
  })
);

reportsRouter.get(
  '/energy-costs',
  commandRateLimiter,
  validateQuery(reportQuerySchema),
  asyncHandler(async (req, res) => {
    const result = await reportGenerationService.exportEnergyCostReport(req.auth!, parseReportOpts(req));
    sendExportResponse(res, result, 'Energy consumption & estimated cost report exported.');
  })
);

export const globalHistoryRouter = Router();
globalHistoryRouter.use(authenticateUser);
globalHistoryRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const deviceId = typeof req.query.deviceId === 'string' ? req.query.deviceId : undefined;
    const data = await chargingHistoryService.listDeviceSessions(req.auth!, deviceId, req.query);
    sendSuccess(res, data, 'Account charging history retrieved.');
  })
);
