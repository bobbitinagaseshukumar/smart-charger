import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  deviceRow: {
    id: 'dev-uuid-1',
    owner_id: 'user-uuid-1',
    device_identifier: 'sw_cmd_001',
    connection_status: 'offline',
  } as Record<string, unknown> | null,
  existingCmd: null as Record<string, unknown> | null,
  updatedPatch: null as Record<string, unknown> | null,
  wsSent: false,
  mqttSent: false,
  emittedEvents: [] as Array<{ userId: string; event: Record<string, unknown> }>,
}));

vi.mock('../../../config/env.js', () => ({
  getEnv: () => ({ DEVICE_COMMAND_HMAC_SECRET: 'test-hmac-secret-key' }),
}));

vi.mock('../../../config/supabase.js', () => ({
  createSupabaseAdminClient: () => ({
    from: (table: string) => {
      if (table === 'devices') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                is: () => ({
                  maybeSingle: async () => ({ data: state.deviceRow }),
                }),
              }),
            }),
          }),
        };
      }
      if (table === 'device_commands') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: state.existingCmd }),
            }),
          }),
          insert: () => ({
            select: () => ({
              single: async () => ({ data: { id: 'cmd-row-1' }, error: null }),
            }),
          }),
          update: (patch: Record<string, unknown>) => {
            state.updatedPatch = patch;
            return { eq: async () => ({ error: null }) };
          },
        };
      }
      return {};
    },
  }),
}));

vi.mock('../../../integrations/websocket/websocket.server.js', () => ({
  websocketGateway: {
    emitToUser: (userId: string, event: Record<string, unknown>) => {
      state.emittedEvents.push({ userId, event });
    },
  },
}));

vi.mock('../transports/websocket.transport.js', () => ({
  websocketCloudTransport: {
    transportName: 'websocket',
    isDeviceConnected: () => state.wsSent,
    sendToDevice: async () => state.wsSent,
  },
}));

vi.mock('../transports/mqtt.transport.js', () => ({
  mqttCloudTransport: {
    transportName: 'mqtt',
    isDeviceConnected: () => state.mqttSent,
    sendToDevice: async () => state.mqttSent,
  },
}));

import { deviceCommandDeliveryService } from '../services/device-command-delivery.service.js';

describe('Cloud Command Delivery & Offline Safety Policy (Simulated Transport Fixtures)', () => {
  beforeEach(() => {
    state.existingCmd = null;
    state.updatedPatch = null;
    state.wsSent = false;
    state.mqttSent = false;
    state.emittedEvents = [];
  });

  it('immediately expires POWER_ON when device is offline (EXPIRE_IF_OFFLINE policy)', async () => {
    const out = await deviceCommandDeliveryService.dispatchRemoteCommand({
      deviceId: 'dev-uuid-1',
      ownerId: 'user-uuid-1',
      commandType: 'POWER_ON',
      payload: {},
      commandIdentifier: 'cmd_power_on_offline',
    });

    expect(out.status).toBe('EXPIRED');
    expect(out.offlinePolicy).toBe('EXPIRE_IF_OFFLINE');
    expect(out.transportUsed).toBe('none');
    expect(state.updatedPatch?.command_status).toBe('EXPIRED');
    expect(state.emittedEvents).toHaveLength(1);
    expect(state.emittedEvents[0].event.type).toBe('command.failed');
  });

  it('queues POWER_OFF with bounded TTL when device is offline (QUEUE_WITH_TTL policy)', async () => {
    const out = await deviceCommandDeliveryService.dispatchRemoteCommand({
      deviceId: 'dev-uuid-1',
      ownerId: 'user-uuid-1',
      commandType: 'POWER_OFF',
      payload: {},
      commandIdentifier: 'cmd_power_off_offline',
      ttlSeconds: 120,
    });

    expect(out.status).toBe('PENDING');
    expect(out.offlinePolicy).toBe('QUEUE_WITH_TTL');
    expect(out.transportUsed).toBe('none');
  });

  it('marks command SENT immediately when active WebSocket device transport accepts frame', async () => {
    state.wsSent = true;
    const out = await deviceCommandDeliveryService.dispatchRemoteCommand({
      deviceId: 'dev-uuid-1',
      ownerId: 'user-uuid-1',
      commandType: 'POWER_ON',
      payload: {},
      commandIdentifier: 'cmd_power_on_online',
    });

    expect(out.status).toBe('SENT');
    expect(out.transportUsed).toBe('websocket');
    expect(state.updatedPatch?.command_status).toBe('SENT');
  });
});
