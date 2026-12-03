import type { Request, Response } from 'express';
import { chargingService } from '../services/charging.service.js';
import { automationEngineService } from '../modules/automation/services/automation.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';

export const chargingController = {
  getSummary: asyncHandler(async (req: Request, res: Response) => {
    const summary = await chargingService.getChargingSummary(req.auth!, req.params.deviceId);
    sendSuccess(res, summary, 'Charging summary retrieved.');
  }),

  turnOn: asyncHandler(async (req: Request, res: Response) => {
    const result = await chargingService.dispatchCommand(req.auth!, req.params.deviceId, {
      commandType: 'POWER_ON',
      commandIdentifier: req.body.command_identifier,
      expiresInSeconds: req.body.expires_in_seconds,
      commandPayload: {
        ...(req.body.duration_minutes ? { duration_minutes: req.body.duration_minutes } : {}),
        ...(req.body.reason ? { reason: req.body.reason } : {}),
      },
    });
    sendSuccess(res, result, result.message, 202);
  }),

  turnOff: asyncHandler(async (req: Request, res: Response) => {
    const result = await chargingService.dispatchCommand(req.auth!, req.params.deviceId, {
      commandType: 'POWER_OFF',
      commandIdentifier: req.body.command_identifier,
      expiresInSeconds: req.body.expires_in_seconds,
      commandPayload: { ...(req.body.reason ? { reason: req.body.reason } : {}) },
    });
    sendSuccess(res, result, result.message, 202);
  }),

  setAuto: asyncHandler(async (req: Request, res: Response) => {
    const result = await chargingService.dispatchCommand(req.auth!, req.params.deviceId, {
      commandType: 'SET_AUTO_MODE',
      commandIdentifier: req.body.command_identifier,
      expiresInSeconds: req.body.expires_in_seconds,
      commandPayload: { mode: 'AUTO_SOC' },
    });
    sendSuccess(res, result, result.message, 202);
  }),

  updateConfiguration: asyncHandler(async (req: Request, res: Response) => {
    const config = await chargingService.updateConfiguration(req.auth!, req.params.deviceId, req.body);
    sendSuccess(res, config, 'Charging configuration updated.');
  }),

  startDuration: asyncHandler(async (req: Request, res: Response) => {
    const result = await automationEngineService.startDurationCharging(
      req.auth!,
      req.params.deviceId,
      req.body
    );
    sendSuccess(res, result, 'Duration charging persisted and command dispatched.', 202);
  }),

  cancelDuration: asyncHandler(async (req: Request, res: Response) => {
    const result = await automationEngineService.cancelDurationCharging(
      req.auth!,
      req.params.deviceId
    );
    sendSuccess(res, result, 'Duration charging cancelled and OFF command dispatched.', 202);
  }),
};
