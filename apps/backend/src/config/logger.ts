import pino from 'pino';
import { getEnv } from './env.js';

const env = getEnv();

export const logger = pino({
  level: env.NODE_ENV === 'production' ? 'info' : env.NODE_ENV === 'test' ? 'silent' : 'debug',
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers["x-device-signature"]',
      '*.password',
      '*.currentPassword',
      '*.newPassword',
      '*.token',
      '*.accessToken',
      '*.refreshToken',
      '*.claimCode',
      '*.deviceSecret',
      '*.wifiPassword',
      '*.psk',
    ],
    censor: '[REDACTED]',
  },
});
