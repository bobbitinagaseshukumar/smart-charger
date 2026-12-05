import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { pinoHttp } from 'pino-http';
import { logger } from '../config/logger.js';
import { operationalMetrics } from '../utils/operationalMetrics.js';

export function attachRequestId(req: Request, res: Response, next: NextFunction): void {
  const id = (req.headers['x-request-id'] as string | undefined) || crypto.randomUUID();
  req.requestId = id;
  res.setHeader('X-Request-Id', id);
  res.once('finish', () => {
    operationalMetrics.recordHttpResponse(res.statusCode);
  });
  next();
}

export const requestLogger = pinoHttp({
  logger,
  genReqId: (req) => (req as Request).requestId || crypto.randomUUID(),
  customSuccessMessage: (req, res) => `${req.method} ${String(req.url ?? '').split('?')[0]} -> ${res.statusCode}`,
  customErrorMessage: (req, res) => `${req.method} ${String(req.url ?? '').split('?')[0]} -> ${res.statusCode}`,
});
