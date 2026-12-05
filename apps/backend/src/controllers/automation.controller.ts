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
        chargingLifecycleState: bundle.chargingLifecycleState,
        winningRule: bundle.evaluation.winningRule,
        reason: bundle.evaluation.reason,
        mode: bundle.rule.mode,
        startPercentage: bundle.rule.startPercent,
        stopPercentage: bundle.rule.stopPercent,
        activeScheduleId: bundle.evaluation.activeScheduleId,
        activeCustomRuleId: bundle.activeCustomRuleId ?? null,
        blockedReason: bundle.blockedReason ?? null,
        nextScheduledRunAt: bundle.nextScheduledRunAt ?? null,
        targetTelemetryBlocked: bundle.targetTelemetryBlocked ?? false,
        manualOverride: bundle.configuration?.override_state
          ? {
              state: bundle.configuration.override_state,
              policy: bundle.configuration.override_policy ?? 'UNTIL_CANCELLED',
              startedAt:
                bundle.configuration.override_started_at ??
                bundle.configuration.updated_at,
              expiresAt: bundle.configuration.override_expires_at ?? null,
              reason: bundle.configuration.override_reason ?? null,
            }
          : null,
        safetyLocked: Boolean(bundle.configuration?.safety_locked),
        safetyLockReason: bundle.configuration?.safety_lock_reason ?? null,
        durationExpiresAt: bundle.configuration?.duration_expires_at ?? null,
        duration: {
          status: bundle.configuration?.duration_status ?? 'IDLE',
          expiresAt: bundle.configuration?.duration_expires_at ?? null,
          remainingSeconds:
            bundle.configuration?.duration_status === 'ACTIVE' &&
            bundle.configuration?.duration_expires_at
              ? Math.max(
                  0,
                  Math.floor(
                    (new Date(bundle.configuration.duration_expires_at).getTime() - Date.now()) /
                      1000
                  )
                )
              : null,
        },
        staleTelemetryPolicy: bundle.rule.staleTelemetryPolicy,
        telemetry: bundle.telemetry,
        sync: bundle.sync,
        rule: bundle.rule,
      },
      'Automation status retrieved.'
    );
  }),

  history: asyncHandler(async (req: Request, res: Response) => {
    const limit = typeof req.query.limit === 'string' ? parseInt(req.query.limit, 10) : 50;
    const category = typeof req.query.category === 'string' ? req.query.category : undefined;
    const outcome = typeof req.query.outcome === 'string' ? req.query.outcome : undefined;
    const entries = await automationEngineService.getAutomationHistory(
      req.auth!,
      req.params.deviceId,
      Number.isFinite(limit) ? limit : 50,
      { category, outcome }
    );
    sendSuccess(res, entries, 'Automation history retrieved.');
  }),

  list: asyncHandler(async (req: Request, res: Response) => {
    const includeArchived = req.query.includeArchived === 'true';
    const rules = await automationService.listRules(req.auth!, req.params.deviceId, {
      includeArchived,
    });
    sendSuccess(res, rules, 'Automation rules retrieved.');
  }),

  listExecutions: asyncHandler(async (req: Request, res: Response) => {
    const ruleId = typeof req.query.ruleId === 'string' ? req.query.ruleId : undefined;
    const limit = typeof req.query.limit === 'string' ? parseInt(req.query.limit, 10) : 30;
    const executions = await automationService.listRuleExecutions(
      req.auth!,
      req.params.deviceId,
      {
        ruleId,
        limit: Number.isFinite(limit) ? limit : 30,
      }
    );
    sendSuccess(res, executions, 'Automation rule execution history retrieved.');
  }),

  create: asyncHandler(async (req: Request, res: Response) => {
    const rule = await automationService.createRule(req.auth!, req.params.deviceId, req.body);
    sendSuccess(res, rule, 'Automation rule created.', 201);
  }),

  update: asyncHandler(async (req: Request, res: Response) => {
    const rule = await automationService.updateRule(req.auth!, req.params.ruleId, req.body);
    sendSuccess(res, rule, 'Automation rule updated.');
  }),

  archive: asyncHandler(async (req: Request, res: Response) => {
    const rule = await automationService.archiveRule(req.auth!, req.params.ruleId);
    sendSuccess(res, rule, 'Automation rule archived cleanly while preserving history.');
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
