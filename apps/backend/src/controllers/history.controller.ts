import type { Request, Response } from 'express';
import { historyService } from '../services/history.service.js';
import { chargingHistoryService } from '../modules/charging-history/services/charging-history.service.js';
import { deviceHealthService } from '../modules/monitoring/services/device-health.service.js';
import { telemetryMonitorService } from '../modules/monitoring/services/telemetry-monitor.service.js';
import { faultMonitorService } from '../modules/monitoring/services/fault-monitor.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';

export const historyController = {
  history: asyncHandler(async (req: Request, res: Response) => {
    const data = await chargingHistoryService.listDeviceSessions(
      req.auth!,
      req.params.deviceId,
      req.query
    );
    sendSuccess(res, data, 'Charging history retrieved.');
  }),

  sessions: asyncHandler(async (req: Request, res: Response) => {
    const data = await chargingHistoryService.listDeviceSessions(
      req.auth!,
      req.params.deviceId,
      req.query
    );
    sendSuccess(res, data, 'Charging sessions retrieved.');
  }),

  sessionDetail: asyncHandler(async (req: Request, res: Response) => {
    const data = await chargingHistoryService.getSessionDetail(
      req.auth!,
      req.params.deviceId,
      req.params.sessionId
    );
    sendSuccess(res, data, 'Charging session detail retrieved.');
  }),

  events: asyncHandler(async (req: Request, res: Response) => {
    const data = await historyService.getEvents(req.auth!, req.params.deviceId, req.query);
    sendSuccess(res, data, 'Device events retrieved.');
  }),

  health: asyncHandler(async (req: Request, res: Response) => {
    const data = await deviceHealthService.getDeviceHealth(req.auth!, req.params.deviceId);
    sendSuccess(res, data, 'Device health status retrieved.');
  }),

  telemetryHistory: asyncHandler(async (req: Request, res: Response) => {
    const data = await telemetryMonitorService.getTelemetryHistory(
      req.auth!,
      req.params.deviceId,
      req.query
    );
    sendSuccess(res, data, 'Device telemetry history retrieved.');
  }),

  faults: asyncHandler(async (req: Request, res: Response) => {
    const data = await faultMonitorService.listDeviceFaults(
      req.auth!,
      req.params.deviceId,
      req.query
    );
    sendSuccess(res, data, 'Device faults retrieved.');
  }),
};
