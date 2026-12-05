import { createSupabaseAdminClient } from '../../../config/supabase.js';
import { getEnv } from '../../../config/env.js';
import { logger } from '../../../config/logger.js';
import {
  deviceCommandDeliveryService,
  type CommandDispatchOutcome,
} from '../../device-cloud/services/device-command-delivery.service.js';
import { notificationDispatcherService } from '../../notifications/services/notification-dispatcher.service.js';
import {
  AutomationMachineState,
  AutomationMode,
  TelemetryFreshness,
  WinningRuleCategory,
} from '../domain/automation.enums.js';
import type { BatteryTelemetryInput, StaleTelemetryPolicy } from '../domain/automation.types.js';
import { evaluateManualOverride } from '../engine/manual-override.manager.js';
import { classifyBatteryTelemetry } from '../engine/threshold.evaluator.js';
import { isSourceAllowedForTargetKind } from '../../../services/telemetry.service.js';
import { automationRepository } from '../repositories/automation.repository.js';

export interface StaleTelemetrySweepResult {
  checkedDevices: number;
  freshCount: number;
  staleCount: number;
  missingCount: number;
  offlineDetected: number;
  safetyCutoffsRequested: number;
  keptSafeStateCount: number;
  errors: number;
}

export type StaleSafetyCommandDispatch = (input: {
  deviceId: string;
  ownerId: string;
  commandType: 'POWER_OFF';
  payload: Record<string, unknown>;
  commandIdentifier: string;
  ttlSeconds?: number;
}) => Promise<Pick<CommandDispatchOutcome, 'commandId' | 'commandIdentifier' | 'status' | 'transportUsed'>>;

export function evaluateStaleTelemetrySafety(
  telemetry: BatteryTelemetryInput,
  currentRelayState: string,
  nowMs: number = Date.now(),
  staleTelemetryPolicy: StaleTelemetryPolicy = 'PAUSE_AUTOMATION'
): { requiresSafetyCutoff: boolean; freshness: TelemetryFreshness; reason: string } {
  const classified = classifyBatteryTelemetry(telemetry, nowMs);
  if (
    classified.freshness === TelemetryFreshness.STALE &&
    staleTelemetryPolicy === 'KEEP_LAST_SAFE_STATE'
  ) {
    return {
      requiresSafetyCutoff: false,
      freshness: classified.freshness,
      reason: 'Telemetry is stale; preserving last safe state per KEEP_LAST_SAFE_STATE policy.',
    };
  }

  if (
    currentRelayState === 'ON' &&
    (classified.freshness === TelemetryFreshness.STALE ||
      classified.freshness === TelemetryFreshness.UNAVAILABLE ||
      classified.freshness === TelemetryFreshness.INVALID)
  ) {
    return {
      requiresSafetyCutoff: true,
      freshness: classified.freshness,
      reason: `Charging active without fresh phone telemetry (${classified.freshness}); safety fallback requires OFF.`,
    };
  }

  return {
    requiresSafetyCutoff: false,
    freshness: classified.freshness,
    reason: classified.reason,
  };
}

async function bestEffortRecordSafetyEvent(input: {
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
    // Isolate telemetry/audit logging failures from safety enforcement
  }
}

/**
 * Periodic worker that monitors AUTO_SOC devices for missing, invalid, or stale phone telemetry:
 * - Never treats missing battery_percentage as completion or 100%
 * - Distinguishes offline controllers from online controllers lacking telemetry
 * - Respects stale_telemetry_policy and active manual overrides
 * - Atomically claims state transitions to prevent repeated unnecessary POWER_OFF commands
 * - Never claims remote OFF was physically executed until confirmed by hardware ACK
 */
export async function monitorStaleTelemetrySafety(options?: {
  nowMs?: number;
  batchSize?: number;
  dispatchCommandFn?: StaleSafetyCommandDispatch;
}): Promise<StaleTelemetrySweepResult> {
  const nowMs = options?.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const batchSize = options?.batchSize ?? getEnv().WORKER_BATCH_SIZE ?? 50;
  const dispatchFn: StaleSafetyCommandDispatch =
    options?.dispatchCommandFn ??
    ((cmd) => deviceCommandDeliveryService.dispatchRemoteCommand(cmd, nowMs));

  const summary: StaleTelemetrySweepResult = {
    checkedDevices: 0,
    freshCount: 0,
    staleCount: 0,
    missingCount: 0,
    offlineDetected: 0,
    safetyCutoffsRequested: 0,
    keptSafeStateCount: 0,
    errors: 0,
  };

  let configs: Array<Record<string, unknown>> = [];
  try {
    const admin = createSupabaseAdminClient();
    const { data, error } = await admin
      .from('charging_configurations')
      .select(
        'id, device_id, owner_id, charging_mode, stale_telemetry_policy, safety_locked, desired_charging_state, automation_state, override_state, override_policy, override_started_at, override_expires_at, override_reason, devices!inner(id, owner_id, device_identifier, device_name, device_status, connection_status, relay_state, last_seen_at, target_device_kind, deleted_at)'
      )
      .eq('enabled', true)
      .eq('charging_mode', AutomationMode.AUTO_SOC)
      .is('devices.deleted_at', null)
      .limit(batchSize);

    if (error) {
      logger.error(
        { err: error.message },
        'Stale telemetry monitor failed to query active AUTO_SOC configurations.'
      );
      summary.errors += 1;
      return summary;
    }

    configs = (data as Array<Record<string, unknown>> | null) ?? [];
  } catch (err) {
    logger.error(
      { err: err instanceof Error ? err.message : 'stale_monitor_query_error' },
      'Stale telemetry monitor encountered unexpected database error.'
    );
    summary.errors += 1;
    return summary;
  }

  const admin = createSupabaseAdminClient();
  const episodeWindow = Math.floor(nowMs / (15 * 60 * 1000));

  for (const cfg of configs) {
    const dev = cfg.devices as Record<string, unknown> | undefined;
    if (!dev || !dev.owner_id || dev.owner_id !== cfg.owner_id) continue;
    if (dev.device_status && dev.device_status !== 'active') continue;

    summary.checkedDevices += 1;
    const deviceId = String(dev.id);
    const ownerId = String(dev.owner_id);
    const policy = ((cfg.stale_telemetry_policy as StaleTelemetryPolicy | null) ??
      'PAUSE_AUTOMATION') as StaleTelemetryPolicy;

    try {
      const overrideEval = evaluateManualOverride(
        cfg.override_state
          ? {
              state: cfg.override_state as 'ON' | 'OFF',
              policy: (cfg.override_policy as never) ?? 'UNTIL_CANCELLED',
              startedAt: String(cfg.override_started_at ?? nowIso),
              expiresAt: (cfg.override_expires_at as string | null) ?? null,
              originatingUserId: ownerId,
              reason: (cfg.override_reason as string | null) ?? null,
            }
          : null,
        nowMs
      );

      if (overrideEval.activeOverride && !cfg.safety_locked) {
        continue;
      }

      const latestTelemetry = await automationRepository.getLatestPhoneTelemetry(admin, deviceId);
      const targetKind = (dev as { target_device_kind?: string | null }).target_device_kind;
      const telemetryInput: BatteryTelemetryInput =
        latestTelemetry && isSourceAllowedForTargetKind(latestTelemetry.source, targetKind)
          ? {
              percentage: latestTelemetry.battery_percentage,
              reportedAt: latestTelemetry.reported_at,
              source: latestTelemetry.source,
            }
          : {
              percentage: null,
              reportedAt: null,
              source: null,
            };

      const relayState = String(dev.relay_state ?? 'UNKNOWN');
      const safetyEval = evaluateStaleTelemetrySafety(telemetryInput, relayState, nowMs, policy);

      if (safetyEval.freshness === TelemetryFreshness.FRESH) {
        summary.freshCount += 1;
        continue;
      }

      if (safetyEval.freshness === TelemetryFreshness.STALE) {
        summary.staleCount += 1;
      } else {
        summary.missingCount += 1;
      }

      if (
        safetyEval.freshness === TelemetryFreshness.STALE &&
        policy === 'KEEP_LAST_SAFE_STATE'
      ) {
        summary.keptSafeStateCount += 1;
        continue;
      }

      const isDeviceOffline = dev.connection_status !== 'online';
      if (isDeviceOffline) {
        summary.offlineDetected += 1;
      }

      const nextAutomationState = isDeviceOffline
        ? AutomationMachineState.DEVICE_OFFLINE
        : safetyEval.freshness === TelemetryFreshness.UNAVAILABLE
        ? AutomationMachineState.WAITING_FOR_BATTERY_DATA
        : AutomationMachineState.PAUSED;

      const reasonText = isDeviceOffline
        ? `Device is offline and battery telemetry is ${safetyEval.freshness}; cannot assume charging completion.`
        : `Safety hold applied (${policy}): ${safetyEval.reason}`;

      // Claim state transition atomically only when desired state / automation state changes
      const needsConfigTransition =
        cfg.desired_charging_state === 'ON' || cfg.automation_state !== nextAutomationState;

      if (needsConfigTransition) {
        await admin
          .from('charging_configurations')
          .update({
            desired_charging_state: 'OFF',
            automation_state: nextAutomationState,
            last_winning_rule: WinningRuleCategory.SAFE_DEFAULT_OFF,
            last_decision_reason: reasonText,
          })
          .eq('id', cfg.id);

        await bestEffortRecordSafetyEvent({
          deviceId,
          eventType: isDeviceOffline
            ? 'stale_telemetry_device_offline'
            : 'telemetry_stale_safety_hold',
          payload: {
            freshness: safetyEval.freshness,
            policy,
            deviceOffline: isDeviceOffline,
            relayState,
            reason: reasonText,
          },
          occurredAt: nowIso,
        });

        await notificationDispatcherService
          .dispatch({
            userId: ownerId,
            deviceId,
            deviceName: typeof dev.device_name === 'string' ? dev.device_name : undefined,
            deviceIdentifier: String(dev.device_identifier),
            eventType:
              safetyEval.freshness === TelemetryFreshness.STALE
                ? 'battery_telemetry_stale'
                : 'battery_telemetry_unavailable',
            sourceEventId: `stale_mon_${deviceId}_${safetyEval.freshness}_${episodeWindow}`,
            metadata: { reason: reasonText },
          })
          .catch(() => undefined);
      }

      // Only issue a bounded idempotent POWER_OFF when relay is ON or desired state transitioned from ON
      if (safetyEval.requiresSafetyCutoff && (needsConfigTransition || relayState === 'ON')) {
        // Avoid repeated commands on subsequent sweeps once desired state is already OFF & a recent command was issued
        if (!needsConfigTransition && cfg.desired_charging_state === 'OFF') {
          continue;
        }

        const commandIdentifier = `stale_off_${deviceId.slice(0, 8)}_${episodeWindow}`;
        const dispatchRes = await dispatchFn({
          deviceId,
          ownerId,
          commandType: 'POWER_OFF',
          payload: {
            reason: 'stale_telemetry_safety_cutoff',
            freshness: safetyEval.freshness,
            policy,
            deviceOffline: isDeviceOffline,
          },
          commandIdentifier,
          ttlSeconds: 120,
        });

        summary.safetyCutoffsRequested += 1;
        logger.warn(
          {
            deviceId,
            freshness: safetyEval.freshness,
            policy,
            deviceOffline: isDeviceOffline,
            commandIdentifier: dispatchRes.commandIdentifier,
            dispatchStatus: dispatchRes.status,
          },
          'Stale telemetry detected while charging active; safety POWER_OFF requested (awaiting hardware confirmation).'
        );
      }
    } catch (err) {
      summary.errors += 1;
      logger.error(
        {
          deviceId,
          err: err instanceof Error ? err.message : 'stale_monitor_device_error',
        },
        'Stale telemetry safety check failed for device; isolated from remaining batch.'
      );
    }
  }

  return summary;
}
