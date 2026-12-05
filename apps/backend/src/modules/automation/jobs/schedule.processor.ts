import { createSupabaseAdminClient } from '../../../config/supabase.js';
import { getEnv } from '../../../config/env.js';
import { logger } from '../../../config/logger.js';
import {
  deviceCommandDeliveryService,
  type CommandDispatchOutcome,
} from '../../device-cloud/services/device-command-delivery.service.js';
import { AutomationMachineState, AutomationMode, WinningRuleCategory } from '../domain/automation.enums.js';
import type { ScheduleDefinition } from '../domain/automation.types.js';
import { detectMissedSchedules, evaluateSchedules } from '../engine/schedule.evaluator.js';
import { evaluateManualOverride } from '../engine/manual-override.manager.js';
import { notificationDispatcherService } from '../../notifications/services/notification-dispatcher.service.js';
import { safetyPolicyService } from '../../monitoring/services/safety-policy.service.js';

export interface ScheduleWorkerSweepResult {
  checkedDevices: number;
  activated: number;
  deactivated: number;
  skippedOffline: number;
  skippedSafetyOrOverride: number;
  errors: number;
}

export type ScheduleWorkerCommandDispatch = (input: {
  deviceId: string;
  ownerId: string;
  commandType: 'POWER_ON' | 'POWER_OFF';
  payload: Record<string, unknown>;
  commandIdentifier: string;
  ttlSeconds?: number;
}) => Promise<Pick<CommandDispatchOutcome, 'commandId' | 'commandIdentifier' | 'status' | 'transportUsed'>>;

/**
 * Restart-safe, idempotent schedule transition check.
 * Uses `lastTriggeredWindowKey` so backend restarts inside the same window
 * never dispatch duplicate POWER_ON commands.
 */
export function detectPendingScheduleActivation(
  schedules: ScheduleDefinition[],
  nowMs: number = Date.now()
): {
  shouldTriggerOn: boolean;
  scheduleId: string | null;
  windowKey: string | null;
} {
  const result = evaluateSchedules(schedules, nowMs);
  if (!result.isActive || !result.activeSchedule || !result.windowKey) {
    return { shouldTriggerOn: false, scheduleId: null, windowKey: null };
  }

  if (result.activeSchedule.lastTriggeredWindowKey === result.windowKey) {
    return { shouldTriggerOn: false, scheduleId: result.activeSchedule.id, windowKey: result.windowKey };
  }

  return {
    shouldTriggerOn: true,
    scheduleId: result.activeSchedule.id,
    windowKey: result.windowKey,
  };
}

function mapScheduleRows(rows: Array<Record<string, unknown>>): ScheduleDefinition[] {
  return rows.map((row) => ({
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
    lastTriggeredWindowKey: (row.last_triggered_window_key as string | null | undefined) ?? null,
  }));
}

async function bestEffortRecordScheduleEvent(input: {
  deviceId: string;
  eventType: string;
  payload: Record<string, unknown>;
  occurredAt: string;
}) {
  try {
    const admin = createSupabaseAdminClient();
    await admin.from('device_events').insert({
      device_id: input.deviceId,
      event_type: input.eventType,
      event_source: 'backend_rule_engine',
      event_payload: input.payload,
      occurred_at: input.occurredAt,
    });
  } catch {
    // Isolate audit insert errors from core schedule processing
  }
}

/**
 * Periodic worker that evaluates active SCHEDULE-mode devices in bounded batches:
 * - Evaluates schedules in each schedule's configured IANA timezone
 * - Atomically claims `last_triggered_window_key` before dispatching POWER_ON to prevent duplicates
 * - Never enqueues POWER_ON to offline devices (respects EXPIRE_IF_OFFLINE safety policy)
 * - Dispatches idempotent POWER_OFF when a scheduled charging window ends or STOP_ONLY window is active
 */
export async function processScheduledCharging(options?: {
  nowMs?: number;
  batchSize?: number;
  dispatchCommandFn?: ScheduleWorkerCommandDispatch;
}): Promise<ScheduleWorkerSweepResult> {
  const nowMs = options?.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const batchSize = options?.batchSize ?? getEnv().WORKER_BATCH_SIZE ?? 50;
  const dispatchFn: ScheduleWorkerCommandDispatch =
    options?.dispatchCommandFn ??
    ((cmd) => deviceCommandDeliveryService.dispatchRemoteCommand(cmd, nowMs));

  const summary: ScheduleWorkerSweepResult = {
    checkedDevices: 0,
    activated: 0,
    deactivated: 0,
    skippedOffline: 0,
    skippedSafetyOrOverride: 0,
    errors: 0,
  };

  let configs: Array<Record<string, unknown>> = [];
  try {
    const admin = createSupabaseAdminClient();
    const { data, error } = await admin
      .from('charging_configurations')
      .select(
        'id, device_id, owner_id, charging_mode, safety_locked, safety_lock_reason, desired_charging_state, automation_state, override_state, override_policy, override_started_at, override_expires_at, override_reason, devices!inner(id, owner_id, device_identifier, device_name, device_status, connection_status, relay_state, deleted_at)'
      )
      .eq('enabled', true)
      .eq('charging_mode', AutomationMode.SCHEDULE)
      .is('devices.deleted_at', null)
      .limit(batchSize);

    if (error) {
      logger.error({ err: error.message }, 'Schedule worker failed to query active configurations.');
      summary.errors += 1;
      return summary;
    }

    configs = (data as Array<Record<string, unknown>> | null) ?? [];
  } catch (err) {
    logger.error(
      { err: err instanceof Error ? err.message : 'schedule_query_error' },
      'Schedule worker encountered unexpected database error.'
    );
    summary.errors += 1;
    return summary;
  }

  const admin = createSupabaseAdminClient();

  for (const cfg of configs) {
    const dev = cfg.devices as Record<string, unknown> | undefined;
    if (!dev || !dev.owner_id || dev.owner_id !== cfg.owner_id) continue;
    if (dev.device_status && dev.device_status !== 'active') continue;

    summary.checkedDevices += 1;
    const deviceId = String(dev.id);
    const ownerId = String(dev.owner_id);

    try {
      const overrideEval = evaluateManualOverride(
        cfg.override_state
          ? {
              state: cfg.override_state as 'ON' | 'OFF',
              policy:
                (cfg.override_policy as never) ?? 'UNTIL_CANCELLED',
              startedAt: String(cfg.override_started_at ?? nowIso),
              expiresAt: (cfg.override_expires_at as string | null) ?? null,
              originatingUserId: ownerId,
              reason: (cfg.override_reason as string | null) ?? null,
            }
          : null,
        nowMs
      );

      if (cfg.safety_locked || dev.relay_state === 'FAULT' || overrideEval.activeOverride) {
        summary.skippedSafetyOrOverride += 1;
        continue;
      }

      const safetyGate = await safetyPolicyService.evaluateDeviceSafetyGate({
        deviceId,
        deviceRow: dev,
        triggerSource: 'schedule',
        nowMs,
      });
      if (!safetyGate.chargingAllowed) {
        summary.skippedSafetyOrOverride += 1;
        continue;
      }

      const { data: schedRows, error: schedErr } = await admin
        .from('charging_schedules')
        .select('*')
        .eq('device_id', deviceId)
        .eq('owner_id', ownerId)
        .eq('enabled', true)
        .order('created_at', { ascending: true });

      if (schedErr) {
        logger.warn({ deviceId, err: schedErr.message }, 'Failed loading schedules for device.');
        summary.errors += 1;
        continue;
      }

      const schedules = mapScheduleRows(
        ((schedRows as Array<Record<string, unknown>> | null) ?? []).filter((r) => !r.archived_at)
      );
      if (schedules.length === 0) continue;

      const evalOut = evaluateSchedules(schedules, nowMs);
      const pending = detectPendingScheduleActivation(schedules, nowMs);

      if (!evalOut.isActive) {
        const missedList = detectMissedSchedules(schedules, nowMs - 3_600_000, nowMs);
        for (const missed of missedList) {
          await bestEffortRecordScheduleEvent({
            deviceId,
            eventType: 'schedule_missed',
            payload: {
              scheduleId: missed.scheduleId,
              windowKey: missed.windowKey,
              expectedStartIso: missed.expectedStartIso,
              reason: missed.reason,
            },
            occurredAt: nowIso,
          });
          await notificationDispatcherService
            .dispatch({
              userId: ownerId,
              deviceId,
              eventType: 'charging_schedule_missed',
              sourceEventId: `sched_miss_${missed.windowKey}`,
              metadata: {
                scheduleId: missed.scheduleId,
                scheduleName: missed.scheduleName,
                reason: missed.reason,
              },
            })
            .catch(() => undefined);
          try {
            await admin
              .from('charging_schedules')
              .update({ last_missed_at: nowIso })
              .eq('id', missed.scheduleId);
          } catch {
            // Non-fatal metadata update
          }
        }
      }

      logger.debug(
        {
          deviceId,
          isActive: evalOut.isActive,
          shouldTriggerOn: pending.shouldTriggerOn,
          windowKey: evalOut.windowKey,
        },
        'Evaluated device charging schedules.'
      );

      if (pending.shouldTriggerOn && pending.scheduleId && pending.windowKey) {
        const { data: claimed } = await admin
          .from('charging_schedules')
          .update({ last_triggered_window_key: pending.windowKey })
          .eq('id', pending.scheduleId)
          .eq('device_id', deviceId)
          .eq('owner_id', ownerId)
          .or(
            `last_triggered_window_key.is.null,last_triggered_window_key.neq.${pending.windowKey}`
          )
          .select('id')
          .maybeSingle();

        if (!claimed) {
          continue;
        }

        if (dev.connection_status !== 'online') {
          summary.skippedOffline += 1;
          await bestEffortRecordScheduleEvent({
            deviceId,
            eventType: 'schedule_skipped_offline',
            payload: {
              scheduleId: pending.scheduleId,
              windowKey: pending.windowKey,
              reason: 'Device offline at schedule start; POWER_ON blocked by EXPIRE_IF_OFFLINE policy.',
            },
            occurredAt: nowIso,
          });
          logger.info(
            { deviceId, scheduleId: pending.scheduleId, windowKey: pending.windowKey },
            'Skipped schedule POWER_ON activation because device is offline.'
          );
          continue;
        }

        const safeWindowSuffix = pending.windowKey.replace(/[^a-zA-Z0-9_-]/g, '_');
        const commandIdentifier = `sched_on_${pending.scheduleId.slice(0, 8)}_${safeWindowSuffix}`;

        await admin
          .from('charging_configurations')
          .update({
            desired_charging_state: 'ON',
            automation_state: AutomationMachineState.ON,
            last_winning_rule: WinningRuleCategory.ACTIVE_SCHEDULE,
            last_decision_reason: evalOut.reason,
          })
          .eq('id', cfg.id);

        const dispatchRes = await dispatchFn({
          deviceId,
          ownerId,
          commandType: 'POWER_ON',
          payload: {
            reason: 'schedule_window_started',
            scheduleId: pending.scheduleId,
            windowKey: pending.windowKey,
          },
          commandIdentifier,
          ttlSeconds: 45,
        });

        await bestEffortRecordScheduleEvent({
          deviceId,
          eventType: 'schedule_activated',
          payload: {
            scheduleId: pending.scheduleId,
            windowKey: pending.windowKey,
            commandIdentifier: dispatchRes.commandIdentifier,
            dispatchStatus: dispatchRes.status,
          },
          occurredAt: nowIso,
        });

        try {
          await admin
            .from('charging_optimization_plans')
            .update({ plan_status: 'PLAN_EXECUTING', updated_at: nowIso })
            .eq('linked_schedule_id', pending.scheduleId)
            .eq('plan_status', 'PLAN_SCHEDULED');
        } catch {
          // Non-blocking plan sync for unit mocks without plan table
        }

        summary.activated += 1;
        logger.info(
          {
            deviceId,
            scheduleId: pending.scheduleId,
            windowKey: pending.windowKey,
            commandStatus: dispatchRes.status,
          },
          'Schedule window activated and signed POWER_ON submitted.'
        );
        continue;
      }

      // Deactivate if outside active window (or STOP_ONLY active) and previously desired ON or relay ON
      if (!evalOut.isActive && (cfg.desired_charging_state === 'ON' || dev.relay_state === 'ON')) {
        const stopStateClaimed =
          cfg.desired_charging_state === 'ON'
            ? (
                await admin
                  .from('charging_configurations')
                  .update({
                    desired_charging_state: 'OFF',
                    automation_state:
                      evalOut.activeSchedule?.scheduleAction === 'STOP_ONLY'
                        ? AutomationMachineState.OFF
                        : AutomationMachineState.WAITING_FOR_SCHEDULE,
                    last_winning_rule: WinningRuleCategory.SAFE_DEFAULT_OFF,
                    last_decision_reason: evalOut.reason,
                  })
                  .eq('id', cfg.id)
                  .eq('desired_charging_state', 'ON')
                  .select('id')
                  .maybeSingle()
              ).data
            : null;

        if (!stopStateClaimed && dev.relay_state !== 'ON') {
          continue;
        }

        // Key OFF commands per window/minute bucket so repeated ticks don't spam duplicate commands
        const bucket = evalOut.windowKey
          ? evalOut.windowKey.replace(/[^a-zA-Z0-9_-]/g, '_')
          : nowIso.slice(0, 16).replace(/[^a-zA-Z0-9]/g, '');
        const offCommandId = `sched_off_${String(cfg.id).slice(0, 8)}_${bucket}`;

        const offRes = await dispatchFn({
          deviceId,
          ownerId,
          commandType: 'POWER_OFF',
          payload: {
            reason:
              evalOut.activeSchedule?.scheduleAction === 'STOP_ONLY'
                ? 'schedule_stop_only_window'
                : 'schedule_window_ended',
            scheduleId: evalOut.activeSchedule?.id ?? null,
          },
          commandIdentifier: offCommandId,
          ttlSeconds: 120,
        });

        await bestEffortRecordScheduleEvent({
          deviceId,
          eventType: 'schedule_ended',
          payload: {
            reason: evalOut.reason,
            commandIdentifier: offRes.commandIdentifier,
            dispatchStatus: offRes.status,
          },
          occurredAt: nowIso,
        });

        summary.deactivated += 1;
        logger.info(
          { deviceId, commandIdentifier: offRes.commandIdentifier, status: offRes.status },
          'Schedule deactivation POWER_OFF submitted.'
        );
      }
    } catch (err) {
      summary.errors += 1;
      logger.error(
        {
          deviceId,
          err: err instanceof Error ? err.message : 'schedule_device_error',
        },
        'Schedule evaluation failed for device; isolated from remaining batch.'
      );
    }
  }

  return summary;
}
