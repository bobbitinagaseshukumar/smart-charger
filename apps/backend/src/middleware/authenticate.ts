import type { NextFunction, Request, Response } from 'express';
import { createUserScopedSupabaseClient } from '../config/supabase.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const authenticateUser = asyncHandler(
  async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new ApiError(401, 'UNAUTHORIZED', 'Missing or malformed Authorization Bearer token.');
    }

    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      throw new ApiError(401, 'UNAUTHORIZED', 'Empty access token.');
    }

    const supabase = createUserScopedSupabaseClient(token);
    const { data, error } = await supabase.auth.getUser(token);

    if (error || !data.user) {
      throw new ApiError(401, 'INVALID_TOKEN', 'Authentication token is invalid or expired.');
    }

    req.auth = {
      userId: data.user.id,
      email: data.user.email ?? null,
      accessToken: token,
      supabase,
    };

    next();
  }
);
