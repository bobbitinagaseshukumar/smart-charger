import type { Request, Response } from 'express';
import { automationService } from '../services/automation.service.js';
import { automationEngineService } from '../modules/automation/services/automation.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';

export const automationController = {
  getBundle: asyncHandler(async (req: Request, res: Response) => {
    const bundle = await automationEngineService.getAutomationBundle(req.auth!, req.params.deviceId);
    const rules = await automationService.listRules(req.auth!, req.params.deviceId);
    sendSuccess(res, { ...bundle, rules }, 'Automation state retrieved.');
  }),

  updateConfig: asyncHandler(async (req: Request, res: Response) => {
    const result = await automationEngineService.updateConfiguration(
      req.auth!,
      req.params.deviceId,
      req.body
    );
    sendSuccess(res, result, 'Automation configuration updated and queued for controller sync.');
  }),

  evaluate: asyncHandler(async (req: Request, res: Response) => {
    const result = await automationEngineService.evaluateAndDispatch(req.auth!, req.params.deviceId);
    sendSuccess(res, result, 'Automation rules evaluated.');
  }),

  setManualOverride: asyncHandler(async (req: Request, res: Response) => {
    const result = await automationEngineService.setManualOverride(
      req.auth!,
      req.params.deviceId,
      req.body
    );
    sendSuccess(res, result, 'Manual override persisted and command dispatched.', 202);
  }),

  clearManualOverride: asyncHandler(async (req: Request, res: Response) => {
    const result = await automationEngineService.clearManualOverride(req.auth!, req.params.deviceId);
    sendSuccess(res, result, 'Manual override cancelled.');
  }),

  getStatus: asyncHandler(async (req: Request, res: Response) => {
    const bundle = await automationEngineService.getAutomationBundle(req.auth!, req.params.deviceId);
    sendSuccess(
      res,
      {
        desiredState: bundle.evaluation.desiredState,
        actualRelayState: bundle.device.relay_state,
        machineState: bundle.evaluation.machineState,
        winningRule: bundle.evaluation.winningRule,
        reason: bundle.evaluation.reason,
        telemetry: bundle.telemetry,
        sync: bundle.sync,
      },
      'Automation status retrieved.'
    );
  }),

  list: asyncHandler(async (req: Request, res: Response) => {
    const rules = await automationService.listRules(req.auth!, req.params.deviceId);
    sendSuccess(res, rules, 'Automation rules retrieved.');
  }),

  create: asyncHandler(async (req: Request, res: Response) => {
    const rule = await automationService.createRule(req.auth!, req.params.deviceId, req.body);
    sendSuccess(res, rule, 'Automation rule created.', 201);
  }),

  update: asyncHandler(async (req: Request, res: Response) => {
    const rule = await automationService.updateRule(req.auth!, req.params.ruleId, req.body);
    sendSuccess(res, rule, 'Automation rule updated.');
  }),

  remove: asyncHandler(async (req: Request, res: Response) => {
    const result = await automationService.deleteRule(req.auth!, req.params.ruleId);
    sendSuccess(res, result, 'Automation rule deleted.');
  }),

  enable: asyncHandler(async (req: Request, res: Response) => {
    const rule = await automationService.updateRule(req.auth!, req.params.ruleId, { enabled: true });
    sendSuccess(res, rule, 'Automation rule enabled.');
  }),

  disable: asyncHandler(async (req: Request, res: Response) => {
    const rule = await automationService.updateRule(req.auth!, req.params.ruleId, { enabled: false });
    sendSuccess(res, rule, 'Automation rule disabled.');
  }),
};
