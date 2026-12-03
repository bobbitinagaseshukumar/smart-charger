import { z } from 'zod';

export const ruleIdParamSchema = z.object({
  ruleId: z.string().uuid('Invalid automation rule UUID.'),
});

export const createAutomationRuleSchema = z.object({
  rule_name: z.string().trim().min(1).max(100),
  rule_type: z.enum([
    'battery_threshold',
    'time_schedule',
    'charging_duration',
    'manual_override',
    'low_battery_auto_start',
    'high_battery_auto_stop',
    'stale_telemetry_pause',
    'device_offline_fallback',
  ]),
  trigger_condition: z.record(z.unknown()),
  action: z.record(z.unknown()),
  priority: z.coerce.number().int().min(1).max(100).default(10),
  enabled: z.boolean().default(true),
});

export const updateAutomationRuleSchema = createAutomationRuleSchema
  .partial()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one automation rule field must be provided.',
  });
