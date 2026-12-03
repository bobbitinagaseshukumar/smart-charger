import pino from 'pino';
import { getEnv } from './env.js';

const env = getEnv();

export const logger = pino({
  level: env.NODE_ENV === 'production' ? 'info' : env.NODE_ENV === 'test' ? 'silent' : 'debug',
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'req.headers["x-device-signature"]',
      'req.headers["x-brevo-webhook-token"]',
      '*.password',
      '*.currentPassword',
      '*.newPassword',
      '*.token',
      '*.accessToken',
      '*.refreshToken',
      '*.resetToken',
      '*.challengeToken',
      '*.otp',
      '*.otpCode',
      '*.verificationCode',
      '*.apiKey',
      '*.claimCode',
      '*.claim_code',
      '*.deviceSecret',
      '*.device_auth_hash',
      '*.deviceProof',
      '*.device_proof',
      '*.signatureEd25519',
      '*.binaryBase64',
      '*.contentBase64',
      '*.wifiPassword',
      '*.psk',
    ],
    censor: '[REDACTED]',
  },
});
