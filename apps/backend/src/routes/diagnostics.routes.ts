import { Router } from 'express';
import { z } from 'zod';
import { authenticateUser } from '../middleware/authenticate.js';
import { requireDeviceOwnership } from '../middleware/ownershipVerification.js';
import { commandRateLimiter } from '../middleware/rateLimiter.js';
import { validateBody, validateParams, validateQuery } from '../middleware/validate.js';
import { deviceDiagnosticReportService } from '../modules/monitoring/services/device-diagnostic-report.service.js';
import { deviceDiagnosticsService } from '../modules/monitoring/services/device-diagnostics.service.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const router = Router({ mergeParams: true });

const deviceIdParamSchema = z.object({
  deviceId: z.string().uuid('Invalid device UUID.'),
});

const runParamsSchema = z.object({
  deviceId: z.string().uuid('Invalid device UUID.'),
  runId: z.string().uuid('Invalid diagnostic run UUID.'),
});

const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

const runBodySchema = z
  .object({
    runType: z.enum(['MANUAL', 'AUTOMATED', 'SUPPORT_EXPORT']).optional(),
    idempotencyKey: z.string().trim().min(4).max(128).optional(),
  })
  .strict();

const exportQuerySchema = z.object({
  format: z.enum(['json', 'csv', 'pdf']).optional().default('json'),
});

const troubleshootingActionSchema = z
  .object({
    findingCode: z.string().trim().min(2).max(120),
    actionKey: z.string().trim().min(2).max(120),
    selectedRecommendation: z.string().trim().min(2).max(500),
    userConfirmed: z.boolean().optional(),
    diagnosticRunId: z.string().uuid().nullable().optional(),
  })
  .strict();

const guard = [authenticateUser, validateParams(deviceIdParamSchema), requireDeviceOwnership];

// Read-only live diagnostic evaluation (never writes run rows on UI refreshes)
router.get(
  '/',
  ...guard,
  asyncHandler(async (req, res) => {
    const data = await deviceDiagnosticsService.evaluateDeviceDiagnostics(req.auth!, req.params.deviceId);
    sendSuccess(res, data, 'Device diagnostic overview retrieved.');
  })
);

// Explicit diagnostic run (persists run + findings and dispatches transition alerts)
router.post(
  '/run',
  ...guard,
  commandRateLimiter,
  validateBody(runBodySchema),
  asyncHandler(async (req, res) => {
    const data = await deviceDiagnosticsService.runAndPersistDiagnostics(
      req.auth!,
      req.params.deviceId,
      req.body
    );
    sendSuccess(res, data, 'Device diagnostic check completed.', 201);
  })
);

router.get(
  '/history',
  ...guard,
  validateQuery(paginationQuerySchema),
  asyncHandler(async (req, res) => {
    const data = await deviceDiagnosticsService.listDiagnosticHistory(
      req.auth!,
      req.params.deviceId,
      req.query as Record<string, unknown>
    );
    sendSuccess(res, data, 'Diagnostic history retrieved.');
  })
);

router.get(
  '/runs/:runId/findings',
  authenticateUser,
  validateParams(runParamsSchema),
  requireDeviceOwnership,
  asyncHandler(async (req, res) => {
    const data = await deviceDiagnosticsService.listDiagnosticRunFindings(
      req.auth!,
      req.params.deviceId,
      req.params.runId
    );
    sendSuccess(res, data, 'Diagnostic findings retrieved.');
  })
);

router.get(
  '/troubleshooting',
  ...guard,
  asyncHandler(async (req, res) => {
    const data = await deviceDiagnosticsService.evaluateDeviceDiagnostics(req.auth!, req.params.deviceId);
    sendSuccess(
      res,
      {
        deviceId: data.deviceId,
        overallStatus: data.overallStatus,
        findings: data.findings,
        recommendations: data.recommendations,
        physicalSafetyDisclaimer: data.physicalSafetyDisclaimer,
      },
      'Troubleshooting recommendations retrieved.'
    );
  })
);

router.post(
  '/troubleshooting-actions',
  ...guard,
  commandRateLimiter,
  validateBody(troubleshootingActionSchema),
  asyncHandler(async (req, res) => {
    const data = await deviceDiagnosticsService.recordTroubleshootingAction(
      req.auth!,
      req.params.deviceId,
      req.body
    );
    sendSuccess(res, data, 'Troubleshooting action recorded cleanly.', 201);
  })
);

router.get(
  '/timeline',
  ...guard,
  validateQuery(paginationQuerySchema),
  asyncHandler(async (req, res) => {
    const data = await deviceDiagnosticsService.getDiagnosticTimeline(
      req.auth!,
      req.params.deviceId,
      req.query as Record<string, unknown>
    );
    sendSuccess(res, data, 'Diagnostic event timeline retrieved.');
  })
);

router.get(
  '/export',
  ...guard,
  commandRateLimiter,
  validateQuery(exportQuerySchema),
  asyncHandler(async (req, res) => {
    const format = (req.query.format as 'json' | 'csv' | 'pdf') ?? 'json';
    const result = await deviceDiagnosticReportService.exportReport(
      req.auth!,
      req.params.deviceId,
      format
    );
    if (result.format === 'csv' || result.format === 'pdf') {
      res.setHeader('Content-Type', result.contentType);
      res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
      res.status(200).send(result.body);
      return;
    }
    sendSuccess(res, result.report, 'Redacted diagnostic report exported cleanly.');
  })
);

export default router;
