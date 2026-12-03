import { websocketGateway } from '../../../integrations/websocket/websocket.server.js';
import { deviceHeartbeatPayloadSchema } from '../validators/device-message.validator.js';
import { deviceCloudRepository } from '../repositories/device-cloud.repository.js';
import { deviceConnectionService } from './device-connection.service.js';
import { notificationDispatcherService } from '../../notifications/services/notification-dispatcher.service.js';

export const DEFAULT_HEARTBEAT_INTERVAL_SEC = 30;
export const DEFAULT_OFFLINE_TIMEOUT_SEC = 90;

export interface StaleSweepResult {
  checkedCount: number;
  markedOfflineIds: string[];
}

/**
 * Validates controller heartbeats, refreshes device liveness/firmware metadata,
 * and transitions devices to offline when missed-heartbeat timeout elapses.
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

    const nowIso = new Date(nowMs).toISOString();
    const { device } = record;
    const connectionStatus = parsed.cloud_connected ? 'online' : 'reconnecting';
    const wasOffline = device.connection_status === 'offline' || device.connection_status === 'reconnecting';
    const firmwareChanged =
      Boolean(device.firmware_version) &&
      Boolean(parsed.firmware_version) &&
      device.firmware_version !== parsed.firmware_version;

    await deviceCloudRepository.updateDeviceHeartbeatState(device.id, {
      connection_status: connectionStatus,
      connection_type: parsed.wifi_connected ? 'wifi' : 'none',
      relay_state: parsed.actual_output_state,
      firmware_version: parsed.firmware_version,
      last_seen_at: nowIso,
    });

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
              lastSeenAt: nowIso,
              resolvedAutomatically: true,
            },
          })
          .catch(() => undefined);
      }

      if (firmwareChanged) {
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
          wifiConnected: parsed.wifi_connected,
          cloudConnected: parsed.cloud_connected,
          wifiRssiDbm: parsed.wifi_rssi_dbm ?? null,
          controllerHealth: parsed.controller_health,
          lastAppliedAutomationVersion: parsed.last_applied_automation_version,
          relayState: parsed.actual_output_state,
          lastSeenAt: nowIso,
        },
        timestamp: nowIso,
      });
    }

    return {
      accepted: true as const,
      deviceId: device.id,
      ownerId: device.owner_id,
      deviceIdentifier: device.device_identifier,
      lastAppliedAutomationVersion: parsed.last_applied_automation_version,
    };
  },

  async markMissedHeartbeatsOffline(
    nowMs = Date.now(),
    timeoutSeconds = DEFAULT_OFFLINE_TIMEOUT_SEC
  ): Promise<StaleSweepResult> {
    const onlineDevices = await deviceCloudRepository.listOnlineDevicesWithLastSeen();
    const cutoffMs = nowMs - timeoutSeconds * 1000;
    const markedOfflineIds: string[] = [];

    for (const dev of onlineDevices) {
      const lastSeenMs = dev.last_seen_at ? new Date(dev.last_seen_at).getTime() : 0;
      if (!Number.isFinite(lastSeenMs) || lastSeenMs < cutoffMs) {
        const offlineIso = new Date(nowMs).toISOString();
        await deviceConnectionService.transitionStatus({
          deviceId: dev.id,
          ownerId: dev.owner_id,
          status: 'offline',
          reason: `Missed heartbeat timeout (${timeoutSeconds}s)`,
          nowIso: offlineIso,
        });
        if (dev.owner_id) {
          const offlineDurationMs = Number.isFinite(lastSeenMs) ? nowMs - lastSeenMs : 0;
          const isExtended = offlineDurationMs >= 30 * 60 * 1000;
          await notificationDispatcherService
            .dispatch({
              userId: dev.owner_id,
              deviceId: dev.id,
              deviceIdentifier: dev.device_identifier,
              eventType: isExtended ? 'device_offline_extended' : 'device_offline',
              sourceEventId: `offline_${dev.id}_${dev.last_seen_at ?? offlineIso}`,
              metadata: {
                connectionStatus: 'Offline',
                lastSeenAt: dev.last_seen_at ?? offlineIso,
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
