import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { pinoHttp } from 'pino-http';
import { logger } from '../config/logger.js';

export function attachRequestId(req: Request, res: Response, next: NextFunction): void {
  const id = (req.headers['x-request-id'] as string | undefined) || crypto.randomUUID();
  req.requestId = id;
  res.setHeader('X-Request-Id', id);
  next();
}

export const requestLogger = pinoHttp({
  logger,
  genReqId: (req) => (req as Request).requestId || crypto.randomUUID(),
  customSuccessMessage: (req, res) => `${req.method} ${String(req.url ?? '').split('?')[0]} -> ${res.statusCode}`,
  customErrorMessage: (req, res) => `${req.method} ${String(req.url ?? '').split('?')[0]} -> ${res.statusCode}`,
});
