import { createSupabaseAdminClient } from '../../../config/supabase.js';
import { getEnv } from '../../../config/env.js';
import { computeHmacSignature } from '../../../utils/commandId.js';
import { automationSyncService } from '../../automation/services/automation-sync.service.js';
import { automationRepository, type ConfigurationRow } from '../../automation/repositories/automation.repository.js';
import { websocketCloudTransport } from '../transports/websocket.transport.js';
import { mqttCloudTransport } from '../transports/mqtt.transport.js';

export interface ReconcileSummary {
  deviceId: string;
  expiredCommandIds: string[];
  deliveredPendingCommandIds: string[];
  pushedConfigVersion: number | null;
}

/**
 * Reconciles desired cloud configuration and safe queued commands after a device
 * reconnects, while expiring stale POWER_ON commands and outdated TTL entries.
 */
export const deviceReconciliationService = {
  async reconcileOnReconnect(input: {
    deviceId: string;
    deviceIdentifier: string;
    controllerAppliedVersion?: number;
    nowMs?: number;
  }): Promise<ReconcileSummary> {
    const admin = createSupabaseAdminClient();
    const nowMs = input.nowMs ?? Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const expiredCommandIds: string[] = [];
    const deliveredPendingCommandIds: string[] = [];

    const { data: pendingCmds } = await admin
      .from('device_commands')
      .select('id, command_identifier, command_type, command_payload, expires_at')
      .eq('device_id', input.deviceId)
      .in('command_status', ['PENDING', 'SENT'])
      .order('created_at', { ascending: true });

    const signingKey = getEnv().DEVICE_COMMAND_HMAC_SECRET || 'unprovisioned-signing-key';

    for (const cmd of pendingCmds ?? []) {
      const expiresMs = new Date(cmd.expires_at).getTime();
      const isExpired = !Number.isFinite(expiresMs) || expiresMs <= nowMs;
      const isUnsafeReconnectPowerOn = cmd.command_type === 'POWER_ON';

      if (isExpired || isUnsafeReconnectPowerOn) {
        await admin
          .from('device_commands')
          .update({
            command_status: 'EXPIRED',
            error_message: isUnsafeReconnectPowerOn
              ? 'Expired during reconnect to prevent delayed POWER_ON surprise.'
              : 'Command TTL expired before delivery.',
          })
          .eq('id', cmd.id);
        expiredCommandIds.push(cmd.id);
        continue;
      }

      const envelope = {
        version: 1,
        message_id: cmd.id,
        command_identifier: cmd.command_identifier,
        command_type: cmd.command_type,
        payload: cmd.command_payload ?? {},
        issued_at: nowIso,
        expires_at: cmd.expires_at,
        signature: computeHmacSignature(
          signingKey,
          `${input.deviceIdentifier}:${cmd.command_identifier}:${cmd.command_type}:${cmd.expires_at}`
        ),
      };

      const sent =
        (await websocketCloudTransport.sendToDevice(
          input.deviceId,
          input.deviceIdentifier,
          envelope
        )) ||
        (await mqttCloudTransport.sendToDevice(input.deviceId, input.deviceIdentifier, envelope));

      if (sent) {
        await admin
          .from('device_commands')
          .update({ command_status: 'SENT', sent_at: nowIso })
          .eq('id', cmd.id);
        deliveredPendingCommandIds.push(cmd.id);
      }
    }

    let pushedConfigVersion: number | null = null;
    const { data: activeConfig } = await admin
      .from('charging_configurations')
      .select('*')
      .eq('device_id', input.deviceId)
      .eq('enabled', true)
      .maybeSingle();

    if (activeConfig) {
      const cfg = activeConfig as ConfigurationRow;
      const controllerVersion = input.controllerAppliedVersion ?? cfg.applied_version;
      if (controllerVersion < cfg.configuration_version || cfg.sync_status !== 'SYNCHRONIZED') {
        const schedules = await automationRepository.listSchedules(admin, input.deviceId);
        await automationSyncService.pushConfigurationToController({
          deviceId: input.deviceId,
          deviceIdentifier: input.deviceIdentifier,
          config: cfg,
          schedules,
        });
        pushedConfigVersion = cfg.configuration_version;
      }
    }

    return {
      deviceId: input.deviceId,
      expiredCommandIds,
      deliveredPendingCommandIds,
      pushedConfigVersion,
    };
  },
};
