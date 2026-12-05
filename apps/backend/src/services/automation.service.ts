import { ApiError } from '../utils/ApiError.js';
import type { AuthenticatedUserContext } from '../types/express.js';
import { validateIanaTimezone } from '../modules/automation/domain/automation.validation.js';
import { getNextScheduleRunIso } from '../modules/automation/engine/schedule.evaluator.js';

export function mapAutomationRuleRow(row: Record<string, unknown>) {
  return {
    ...row,
    id: String(row.id),
    deviceId: String(row.device_id ?? ''),
    targetProfileId: (row.target_profile_id as string | null | undefined) ?? null,
    ruleName: String(row.rule_name ?? ''),
    description: (row.description as string | null | undefined) ?? null,
    ruleType: String(row.rule_type ?? 'battery_threshold'),
    triggerCondition: (row.trigger_condition ?? {}) as Record<string, unknown>,
    action: (row.action ?? {}) as Record<string, unknown>,
    priority: typeof row.priority === 'number' ? row.priority : 10,
    enabled: Boolean(row.enabled),
    timezone: String(row.timezone ?? 'UTC'),
    executionLimits: (row.execution_limits ?? {}) as Record<string, unknown>,
    lastExecutedAt: (row.last_executed_at as string | null | undefined) ?? null,
    nextExecutionAt: (row.next_execution_at as string | null | undefined) ?? null,
    lastResult: (row.last_result as string | null | undefined) ?? null,
    failureReason: (row.failure_reason as string | null | undefined) ?? null,
    retryCount: typeof row.retry_count === 'number' ? row.retry_count : 0,
    archivedAt: (row.archived_at as string | null | undefined) ?? null,
    createdAt: String(row.created_at ?? new Date().toISOString()),
    updatedAt: String(row.updated_at ?? row.created_at ?? new Date().toISOString()),
  };
}

function computeRuleNextExecutionAt(input: {
  rule_type?: string;
  trigger_condition?: Record<string, unknown>;
  timezone?: string;
  enabled?: boolean;
}): string | null {
  if (input.enabled === false) return null;
  const rt = (input.rule_type ?? '').toUpperCase();
  if (rt !== 'TIME_BASED' && rt !== 'TIME_SCHEDULE') return null;

  const cond = input.trigger_condition ?? {};
  const startTime = typeof cond.startTime === 'string' ? cond.startTime : null;
  const endTime = typeof cond.endTime === 'string' ? cond.endTime : null;
  if (!startTime || !endTime || startTime === endTime) return null;

  try {
    return getNextScheduleRunIso({
      id: 'rule-preview',
      scheduleName: 'rule',
      startTime,
      endTime,
      timezone: input.timezone ?? String(cond.timezone ?? 'UTC'),
      repeatDays: Array.isArray(cond.daysOfWeek) ? (cond.daysOfWeek as number[]) : [0, 1, 2, 3, 4, 5, 6],
      repeatWeekly: true,
      isOneTime: false,
      scheduledDate: null,
      enabled: true,
    });
  } catch {
    return null;
  }
}

async function assertTargetProfileOwnedIfProvided(
  auth: AuthenticatedUserContext,
  targetProfileId: string | null | undefined
) {
  if (!targetProfileId) return;
  const { data, error } = await auth.supabase
    .from('target_device_profiles')
    .select('id')
    .eq('id', targetProfileId)
    .eq('owner_id', auth.userId)
    .maybeSingle();

  if (error || !data) {
    throw new ApiError(404, 'TARGET_PROFILE_NOT_FOUND', 'Target device profile was not found or not owned by user.');
  }
}

export const automationService = {
  async listRules(
    auth: AuthenticatedUserContext,
    deviceId: string,
    options?: { includeArchived?: boolean }
  ) {
    const { data, error } = await auth.supabase
      .from('automation_rules')
      .select('*')
      .eq('device_id', deviceId)
      .eq('owner_id', auth.userId)
      .order('priority', { ascending: false });

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to fetch automation rules.');
    }
    const rows = (data ?? []) as Array<Record<string, unknown>>;
    const visible = options?.includeArchived
      ? rows
      : rows.filter((row) => !row.archived_at);
    return visible.map((row) => mapAutomationRuleRow(row));
  },

  async createRule(
    auth: AuthenticatedUserContext,
    deviceId: string,
    input: {
      rule_name: string;
      description?: string | null;
      target_profile_id?: string | null;
      rule_type: string;
      trigger_condition: Record<string, unknown>;
      action: Record<string, unknown>;
      priority: number;
      enabled: boolean;
      timezone?: string;
      execution_limits?: Record<string, unknown>;
    }
  ) {
    if (input.timezone) {
      validateIanaTimezone(input.timezone);
    }
    await assertTargetProfileOwnedIfProvided(auth, input.target_profile_id);
    const nextExecutionAt = computeRuleNextExecutionAt(input);

    const insertPayload: Record<string, unknown> = {
      device_id: deviceId,
      owner_id: auth.userId,
      rule_name: input.rule_name,
      rule_type: input.rule_type,
      trigger_condition: input.trigger_condition,
      action: input.action,
      priority: input.priority,
      enabled: input.enabled,
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.target_profile_id !== undefined ? { target_profile_id: input.target_profile_id } : {}),
      ...(input.timezone ? { timezone: input.timezone } : {}),
      ...(input.execution_limits ? { execution_limits: input.execution_limits } : {}),
      ...(nextExecutionAt ? { next_execution_at: nextExecutionAt } : {}),
    };

    const { data, error } = await auth.supabase
      .from('automation_rules')
      .insert(insertPayload)
      .select('*')
      .single();

    if (error || !data) {
      throw new ApiError(400, 'AUTOMATION_CREATE_FAILED', error?.message ?? 'Unable to create automation rule.');
    }
    return mapAutomationRuleRow(data as Record<string, unknown>);
  },

  async updateRule(
    auth: AuthenticatedUserContext,
    ruleId: string,
    updates: Record<string, unknown>
  ) {
    if (typeof updates.timezone === 'string') {
      validateIanaTimezone(updates.timezone);
    }
    if (typeof updates.target_profile_id === 'string') {
      await assertTargetProfileOwnedIfProvided(auth, updates.target_profile_id);
    }

    const patch: Record<string, unknown> = { ...updates };
    if (typeof updates.archived === 'boolean') {
      delete patch.archived;
      patch.archived_at = updates.archived ? new Date().toISOString() : null;
      if (updates.archived) patch.enabled = false;
    }

    const { data, error } = await auth.supabase
      .from('automation_rules')
      .update(patch)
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
    return mapAutomationRuleRow(data as Record<string, unknown>);
  },

  async archiveRule(auth: AuthenticatedUserContext, ruleId: string) {
    return this.updateRule(auth, ruleId, {
      archived_at: new Date().toISOString(),
      enabled: false,
      last_result: 'ARCHIVED',
    });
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

  async listRuleExecutions(
    auth: AuthenticatedUserContext,
    deviceId: string,
    options?: { ruleId?: string; limit?: number }
  ) {
    const bounded = Math.min(Math.max(1, options?.limit ?? 30), 100);
    try {
      let query = auth.supabase
        .from('automation_rule_executions')
        .select('*')
        .eq('device_id', deviceId)
        .eq('owner_id', auth.userId)
        .order('executed_at', { ascending: false })
        .limit(bounded);

      if (options?.ruleId) {
        query = query.eq('rule_id', options.ruleId);
      }

      const { data, error } = await query;
      if (error) return [];
      return (data ?? []).map((row: Record<string, unknown>) => ({
        id: String(row.id),
        ruleId: (row.rule_id as string | null) ?? null,
        deviceId: String(row.device_id),
        targetProfileId: (row.target_profile_id as string | null) ?? null,
        ruleName: String(row.rule_name ?? ''),
        ruleType: String(row.rule_type ?? ''),
        triggeringCondition: (row.triggering_condition ?? {}) as Record<string, unknown>,
        previousState: (row.previous_state as string | null) ?? null,
        selectedAction: String(row.selected_action ?? ''),
        commandId: (row.command_id as string | null) ?? null,
        hardwareAckStatus: (row.hardware_ack_status as string | null) ?? null,
        executionResult: String(row.execution_result ?? 'EXECUTED'),
        failureReason: (row.failure_reason as string | null) ?? null,
        attemptNumber: typeof row.attempt_number === 'number' ? row.attempt_number : 1,
        windowKey: (row.window_key as string | null) ?? null,
        executedAt: String(row.executed_at ?? row.created_at ?? new Date().toISOString()),
      }));
    } catch {
      return [];
    }
  },
};
