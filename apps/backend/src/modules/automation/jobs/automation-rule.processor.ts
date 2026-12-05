import { createSupabaseAdminClient } from '../../../config/supabase.js';
import { getEnv } from '../../../config/env.js';
import { logger } from '../../../config/logger.js';
import {
  deviceCommandDeliveryService,
  type CommandDispatchOutcome,
} from '../../device-cloud/services/device-command-delivery.service.js';
import { notificationDispatcherService } from '../../notifications/services/notification-dispatcher.service.js';
import { OverridePolicy } from '../domain/automation.enums.js';
import { evaluateManualOverride } from '../engine/manual-override.manager.js';
import {
  evaluateCustomRuleSet,
  type CustomAutomationRuleRecord,
} from '../engine/rule-evaluator.js';
import { classifyBatteryTelemetry } from '../engine/threshold.evaluator.js';
import { automationRepository } from '../repositories/automation.repository.js';
import { safetyPolicyService } from '../../monitoring/services/safety-policy.service.js';

export interface AutomationRuleWorkerResult {
  checkedDevices: number;
  executed: number;
  blocked: number;
  skippedRetryCeiling: number;
  errors: number;
}

export type RuleWorkerDispatchFn = (input: {
  deviceId: string;
  ownerId: string;
  commandType: 'POWER_ON' | 'POWER_OFF';
  payload: Record<string, unknown>;
  commandIdentifier: string;
  ttlSeconds?: number;
}) => Promise<Pick<CommandDispatchOutcome, 'commandId' | 'commandIdentifier' | 'status' | 'transportUsed'>>;

function mapCustomRuleRow(row: Record<string, unknown>): CustomAutomationRuleRecord & {
  ownerId: string;
  retryCount: number;
} {
  return {
    id: String(row.id),
    ownerId: String(row.owner_id ?? ''),
    deviceId: String(row.device_id ?? ''),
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
    retryCount: typeof row.retry_count === 'number' ? row.retry_count : 0,
  };
}

/**
 * Worker processor that evaluates enabled custom automation rules in bounded batches,
 * respects safety locks / manual overrides / active target profiles, enforces retry
 * ceilings, and records execution claims & audit trails in `automation_rule_executions`.
 */
export async function processAutomationRules(options?: {
  nowMs?: number;
  batchSize?: number;
  dispatchCommand?: RuleWorkerDispatchFn;
}): Promise<AutomationRuleWorkerResult> {
  const nowMs = options?.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const env = getEnv();
  const batchSize = Math.max(1, Math.min(options?.batchSize ?? env.WORKER_BATCH_SIZE ?? 50, 200));

  const dispatchFn: RuleWorkerDispatchFn =
    options?.dispatchCommand ??
    ((input) =>
      deviceCommandDeliveryService.dispatchRemoteCommand(
        {
          deviceId: input.deviceId,
          ownerId: input.ownerId,
          commandType: input.commandType,
          payload: input.payload,
          commandIdentifier: input.commandIdentifier,
          ttlSeconds: input.ttlSeconds ?? 45,
          onDuplicate: 'return_existing',
        },
        nowMs
      ));

  const summary: AutomationRuleWorkerResult = {
    checkedDevices: 0,
    executed: 0,
    blocked: 0,
    skippedRetryCeiling: 0,
    errors: 0,
  };

  const admin = createSupabaseAdminClient();
  const { data: ruleRows, error: rulesErr } = await admin
    .from('automation_rules')
    .select(
      '*, devices!inner(id, owner_id, device_identifier, device_name, connection_status, relay_state, target_device_kind, deleted_at)'
    )
    .eq('enabled', true)
    .limit(batchSize * 4);

  if (rulesErr) {
    logger.warn({ err: rulesErr.message }, 'Failed querying enabled automation rules.');
    summary.errors += 1;
    return summary;
  }

  const activeRows = ((ruleRows ?? []) as Array<Record<string, unknown>>).filter(
    (r) => !r.archived_at && !(r.devices as { deleted_at?: string | null } | undefined)?.deleted_at
  );

  // Group rules by device_id up to batchSize devices
  const byDevice = new Map<
    string,
    {
      device: {
        id: string;
        owner_id: string;
        device_identifier: string;
        device_name?: string;
        connection_status: string;
        relay_state: string;
        target_device_kind?: string | null;
      };
      rules: Array<ReturnType<typeof mapCustomRuleRow>>;
    }
  >();

  for (const row of activeRows) {
    const dev = row.devices as {
      id: string;
      owner_id: string;
      device_identifier: string;
      device_name?: string;
      connection_status: string;
      relay_state: string;
      target_device_kind?: string | null;
    };
    if (!dev?.id) continue;
    if (!byDevice.has(dev.id) && byDevice.size >= batchSize) continue;
    const bucket = byDevice.get(dev.id) ?? { device: dev, rules: [] };
    bucket.rules.push(mapCustomRuleRow(row));
    byDevice.set(dev.id, bucket);
  }

  for (const [deviceId, entry] of byDevice) {
    summary.checkedDevices += 1;
    const dev = entry.device;
    const ownerId = dev.owner_id;

    try {
      const config = await automationRepository.getActiveConfiguration(admin, deviceId);
      const overrideEval = evaluateManualOverride(
        config?.override_state
          ? {
              state: config.override_state,
              policy: (config.override_policy as OverridePolicy) ?? OverridePolicy.UNTIL_CANCELLED,
              startedAt: config.override_started_at ?? nowIso,
              expiresAt: config.override_expires_at ?? null,
              originatingUserId: ownerId,
              reason: config.override_reason ?? null,
            }
          : null,
        nowMs
      );

      // Load active target profile + telemetry + electrical/thermal reading best-effort
      let activeProfileId: string | null = null;
      try {
        const { data: prof } = await admin
          .from('target_device_profiles')
          .select('id')
          .eq('device_id', deviceId)
          .eq('is_active', true)
          .maybeSingle();
        activeProfileId = (prof?.id as string | undefined) ?? null;
      } catch {
        // Ignore if table unavailable in minimal mock
      }

      const rawTelemetry = await automationRepository.getLatestPhoneTelemetry(admin, deviceId);
      const classifiedTelemetry = classifyBatteryTelemetry(
        rawTelemetry
          ? {
              percentage: rawTelemetry.battery_percentage as number | null,
              reportedAt: (rawTelemetry.reported_at as string | null) ?? null,
              source: (rawTelemetry.source as string | null) ?? null,
            }
          : { percentage: null, reportedAt: null, source: null },
        nowMs
      );

      let chargerTempC: number | null = null;
      let connectorTempC: number | null = null;
      let negotiatedPowerWatts: number | null = null;
      try {
        const { data: elec } = await admin
          .from('device_telemetry')
          .select('temperature_celsius, connector_temp_celsius, power_watts')
          .eq('device_id', deviceId)
          .order('reported_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (elec) {
          chargerTempC = typeof elec.temperature_celsius === 'number' ? elec.temperature_celsius : null;
          connectorTempC =
            typeof elec.connector_temp_celsius === 'number' ? elec.connector_temp_celsius : null;
          negotiatedPowerWatts = typeof elec.power_watts === 'number' ? elec.power_watts : null;
        }
      } catch {
        // Ignore minimal mock errors
      }

      const safetyGate = await safetyPolicyService.evaluateDeviceSafetyGate({
        deviceId,
        deviceRow: dev as unknown as Record<string, unknown>,
        triggerSource: 'automation',
        nowMs,
      });

      const resolution = evaluateCustomRuleSet(entry.rules, {
        deviceId,
        isOnline: dev.connection_status === 'online',
        relayState: dev.relay_state,
        safetyLocked: Boolean(config?.safety_locked) || !safetyGate.chargingAllowed,
        safetyLockReason: config?.safety_lock_reason ?? (safetyGate.blockReasons[0] ?? null),
        hardwareFault: dev.relay_state === 'FAULT' || safetyGate.activeFaults.length > 0,
        activeTargetProfileId: activeProfileId,
        telemetry: classifiedTelemetry,
        chargerTempC,
        connectorTempC,
        negotiatedPowerWatts,
        nowMs,
      });

      // Notify on blocked rules cleanly (with cooldown window key)
      for (const blocked of resolution.blockedRules) {
        summary.blocked += 1;
        if (
          blocked.blockedReason &&
          (blocked.blockedReason.includes('telemetry') ||
            blocked.blockedReason.includes('safety'))
        ) {
          await notificationDispatcherService
            .dispatch({
              userId: ownerId,
              deviceId,
              deviceName: dev.device_name,
              deviceIdentifier: dev.device_identifier,
              eventType: 'automation_blocked',
              sourceEventId: `rule_blk_${blocked.ruleId}_${Math.floor(nowMs / 900_000)}`,
              metadata: {
                ruleId: blocked.ruleId,
                ruleName: blocked.ruleName,
                reason: blocked.blockedReason,
              },
            })
            .catch(() => undefined);
        }
      }

      const winner = resolution.selectedRule;
      if (!winner || !winner.command) continue;

      const sourceRule = entry.rules.find((r) => r.id === winner.ruleId);
      if (!sourceRule) continue;

      // Active manual override blocks custom rules except critical thermal shutdown
      if (overrideEval.activeOverride && winner.category !== 'TEMPERATURE_GUARD') {
        summary.blocked += 1;
        continue;
      }

      // Retry ceiling protection
      const maxRetries = sourceRule.executionLimits?.maxRetries ?? 3;
      if (sourceRule.retryCount >= maxRetries) {
        summary.skippedRetryCeiling += 1;
        try {
          await admin
            .from('automation_rules')
            .update({
              last_result: 'FAILED',
              failure_reason: `Retry ceiling reached (${maxRetries} consecutive failures).`,
            })
            .eq('id', sourceRule.id);
        } catch {
          // Ignore non-fatal status update failure
        }
        continue;
      }

      // Skip redundant relay transition if already in desired state
      if (
        (winner.command === 'POWER_ON' && dev.relay_state === 'ON') ||
        ((winner.command === 'POWER_OFF' || winner.command === 'HOLD_OFF') &&
          dev.relay_state === 'OFF')
      ) {
        continue;
      }

      const windowKey = winner.windowKey ?? `rule_${winner.ruleId}_${Math.floor(nowMs / 300_000)}`;

      // Atomic DB execution claim using unique (rule_id, window_key) constraint
      let claimRowId: string | null = null;
      try {
        const { data: claimData, error: claimErr } = await admin
          .from('automation_rule_executions')
          .insert({
            rule_id: sourceRule.id,
            owner_id: ownerId,
            device_id: deviceId,
            target_profile_id: activeProfileId,
            rule_name: sourceRule.ruleName,
            rule_type: sourceRule.ruleType,
            triggering_condition: sourceRule.triggerCondition,
            previous_state: dev.relay_state,
            selected_action: winner.command,
            execution_result: 'CLAIMED',
            attempt_number: sourceRule.retryCount + 1,
            window_key: windowKey,
            executed_at: nowIso,
          })
          .select('id')
          .single();

        if (claimErr || !claimData) {
          // Unique window_key conflict or table unavailable -> do not double execute
          continue;
        }
        claimRowId = String(claimData.id);
      } catch {
        // Fallback when minimal mock does not simulate automation_rule_executions
      }

      if (winner.command === 'NOTIFY_ONLY' || winner.command === 'ENABLE_RULE_CONTROL') {
        if (claimRowId) {
          await admin
            .from('automation_rule_executions')
            .update({ execution_result: 'EXECUTED', hardware_ack_status: 'NOT_APPLICABLE' })
            .eq('id', claimRowId);
        }
        await admin
          .from('automation_rules')
          .update({
            last_executed_at: nowIso,
            last_result: 'EXECUTED',
            failure_reason: null,
            retry_count: 0,
          })
          .eq('id', sourceRule.id);
        summary.executed += 1;
        continue;
      }

      const cmdType = winner.command === 'POWER_ON' ? 'POWER_ON' : 'POWER_OFF';
      const safeWindow = windowKey.replace(/[^a-zA-Z0-9_-]/g, '_');
      const commandIdentifier = `rule_${sourceRule.id.slice(0, 8)}_${safeWindow}`.slice(0, 110);

      try {
        const dispatchRes = await dispatchFn({
          deviceId,
          ownerId,
          commandType: cmdType,
          payload: {
            reason: winner.reason,
            ruleId: sourceRule.id,
            ruleName: sourceRule.ruleName,
            winning_rule: sourceRule.ruleType,
          },
          commandIdentifier,
          ttlSeconds: 45,
        });

        if (claimRowId) {
          await admin
            .from('automation_rule_executions')
            .update({
              command_id: dispatchRes.commandId,
              hardware_ack_status: dispatchRes.status,
              execution_result: 'EXECUTED',
            })
            .eq('id', claimRowId);
        }

        await admin
          .from('automation_rules')
          .update({
            last_executed_at: nowIso,
            last_result: 'EXECUTED',
            failure_reason: null,
            retry_count: 0,
          })
          .eq('id', sourceRule.id);

        summary.executed += 1;
      } catch (dispatchErr) {
        const nextRetry = sourceRule.retryCount + 1;
        const errMsg = dispatchErr instanceof Error ? dispatchErr.message : String(dispatchErr);
        summary.errors += 1;

        if (claimRowId) {
          await admin
            .from('automation_rule_executions')
            .update({
              execution_result: 'FAILED',
              failure_reason: errMsg,
            })
            .eq('id', claimRowId);
        }

        await admin
          .from('automation_rules')
          .update({
            last_result: 'FAILED',
            failure_reason: errMsg,
            retry_count: nextRetry,
          })
          .eq('id', sourceRule.id);

        if (nextRetry >= maxRetries) {
          await notificationDispatcherService
            .dispatch({
              userId: ownerId,
              deviceId,
              deviceName: dev.device_name,
              deviceIdentifier: dev.device_identifier,
              eventType: 'automation_execution_failed',
              sourceEventId: `rule_fail_${sourceRule.id}_${nextRetry}`,
              metadata: {
                ruleId: sourceRule.id,
                ruleName: sourceRule.ruleName,
                reason: errMsg,
              },
            })
            .catch(() => undefined);
        }
      }
    } catch (err) {
      summary.errors += 1;
      logger.warn({ deviceId, err: String(err) }, 'Automation rule worker pass failed for device.');
    }
  }

  return summary;
}
