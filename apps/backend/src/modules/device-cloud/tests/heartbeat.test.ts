import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  findDeviceWithCredentials: vi.fn(),
  updateDeviceHeartbeatState: vi.fn(async () => undefined),
  recordDeviceEvent: vi.fn(async () => undefined),
  listOnlineDevicesWithLastSeen: vi.fn(),
  dispatchNotification: vi.fn(async () => ({ deduplicated: false, notificationId: 'n1', deliveries: [] })),
  emitted: [] as Array<{ userId: string; event: Record<string, unknown> }>,
}));

vi.mock('../../notifications/services/notification-dispatcher.service.js', () => ({
  notificationDispatcherService: {
    dispatch: mocks.dispatchNotification,
  },
}));

vi.mock('../repositories/device-cloud.repository.js', () => ({
  deviceCloudRepository: {
    findDeviceWithCredentials: mocks.findDeviceWithCredentials,
    updateDeviceHeartbeatState: mocks.updateDeviceHeartbeatState,
    recordDeviceEvent: mocks.recordDeviceEvent,
    listOnlineDevicesWithLastSeen: mocks.listOnlineDevicesWithLastSeen,
  },
}));

vi.mock('../../../integrations/websocket/websocket.server.js', () => ({
  websocketGateway: {
    emitToUser: (userId: string, event: Record<string, unknown>) => {
      mocks.emitted.push({ userId, event });
    },
  },
}));

import { deviceHeartbeatService } from '../services/device-heartbeat.service.js';

describe('Heartbeat Processing & Missed Heartbeat Offline Transitions (Simulated Fixtures)', () => {
  const fixedNowMs = new Date('2026-12-03T12:00:00.000Z').getTime();

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.emitted = [];
  });

  it('distinguishes local Wi-Fi association from full cloud connectivity in heartbeat updates', async () => {
    mocks.findDeviceWithCredentials.mockResolvedValueOnce({
      device: {
        id: 'dev-hb-1',
        owner_id: 'owner-1',
        device_identifier: 'sw_hb_001',
      },
      creds: null,
    });

    const res = await deviceHeartbeatService.processHeartbeat(
      {
        device_identifier: 'sw_hb_001',
        firmware_version: '1.2.0',
        protocol_version: 1,
        uptime_seconds: 1200,
        wifi_connected: true,
        cloud_connected: false,
        wifi_rssi_dbm: -58,
        controller_health: 'ok',
        last_applied_automation_version: 3,
        actual_output_state: 'OFF',
        timestamp: '2026-12-03T12:00:00.000Z',
      },
      fixedNowMs
    );

    expect(res.accepted).toBe(true);
    expect(mocks.updateDeviceHeartbeatState).toHaveBeenCalledWith(
      'dev-hb-1',
      expect.objectContaining({
        connection_status: 'reconnecting',
        connection_type: 'wifi',
        relay_state: 'OFF',
        firmware_version: '1.2.0',
      })
    );
    expect(mocks.emitted[0].event.type).toBe('device.status.updated');
  });

  it('marks devices offline once missed heartbeat exceeds timeout window', async () => {
    mocks.listOnlineDevicesWithLastSeen.mockResolvedValueOnce([
      {
        id: 'dev-stale',
        owner_id: 'owner-1',
        device_identifier: 'sw_stale_1',
        connection_status: 'online',
        last_seen_at: new Date(fixedNowMs - 120_000).toISOString(),
      },
      {
        id: 'dev-fresh',
        owner_id: 'owner-1',
        device_identifier: 'sw_fresh_1',
        connection_status: 'online',
        last_seen_at: new Date(fixedNowMs - 20_000).toISOString(),
      },
    ]);

    const sweep = await deviceHeartbeatService.markMissedHeartbeatsOffline(fixedNowMs, 90);
    expect(sweep.checkedCount).toBe(2);
    expect(sweep.markedOfflineIds).toEqual(['dev-stale']);
    expect(mocks.updateDeviceHeartbeatState).toHaveBeenCalledWith(
      'dev-stale',
      expect.objectContaining({ connection_status: 'offline' })
    );
    expect(mocks.dispatchNotification).toHaveBeenCalledWith(
      expect.objectContaining({ deviceId: 'dev-stale', eventType: 'device_offline' })
    );
    expect(mocks.emitted.some((e) => e.event.type === 'device.disconnected')).toBe(true);
  });
});
