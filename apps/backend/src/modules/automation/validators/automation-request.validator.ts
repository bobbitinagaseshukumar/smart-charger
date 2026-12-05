import { z } from 'zod';
import { AutomationMode, OverridePolicy } from '../domain/automation.enums.js';

export const updateAutomationConfigSchema = z
  .object({
    charging_mode: z.nativeEnum(AutomationMode),
    start_percentage: z.coerce.number().int().min(0).max(99),
    stop_percentage: z.coerce.number().int().min(1).max(100),
    duration_minutes: z.coerce.number().int().min(1).max(720).default(60),
    auto_revert_to_auto: z.boolean().default(true),
    stale_telemetry_policy: z
      .enum(['PAUSE_AUTOMATION', 'HOLD_OFF', 'KEEP_LAST_SAFE_STATE'])
      .optional(),
    expected_version: z.coerce.number().int().min(0).optional(),
    idempotency_key: z.string().trim().min(4).max(120).optional(),
  })
  .refine((v) => v.start_percentage < v.stop_percentage, {
    message: 'start_percentage must be strictly lower than stop_percentage.',
    path: ['stop_percentage'],
  });

export const manualOverrideSchema = z.object({
  state: z.enum(['ON', 'OFF']),
  policy: z.nativeEnum(OverridePolicy).default(OverridePolicy.UNTIL_CANCELLED),
  duration_minutes: z.coerce.number().int().min(1).max(1440).optional(),
  next_transition_at: z.string().datetime({ offset: true }).optional(),
  reason: z.string().trim().max(160).optional(),
});

export const startDurationChargingSchema = z.object({
  duration_minutes: z.coerce.number().int().min(1).max(720),
  command_identifier: z.string().trim().min(8).max(120).optional(),
  replace_active: z.boolean().optional(),
  requested_power_w: z.coerce.number().positive().max(240).optional(),
});

export const upsertScheduleSchema = z
  .object({
    schedule_name: z.string().trim().min(1).max(100),
    start_time: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)(:[0-5]\d)?$/),
    end_time: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)(:[0-5]\d)?$/),
    timezone: z.string().trim().min(1).max(64).default('UTC'),
    target_profile_id: z.string().uuid().nullable().optional(),
    repeat_days: z.array(z.coerce.number().int().min(0).max(6)).min(1),
    repeat_weekly: z.boolean().default(true),
    is_one_time: z.boolean().default(false),
    scheduled_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    schedule_action: z.enum(['CHARGE_WINDOW', 'START_ONLY', 'STOP_ONLY']).default('CHARGE_WINDOW'),
    priority: z.coerce.number().int().min(1).max(100).default(10),
    enabled: z.boolean().default(true),
  })
  .refine((s) => s.start_time !== s.end_time, {
    message: 'start_time and end_time cannot be identical.',
    path: ['end_time'],
  });
