import { z } from 'zod';

const timeRegex = /^([01]\d|2[0-3]):([0-5]\d)(:[0-5]\d)?$/;

export const scheduleIdParamSchema = z.object({
  scheduleId: z.string().uuid('Invalid schedule UUID.'),
});

export const createScheduleSchema = z
  .object({
    schedule_name: z.string().trim().min(1).max(100),
    start_time: z.string().regex(timeRegex, 'start_time must be HH:MM or HH:MM:SS.'),
    end_time: z.string().regex(timeRegex, 'end_time must be HH:MM or HH:MM:SS.'),
    timezone: z.string().trim().min(1).max(64).default('UTC'),
    repeat_days: z
      .array(z.coerce.number().int().min(0).max(6))
      .min(1, 'Select at least one day of the week.'),
    repeat_weekly: z.boolean().default(true),
    enabled: z.boolean().default(true),
  })
  .refine((s) => s.start_time !== s.end_time, {
    message: 'start_time and end_time cannot be identical.',
    path: ['end_time'],
  });

export const updateScheduleSchema = z
  .object({
    schedule_name: z.string().trim().min(1).max(100).optional(),
    start_time: z.string().regex(timeRegex).optional(),
    end_time: z.string().regex(timeRegex).optional(),
    timezone: z.string().trim().min(1).max(64).optional(),
    repeat_days: z.array(z.coerce.number().int().min(0).max(6)).min(1).optional(),
    repeat_weekly: z.boolean().optional(),
    enabled: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one schedule field must be provided.',
  });
