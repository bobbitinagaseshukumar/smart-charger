import { createSupabaseAdminClient } from '../../../config/supabase.js';
import { getEnv } from '../../../config/env.js';
import { computeHmacSignature } from '../../../utils/commandId.js';
import { websocketGateway } from '../../../integrations/websocket/websocket.server.js';
import { publishDeviceCommand } from '../../../integrations/mqtt/mqtt.publisher.js';
import { AutomationMode, OverridePolicy, SyncStatus } from '../domain/automation.enums.js';
import { StaleConfigurationError } from '../domain/automation.errors.js';
import {
  CONTROLLER_CONTRACT_VERSION,
  type ControllerAutomationAckPayload,
  type ControllerAutomationConfigPayload,
} from '../interfaces/controller-automation.interface.js';
import type { ConfigurationRow } from '../repositories/automation.repository.js';
import type { ScheduleDefinition } from '../domain/automation.types.js';
import { notificationDispatcherService } from '../../notifications/services/notification-dispatcher.service.js';

export const automationSyncService = {
  buildControllerPayload(input: {
    deviceIdentifier: string;
    config: ConfigurationRow;
    schedules: ScheduleDefinition[];
    nowMs?: number;
  }): ControllerAutomationConfigPayload {
    const nowMs = input.nowMs ?? Date.now();
    const issuedAt = new Date(nowMs).toISOString();
    const validityExpiresAt = new Date(nowMs + 24 * 60 * 60 * 1000).toISOString();
    const signingKey = getEnv().DEVICE_COMMAND_HMAC_SECRET || 'unprovisioned-signing-key';

    const unsigned = {
      contract_version: CONTROLLER_CONTRACT_VERSION,
      device_identifier: input.deviceIdentifier,
      configuration_version: input.config.configuration_version,
      mode: input.config.charging_mode as AutomationMode,
      thresholds: {
        start_percentage: input.config.start_percentage,
        stop_percentage: input.config.stop_percentage,
      },
      schedules: input.schedules.map((s) => ({
        id: s.id,
        startTime: s.startTime,
        endTime: s.endTime,
        timezone: s.timezone,
        repeatDays: s.repeatDays,
        isOneTime: s.isOneTime,
        scheduledDate: s.scheduledDate,
        enabled: s.enabled,
      })),
      duration_deadline_iso:
        input.config.duration_status === 'ACTIVE' ? input.config.duration_expires_at : null,
      manual_override: input.config.override_state
        ? {
            state: input.config.override_state,
            policy: (input.config.override_policy as OverridePolicy) ?? OverridePolicy.UNTIL_CANCELLED,
            expires_at_iso: input.config.override_expires_at,
          }
        : null,
      validity_expires_at_iso: validityExpiresAt,
      safety_constraints: {
        max_continuous_on_sec: 14400,
        stale_telemetry_cutoff_sec: 900,
        power_restore_default_state: 'OFF' as const,
        watchdog_required: true as const,
      },
      issued_at_iso: issuedAt,
    };

    const signature = computeHmacSignature(
      signingKey,
      `${unsigned.device_identifier}:v${unsigned.configuration_version}:${unsigned.issued_at_iso}`
    );

    return { ...unsigned, signature };
  },

  async pushConfigurationToController(input: {
    deviceId: string;
    deviceIdentifier: string;
    config: ConfigurationRow;
    schedules: ScheduleDefinition[];
  }): Promise<{ dispatched: boolean; syncStatus: SyncStatus }> {
    const payload = this.buildControllerPayload({
      deviceIdentifier: input.deviceIdentifier,
      config: input.config,
      schedules: input.schedules,
    });

    const sentWs = websocketGateway.sendToDevice(input.deviceId, {
      type: 'SYNC_AUTOMATION_CONFIG',
      ...payload,
    });

    const sentMqtt = sentWs
      ? false
      : await publishDeviceCommand(input.deviceIdentifier, {
          version: 1,
          message_id: input.config.id,
          command_identifier: `sync_${input.deviceId.slice(0, 8)}_v${input.config.configuration_version}`,
          command_type: 'SET_CHARGING_RULE',
          payload: payload as unknown as Record<string, unknown>,
          issued_at: payload.issued_at_iso,
          expires_at: payload.validity_expires_at_iso,
          signature: payload.signature,
        });

    const dispatched = sentWs || sentMqtt;
    // Never mark SYNCHRONIZED until controller explicitly acknowledges the applied version!
    return {
      dispatched,
      syncStatus: SyncStatus.PENDING_SYNC,
    };
  },

  async handleControllerSyncAck(ack: ControllerAutomationAckPayload) {
    const admin = createSupabaseAdminClient();
    const { data: device } = await admin
      .from('devices')
      .select('id, owner_id')
      .eq('device_identifier', ack.device_identifier)
      .is('deleted_at', null)
      .maybeSingle();

    if (!device) return;

    const { data: activeConfig } = await admin
      .from('charging_configurations')
      .select('*')
      .eq('device_id', device.id)
      .eq('enabled', true)
      .maybeSingle();

    if (!activeConfig) return;

    if (ack.applied_configuration_version < activeConfig.applied_version) {
      throw new StaleConfigurationError(
        ack.applied_configuration_version,
        activeConfig.applied_version
      );
    }

    const isSynchronized =
      ack.execution_status !== 'REJECTED' &&
      ack.applied_configuration_version >= activeConfig.configuration_version;

    const nowIso = new Date().toISOString();
    await admin
      .from('charging_configurations')
      .update({
        applied_version: ack.applied_configuration_version,
        sync_status: isSynchronized ? SyncStatus.SYNCHRONIZED : SyncStatus.CONFLICT,
        last_synced_at: nowIso,
        safety_locked: ack.safety_lock.locked,
        safety_lock_reason: ack.safety_lock.reason,
      })
      .eq('id', activeConfig.id);

    await admin
      .from('devices')
      .update({
        relay_state: ack.actual_relay_state,
        connection_status: 'online',
        last_seen_at: nowIso,
      })
      .eq('id', device.id);

    if (device.owner_id) {
      websocketGateway.emitToUser(device.owner_id, {
        type: 'charging.configuration.updated',
        deviceId: device.id,
        payload: {
          appliedVersion: ack.applied_configuration_version,
          targetVersion: activeConfig.configuration_version,
          syncStatus: isSynchronized ? SyncStatus.SYNCHRONIZED : SyncStatus.CONFLICT,
          actualRelayState: ack.actual_relay_state,
          safetyLock: ack.safety_lock,
        },
        timestamp: nowIso,
      });

      if (!isSynchronized) {
        await notificationDispatcherService
          .dispatch({
            userId: device.owner_id as string,
            deviceId: device.id as string,
            deviceIdentifier: ack.device_identifier,
            eventType: 'device_config_sync_failed',
            sourceEventId: `sync_fail_${device.id}_v${ack.applied_configuration_version}_${Date.now()}`,
            metadata: {
              reason: `Controller status ${ack.execution_status} at applied version v${ack.applied_configuration_version} (expected v${activeConfig.configuration_version}).`,
            },
          })
          .catch(() => undefined);
      } else if (activeConfig.sync_status === SyncStatus.CONFLICT || activeConfig.sync_status === SyncStatus.FAILED) {
        await notificationDispatcherService
          .dispatch({
            userId: device.owner_id as string,
            deviceId: device.id as string,
            deviceIdentifier: ack.device_identifier,
            eventType: 'automation_resumed',
            sourceEventId: `sync_ok_${device.id}_v${ack.applied_configuration_version}`,
            metadata: { resolvedAutomatically: true },
          })
          .catch(() => undefined);
      }
    }
  },
};
