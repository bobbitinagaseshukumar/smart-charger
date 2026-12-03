import type { Response } from 'express';

export interface SuccessEnvelope<T> {
  success: true;
  message: string;
  data: T;
  timestamp: string;
}

export interface ErrorEnvelope {
  success: false;
  message: string;
  code: string;
  details?: Record<string, string>;
  timestamp: string;
}

export function sendSuccess<T>(
  res: Response,
  data: T,
  message = 'Operation completed',
  statusCode = 200
): void {
  const payload: SuccessEnvelope<T> = {
    success: true,
    message,
    data,
    timestamp: new Date().toISOString(),
  };
  res.status(statusCode).json(payload);
}

export function sendError(
  res: Response,
  statusCode: number,
  code: string,
  message: string,
  details?: Record<string, string>
): void {
  const payload: ErrorEnvelope = {
    success: false,
    message,
    code,
    ...(details ? { details } : {}),
    timestamp: new Date().toISOString(),
  };
  res.status(statusCode).json(payload);
}
