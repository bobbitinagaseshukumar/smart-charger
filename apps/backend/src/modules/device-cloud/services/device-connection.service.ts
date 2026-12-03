import { websocketGateway } from '../../../integrations/websocket/websocket.server.js';
import { deviceCloudRepository } from '../repositories/device-cloud.repository.js';
import { notificationDispatcherService } from '../../notifications/services/notification-dispatcher.service.js';
import type { DeviceCloudConnectionStatus } from '../domain/device-status.types.js';

export const deviceConnectionService = {
  async markConnected(input: {
    deviceId: string;
    ownerId: string | null;
    connectionType?: 'wifi' | 'ble' | 'both';
    wasDisconnected?: boolean;
    nowIso?: string;
  }) {
    const nowIso = input.nowIso ?? new Date().toISOString();
    await deviceCloudRepository.updateDeviceHeartbeatState(input.deviceId, {
      connection_status: 'online',
      connection_type: input.connectionType ?? 'wifi',
      last_seen_at: nowIso,
    });

    await deviceCloudRepository.recordDeviceEvent({
      deviceId: input.deviceId,
      eventType: 'device_connected',
      eventSource: 'cloud_gateway',
      eventPayload: { connectionType: input.connectionType ?? 'wifi' },
      occurredAt: nowIso,
    });

    if (input.ownerId) {
      websocketGateway.emitToUser(input.ownerId, {
        type: 'device.connected',
        deviceId: input.deviceId,
        payload: {
          connectionStatus: 'online',
          connectionType: input.connectionType ?? 'wifi',
          lastSeenAt: nowIso,
        },
        timestamp: nowIso,
      });

      await notificationDispatcherService
        .dispatch({
          userId: input.ownerId,
          deviceId: input.deviceId,
          eventType: input.wasDisconnected ? 'device_recovery_reconnected' : 'device_connected',
          sourceEventId: `conn_${input.deviceId}_${nowIso}`,
          metadata: {
            connectionStatus: 'Online',
            ...(input.wasDisconnected ? { resolvedAutomatically: true } : {}),
          },
        })
        .catch(() => undefined);
    }
  },

  async transitionStatus(input: {
    deviceId: string;
    ownerId: string | null;
    status: DeviceCloudConnectionStatus;
    reason: string;
    nowIso?: string;
  }) {
    const nowIso = input.nowIso ?? new Date().toISOString();
    await deviceCloudRepository.updateDeviceHeartbeatState(input.deviceId, {
      connection_status: input.status,
      last_seen_at: nowIso,
    });

    await deviceCloudRepository.recordDeviceEvent({
      deviceId: input.deviceId,
      eventType: input.status === 'offline' ? 'device_offline' : 'device_status_changed',
      eventSource: 'cloud_gateway',
      eventPayload: { status: input.status, reason: input.reason },
      occurredAt: nowIso,
    });

    if (input.ownerId) {
      websocketGateway.emitToUser(input.ownerId, {
        type: input.status === 'offline' ? 'device.disconnected' : 'device.status.updated',
        deviceId: input.deviceId,
        payload: {
          connectionStatus: input.status,
          reason: input.reason,
        },
        timestamp: nowIso,
      });
    }
  },
};
