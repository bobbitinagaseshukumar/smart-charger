import { ApiError } from '../utils/ApiError.js';
import type { AuthenticatedUserContext } from '../types/express.js';

export const automationService = {
  async listRules(auth: AuthenticatedUserContext, deviceId: string) {
    const { data, error } = await auth.supabase
      .from('automation_rules')
      .select('*')
      .eq('device_id', deviceId)
      .eq('owner_id', auth.userId)
      .order('priority', { ascending: false });

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to fetch automation rules.');
    }
    return data ?? [];
  },

  async createRule(
    auth: AuthenticatedUserContext,
    deviceId: string,
    input: {
      rule_name: string;
      rule_type: 'battery_threshold' | 'time_schedule' | 'charging_duration' | 'manual_override';
      trigger_condition: Record<string, unknown>;
      action: Record<string, unknown>;
      priority: number;
      enabled: boolean;
    }
  ) {
    const { data, error } = await auth.supabase
      .from('automation_rules')
      .insert({
        device_id: deviceId,
        owner_id: auth.userId,
        ...input,
      })
      .select('*')
      .single();

    if (error || !data) {
      throw new ApiError(400, 'AUTOMATION_CREATE_FAILED', error?.message ?? 'Unable to create automation rule.');
    }
    return data;
  },

  async updateRule(
    auth: AuthenticatedUserContext,
    ruleId: string,
    updates: Record<string, unknown>
  ) {
    const { data, error } = await auth.supabase
      .from('automation_rules')
      .update(updates)
      .eq('id', ruleId)
      .eq('owner_id', auth.userId)
      .select('*')
      .maybeSingle();

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to update automation rule.');
    }
    if (!data) {
      throw new ApiError(404, 'RULE_NOT_FOUND', 'Automation rule not found.');
    }
    return data;
  },

  async deleteRule(auth: AuthenticatedUserContext, ruleId: string) {
    const { data, error } = await auth.supabase
      .from('automation_rules')
      .delete()
      .eq('id', ruleId)
      .eq('owner_id', auth.userId)
      .select('id')
      .maybeSingle();

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to delete automation rule.');
    }
    if (!data) {
      throw new ApiError(404, 'RULE_NOT_FOUND', 'Automation rule not found.');
    }
    return { deleted: true, ruleId };
  },
};
