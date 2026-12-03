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

    await deviceCloudRepository.updateDeviceHeartbeatState(device.id, {
      connection_status: connectionStatus,
      connection_type: parsed.wifi_connected ? 'wifi' : 'none',
      relay_state: parsed.actual_output_state,
      firmware_version: parsed.firmware_version,
      last_seen_at: nowIso,
    });

    if (device.owner_id) {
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
          await notificationDispatcherService
            .dispatch({
              userId: dev.owner_id,
              deviceId: dev.id,
              eventType: 'device_offline',
              sourceEventId: `offline_${dev.id}_${dev.last_seen_at ?? offlineIso}`,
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
