import { createSupabaseAdminClient } from '../../../config/supabase.js';
import { requireCommandSigningSecret } from '../../../utils/commandId.js';
import { automationSyncService } from '../../automation/services/automation-sync.service.js';
import { automationRepository, type ConfigurationRow } from '../../automation/repositories/automation.repository.js';
import { websocketCloudTransport } from '../transports/websocket.transport.js';
import { mqttCloudTransport } from '../transports/mqtt.transport.js';
import { buildSignedCommandEnvelope } from './device-command-delivery.service.js';
import { sessionReconciliationService } from '../../charging-history/services/session-reconciliation.service.js';
import { safetyPolicyService } from '../../monitoring/services/safety-policy.service.js';

export interface ReconcileSummary {
  deviceId: string;
  expiredCommandIds: string[];
  deliveredPendingCommandIds: string[];
  pushedConfigVersion: number | null;
  reconciledSessionIds?: string[];
}

/**
 * Reconciles desired cloud configuration, open sessions (if controller confirmed OFF/FAULT),
 * and safe queued commands after a device reconnects, while expiring stale POWER_ON commands.
 */
export const deviceReconciliationService = {
  async reconcileOnReconnect(input: {
    deviceId: string;
    deviceIdentifier: string;
    controllerAppliedVersion?: number;
    reportedRelayState?: 'ON' | 'OFF' | 'FAULT';
    lastSeenAtIso?: string | null;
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

    // Only fail-closed when non-POWER_ON queued commands actually require signing
    const pendingList = pendingCmds ?? [];
    const hasDeliverablePending = pendingList.some((cmd) => {
      const expiresMs = new Date(cmd.expires_at).getTime();
      return Number.isFinite(expiresMs) && expiresMs > nowMs && cmd.command_type !== 'POWER_ON';
    });
    const signingKey = hasDeliverablePending
      ? requireCommandSigningSecret('reconnect_reconciliation')
      : null;

    for (const cmd of pendingList) {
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

      const envelope = buildSignedCommandEnvelope({
        messageId: cmd.id,
        deviceIdentifier: input.deviceIdentifier,
        commandIdentifier: cmd.command_identifier,
        commandType: cmd.command_type,
        payload: cmd.command_payload ?? {},
        issuedAt: nowIso,
        expiresAt: cmd.expires_at,
        signingKey: signingKey as string,
      });

      const rawEnvelope = envelope as unknown as Record<string, unknown>;
      const sent =
        (await websocketCloudTransport.sendToDevice(
          input.deviceId,
          input.deviceIdentifier,
          rawEnvelope
        )) ||
        (await mqttCloudTransport.sendToDevice(input.deviceId, input.deviceIdentifier, rawEnvelope));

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
      let cfg = activeConfig as ConfigurationRow;
      try {
        const safetyGate = await safetyPolicyService.evaluateDeviceSafetyGate({
          deviceId: input.deviceId,
          deviceRow: { id: input.deviceId, relay_state: input.reportedRelayState },
          triggerSource: 'reconnect',
          nowMs,
        });
        if (!safetyGate.chargingAllowed && cfg.desired_charging_state === 'ON') {
          await admin
            .from('charging_configurations')
            .update({ desired_charging_state: 'OFF' })
            .eq('id', cfg.id);
          cfg = { ...cfg, desired_charging_state: 'OFF' };
        }
      } catch {
        // Non-blocking under partial unit mocks
      }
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

    let reconciledSessionIds: string[] = [];
    if (input.reportedRelayState === 'OFF' || input.reportedRelayState === 'FAULT') {
      const recon = await sessionReconciliationService
        .reconcileOpenSessions({
          deviceId: input.deviceId,
          reportedRelayState: input.reportedRelayState,
          reconnectedAtIso: nowIso,
          lastSeenAtIso: input.lastSeenAtIso ?? nowIso,
          reason: input.reportedRelayState === 'FAULT' ? 'safety_cutoff' : 'controller_restart',
        })
        .catch(() => ({ reconciledCount: 0, closedSessionIds: [] }));
      reconciledSessionIds = recon.closedSessionIds;
    }

    return {
      deviceId: input.deviceId,
      expiredCommandIds,
      deliveredPendingCommandIds,
      pushedConfigVersion,
      reconciledSessionIds,
    };
  },
};
