import { z } from 'zod';
import { validateIanaTimezone } from '../modules/automation/domain/automation.validation.js';

export const AUTOMATION_RULE_TYPES = [
  'battery_threshold',
  'time_schedule',
  'charging_duration',
  'manual_override',
  'low_battery_auto_start',
  'high_battery_auto_stop',
  'stale_telemetry_pause',
  'device_offline_fallback',
  'temperature_guard',
  'connectivity_alert',
  'custom_condition',
  'TIME_BASED',
  'DURATION_BASED',
  'BATTERY_THRESHOLD',
  'TEMPERATURE_GUARD',
  'DEVICE_CONNECTION',
  'MANUAL_OVERRIDE',
] as const;

export const AUTOMATION_RULE_ACTION_TYPES = [
  'POWER_ON',
  'POWER_OFF',
  'PAUSE_AUTOMATION',
  'HOLD_OFF',
  'ENABLE_RULE_CONTROL',
  'NOTIFY_ONLY',
] as const;

export const executionLimitsSchema = z.object({
  cooldownMinutes: z.coerce.number().int().min(0).max(1440).optional(),
  maxExecutionsPerDay: z.coerce.number().int().min(1).max(200).optional(),
  maxRetries: z.coerce.number().int().min(0).max(3).optional(),
  requireTargetTelemetry: z.boolean().optional(),
  allowWhileOffline: z.boolean().optional(),
});

export const ruleIdParamSchema = z.object({
  ruleId: z.string().uuid('Invalid automation rule UUID.'),
});

function validateRuleConditionAndActionCoherence(
  val: {
    rule_type?: string;
    trigger_condition?: Record<string, unknown>;
    action?: Record<string, unknown>;
    timezone?: string;
  },
  ctx: z.RefinementCtx
) {
  if (val.timezone) {
    try {
      validateIanaTimezone(val.timezone);
    } catch {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['timezone'],
        message: `Invalid IANA timezone: ${val.timezone}`,
      });
    }
  }

  const cond = val.trigger_condition ?? {};
  const action = val.action ?? {};
  const command = typeof action.command === 'string' ? action.command.toUpperCase() : undefined;

  if (command && !AUTOMATION_RULE_ACTION_TYPES.includes(command as (typeof AUTOMATION_RULE_ACTION_TYPES)[number])) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['action', 'command'],
      message: `Unsupported rule action command "${command}".`,
    });
  }

  if (action.bypassSafetyLock === true || action.ignoreSafetyLock === true || cond.bypassSafetyLock === true) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['action'],
      message: 'Automation rules cannot bypass hardware safety locks or electrical protections.',
    });
  }

  const rt = val.rule_type ?? '';
  const isBatteryRule =
    rt === 'BATTERY_THRESHOLD' ||
    rt === 'battery_threshold' ||
    rt === 'low_battery_auto_start' ||
    rt === 'high_battery_auto_stop';

  if (isBatteryRule && val.trigger_condition) {
    const startPct = cond.startPercentage ?? cond.minPercent;
    const stopPct = cond.stopPercentage ?? cond.maxPercent;
    const singlePct = cond.thresholdPercent;

    for (const [field, value] of [
      ['startPercentage', startPct],
      ['stopPercentage', stopPct],
      ['thresholdPercent', singlePct],
    ] as const) {
      if (value !== undefined) {
        if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['trigger_condition', field],
            message: `${field} must be between 0 and 100.`,
          });
        }
      }
    }

    if (typeof startPct === 'number' && typeof stopPct === 'number' && startPct >= stopPct) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['trigger_condition', 'stopPercentage'],
        message: 'Battery threshold rule requires startPercentage < stopPercentage.',
      });
    }

    if (rt === 'high_battery_auto_stop' && command === 'POWER_ON') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['action', 'command'],
        message: 'high_battery_auto_stop rules cannot command POWER_ON.',
      });
    }
  }

  if (rt === 'TEMPERATURE_GUARD' || rt === 'temperature_guard') {
    const maxTempC = cond.maxTempC ?? cond.thresholdTempC;
    if (maxTempC !== undefined) {
      if (typeof maxTempC !== 'number' || !Number.isFinite(maxTempC) || maxTempC < 10 || maxTempC > 110) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['trigger_condition', 'maxTempC'],
          message: 'Temperature guard threshold must be between 10°C and 110°C.',
        });
      }
    }
    if (command === 'POWER_ON') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['action', 'command'],
        message: 'Temperature guard rules cannot turn charging ON on overheat.',
      });
    }
  }

  if ((rt === 'DURATION_BASED' || rt === 'charging_duration') && val.trigger_condition) {
    const mins = cond.durationMinutes;
    if (mins !== undefined && (typeof mins !== 'number' || !Number.isInteger(mins) || mins < 1 || mins > 720)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['trigger_condition', 'durationMinutes'],
        message: 'durationMinutes must be an integer between 1 and 720.',
      });
    }
  }

  if ((rt === 'TIME_BASED' || rt === 'time_schedule') && val.trigger_condition) {
    const startTime = cond.startTime;
    const endTime = cond.endTime;
    const hhmm = /^([01]\d|2[0-3]):([0-5]\d)$/;
    if (startTime !== undefined && (typeof startTime !== 'string' || !hhmm.test(startTime))) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['trigger_condition', 'startTime'],
        message: 'startTime must be HH:mm (24-hour).',
      });
    }
    if (endTime !== undefined && (typeof endTime !== 'string' || !hhmm.test(endTime))) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['trigger_condition', 'endTime'],
        message: 'endTime must be HH:mm (24-hour).',
      });
    }
    if (typeof startTime === 'string' && typeof endTime === 'string' && startTime === endTime) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['trigger_condition', 'endTime'],
        message: 'startTime and endTime cannot be identical.',
      });
    }
  }
}

const createRuleBaseSchema = z.object({
  rule_name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(280).nullable().optional(),
  target_profile_id: z.string().uuid().nullable().optional(),
  rule_type: z.enum(AUTOMATION_RULE_TYPES),
  trigger_condition: z.record(z.unknown()),
  action: z.record(z.unknown()),
  priority: z.coerce.number().int().min(1).max(100).default(10),
  enabled: z.boolean().default(true),
  timezone: z.string().trim().min(1).max(64).default('UTC'),
  execution_limits: executionLimitsSchema.optional(),
});

export const createAutomationRuleSchema = createRuleBaseSchema.superRefine(
  validateRuleConditionAndActionCoherence
);

export const updateAutomationRuleSchema = createRuleBaseSchema
  .extend({
    archived: z.boolean().optional(),
  })
  .partial()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one automation rule field must be provided.',
  })
  .superRefine(validateRuleConditionAndActionCoherence);
