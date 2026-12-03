import { Router } from 'express';
import { z } from 'zod';
import { authenticateUser } from '../middleware/authenticate.js';
import { validateQuery } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import { analyticsService } from '../modules/analytics/services/analytics.service.js';
import { chargingHistoryService } from '../modules/charging-history/services/charging-history.service.js';
import { reportGenerationService } from '../modules/analytics/services/report-generation.service.js';

const analyticsFilterSchema = z.object({
  deviceId: z.string().uuid().optional(),
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
  granularity: z.enum(['daily', 'weekly', 'monthly']).optional(),
});

const reportQuerySchema = z.object({
  deviceId: z.string().uuid().optional(),
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
  timezone: z.string().trim().max(64).optional(),
  format: z.enum(['csv', 'json']).optional(),
  limit: z.coerce.number().int().min(1).max(2000).optional(),
});

export const analyticsRouter = Router();
analyticsRouter.use(authenticateUser);

analyticsRouter.get(
  '/overview',
  validateQuery(analyticsFilterSchema),
  asyncHandler(async (req, res) => {
    const data = await analyticsService.getOverview(req.auth!, {
      deviceId: typeof req.query.deviceId === 'string' ? req.query.deviceId : undefined,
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
      from: typeof req.query.from === 'string' ? req.query.from : undefined,
      to: typeof req.query.to === 'string' ? req.query.to : undefined,
    });
    sendSuccess(res, data, 'Device analytics computed.');
  })
);

export const reportsRouter = Router();
reportsRouter.use(authenticateUser);

reportsRouter.get(
  '/charging-history',
  validateQuery(reportQuerySchema),
  asyncHandler(async (req, res) => {
    const result = await reportGenerationService.exportChargingHistory(req.auth!, {
      deviceId: typeof req.query.deviceId === 'string' ? req.query.deviceId : undefined,
      from: typeof req.query.from === 'string' ? req.query.from : undefined,
      to: typeof req.query.to === 'string' ? req.query.to : undefined,
      timezone: typeof req.query.timezone === 'string' ? req.query.timezone : 'UTC',
      format: req.query.format === 'csv' ? 'csv' : 'json',
      limit: req.query.limit ? Number(req.query.limit) : undefined,
    });

    if (result.format === 'csv') {
      res.setHeader('Content-Type', result.contentType);
      res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
      res.status(200).send(result.body);
      return;
    }

    sendSuccess(res, result, 'Charging history report exported.');
  })
);

reportsRouter.get(
  '/fault-history',
  validateQuery(reportQuerySchema),
  asyncHandler(async (req, res) => {
    const result = await reportGenerationService.exportFaultHistory(req.auth!, {
      deviceId: typeof req.query.deviceId === 'string' ? req.query.deviceId : undefined,
      from: typeof req.query.from === 'string' ? req.query.from : undefined,
      to: typeof req.query.to === 'string' ? req.query.to : undefined,
      timezone: typeof req.query.timezone === 'string' ? req.query.timezone : 'UTC',
      format: req.query.format === 'csv' ? 'csv' : 'json',
      limit: req.query.limit ? Number(req.query.limit) : undefined,
    });

    if (result.format === 'csv') {
      res.setHeader('Content-Type', result.contentType);
      res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
      res.status(200).send(result.body);
      return;
    }

    sendSuccess(res, result, 'Fault history report exported.');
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
