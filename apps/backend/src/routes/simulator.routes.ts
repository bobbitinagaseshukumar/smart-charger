import { Router } from 'express';
import { z } from 'zod';
import { requireAdminPermission } from '../middleware/requireAdmin.js';
import { validateBody, validateParams } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import { simulatorService } from '../modules/simulator/services/simulator.service.js';

const simIdParamSchema = z.object({ virtualDeviceId: z.string().uuid() });

const createSimDeviceSchema = z.object({
  deviceName: z.string().trim().min(1).max(80),
  virtualDeviceCode: z.string().trim().max(48).optional(),
  hardwareModel: z.string().trim().max(64).optional(),
  hardwareRevision: z.string().trim().max(32).optional(),
  simulatedFirmwareVersion: z.string().trim().max(32).optional(),
  initialBatteryPct: z.coerce.number().min(0).max(100).optional(),
  startPercentage: z.coerce.number().int().min(0).max(99).optional(),
  stopPercentage: z.coerce.number().int().min(1).max(100).optional(),
});

const deleteSimSchema = z.object({ confirmationText: z.string().trim().min(1) });
const lifecycleSchema = z.object({ action: z.enum(['start', 'pause', 'resume', 'stop', 'reset']) });

const telemetrySchema = z.object({
  scenario: z
    .enum([
      'normal',
      'increasing',
      'decreasing',
      'at_threshold',
      'unavailable',
      'stale',
      'sudden_change',
      'invalid',
      'interrupted',
      'spike',
      'high_temp',
      'overcurrent',
      'missing_electrical',
    ])
    .optional(),
  batteryPct: z.coerce.number().min(0).max(100).optional(),
  batteryMinPct: z.coerce.number().int().min(0).max(100).optional(),
  batteryMaxPct: z.coerce.number().int().min(0).max(100).optional(),
  batteryIncreaseRatePerMin: z.coerce.number().min(0).max(50).optional(),
  batteryDecreaseRatePerMin: z.coerce.number().min(0).max(50).optional(),
  telemetryIntervalSec: z.coerce.number().int().min(1).max(3600).optional(),
  usbVoltageV: z.coerce.number().nullable().optional(),
  usbCurrentA: z.coerce.number().nullable().optional(),
  temperatureC: z.coerce.number().nullable().optional(),
});

const commandSchema = z.object({
  command: z.enum([
    'CHARGING_ON',
    'CHARGING_OFF',
    'AUTO_SOC',
    'MANUAL_ON',
    'MANUAL_OFF',
    'SCHEDULE',
    'DURATION',
    'PAUSE_AUTOMATION',
    'RESUME_AUTOMATION',
    'EMERGENCY_OFF',
  ]),
  startPercentage: z.coerce.number().int().min(0).max(99).optional(),
  stopPercentage: z.coerce.number().int().min(1).max(100).optional(),
  durationMinutes: z.coerce.number().int().min(1).max(720).optional(),
  scheduleStart: z.string().trim().max(10).optional(),
  scheduleEnd: z.string().trim().max(10).optional(),
  timezone: z.string().trim().max(64).optional(),
  repeatDays: z.array(z.number().int().min(0).max(6)).optional(),
  idempotencyKey: z.string().trim().max(120).optional(),
});

const connectivitySchema = z.object({
  bleConnected: z.boolean().optional(),
  wifiConnected: z.boolean().optional(),
  cloudConnected: z.boolean().optional(),
  internetAvailable: z.boolean().optional(),
  backendAvailable: z.boolean().optional(),
  websocketConnected: z.boolean().optional(),
  delayAckMs: z.coerce.number().int().min(0).max(30000).optional(),
  dropCommands: z.boolean().optional(),
  duplicateMessages: z.boolean().optional(),
  intermittentMode: z.boolean().optional(),
  localRulesEnabled: z.boolean().optional(),
});

const faultSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('inject'),
    faultType: z.enum([
      'OVERCURRENT',
      'OVERTEMPERATURE',
      'OVERVOLTAGE',
      'UNDERVOLTAGE',
      'SENSOR_FAILURE',
      'RELAY_FAILURE',
      'CONTROLLER_RESTART',
      'WATCHDOG_EVENT',
      'FIRMWARE_VERIFICATION_FAILURE',
    ]),
  }),
  z.object({ action: z.literal('recover') }),
]);

const firmwareSimSchema = z.object({
  scenario: z.enum([
    'compatible_success',
    'incompatible_hardware',
    'interrupted_transfer',
    'invalid_checksum',
    'invalid_signature',
    'install_failure',
    'rollback_recovery',
  ]),
  targetVersion: z.string().trim().max(32).optional(),
  targetHardwareModel: z.string().trim().max(64).optional(),
  minBootloaderVersion: z.string().trim().max(32).optional(),
});

const clockSchema = z.object({
  action: z.enum(['pause', 'resume', 'advance']),
  advanceSeconds: z.coerce.number().int().min(1).max(86400).optional(),
});

const scenarioSchema = z.object({
  scenarioKey: z.enum([
    'SCENARIO_A_NORMAL_CHARGING',
    'SCENARIO_B_DEVICE_DISCONNECT',
    'SCENARIO_C_STALE_TELEMETRY',
    'SCENARIO_D_TEMPERATURE_FAULT',
    'SCENARIO_E_FIRMWARE_FAILURE',
    'SCENARIO_F_OFFLINE_AUTOMATION',
  ]),
});

const simulatorRouter = Router();

simulatorRouter.get(
  '/devices',
  requireAdminPermission('settings:read'),
  asyncHandler(async (_req, res) => {
    const items = await simulatorService.listDevices();
    sendSuccess(res, items, 'Simulated virtual devices retrieved.');
  })
);

simulatorRouter.post(
  '/devices',
  requireAdminPermission('settings:manage'),
  validateBody(createSimDeviceSchema),
  asyncHandler(async (req, res) => {
    const created = await simulatorService.createDevice(req.adminAuth!, req.body);
    sendSuccess(res, created, 'Virtual simulator device created.', 201);
  })
);

simulatorRouter.get(
  '/devices/:virtualDeviceId',
  requireAdminPermission('settings:read'),
  validateParams(simIdParamSchema),
  asyncHandler(async (req, res) => {
    const detail = await simulatorService.getDeviceDetail(req.params.virtualDeviceId);
    sendSuccess(res, detail, 'Simulator device detail retrieved.');
  })
);

simulatorRouter.delete(
  '/devices/:virtualDeviceId',
  requireAdminPermission('settings:manage'),
  validateParams(simIdParamSchema),
  validateBody(deleteSimSchema),
  asyncHandler(async (req, res) => {
    const result = await simulatorService.deleteDevice(req.adminAuth!, req.params.virtualDeviceId, req.body.confirmationText);
    sendSuccess(res, result, 'Virtual simulator device deleted.');
  })
);

simulatorRouter.post(
  '/devices/:virtualDeviceId/lifecycle',
  requireAdminPermission('settings:manage'),
  validateParams(simIdParamSchema),
  validateBody(lifecycleSchema),
  asyncHandler(async (req, res) => {
    const dev = await simulatorService.controlLifecycle(req.params.virtualDeviceId, req.body.action);
    sendSuccess(res, dev, 'Simulator lifecycle updated.');
  })
);

simulatorRouter.post(
  '/devices/:virtualDeviceId/telemetry',
  requireAdminPermission('settings:manage'),
  validateParams(simIdParamSchema),
  validateBody(telemetrySchema),
  asyncHandler(async (req, res) => {
    const result = await simulatorService.updateTelemetry(req.params.virtualDeviceId, req.body);
    sendSuccess(res, result, 'Simulated telemetry processed through automation engine.');
  })
);

simulatorRouter.post(
  '/devices/:virtualDeviceId/command',
  requireAdminPermission('settings:manage'),
  validateParams(simIdParamSchema),
  validateBody(commandSchema),
  asyncHandler(async (req, res) => {
    const result = await simulatorService.sendCommand(req.params.virtualDeviceId, req.body);
    sendSuccess(res, result, result.message);
  })
);

simulatorRouter.post(
  '/devices/:virtualDeviceId/connectivity',
  requireAdminPermission('settings:manage'),
  validateParams(simIdParamSchema),
  validateBody(connectivitySchema),
  asyncHandler(async (req, res) => {
    const result = await simulatorService.controlConnectivity(req.params.virtualDeviceId, req.body);
    sendSuccess(res, result, 'Simulator connectivity updated.');
  })
);

simulatorRouter.post(
  '/devices/:virtualDeviceId/fault',
  requireAdminPermission('settings:manage'),
  validateParams(simIdParamSchema),
  validateBody(faultSchema),
  asyncHandler(async (req, res) => {
    const result = await simulatorService.handleFault(req.params.virtualDeviceId, req.body);
    sendSuccess(res, result, 'Simulated hardware fault workflow processed.');
  })
);

simulatorRouter.post(
  '/devices/:virtualDeviceId/firmware',
  requireAdminPermission('settings:manage'),
  validateParams(simIdParamSchema),
  validateBody(firmwareSimSchema),
  asyncHandler(async (req, res) => {
    const result = await simulatorService.simulateFirmwareOta(req.params.virtualDeviceId, req.body);
    sendSuccess(res, result, result.message);
  })
);

simulatorRouter.post(
  '/devices/:virtualDeviceId/clock',
  requireAdminPermission('settings:manage'),
  validateParams(simIdParamSchema),
  validateBody(clockSchema),
  asyncHandler(async (req, res) => {
    const result = await simulatorService.controlClock(req.params.virtualDeviceId, req.body);
    sendSuccess(res, result, 'Simulated deterministic clock updated.');
  })
);

simulatorRouter.post(
  '/devices/:virtualDeviceId/scenarios',
  requireAdminPermission('settings:manage'),
  validateParams(simIdParamSchema),
  validateBody(scenarioSchema),
  asyncHandler(async (req, res) => {
    const result = await simulatorService.runAutomatedScenario(req.adminAuth!, req.params.virtualDeviceId, req.body.scenarioKey);
    sendSuccess(res, result, `Scenario ${req.body.scenarioKey} executed.`);
  })
);

simulatorRouter.get(
  '/devices/:virtualDeviceId/analytics',
  requireAdminPermission('settings:read'),
  validateParams(simIdParamSchema),
  asyncHandler(async (req, res) => {
    const format = req.query.format === 'csv' ? 'csv' : 'json';
    const result = await simulatorService.getIsolatedAnalytics(req.params.virtualDeviceId, format);
    if (result.format === 'csv') {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
      res.status(200).send(result.body);
      return;
    }
    sendSuccess(res, result, 'Isolated simulator analytics retrieved.');
  })
);

simulatorRouter.post(
  '/cleanup',
  requireAdminPermission('settings:manage'),
  asyncHandler(async (req, res) => {
    const result = await simulatorService.cleanupExpiredSimulations(req.adminAuth!);
    sendSuccess(res, result, 'Expired simulator logs cleaned up.');
  })
);

export default simulatorRouter;
