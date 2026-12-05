import { getEnv } from '../../../config/env.js';
import { websocketGateway } from '../../../integrations/websocket/websocket.server.js';
import { deviceHeartbeatPayloadSchema } from '../validators/device-message.validator.js';
import { deviceCloudRepository } from '../repositories/device-cloud.repository.js';
import { deviceConnectionService } from './device-connection.service.js';
import { notificationDispatcherService } from '../../notifications/services/notification-dispatcher.service.js';
import { sessionReconciliationService } from '../../charging-history/services/session-reconciliation.service.js';
import { firmwareService } from '../../firmware/services/firmware.service.js';

export const DEFAULT_HEARTBEAT_INTERVAL_SEC = 30;
export const DEFAULT_OFFLINE_TIMEOUT_SEC = 90;

export interface StaleSweepResult {
  checkedCount: number;
  markedOfflineIds: string[];
}

export function deriveConnectionStateFromHeartbeat(input: {
  cloudConnected: boolean;
  controllerHealth?: string;
  wifiRssiDbm?: number | null;
  telemetryIsStale?: boolean;
}): 'ONLINE' | 'CONNECTING' | 'DEGRADED' {
  if (!input.cloudConnected) {
    return 'CONNECTING';
  }
  const healthLower = (input.controllerHealth ?? 'ok').toLowerCase();
  const weakSignal = typeof input.wifiRssiDbm === 'number' && input.wifiRssiDbm < -82;
  if (
    healthLower === 'degraded' ||
    healthLower === 'warning' ||
    healthLower === 'fault' ||
    weakSignal ||
    Boolean(input.telemetryIsStale)
  ) {
    return 'DEGRADED';
  }
  return 'ONLINE';
}

/**
 * Validates controller heartbeats, refreshes device liveness/firmware metadata,
 * distinguishes ONLINE vs CONNECTING vs DEGRADED vs OFFLINE, and transitions devices
 * to offline only once the configurable missed-heartbeat threshold elapses.
 */
export const deviceHeartbeatService = {
  async processHeartbeat(
    rawPayload: Record<string, unknown>,
    nowMs = Date.now()
  ) {
    const parsed = deviceHeartbeatPayloadSchema.parse(rawPayload);
    const record = await deviceCloudRepository.findDeviceWithCredentials(parsed.device_identifier);
    if (!record) {
      return { accepted: false as const, reason: 'DEVICE_NOT_FOUND' as const };
    }

    const env = getEnv();
    const degradedTelemetryMs = (env.DEVICE_DEGRADED_TELEMETRY_SECONDS ?? 300) * 1000;
    const nowIso = new Date(nowMs).toISOString();
    const { device } = record;
    const lastTelRaw = (device as { last_telemetry_at?: string | null }).last_telemetry_at ?? null;
    const lastTelMs = lastTelRaw ? new Date(lastTelRaw).getTime() : 0;
    const telemetryIsStale =
      Boolean(lastTelRaw) && Number.isFinite(lastTelMs) && nowMs - lastTelMs > degradedTelemetryMs;

    const connectionStatus = parsed.cloud_connected ? 'online' : 'reconnecting';
    const connectionState = deriveConnectionStateFromHeartbeat({
      cloudConnected: parsed.cloud_connected,
      controllerHealth: parsed.controller_health,
      wifiRssiDbm: parsed.wifi_rssi_dbm ?? null,
      telemetryIsStale,
    });
    const wasOffline = device.connection_status === 'offline' || device.connection_status === 'reconnecting';
    const firmwareChanged =
      Boolean(device.firmware_version) &&
      Boolean(parsed.firmware_version) &&
      device.firmware_version !== parsed.firmware_version;

    await deviceCloudRepository.updateDeviceHeartbeatState(device.id, {
      connection_status: connectionStatus,
      connection_state: connectionState,
      connection_type: parsed.wifi_connected ? 'wifi' : 'none',
      relay_state: parsed.actual_output_state,
      firmware_version: parsed.firmware_version,
      firmware_health_state: (parsed.controller_health ?? 'ok').toUpperCase(),
      last_seen_at: nowIso,
      last_heartbeat_at: nowIso,
      missed_heartbeat_count: 0,
      last_disconnect_reason: parsed.cloud_connected ? null : 'Cloud connection handshake pending',
    });

    if (parsed.actual_output_state === 'OFF' || parsed.actual_output_state === 'FAULT') {
      await sessionReconciliationService
        .reconcileOpenSessions({
          deviceId: device.id,
          reportedRelayState: parsed.actual_output_state,
          reconnectedAtIso: nowIso,
          lastSeenAtIso: device.last_seen_at ?? nowIso,
          reason:
            parsed.actual_output_state === 'FAULT'
              ? 'safety_cutoff'
              : wasOffline
              ? 'controller_restart'
              : 'unexpected_off',
        })
        .catch(() => undefined);
    }

    const otaReconciled = await firmwareService
      .reconcileHeartbeatFirmware(
        {
          id: device.id,
          owner_id: device.owner_id ?? null,
          device_name: (device as { device_name?: string }).device_name,
          device_identifier: device.device_identifier,
          rollback_supported: Boolean((device as { rollback_supported?: boolean }).rollback_supported),
        },
        parsed.firmware_version,
        nowIso
      )
      .catch(() => false);

    if (device.owner_id) {
      if (wasOffline && connectionStatus === 'online') {
        await notificationDispatcherService
          .dispatch({
            userId: device.owner_id,
            deviceId: device.id,
            deviceIdentifier: device.device_identifier,
            eventType: 'device_recovery_reconnected',
            sourceEventId: `reconnect_${device.id}_${nowIso}`,
            metadata: {
              connectionStatus: 'Online',
              connectionState,
              lastSeenAt: nowIso,
              resolvedAutomatically: true,
            },
          })
          .catch(() => undefined);
      }

      if (firmwareChanged && !otaReconciled) {
        await notificationDispatcherService
          .dispatch({
            userId: device.owner_id,
            deviceId: device.id,
            deviceIdentifier: device.device_identifier,
            eventType: 'firmware_update_completed',
            sourceEventId: `fw_${device.id}_${parsed.firmware_version}`,
            metadata: {
              firmwareVersion: parsed.firmware_version,
              reason: `Controller updated from ${device.firmware_version} to ${parsed.firmware_version}.`,
            },
          })
          .catch(() => undefined);
      }

      websocketGateway.emitToUser(device.owner_id, {
        type: 'device.status.updated',
        deviceId: device.id,
        payload: {
          connectionStatus,
          connectionState,
          wifiConnected: parsed.wifi_connected,
          cloudConnected: parsed.cloud_connected,
          wifiRssiDbm: parsed.wifi_rssi_dbm ?? null,
          controllerHealth: parsed.controller_health,
          lastAppliedAutomationVersion: parsed.last_applied_automation_version,
          relayState: parsed.actual_output_state,
          lastSeenAt: nowIso,
          lastHeartbeatAt: nowIso,
        },
        timestamp: nowIso,
      });
    }

    return {
      accepted: true as const,
      deviceId: device.id,
      ownerId: device.owner_id,
      deviceIdentifier: device.device_identifier,
      connectionStatus,
      connectionState,
      lastAppliedAutomationVersion: parsed.last_applied_automation_version,
    };
  },

  async markMissedHeartbeatsOffline(
    nowMs = Date.now(),
    timeoutSeconds?: number
  ): Promise<StaleSweepResult> {
    const env = getEnv();
    const effectiveTimeoutSec = timeoutSeconds ?? env.DEVICE_OFFLINE_TIMEOUT_SECONDS ?? DEFAULT_OFFLINE_TIMEOUT_SEC;
    const extendedOfflineMs = (env.DEVICE_EXTENDED_OFFLINE_MINUTES ?? 30) * 60 * 1000;
    const onlineDevices = await deviceCloudRepository.listOnlineDevicesWithLastSeen();
    const cutoffMs = nowMs - effectiveTimeoutSec * 1000;
    const markedOfflineIds: string[] = [];

    for (const dev of onlineDevices) {
      const refIso =
        (dev as { last_heartbeat_at?: string | null }).last_heartbeat_at ?? dev.last_seen_at;
      const lastSeenMs = refIso ? new Date(refIso).getTime() : 0;
      if (!Number.isFinite(lastSeenMs) || lastSeenMs < cutoffMs) {
        const offlineIso = new Date(nowMs).toISOString();
        await deviceConnectionService.transitionStatus({
          deviceId: dev.id,
          ownerId: dev.owner_id,
          status: 'offline',
          connectionState: 'OFFLINE',
          reason: `Missed heartbeat timeout (${effectiveTimeoutSec}s)`,
          nowIso: offlineIso,
        });
        if (dev.owner_id) {
          const offlineDurationMs = Number.isFinite(lastSeenMs) ? nowMs - lastSeenMs : 0;
          const isExtended = offlineDurationMs >= extendedOfflineMs;
          await notificationDispatcherService
            .dispatch({
              userId: dev.owner_id,
              deviceId: dev.id,
              deviceIdentifier: dev.device_identifier,
              eventType: isExtended ? 'device_offline_extended' : 'device_offline',
              sourceEventId: `offline_${dev.id}_${refIso ?? offlineIso}`,
              metadata: {
                connectionStatus: 'Offline',
                lastSeenAt: refIso ?? offlineIso,
              },
            })
            .catch(() => undefined);
        }
        markedOfflineIds.push(dev.id);
      }
    }

    return {
      checkedCount: onlineDevices.length,
      markedOfflineIds,
    };
  },
};
