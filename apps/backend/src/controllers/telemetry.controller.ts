import type { Request, Response } from 'express';
import { telemetryService } from '../services/telemetry.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';

export const telemetryController = {
  list: asyncHandler(async (req: Request, res: Response) => {
    const data = await telemetryService.listTelemetry(req.auth!, req.params.deviceId, req.query);
    sendSuccess(res, data, 'Telemetry retrieved.');
  }),

  ingest: asyncHandler(async (req: Request, res: Response) => {
    const data = await telemetryService.ingestTelemetry(req.deviceAuth!, req.body);
    sendSuccess(res, data, 'Telemetry recorded.', 201);
  }),
};
