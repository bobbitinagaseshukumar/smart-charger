import { z } from 'zod';

export const chargingCommandBodySchema = z.object({
  command_identifier: z.string().trim().min(8).max(120).optional(),
  duration_minutes: z.coerce.number().int().min(1).max(720).optional(),
  expires_in_seconds: z.coerce.number().int().min(10).max(300).default(30),
  reason: z.string().trim().max(120).optional(),
});

export const updateChargingConfigurationSchema = z
  .object({
    start_percentage: z.coerce.number().int().min(0).max(100),
    stop_percentage: z.coerce.number().int().min(0).max(100),
    charging_mode: z.enum([
      'MANUAL_ON',
      'MANUAL_OFF',
      'AUTO_SOC',
      'SCHEDULE',
      'DURATION',
    ]),
    duration_minutes: z.coerce.number().int().min(1).max(720).default(60),
    auto_revert_to_auto: z.boolean().default(true),
    enabled: z.boolean().default(true),
  })
  .refine((v) => v.start_percentage < v.stop_percentage, {
    message: 'start_percentage must be strictly lower than stop_percentage.',
    path: ['stop_percentage'],
  });

export const telemetryIngestSchema = z.object({
  battery_percentage: z.number().int().min(0).max(100).nullable(),
  charging_state: z.enum(['charging', 'not_charging', 'idle', 'fault', 'unknown']),
  power_state: z.enum(['ON', 'OFF', 'FAULT', 'UNKNOWN']),
  voltage: z.number().min(0).max(100).nullable().optional(),
  current: z.number().min(0).max(50).nullable().optional(),
  reported_power_w: z.number().min(0).max(500).nullable().optional(),
  energy_wh: z.number().min(0).max(1_000_000).nullable().optional(),
  temperature: z.number().min(-40).max(150).nullable().optional(),
  connector_temperature_c: z.number().min(-40).max(150).nullable().optional(),
  sensor_id: z.string().trim().max(64).nullable().optional(),
  calibration_status: z
    .enum(['calibrated', 'uncalibrated', 'factory_default', 'fault', 'unknown'])
    .optional(),
  measurement_valid: z.boolean().optional(),
  connection_type: z.enum(['wifi', 'ble', 'cloud', 'unknown']),
  source: z.enum([
    'phone_os_android',
    'phone_os_ios',
    'phone_shortcut_ios',
    'mobile_local',
    'hardware_sensor',
    'os_integration',
    'cloud_sync',
  ]),
  reported_at: z.string().datetime({ offset: true }),
  state_seq: z.number().int().min(0).optional(),
  telemetry_seq: z.number().int().min(0).optional(),
});

export const mobileTelemetryIngestSchema = z.object({
  battery_percentage: z.number().int().min(0).max(100).nullable(),
  charging_state: z.enum(['charging', 'not_charging', 'idle', 'unknown']).default('unknown'),
  source: z.enum(['phone_os_android', 'phone_os_ios', 'phone_shortcut_ios', 'mobile_local']),
  client_device_id: z.string().trim().min(8).max(128),
  reported_at: z.string().datetime({ offset: true }),
});
