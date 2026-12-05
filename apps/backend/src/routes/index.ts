import { Router } from 'express';
import { getEnv } from '../config/env.js';
import { checkDatabaseConnectivity } from '../config/supabase.js';
import { checkPostgresConnectivity } from '../config/postgres.js';
import { mqttClientManager } from '../integrations/mqtt/mqtt.client.js';
import { websocketGateway } from '../integrations/websocket/websocket.server.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { operationalMetrics } from '../utils/operationalMetrics.js';
import authRoutes from './auth.routes.js';
import userRoutes from './user.routes.js';
import deviceRoutes from './device.routes.js';
import { deviceGroupsRouter, roomsRouter } from './organization.routes.js';
import pairingRoutes from './pairing.routes.js';
import chargingRoutes from './charging.routes.js';
import automationRuleRouter, { deviceAutomationRouter } from './automation.routes.js';
import scheduleItemRouter, { deviceScheduleRouter } from './schedule.routes.js';
import historyRoutes from './history.routes.js';
import notificationRoutes, { preferencesSchema } from './notification.routes.js';
import telemetryRoutes, { mobileTelemetryRouter } from './telemetry.routes.js';
import { deviceFirmwareRouter, firmwarePublicRouter } from './firmware.routes.js';
import { analyticsRouter, globalHistoryRouter, reportsRouter } from './analytics.routes.js';
import diagnosticsRoutes from './diagnostics.routes.js';
import webhookRoutes from './webhook.routes.js';
import adminRoutes from './admin.routes.js';
import supportRoutes from './support.routes.js';
import helpRoutes from './help.routes.js';
import { notificationController } from '../controllers/notification.controller.js';
import { dashboardOverviewService } from '../services/dashboard-overview.service.js';
import { chargingProtocolCompatibilityService } from '../modules/device-cloud/services/charging-protocol-compatibility.service.js';
import { authenticateUser } from '../middleware/authenticate.js';
import { validateBody } from '../middleware/validate.js';

const router = Router();

router.get(
  '/health',
  asyncHandler(async (_req, res) => {
    const env = getEnv();
    const [dbStatus, postgresPoolStatus] = await Promise.all([
      checkDatabaseConnectivity(),
      checkPostgresConnectivity(),
    ]);
    const degraded = dbStatus === 'error' || postgresPoolStatus === 'error';
    sendSuccess(
      res,
      {
        status: degraded ? 'degraded' : 'ok',
        environment: env.NODE_ENV,
        database: dbStatus,
        postgresPool: postgresPoolStatus,
        services: {
          websocket: websocketGateway.getMetrics(),
          mqtt: {
            configured: mqttClientManager.isConfigured(),
            connected: mqttClientManager.isConnected(),
          },
          operationalMetrics: operationalMetrics.snapshot(),
        },
      },
      'Health check completed.'
    );
  })
);

router.use('/auth', authRoutes);
router.use('/users', userRoutes);
router.use('/', userRoutes);
router.get(
  '/dashboard/overview',
  authenticateUser,
  asyncHandler(async (req, res) => {
    const data = await dashboardOverviewService.getOverview(req.auth!);
    sendSuccess(res, data, 'Dashboard overview retrieved.');
  })
);
router.use('/devices', deviceRoutes);
router.use('/rooms', roomsRouter);
router.use('/device-groups', deviceGroupsRouter);
router.use('/pairing', pairingRoutes);
router.use('/devices/:deviceId/charging', chargingRoutes);
router.use('/devices/:deviceId/automation', deviceAutomationRouter);
router.use('/automation', automationRuleRouter);
router.use('/devices/:deviceId/schedules', deviceScheduleRouter);
router.use('/schedules', scheduleItemRouter);
router.use('/devices/:deviceId', historyRoutes);
router.use('/devices/:deviceId/telemetry', telemetryRoutes);
router.use('/devices/:deviceId/mobile-telemetry', mobileTelemetryRouter);
router.use('/devices/:deviceId/diagnostics', diagnosticsRoutes);
router.use('/devices/:deviceId/firmware', deviceFirmwareRouter);
router.use('/firmware', firmwarePublicRouter);
router.use('/notifications', notificationRoutes);
router.get('/notification-preferences', authenticateUser, notificationController.getPreferences);
router.put(
  '/notification-preferences',
  authenticateUser,
  validateBody(preferencesSchema),
  notificationController.updatePreferences
);
router.use('/webhooks', webhookRoutes);
router.use('/admin', adminRoutes);
router.use('/support', supportRoutes);
router.use('/help', helpRoutes);
router.use('/history', globalHistoryRouter);
router.use('/analytics', analyticsRouter);
router.use('/reports', reportsRouter);
router.get(
  '/protocols/registry',
  authenticateUser,
  asyncHandler(async (_req, res) => {
    const data = chargingProtocolCompatibilityService.getProtocolRegistry();
    sendSuccess(res, data, 'Charging protocol registry retrieved.');
  })
);

export default router;
