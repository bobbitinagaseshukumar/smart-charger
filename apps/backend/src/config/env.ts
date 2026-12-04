import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  SUPABASE_URL: z.string().default(''),
  SUPABASE_ANON_KEY: z.string().default(''),
  SUPABASE_SERVICE_ROLE_KEY: z.string().default(''),
  DATABASE_URL: z.string().default(''),
  PG_SSL_REJECT_UNAUTHORIZED: z.enum(['true', 'false']).default('false'),
  PG_CA_CERT_PEM: z.string().default(''),
  CORS_ALLOWED_ORIGINS: z
    .string()
    .default('https://smart-charger.vercel.app,http://localhost:5173'),
  DEVICE_COMMAND_HMAC_SECRET: z.string().default(''),
  MQTT_BROKER_URL: z.string().default(''),
  MQTT_USERNAME: z.string().default(''),
  MQTT_PASSWORD: z.string().default(''),
  MQTT_CLIENT_ID_PREFIX: z.string().default('smart-switch-backend'),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(900000),
  RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().positive().default(200),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(30),
  EXPO_PUSH_ENABLED: z.enum(['true', 'false']).default('false'),
  EXPO_ACCESS_TOKEN: z.string().default(''),
  LOGIN_OTP_REQUIRED: z.enum(['true', 'false']).default('true'),
  FIREBASE_PROJECT_ID: z.string().default(''),
  BREVO_API_KEY: z.string().default(''),
  BREVO_SENDER_EMAIL: z.string().default(''),
  BREVO_SENDER_NAME: z.string().default('SMART SWITCH'),
  BREVO_WEBHOOK_SECRET: z.string().default(''),
  APP_WEB_URL: z.string().default('https://smart-charger.vercel.app'),
  SUPPORT_EMAIL: z.string().default('support@smartswitch.app'),
  ADMIN_USER_EMAILS: z.string().default(''),
  EMAIL_ALERT_COOLDOWN_SECONDS: z.coerce.number().int().min(0).default(900),
  EMAIL_MAX_RETRIES: z.coerce.number().int().min(1).max(10).default(3),
  EMAIL_ALERT_WEBHOOK_URL: z.string().default(''),
  TELEMETRY_RETENTION_DAYS: z.coerce.number().int().min(7).max(3650).default(90),
  FIRMWARE_SIGNING_PRIVATE_KEY_PEM: z.string().default(''),
  FIRMWARE_SIGNING_PUBLIC_KEY_PEM: z.string().default(''),
  FIRMWARE_SIGNING_KEY_ID: z.string().default('smartswitch-ed25519-v1'),
});

export type BackendEnv = z.infer<typeof envSchema>;

let cachedEnv: BackendEnv | null = null;

export function getEnv(): BackendEnv {
  if (!cachedEnv) {
    cachedEnv = envSchema.parse(process.env);
  }
  return cachedEnv;
}

export function resetEnvCacheForTests() {
  cachedEnv = null;
}
