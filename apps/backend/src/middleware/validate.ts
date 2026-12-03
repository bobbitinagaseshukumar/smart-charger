import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { ZodSchema } from 'zod';
import { ApiError } from '../utils/ApiError.js';

function formatZodIssues(issues: { path: (string | number)[]; message: string }[], fallbackKey: string) {
  const details: Record<string, string> = {};
  for (const issue of issues) {
    const key = issue.path.join('.') || fallbackKey;
    details[key] = issue.message;
  }
  return details;
}

function validateRequestPart<T>(
  part: 'body' | 'params' | 'query',
  schema: ZodSchema<T>,
  fallbackMessage: string
): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction) => {
    const result = schema.safeParse(req[part]);
    if (!result.success) {
      next(
        new ApiError(
          400,
          'VALIDATION_ERROR',
          result.error.issues[0]?.message ?? fallbackMessage,
          formatZodIssues(result.error.issues, part)
        )
      );
      return;
    }
    if (part === 'body') {
      req.body = result.data;
    }
    next();
  };
}

export function validateBody<T>(schema: ZodSchema<T>): RequestHandler {
  return validateRequestPart('body', schema, 'Invalid request body.');
}

export function validateParams<T>(schema: ZodSchema<T>): RequestHandler {
  return validateRequestPart('params', schema, 'Invalid route parameter.');
}

export function validateQuery<T>(schema: ZodSchema<T>): RequestHandler {
  return validateRequestPart('query', schema, 'Invalid query parameter.');
}
