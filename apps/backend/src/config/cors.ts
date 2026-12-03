import type { CorsOptions } from 'cors';
import { getEnv } from './env.js';
import { ApiError } from '../utils/ApiError.js';

export function buildCorsOptions(): CorsOptions {
  const env = getEnv();
  const allowedOrigins = env.CORS_ALLOWED_ORIGINS.split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  return {
    origin(origin, callback) {
      // Allow server-to-server / mobile native requests without Origin header
      if (!origin) {
        callback(null, true);
        return;
      }
      if (allowedOrigins.includes(origin)) {
        callback(null, true);
        return;
      }
      callback(new ApiError(403, 'FORBIDDEN', 'Origin is not permitted by CORS policy.'));
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id'],
    credentials: true,
    maxAge: 600,
  };
}
