import type { Request, Response } from 'express';
import { scheduleService } from '../services/schedule.service.js';
import { automationEngineService } from '../modules/automation/services/automation.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';

export const scheduleController = {
  list: asyncHandler(async (req: Request, res: Response) => {
    const schedules = await scheduleService.listSchedules(req.auth!, req.params.deviceId);
    sendSuccess(res, schedules, 'Charging schedules retrieved.');
  }),

  create: asyncHandler(async (req: Request, res: Response) => {
    const schedule = await automationEngineService.upsertSchedule(
      req.auth!,
      req.params.deviceId,
      null,
      req.body
    );
    sendSuccess(res, schedule, 'Charging schedule created.', 201);
  }),

  replace: asyncHandler(async (req: Request, res: Response) => {
    const schedule = await automationEngineService.upsertSchedule(
      req.auth!,
      req.params.deviceId,
      req.params.scheduleId,
      req.body
    );
    sendSuccess(res, schedule, 'Charging schedule updated.');
  }),

  update: asyncHandler(async (req: Request, res: Response) => {
    const schedule = await scheduleService.updateSchedule(req.auth!, req.params.scheduleId, req.body);
    sendSuccess(res, schedule, 'Charging schedule updated.');
  }),

  remove: asyncHandler(async (req: Request, res: Response) => {
    const result = await scheduleService.deleteSchedule(req.auth!, req.params.scheduleId);
    sendSuccess(res, result, 'Charging schedule deleted.');
  }),
};
