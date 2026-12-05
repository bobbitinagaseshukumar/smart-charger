import rateLimit from 'express-rate-limit';
import { getEnv } from '../config/env.js';

const env = getEnv();

export const globalRateLimiter = rateLimit({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  max: env.RATE_LIMIT_MAX_REQUESTS,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many requests. Please wait before retrying.',
    code: 'RATE_LIMIT_EXCEEDED',
    timestamp: new Date().toISOString(),
  },
});

export const authRateLimiter = rateLimit({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  max: env.AUTH_RATE_LIMIT_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many authentication attempts. Please try again later.',
    code: 'AUTH_RATE_LIMIT_EXCEEDED',
    timestamp: new Date().toISOString(),
  },
});

export const commandRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many device commands issued in a short interval.',
    code: 'COMMAND_RATE_LIMIT_EXCEEDED',
    timestamp: new Date().toISOString(),
  },
});

export const pairingRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many device pairing attempts. Please wait before retrying.',
    code: 'PAIRING_RATE_LIMIT_EXCEEDED',
    timestamp: new Date().toISOString(),
  },
});

export const otpRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many verification code requests. Please wait before trying again.',
    code: 'OTP_RATE_LIMIT_EXCEEDED',
    timestamp: new Date().toISOString(),
  },
});

export const sensitiveAccountRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many sensitive account management requests. Please try again shortly.',
    code: 'ACCOUNT_RATE_LIMIT_EXCEEDED',
    timestamp: new Date().toISOString(),
  },
});

export const adminRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Admin rate limit exceeded. Please pause briefly before continuing.',
    code: 'ADMIN_RATE_LIMIT_EXCEEDED',
    timestamp: new Date().toISOString(),
  },
});

export const telemetryRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many telemetry updates submitted in a short interval.',
    code: 'TELEMETRY_RATE_LIMIT_EXCEEDED',
    timestamp: new Date().toISOString(),
  },
});

export const pushTokenRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many push token updates requested. Please try again shortly.',
    code: 'PUSH_TOKEN_RATE_LIMIT_EXCEEDED',
    timestamp: new Date().toISOString(),
  },
});
