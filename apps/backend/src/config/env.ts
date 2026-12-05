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
  WORKER_SWEEP_INTERVAL_SECONDS: z.coerce.number().int().min(5).max(3600).default(30),
  SCHEDULE_WORKER_INTERVAL_SECONDS: z.coerce.number().int().min(5).max(3600).default(30),
  STALE_TELEMETRY_SWEEP_INTERVAL_SECONDS: z.coerce.number().int().min(10).max(3600).default(60),
  WORKER_BATCH_SIZE: z.coerce.number().int().min(1).max(500).default(50),
  DEVICE_HEARTBEAT_INTERVAL_SECONDS: z.coerce.number().int().min(5).max(600).default(30),
  DEVICE_OFFLINE_TIMEOUT_SECONDS: z.coerce.number().int().min(15).max(3600).default(90),
  DEVICE_DEGRADED_TELEMETRY_SECONDS: z.coerce.number().int().min(30).max(7200).default(300),
  DEVICE_EXTENDED_OFFLINE_MINUTES: z.coerce.number().int().min(5).max(1440).default(30),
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

const PLACEHOLDER_SECRETS = new Set([
  'replace-with-random-secret',
  'your-secret-here',
  'changeme',
  'dev-secret',
]);

/**
 * Validates critical runtime environment configuration when starting in production.
 * Fails closed on missing or unsafe credentials without logging secret values.
 */
export function validateProductionEnvironment(env: BackendEnv = getEnv()): {
  ok: boolean;
  warnings: string[];
} {
  if (env.NODE_ENV !== 'production') {
    return { ok: true, warnings: [] };
  }

  const missingOrWeak: string[] = [];
  if (!env.SUPABASE_URL.trim() || !env.SUPABASE_URL.startsWith('https://')) {
    missingOrWeak.push('SUPABASE_URL (https://... required)');
  }
  if (!env.SUPABASE_ANON_KEY.trim()) {
    missingOrWeak.push('SUPABASE_ANON_KEY');
  }
  if (!env.SUPABASE_SERVICE_ROLE_KEY.trim()) {
    missingOrWeak.push('SUPABASE_SERVICE_ROLE_KEY');
  }
  const hmac = env.DEVICE_COMMAND_HMAC_SECRET.trim();
  if (!hmac || hmac.length < 32 || PLACEHOLDER_SECRETS.has(hmac.toLowerCase())) {
    missingOrWeak.push('DEVICE_COMMAND_HMAC_SECRET (>= 32 chars non-placeholder required)');
  }
  if (env.CORS_ALLOWED_ORIGINS.includes('*')) {
    missingOrWeak.push('CORS_ALLOWED_ORIGINS (wildcard * prohibited in production)');
  }

  if (missingOrWeak.length > 0) {
    throw new Error(
      `Production startup aborted — missing or unsafe configuration: ${missingOrWeak.join(', ')}`
    );
  }

  const warnings: string[] = [];
  if (!env.BREVO_API_KEY.trim() || !env.BREVO_SENDER_EMAIL.trim()) {
    warnings.push('BREVO_API_KEY/BREVO_SENDER_EMAIL unconfigured; email delivery will skip cleanly.');
  }
  if (!env.FIRMWARE_SIGNING_PRIVATE_KEY_PEM.trim() || !env.FIRMWARE_SIGNING_PUBLIC_KEY_PEM.trim()) {
    warnings.push('FIRMWARE_SIGNING_* PEM keys unconfigured; OTA signing endpoints will fail closed.');
  }
  if (!env.MQTT_BROKER_URL.trim()) {
    warnings.push('MQTT_BROKER_URL unconfigured; WebSocket remains active transport.');
  }

  return { ok: true, warnings };
}
