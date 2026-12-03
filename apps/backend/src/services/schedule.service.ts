import { ApiError } from '../utils/ApiError.js';
import type { AuthenticatedUserContext } from '../types/express.js';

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
    return data ?? [];
  },

  async createSchedule(
    auth: AuthenticatedUserContext,
    deviceId: string,
    input: {
      schedule_name: string;
      start_time: string;
      end_time: string;
      timezone: string;
      repeat_days: number[];
      repeat_weekly: boolean;
      enabled: boolean;
    }
  ) {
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
    return data;
  },

  async updateSchedule(
    auth: AuthenticatedUserContext,
    scheduleId: string,
    updates: Record<string, unknown>
  ) {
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
    return data;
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
