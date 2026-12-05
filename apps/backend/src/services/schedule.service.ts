import { ApiError } from '../utils/ApiError.js';
import type { AuthenticatedUserContext } from '../types/express.js';
import { validateIanaTimezone } from '../modules/automation/domain/automation.validation.js';
import type { ScheduleDefinition } from '../modules/automation/domain/automation.types.js';
import {
  detectScheduleConflicts,
  getNextScheduleRunIso,
} from '../modules/automation/engine/schedule.evaluator.js';

export function mapScheduleRow(
  row: Record<string, unknown>,
  conflictsWithIds: string[] = []
) {
  const startRaw = String(row.start_time ?? '00:00');
  const endRaw = String(row.end_time ?? '00:00');
  const def = toScheduleDef(row);
  let computedNextRun: string | null = (row.next_run_at as string | null | undefined) ?? null;
  if (def.enabled && !(row.archived_at as string | null | undefined)) {
    try {
      computedNextRun = getNextScheduleRunIso(def) ?? computedNextRun;
    } catch {
      // Preserve stored value if timezone helper fails
    }
  } else {
    computedNextRun = null;
  }

  return {
    ...row,
    id: String(row.id),
    deviceId: String(row.device_id),
    targetProfileId: (row.target_profile_id as string | null | undefined) ?? null,
    label: String(row.schedule_name ?? ''),
    startTimeLocal: startRaw.slice(0, 5),
    endTimeLocal: endRaw.slice(0, 5),
    daysOfWeek: Array.isArray(row.repeat_days) ? (row.repeat_days as number[]) : [],
    repeatWeekly: Boolean(row.repeat_weekly),
    enabled: Boolean(row.enabled),
    timezone: String(row.timezone ?? 'UTC'),
    isOneTime: Boolean(row.is_one_time),
    scheduledDate: (row.scheduled_date as string | null | undefined) ?? null,
    scheduleAction:
      (row.schedule_action as 'CHARGE_WINDOW' | 'START_ONLY' | 'STOP_ONLY' | undefined) ??
      'CHARGE_WINDOW',
    priority: typeof row.priority === 'number' ? row.priority : 10,
    conflictsWithIds,
    nextRunAt: computedNextRun,
    lastExecutedAt: (row.last_executed_at as string | null | undefined) ?? null,
    lastMissedAt: (row.last_missed_at as string | null | undefined) ?? null,
    archivedAt: (row.archived_at as string | null | undefined) ?? null,
  };
}

function toScheduleDef(row: Record<string, unknown>): ScheduleDefinition {
  return {
    id: String(row.id),
    scheduleName: String(row.schedule_name ?? ''),
    startTime: String(row.start_time ?? '00:00'),
    endTime: String(row.end_time ?? '00:00'),
    timezone: String(row.timezone ?? 'UTC'),
    repeatDays: Array.isArray(row.repeat_days) ? (row.repeat_days as number[]) : [],
    repeatWeekly: Boolean(row.repeat_weekly),
    isOneTime: Boolean(row.is_one_time),
    scheduledDate: (row.scheduled_date as string | null | undefined) ?? null,
    scheduleAction:
      (row.schedule_action as ScheduleDefinition['scheduleAction']) ?? 'CHARGE_WINDOW',
    priority: typeof row.priority === 'number' ? row.priority : 10,
    enabled: Boolean(row.enabled),
  };
}

export const scheduleService = {
  async listSchedules(auth: AuthenticatedUserContext, deviceId: string) {
    const { data, error } = await auth.supabase
      .from('charging_schedules')
      .select('*')
      .eq('device_id', deviceId)
      .eq('owner_id', auth.userId)
      .order('created_at', { ascending: false });

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to fetch charging schedules.');
    }
    const rows = ((data ?? []) as Array<Record<string, unknown>>).filter(
      (row) => !row.archived_at
    );
    const conflicts = detectScheduleConflicts(rows.map(toScheduleDef));
    return rows.map((row) => mapScheduleRow(row, conflicts[String(row.id)] ?? []));
  },

  async createSchedule(
    auth: AuthenticatedUserContext,
    deviceId: string,
    input: {
      schedule_name: string;
      start_time: string;
      end_time: string;
      timezone: string;
      target_profile_id?: string | null;
      repeat_days: number[];
      repeat_weekly: boolean;
      is_one_time?: boolean;
      scheduled_date?: string | null;
      schedule_action?: 'CHARGE_WINDOW' | 'START_ONLY' | 'STOP_ONLY';
      priority?: number;
      enabled: boolean;
    }
  ) {
    validateIanaTimezone(input.timezone);
    if (input.target_profile_id) {
      const { data: profile, error: profErr } = await auth.supabase
        .from('target_device_profiles')
        .select('id')
        .eq('id', input.target_profile_id)
        .eq('owner_id', auth.userId)
        .maybeSingle();
      if (profErr || !profile) {
        throw new ApiError(404, 'TARGET_PROFILE_NOT_FOUND', 'Target device profile was not found or not owned by user.');
      }
    }

    const { data, error } = await auth.supabase
      .from('charging_schedules')
      .insert({
        device_id: deviceId,
        owner_id: auth.userId,
        ...input,
      })
      .select('*')
      .single();

    if (error || !data) {
      throw new ApiError(400, 'SCHEDULE_CREATE_FAILED', error?.message ?? 'Unable to create charging schedule.');
    }
    return mapScheduleRow(data as Record<string, unknown>);
  },

  async updateSchedule(
    auth: AuthenticatedUserContext,
    scheduleId: string,
    updates: Record<string, unknown>
  ) {
    if (typeof updates.timezone === 'string') {
      validateIanaTimezone(updates.timezone);
    }
    const { data, error } = await auth.supabase
      .from('charging_schedules')
      .update(updates)
      .eq('id', scheduleId)
      .eq('owner_id', auth.userId)
      .select('*')
      .maybeSingle();

    if (error) {
      throw new ApiError(400, 'SCHEDULE_UPDATE_FAILED', error.message);
    }
    if (!data) {
      throw new ApiError(404, 'SCHEDULE_NOT_FOUND', 'Charging schedule not found.');
    }
    return mapScheduleRow(data as Record<string, unknown>);
  },

  async deleteSchedule(auth: AuthenticatedUserContext, scheduleId: string) {
    const { data, error } = await auth.supabase
      .from('charging_schedules')
      .delete()
      .eq('id', scheduleId)
      .eq('owner_id', auth.userId)
      .select('id')
      .maybeSingle();

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to delete charging schedule.');
    }
    if (!data) {
      throw new ApiError(404, 'SCHEDULE_NOT_FOUND', 'Charging schedule not found.');
    }
    return { deleted: true, scheduleId };
  },
};
