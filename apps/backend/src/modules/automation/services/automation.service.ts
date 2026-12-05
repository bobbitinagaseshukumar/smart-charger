import { createSupabaseAdminClient } from '../../../config/supabase.js';
import { ApiError } from '../../../utils/ApiError.js';
import type { AuthenticatedUserContext } from '../../../types/express.js';
import { chargingService } from '../../../services/charging.service.js';
import {
  AutomationMode,
  DurationStatus,
  OverridePolicy,
  SyncStatus,
  WinningRuleCategory,
} from '../domain/automation.enums.js';
import type { DeviceAutomationContext } from '../domain/automation.types.js';
import { validateIanaTimezone, validateModeTransition } from '../domain/automation.validation.js';
import { deriveChargingLifecycleState } from '../engine/charging.state-machine.js';
import { evaluateDeviceAutomation } from '../engine/automation.engine.js';
import { createDurationDeadline } from '../engine/duration.evaluator.js';
import { buildManualOverride } from '../engine/manual-override.manager.js';
import {
  evaluateCustomRuleSet,
  type CustomAutomationRuleRecord,
} from '../engine/rule-evaluator.js';
import { getNextScheduleRunIso } from '../engine/schedule.evaluator.js';
import { automationRepository, type ConfigurationRow } from '../repositories/automation.repository.js';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { TelemetryClassification } from '../domain/automation.types.js';

async function loadAndEvaluateCustomRules(
  client: SupabaseClient,
  input: {
    device: { id: string; connection_status: string; relay_state: string };
    config: ConfigurationRow | null;
    classifiedTelemetry: TelemetryClassification;
  }
) {
  try {
    const [rulesRes, profRes] = await Promise.all([
      client
        .from('automation_rules')
        .select('*')
        .eq('device_id', input.device.id)
        .eq('enabled', true)
        .order('priority', { ascending: false }),
      client
        .from('target_device_profiles')
        .select('id')
        .eq('device_id', input.device.id)
        .eq('is_active', true)
        .maybeSingle(),
    ]);

    const customRules: CustomAutomationRuleRecord[] = ((rulesRes.data ?? []) as Array<Record<string, unknown>>)
      .filter((r) => !r.archived_at)
      .map((row) => ({
        id: String(row.id),
        deviceId: String(row.device_id ?? input.device.id),
        targetProfileId: (row.target_profile_id as string | null | undefined) ?? null,
        ruleName: String(row.rule_name ?? ''),
        ruleType: String(row.rule_type ?? 'battery_threshold'),
        triggerCondition: (row.trigger_condition ?? {}) as Record<string, unknown>,
        action: (row.action ?? {}) as Record<string, unknown>,
        priority: typeof row.priority === 'number' ? row.priority : 10,
        enabled: Boolean(row.enabled),
        timezone: String(row.timezone ?? 'UTC'),
        executionLimits: (row.execution_limits ?? {}) as CustomAutomationRuleRecord['executionLimits'],
        lastExecutedAt: (row.last_executed_at as string | null | undefined) ?? null,
        nextExecutionAt: (row.next_execution_at as string | null | undefined) ?? null,
        archivedAt: (row.archived_at as string | null | undefined) ?? null,
      }));

    if (customRules.length === 0) return null;

    return evaluateCustomRuleSet(customRules, {
      deviceId: input.device.id,
      isOnline: input.device.connection_status === 'online',
      relayState: input.device.relay_state,
      safetyLocked: Boolean(input.config?.safety_locked),
      safetyLockReason: input.config?.safety_lock_reason ?? null,
      hardwareFault: input.device.relay_state === 'FAULT',
      activeTargetProfileId: (profRes.data?.id as string | undefined) ?? null,
      telemetry: input.classifiedTelemetry,
    });
  } catch {
    return null;
  }
}
import { configurationVersionService } from './configuration-version.service.js';
import { automationSyncService } from './automation-sync.service.js';
import { SupabaseBatteryTelemetryService } from './battery-telemetry.service.js';
import { notificationDispatcherService } from '../../notifications/services/notification-dispatcher.service.js';
import { mapScheduleRow } from '../../../services/schedule.service.js';

export function mapConfigurationToRule(deviceId: string, config: ConfigurationRow | null) {
  return {
    deviceId,
    mode: (config?.charging_mode as AutomationMode) ?? AutomationMode.AUTO_SOC,
    startPercent: config?.start_percentage ?? 20,
    stopPercent: config?.stop_percentage ?? 85,
    durationMinutes: config?.duration_minutes ?? 60,
    autoRevertToAuto: config?.auto_revert_to_auto ?? true,
    staleTelemetryPolicy:
      (config?.stale_telemetry_policy as 'PAUSE_AUTOMATION' | 'HOLD_OFF' | 'KEEP_LAST_SAFE_STATE' | undefined) ??
      'PAUSE_AUTOMATION',
    maxContinuousOnSec: 14400,
    staleTelemetryTimeoutSec: 900,
    ruleVersion: config?.configuration_version ?? 0,
    appliedVersion: config?.applied_version ?? 0,
    syncStatus: config?.sync_status ?? SyncStatus.PENDING_SYNC,
    desiredChargingState: config?.desired_charging_state ?? 'OFF',
    automationState: config?.automation_state ?? 'OFF',
    durationExpiresAt: config?.duration_expires_at ?? null,
    durationStatus: config?.duration_status ?? 'IDLE',
    safetyLocked: Boolean(config?.safety_locked),
    safetyLockReason: config?.safety_lock_reason ?? null,
    updatedAt: config?.updated_at ?? new Date().toISOString(),
  };
}

export const automationEngineService = {
  async getAutomationBundle(auth: AuthenticatedUserContext, deviceId: string) {
    const device = await automationRepository.getDeviceForUser(auth.supabase, deviceId, auth.userId);
    const config = await automationRepository.getActiveConfiguration(auth.supabase, deviceId);
    const schedules = await automationRepository.listSchedules(auth.supabase, deviceId);
    const telemetrySvc = new SupabaseBatteryTelemetryService(auth.supabase);
    const latestTelemetry = await telemetrySvc.getLatestReading(
      deviceId,
      (device as { target_device_kind?: string | null }).target_device_kind
    );

    const ctx = this.buildContext(device, config, schedules, latestTelemetry);
    const evaluation = evaluateDeviceAutomation(ctx);
    const classifiedTelemetry = telemetrySvc.classifyReading(latestTelemetry);
    const chargingLifecycleState = deriveChargingLifecycleState({
      isOnline: device.connection_status === 'online',
      relayState: device.relay_state,
      safetyLocked: Boolean(config?.safety_locked),
      durationStatus: config?.duration_status ?? null,
    });

    const customRes = await loadAndEvaluateCustomRules(auth.supabase, {
      device,
      config,
      classifiedTelemetry,
    });
    const activeCustomRuleId = customRes?.selectedRule?.ruleId ?? null;
    const blockedReason = config?.safety_locked
      ? config.safety_lock_reason ?? 'Hardware safety lock active.'
      : customRes && customRes.blockedRules.length > 0
        ? customRes.blockedRules[0].blockedReason ?? customRes.blockedRules[0].reason
        : null;

    const nextScheduledRunAt = schedules
      .filter((s) => s.enabled)
      .map((s) => {
        try {
          return getNextScheduleRunIso(s);
        } catch {
          return null;
        }
      })
      .filter((v): v is string => Boolean(v))
      .sort()[0] ?? null;

    return {
      device,
      configuration: config,
      rule: mapConfigurationToRule(deviceId, config),
      schedules,
      telemetry: classifiedTelemetry,
      evaluation,
      chargingLifecycleState,
      activeCustomRuleId,
      blockedReason,
      nextScheduledRunAt,
      targetTelemetryBlocked:
        classifiedTelemetry.freshness !== 'FRESH' || classifiedTelemetry.sourceCategory === 'UNAVAILABLE',
      sync: {
        configurationVersion: config?.configuration_version ?? 0,
        appliedVersion: config?.applied_version ?? 0,
        syncStatus: config?.sync_status ?? SyncStatus.PENDING_SYNC,
        lastSyncedAt: config?.last_synced_at ?? null,
      },
    };
  },

  async updateConfiguration(
    auth: AuthenticatedUserContext,
    deviceId: string,
    input: {
      charging_mode: AutomationMode;
      start_percentage: number;
      stop_percentage: number;
      duration_minutes: number;
      auto_revert_to_auto: boolean;
      stale_telemetry_policy?: 'PAUSE_AUTOMATION' | 'HOLD_OFF' | 'KEEP_LAST_SAFE_STATE';
      expected_version?: number;
      idempotency_key?: string;
    }
  ) {
    const device = await automationRepository.getDeviceForUser(auth.supabase, deviceId, auth.userId);
    const current = await automationRepository.getActiveConfiguration(auth.supabase, deviceId);
    if (current) {
      validateModeTransition(current.charging_mode as AutomationMode, input.charging_mode);
    }

    const { configuration, deduplicated } = await configurationVersionService.saveVersionedConfiguration(
      auth.supabase,
      {
        deviceId,
        ownerId: auth.userId,
        startPercentage: input.start_percentage,
        stopPercentage: input.stop_percentage,
        chargingMode: input.charging_mode,
        durationMinutes: input.duration_minutes,
        autoRevertToAuto: input.auto_revert_to_auto,
        staleTelemetryPolicy: input.stale_telemetry_policy,
        expectedVersion: input.expected_version,
        idempotencyKey: input.idempotency_key,
      }
    );

    const schedules = await automationRepository.listSchedules(auth.supabase, deviceId);
    const syncRes = await automationSyncService.pushConfigurationToController({
      deviceId,
      deviceIdentifier: device.device_identifier,
      config: configuration,
      schedules,
    });

    await notificationDispatcherService
      .dispatch({
        userId: auth.userId,
        deviceId,
        deviceName: device.device_name,
        deviceIdentifier: device.device_identifier,
        eventType:
          input.charging_mode === AutomationMode.PAUSED
            ? 'automation_paused'
            : input.charging_mode === AutomationMode.MANUAL_OFF
              ? 'automation_disabled'
              : 'automation_enabled',
        sourceEventId: `auto_cfg_${configuration.id}_v${configuration.configuration_version}`,
        metadata: {
          chargingMode: input.charging_mode,
          reason: `Thresholds ${input.start_percentage}%-${input.stop_percentage}% (${input.charging_mode}).`,
        },
      })
      .catch(() => undefined);

    return {
      configuration,
      rule: mapConfigurationToRule(deviceId, configuration),
      deduplicated,
      sync: syncRes,
    };
  },

  async evaluateAndDispatch(auth: AuthenticatedUserContext, deviceId: string) {
    const device = await automationRepository.getDeviceForUser(auth.supabase, deviceId, auth.userId);
    const config = await automationRepository.getActiveConfiguration(auth.supabase, deviceId);
    const schedules = await automationRepository.listSchedules(auth.supabase, deviceId);
    const telemetrySvc = new SupabaseBatteryTelemetryService(auth.supabase);
    const latestTelemetry = await telemetrySvc.getLatestReading(
      deviceId,
      (device as { target_device_kind?: string | null }).target_device_kind
    );

    const ctx = this.buildContext(device, config, schedules, latestTelemetry);
    const evaluation = evaluateDeviceAutomation(ctx);
    const classifiedTelemetry = telemetrySvc.classifyReading(latestTelemetry);

    const customRes = await loadAndEvaluateCustomRules(auth.supabase, {
      device,
      config,
      classifiedTelemetry,
    });
    const winner = customRes?.selectedRule;
    const lockedOrOverridden =
      evaluation.winningRule === WinningRuleCategory.HARDWARE_SAFETY_LOCK ||
      evaluation.winningRule === WinningRuleCategory.EXPLICIT_SAFETY_SHUTDOWN ||
      evaluation.winningRule === WinningRuleCategory.MANUAL_OFF_OVERRIDE ||
      evaluation.winningRule === WinningRuleCategory.MANUAL_ON_OVERRIDE;
    const canApplyCustomRule =
      winner &&
      winner.command &&
      winner.command !== 'NOTIFY_ONLY' &&
      winner.command !== 'ENABLE_RULE_CONTROL' &&
      (!lockedOrOverridden ||
        (winner.category === 'TEMPERATURE_GUARD' && winner.command === 'POWER_OFF'));

    if (canApplyCustomRule && customRes?.desiredState) {
      evaluation.desiredState = customRes.desiredState;
      evaluation.reason = `${winner.reason} (Custom rule priority ${winner.priority})`;
    }

    if (
      classifiedTelemetry.freshness === 'STALE' ||
      classifiedTelemetry.freshness === 'UNAVAILABLE'
    ) {
      await notificationDispatcherService
        .dispatch({
          userId: auth.userId,
          deviceId,
          deviceName: device.device_name,
          deviceIdentifier: device.device_identifier,
          eventType:
            classifiedTelemetry.freshness === 'STALE'
              ? 'battery_telemetry_stale'
              : 'battery_telemetry_unavailable',
          sourceEventId: `tel_warn_${deviceId}_${classifiedTelemetry.freshness}_${Math.floor(Date.now() / 900000)}`,
          metadata: {
            reason: classifiedTelemetry.reason,
          },
        })
        .catch(() => undefined);
    }

    const admin = createSupabaseAdminClient();
    if (config) {
      await admin
        .from('charging_configurations')
        .update({
          desired_charging_state: evaluation.desiredState,
          automation_state: evaluation.machineState,
          last_winning_rule: evaluation.winningRule,
          last_decision_reason: evaluation.reason,
          ...(evaluation.overrideExpired
            ? {
                override_state: null,
                override_policy: null,
                override_started_at: null,
                override_expires_at: null,
                override_reason: null,
              }
            : {}),
        })
        .eq('id', config.id);
    }

    let dispatchedCommand = null;
    if (
      device.relay_state !== evaluation.desiredState &&
      device.relay_state !== 'FAULT'
    ) {
      dispatchedCommand = await chargingService.dispatchCommand(auth, deviceId, {
        commandType: evaluation.desiredState === 'ON' ? 'POWER_ON' : 'POWER_OFF',
        commandPayload: {
          winning_rule: evaluation.winningRule,
          reason: evaluation.reason,
        },
      });
    }

    return {
      evaluation,
      dispatchedCommand,
    };
  },

  async setManualOverride(
    auth: AuthenticatedUserContext,
    deviceId: string,
    input: {
      state: 'ON' | 'OFF';
      policy: OverridePolicy;
      duration_minutes?: number;
      next_transition_at?: string;
      reason?: string;
    }
  ) {
    const device = await automationRepository.getDeviceForUser(auth.supabase, deviceId, auth.userId);
    const config = await automationRepository.getActiveConfiguration(auth.supabase, deviceId);
    if (!config) {
      throw new ApiError(404, 'CONFIGURATION_NOT_FOUND', 'Configure automation settings for this device first.');
    }

    if (config.safety_locked && input.state === 'ON') {
      throw new ApiError(423, 'SAFETY_LOCKED', 'Hardware safety lock is active; manual ON cannot override safety protections.');
    }

    const override = buildManualOverride({
      state: input.state,
      policy: input.policy,
      originatingUserId: auth.userId,
      durationMinutes: input.duration_minutes,
      nextTransitionAtIso: input.next_transition_at,
      reason: input.reason,
    });

    const { data: updated, error } = await auth.supabase
      .from('charging_configurations')
      .update({
        override_state: override.state,
        override_policy: override.policy,
        override_started_at: override.startedAt,
        override_expires_at: override.expiresAt,
        override_reason: override.reason,
        sync_status: SyncStatus.PENDING_SYNC,
      })
      .eq('id', config.id)
      .eq('owner_id', auth.userId)
      .select('*')
      .single();

    if (error || !updated) {
      throw new ApiError(500, 'OVERRIDE_FAILED', 'Unable to save manual override.');
    }

    const command = await chargingService.dispatchCommand(auth, device.id, {
      commandType: override.state === 'ON' ? 'POWER_ON' : 'POWER_OFF',
      commandPayload: {
        override_policy: override.policy,
        override_expires_at: override.expiresAt,
        reason: override.reason,
      },
    });

    return {
      override,
      configuration: updated,
      command,
    };
  },

  async clearManualOverride(auth: AuthenticatedUserContext, deviceId: string) {
    await automationRepository.getDeviceForUser(auth.supabase, deviceId, auth.userId);
    const config = await automationRepository.getActiveConfiguration(auth.supabase, deviceId);
    if (!config) {
      throw new ApiError(404, 'CONFIGURATION_NOT_FOUND', 'No active configuration found.');
    }

    const { data, error } = await auth.supabase
      .from('charging_configurations')
      .update({
        override_state: null,
        override_policy: null,
        override_started_at: null,
        override_expires_at: null,
        override_reason: null,
        sync_status: SyncStatus.PENDING_SYNC,
      })
      .eq('id', config.id)
      .eq('owner_id', auth.userId)
      .select('*')
      .single();

    if (error || !data) {
      throw new ApiError(500, 'OVERRIDE_CLEAR_FAILED', 'Unable to cancel manual override.');
    }

    await notificationDispatcherService
      .dispatch({
        userId: auth.userId,
        deviceId,
        deviceName: (data as { device_name?: string }).device_name,
        eventType: 'automation_resumed',
        sourceEventId: `ovr_clear_${deviceId}_${Math.floor(Date.now() / 60_000)}`,
        metadata: {
          reason: 'Manual override cleared by user; automatic rules resumed control.',
        },
      })
      .catch(() => undefined);

    const resumedEvaluation = await this.evaluateAndDispatch(auth, deviceId).catch(() => null);

    return { cleared: true, configuration: data, resumedEvaluation };
  },

  async startDurationCharging(
    auth: AuthenticatedUserContext,
    deviceId: string,
    input: {
      duration_minutes: number;
      command_identifier?: string;
      replace_active?: boolean;
      requested_power_w?: number;
    }
  ) {
    const device = await automationRepository.getDeviceForUser(auth.supabase, deviceId, auth.userId);
    const config = await automationRepository.getActiveConfiguration(auth.supabase, deviceId);
    if (!config) {
      throw new ApiError(404, 'CONFIGURATION_NOT_FOUND', 'No active configuration found for device.');
    }
    if (config.safety_locked) {
      throw new ApiError(423, 'SAFETY_LOCKED', 'Hardware safety lock is active; duration charging blocked.');
    }

    const activeExpiryMs = config.duration_expires_at
      ? new Date(config.duration_expires_at).getTime()
      : NaN;
    if (
      config.duration_status === DurationStatus.ACTIVE &&
      Number.isFinite(activeExpiryMs) &&
      activeExpiryMs > Date.now() &&
      !input.replace_active
    ) {
      throw new ApiError(
        409,
        'DURATION_ALREADY_ACTIVE',
        'A timed charging session is already active; cancel it or pass replace_active=true.'
      );
    }

    const deadline = createDurationDeadline(input.duration_minutes);
    const { data: updated, error } = await auth.supabase
      .from('charging_configurations')
      .update({
        charging_mode: AutomationMode.DURATION,
        duration_minutes: deadline.durationMinutes,
        duration_started_at: deadline.startedAt,
        duration_expires_at: deadline.expiresAt,
        duration_status: DurationStatus.ACTIVE,
        duration_off_dispatched_at: null,
        sync_status: SyncStatus.PENDING_SYNC,
      })
      .eq('id', config.id)
      .eq('owner_id', auth.userId)
      .select('*')
      .single();

    if (error || !updated) {
      throw new ApiError(500, 'DURATION_START_FAILED', 'Unable to persist duration session.');
    }

    const command = await chargingService.dispatchCommand(auth, device.id, {
      commandType: 'POWER_ON',
      commandIdentifier: input.command_identifier,
      commandPayload: {
        mode: AutomationMode.DURATION,
        duration_minutes: deadline.durationMinutes,
        duration_expires_at: deadline.expiresAt,
        ...(input.requested_power_w !== undefined
          ? { requested_power_w: input.requested_power_w }
          : {}),
      },
    });

    return {
      duration: deadline,
      configuration: updated,
      command,
    };
  },

  async cancelDurationCharging(auth: AuthenticatedUserContext, deviceId: string) {
    const device = await automationRepository.getDeviceForUser(auth.supabase, deviceId, auth.userId);
    const config = await automationRepository.getActiveConfiguration(auth.supabase, deviceId);
    if (!config) {
      throw new ApiError(404, 'CONFIGURATION_NOT_FOUND', 'No active configuration found.');
    }

    const { data: updated, error } = await auth.supabase
      .from('charging_configurations')
      .update({
        duration_status: DurationStatus.CANCELLED,
        duration_expires_at: null,
        sync_status: SyncStatus.PENDING_SYNC,
      })
      .eq('id', config.id)
      .eq('owner_id', auth.userId)
      .select('*')
      .single();

    if (error || !updated) {
      throw new ApiError(500, 'DURATION_CANCEL_FAILED', 'Unable to cancel duration charging.');
    }

    const command = await chargingService.dispatchCommand(auth, device.id, {
      commandType: 'POWER_OFF',
      commandPayload: { reason: 'duration_cancelled' },
    });

    return {
      cancelled: true,
      configuration: updated,
      command,
    };
  },

  async upsertSchedule(
    auth: AuthenticatedUserContext,
    deviceId: string,
    scheduleId: string | null,
    input: {
      schedule_name: string;
      start_time: string;
      end_time: string;
      timezone: string;
      target_profile_id?: string | null;
      repeat_days: number[];
      repeat_weekly: boolean;
      is_one_time: boolean;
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
    if (scheduleId) {
      const { data, error } = await auth.supabase
        .from('charging_schedules')
        .update(input)
        .eq('id', scheduleId)
        .eq('device_id', deviceId)
        .eq('owner_id', auth.userId)
        .select('*')
        .maybeSingle();
      if (error || !data) {
        throw new ApiError(404, 'SCHEDULE_NOT_FOUND', 'Schedule not found.');
      }
      return mapScheduleRow(data as Record<string, unknown>);
    }

    const { data, error } = await auth.supabase
      .from('charging_schedules')
      .insert({ device_id: deviceId, owner_id: auth.userId, ...input })
      .select('*')
      .single();

    if (error || !data) {
      throw new ApiError(400, 'SCHEDULE_CREATE_FAILED', error?.message ?? 'Unable to create schedule.');
    }
    return mapScheduleRow(data as Record<string, unknown>);
  },

  async getAutomationHistory(
    auth: AuthenticatedUserContext,
    deviceId: string,
    limit = 50,
    filters?: { category?: string; outcome?: string }
  ) {
    await automationRepository.getDeviceForUser(auth.supabase, deviceId, auth.userId);
    const bounded = Math.min(Math.max(1, limit), 100);
    const entries: Array<{
      id: string;
      deviceId: string;
      category: 'COMMAND' | 'AUTOMATION' | 'SCHEDULE' | 'SAFETY' | 'TELEMETRY' | 'OVERRIDE';
      title: string;
      detail: string;
      outcome: 'SUCCESS' | 'PENDING' | 'FAILED' | 'WARNING' | 'INFO';
      source: string;
      createdAt: string;
    }> = [];

    try {
      const [commandsRes, eventsRes, faultsRes, ruleExecRes] = await Promise.all([
        auth.supabase
          .from('device_commands')
          .select('id, command_type, command_status, command_payload, failure_reason, issued_at, acked_at')
          .eq('device_id', deviceId)
          .order('issued_at', { ascending: false })
          .limit(bounded),
        auth.supabase
          .from('device_events')
          .select('id, event_type, severity, summary, metadata, created_at')
          .eq('device_id', deviceId)
          .order('created_at', { ascending: false })
          .limit(bounded),
        auth.supabase
          .from('device_faults')
          .select('id, fault_code, severity, description, detected_at, resolved_at')
          .eq('device_id', deviceId)
          .order('detected_at', { ascending: false })
          .limit(20),
        auth.supabase
          .from('automation_rule_executions')
          .select('id, rule_name, rule_type, selected_action, execution_result, failure_reason, hardware_ack_status, executed_at')
          .eq('device_id', deviceId)
          .order('executed_at', { ascending: false })
          .limit(bounded),
      ]);

      for (const cmd of commandsRes.data ?? []) {
        const payload = (cmd.command_payload ?? {}) as Record<string, unknown>;
        const outcome =
          cmd.command_status === 'ACKNOWLEDGED' || cmd.command_status === 'APPLIED'
            ? 'SUCCESS'
            : cmd.command_status === 'FAILED' || cmd.command_status === 'REJECTED' || cmd.command_status === 'EXPIRED'
              ? 'FAILED'
              : 'PENDING';
        entries.push({
          id: `cmd_${cmd.id}`,
          deviceId,
          category: payload.override_policy ? 'OVERRIDE' : 'COMMAND',
          title: `Command ${cmd.command_type} (${cmd.command_status})`,
          detail:
            (cmd.failure_reason as string | null) ??
            (payload.reason as string | undefined) ??
            'Sent to controller for relay execution.',
          outcome,
          source: String(payload.winning_rule ?? 'COMMAND_DISPATCH'),
          createdAt: String(cmd.acked_at ?? cmd.issued_at ?? new Date().toISOString()),
        });
      }

      for (const ev of eventsRes.data ?? []) {
        const evType = String(ev.event_type ?? '');
        const category = evType.includes('safety') || evType.includes('fault')
          ? 'SAFETY'
          : evType.includes('schedule')
            ? 'SCHEDULE'
            : evType.includes('telemetry')
              ? 'TELEMETRY'
              : 'AUTOMATION';
        entries.push({
          id: `evt_${ev.id}`,
          deviceId,
          category,
          title: evType.replace(/_/g, ' '),
          detail: String(ev.summary ?? 'Automation state recorded.'),
          outcome: ev.severity === 'error' || ev.severity === 'critical' ? 'WARNING' : 'INFO',
          source: evType,
          createdAt: String(ev.created_at ?? new Date().toISOString()),
        });
      }

      for (const fault of faultsRes.data ?? []) {
        entries.push({
          id: `fault_${fault.id}`,
          deviceId,
          category: 'SAFETY',
          title: `Safety fault: ${fault.fault_code}`,
          detail: String(fault.description ?? 'Hardware fault lock engaged.'),
          outcome: fault.resolved_at ? 'INFO' : 'WARNING',
          source: String(fault.fault_code),
          createdAt: String(fault.detected_at ?? new Date().toISOString()),
        });
      }

      for (const exec of ruleExecRes.data ?? []) {
        const resLabel = String(exec.execution_result ?? 'EXECUTED');
        const mappedOutcome =
          resLabel === 'EXECUTED'
            ? 'SUCCESS'
            : resLabel === 'FAILED'
              ? 'FAILED'
              : resLabel === 'BLOCKED'
                ? 'WARNING'
                : 'INFO';
        entries.push({
          id: `rex_${exec.id}`,
          deviceId,
          category: 'AUTOMATION',
          title: `Rule "${String(exec.rule_name ?? 'Rule')}" → ${String(exec.selected_action ?? 'ACTION')} (${resLabel})`,
          detail:
            (exec.failure_reason as string | null) ??
            `Rule ${String(exec.rule_type ?? '')} execution ${resLabel.toLowerCase()}${exec.hardware_ack_status ? ` (ACK: ${exec.hardware_ack_status})` : ''}.`,
          outcome: mappedOutcome,
          source: String(exec.rule_type ?? 'CUSTOM_RULE'),
          createdAt: String(exec.executed_at ?? new Date().toISOString()),
        });
      }
    } catch {
      // Minimal test mocks without secondary history tables degrade cleanly
    }

    return entries
      .filter((entry) => {
        if (filters?.category && entry.category !== filters.category.toUpperCase()) return false;
        if (filters?.outcome && entry.outcome !== filters.outcome.toUpperCase()) return false;
        return true;
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, bounded);
  },

  buildContext(
    device: {
      id: string;
      device_identifier: string;
      connection_status: string;
      relay_state: string;
    },
    config: ConfigurationRow | null,
    schedules: ReturnType<typeof automationRepository.listSchedules> extends Promise<infer T> ? T : never,
    telemetry: { percentage: number | null; reportedAt: string | null; source: string | null }
  ): DeviceAutomationContext {
    return {
      deviceId: device.id,
      deviceIdentifier: device.device_identifier,
      isOnline: device.connection_status === 'online',
      confirmedRelayState: device.relay_state as DeviceAutomationContext['confirmedRelayState'],
      lastConfirmedCommandId: null,
      mode: (config?.charging_mode as AutomationMode) ?? AutomationMode.AUTO_SOC,
      thresholds: {
        startPercentage: config?.start_percentage ?? 20,
        stopPercentage: config?.stop_percentage ?? 85,
      },
      previousDecision: config?.desired_charging_state ?? 'OFF',
      telemetry,
      schedules,
      manualOverride: config?.override_state
        ? {
            state: config.override_state,
            policy: (config.override_policy as OverridePolicy) ?? OverridePolicy.UNTIL_CANCELLED,
            startedAt: config.override_started_at ?? new Date().toISOString(),
            expiresAt: config.override_expires_at,
            originatingUserId: config.owner_id,
            reason: config.override_reason,
          }
        : null,
      duration: {
        status: (config?.duration_status as DurationStatus) ?? DurationStatus.IDLE,
        durationMinutes: config?.duration_minutes ?? 60,
        startedAt: config?.duration_started_at ?? null,
        expiresAt: config?.duration_expires_at ?? null,
        offDispatchedAt: config?.duration_off_dispatched_at ?? null,
      },
      safety: {
        hardwareFault: device.relay_state === 'FAULT',
        safetyLocked: Boolean(config?.safety_locked),
        safetyLockReason: config?.safety_lock_reason ?? null,
        explicitSafetyShutdown: false,
      },
      configurationVersion: config?.configuration_version ?? 0,
      appliedVersion: config?.applied_version ?? 0,
      syncStatus: (config?.sync_status as SyncStatus) ?? SyncStatus.PENDING_SYNC,
      staleTelemetryPolicy:
        (config?.stale_telemetry_policy as 'PAUSE_AUTOMATION' | 'HOLD_OFF' | 'KEEP_LAST_SAFE_STATE' | undefined) ??
        'PAUSE_AUTOMATION',
    };
  },
};
