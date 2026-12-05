import { beforeEach, describe, expect, it, vi } from 'vitest';
import { computeHmacSignature } from '../../../utils/commandId.js';

const state = vi.hoisted(() => ({
  hmacSecret: 'test-hmac-secret-key',
  nodeEnv: 'test' as 'development' | 'test' | 'production',
  deviceRow: {
    id: 'dev-uuid-1',
    owner_id: 'user-uuid-1',
    device_identifier: 'sw_cmd_001',
    connection_status: 'offline',
    device_status: 'active',
  } as Record<string, unknown> | null,
  existingCmd: null as Record<string, unknown> | null,
  insertedRows: [] as Array<Record<string, unknown>>,
  updatedPatches: [] as Array<Record<string, unknown>>,
  deviceUpdates: [] as Array<Record<string, unknown>>,
  wsSent: false,
  wsThrow: false,
  wsPayloads: [] as Array<Record<string, unknown>>,
  mqttSent: false,
  mqttPayloads: [] as Array<Record<string, unknown>>,
  emittedEvents: [] as Array<{ userId: string; event: Record<string, unknown> }>,
  sessionTransitions: [] as Array<Record<string, unknown>>,
  dispatchedNotifications: [] as Array<Record<string, unknown>>,
}));

vi.mock('../../../config/env.js', () => ({
  getEnv: () => ({
    NODE_ENV: state.nodeEnv,
    DEVICE_COMMAND_HMAC_SECRET: state.hmacSecret,
  }),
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
                  maybeSingle: async () => ({ data: state.deviceRow, error: null }),
                }),
              }),
            }),
          }),
          update: (patch: Record<string, unknown>) => {
            state.deviceUpdates.push(patch);
            return { eq: async () => ({ error: null }) };
          },
        };
      }
      if (table === 'device_commands') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: state.existingCmd, error: null }),
            }),
          }),
          insert: (row: Record<string, unknown>) => {
            state.insertedRows.push(row);
            return {
              select: () => ({
                single: async () => ({ data: { id: 'cmd-row-1' }, error: null }),
              }),
            };
          },
          update: (patch: Record<string, unknown>) => {
            state.updatedPatches.push(patch);
            return { eq: async () => ({ error: null }) };
          },
        };
      }
      if (table === 'device_events') {
        return {
          insert: async () => ({ error: null }),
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

vi.mock('../../charging-history/services/charging-session.service.js', () => ({
  chargingSessionService: {
    handleConfirmedRelayTransition: async (input: Record<string, unknown>) => {
      state.sessionTransitions.push(input);
    },
  },
}));

vi.mock('../../notifications/services/notification-dispatcher.service.js', () => ({
  notificationDispatcherService: {
    dispatch: async (input: Record<string, unknown>) => {
      state.dispatchedNotifications.push(input);
      return { deduplicated: false };
    },
  },
}));

vi.mock('../transports/websocket.transport.js', () => ({
  websocketCloudTransport: {
    transportName: 'websocket',
    isDeviceConnected: () => state.wsSent,
    sendToDevice: async (_id: string, _identifier: string, envelope: Record<string, unknown>) => {
      if (state.wsThrow) throw new Error('WebSocket socket write reset');
      state.wsPayloads.push(envelope);
      return state.wsSent;
    },
  },
}));

vi.mock('../transports/mqtt.transport.js', () => ({
  mqttCloudTransport: {
    transportName: 'mqtt',
    isDeviceConnected: () => state.mqttSent,
    sendToDevice: async (_id: string, _identifier: string, envelope: Record<string, unknown>) => {
      state.mqttPayloads.push(envelope);
      return state.mqttSent;
    },
  },
}));

import { deviceCommandDeliveryService } from '../services/device-command-delivery.service.js';

describe('Authoritative Cloud Command Delivery, Security & ACK Lifecycle', () => {
  const fixedNowMs = new Date('2026-12-05T10:00:00.000Z').getTime();

  beforeEach(() => {
    state.hmacSecret = 'test-hmac-secret-key';
    state.nodeEnv = 'test';
    state.deviceRow = {
      id: 'dev-uuid-1',
      owner_id: 'user-uuid-1',
      device_identifier: 'sw_cmd_001',
      connection_status: 'offline',
      device_status: 'active',
    };
    state.existingCmd = null;
    state.insertedRows = [];
    state.updatedPatches = [];
    state.deviceUpdates = [];
    state.wsSent = false;
    state.wsThrow = false;
    state.wsPayloads = [];
    state.mqttSent = false;
    state.mqttPayloads = [];
    state.emittedEvents = [];
    state.sessionTransitions = [];
    state.dispatchedNotifications = [];
  });

  it('signs valid commands with canonical HMAC-SHA256 signature and dispatches over WebSocket', async () => {
    state.wsSent = true;
    const out = await deviceCommandDeliveryService.dispatchRemoteCommand(
      {
        deviceId: 'dev-uuid-1',
        ownerId: 'user-uuid-1',
        commandType: 'POWER_ON',
        payload: { reason: 'manual_start' },
        commandIdentifier: 'cmd_power_on_online',
        ttlSeconds: 30,
      },
      fixedNowMs
    );

    expect(out.status).toBe('SENT');
    expect(out.transportUsed).toBe('websocket');
    expect(state.wsPayloads).toHaveLength(1);
    const envelope = state.wsPayloads[0];
    const expectedSig = computeHmacSignature(
      'test-hmac-secret-key',
      `sw_cmd_001:cmd_power_on_online:POWER_ON:${out.expiresAt}`
    );
    expect(envelope.signature).toBe(expectedSig);
    expect(state.updatedPatches[0]?.command_status).toBe('SENT');
  });

  it('fails closed when DEVICE_COMMAND_HMAC_SECRET is missing (in any environment, including production)', async () => {
    state.hmacSecret = '';
    state.nodeEnv = 'production';

    await expect(
      deviceCommandDeliveryService.dispatchRemoteCommand(
        {
          deviceId: 'dev-uuid-1',
          ownerId: 'user-uuid-1',
          commandType: 'POWER_OFF',
          payload: {},
          commandIdentifier: 'cmd_missing_secret',
        },
        fixedNowMs
      )
    ).rejects.toMatchObject({
      statusCode: 503,
      code: 'COMMAND_SIGNING_SECRET_UNCONFIGURED',
    });

    // Must never persist DB rows or send unsigned frames
    expect(state.insertedRows).toHaveLength(0);
    expect(state.wsPayloads).toHaveLength(0);
    expect(state.mqttPayloads).toHaveLength(0);
  });

  it('rejects invalid command types and unauthorized device ownership', async () => {
    await expect(
      deviceCommandDeliveryService.dispatchRemoteCommand({
        deviceId: 'dev-uuid-1',
        ownerId: 'user-uuid-1',
        commandType: 'DROP_DATABASE' as never,
        payload: {},
      })
    ).rejects.toMatchObject({ statusCode: 400, code: 'INVALID_COMMAND_TYPE' });

    state.deviceRow = null;
    await expect(
      deviceCommandDeliveryService.dispatchRemoteCommand({
        deviceId: 'dev-uuid-other',
        ownerId: 'user-uuid-1',
        commandType: 'POWER_OFF',
        payload: {},
      })
    ).rejects.toMatchObject({ statusCode: 403, code: 'FORBIDDEN' });
  });

  it('immediately expires POWER_ON when device is offline (EXPIRE_IF_OFFLINE policy)', async () => {
    const out = await deviceCommandDeliveryService.dispatchRemoteCommand(
      {
        deviceId: 'dev-uuid-1',
        ownerId: 'user-uuid-1',
        commandType: 'POWER_ON',
        payload: {},
        commandIdentifier: 'cmd_power_on_offline',
      },
      fixedNowMs
    );

    expect(out.status).toBe('EXPIRED');
    expect(out.offlinePolicy).toBe('EXPIRE_IF_OFFLINE');
    expect(out.transportUsed).toBe('none');
    expect(state.updatedPatches[0]?.command_status).toBe('EXPIRED');
    expect(state.emittedEvents[0]?.event.type).toBe('command.failed');
    expect(state.dispatchedNotifications).toHaveLength(1);
  });

  it('queues POWER_OFF with bounded TTL when offline and prevents duplicate command delivery', async () => {
    const out = await deviceCommandDeliveryService.dispatchRemoteCommand(
      {
        deviceId: 'dev-uuid-1',
        ownerId: 'user-uuid-1',
        commandType: 'POWER_OFF',
        payload: {},
        commandIdentifier: 'cmd_power_off_offline',
        ttlSeconds: 120,
      },
      fixedNowMs
    );

    expect(out.status).toBe('PENDING');
    expect(out.offlinePolicy).toBe('QUEUE_WITH_TTL');
    expect(out.transportUsed).toBe('none');
    expect(out.executedAt).toBeNull();

    state.existingCmd = {
      id: 'cmd-row-1',
      command_identifier: 'cmd_power_off_offline',
      command_status: 'PENDING',
      expires_at: out.expiresAt,
      acknowledged_at: null,
      executed_at: null,
    };

    const dupReturn = await deviceCommandDeliveryService.dispatchRemoteCommand(
      {
        deviceId: 'dev-uuid-1',
        ownerId: 'user-uuid-1',
        commandType: 'POWER_OFF',
        payload: {},
        commandIdentifier: 'cmd_power_off_offline',
      },
      fixedNowMs
    );
    expect(dupReturn.commandId).toBe('cmd-row-1');
    expect(state.insertedRows).toHaveLength(1);

    await expect(
      deviceCommandDeliveryService.dispatchRemoteCommand(
        {
          deviceId: 'dev-uuid-1',
          ownerId: 'user-uuid-1',
          commandType: 'POWER_OFF',
          payload: {},
          commandIdentifier: 'cmd_power_off_offline',
          onDuplicate: 'reject_conflict',
        },
        fixedNowMs
      )
    ).rejects.toMatchObject({ statusCode: 409, code: 'DUPLICATE_COMMAND' });
  });

  it('isolates WebSocket transport exceptions and falls back to MQTT when configured', async () => {
    state.wsThrow = true;
    state.mqttSent = true;

    const out = await deviceCommandDeliveryService.dispatchRemoteCommand(
      {
        deviceId: 'dev-uuid-1',
        ownerId: 'user-uuid-1',
        commandType: 'POWER_OFF',
        payload: { reason: 'ws_drop_fallback' },
        commandIdentifier: 'cmd_mqtt_fallback',
      },
      fixedNowMs
    );

    expect(out.status).toBe('SENT');
    expect(out.transportUsed).toBe('mqtt');
    expect(state.mqttPayloads).toHaveLength(1);
    expect(state.updatedPatches[0]?.command_status).toBe('SENT');
  });

  it('handles valid ACK -> EXECUTED transitions and rejects invalid, expired, or replayed ACKs', async () => {
    // Reject invalid status
    const invalidAck = await deviceCommandDeliveryService.handleCommandAcknowledgement({
      commandIdentifier: 'cmd_1',
      status: 'UNKNOWN_ACK' as never,
    });
    expect(invalidAck.accepted).toBe(false);
    expect(invalidAck.reason).toBe('INVALID_ACK_STATUS');

    // Valid transition SENT -> ACKNOWLEDGED -> EXECUTED
    state.existingCmd = {
      id: 'cmd-1',
      device_id: 'dev-uuid-1',
      owner_id: 'user-uuid-1',
      command_type: 'POWER_OFF',
      command_identifier: 'cmd_1',
      command_status: 'SENT',
      acknowledged_at: null,
      expires_at: new Date(fixedNowMs + 60_000).toISOString(),
    };

    const acked = await deviceCommandDeliveryService.handleCommandAcknowledgement(
      { commandIdentifier: 'cmd_1', status: 'ACKNOWLEDGED' },
      fixedNowMs
    );
    expect(acked).toEqual({ accepted: true, status: 'ACKNOWLEDGED' });
    expect(state.deviceUpdates).toHaveLength(0);

    state.existingCmd.command_status = 'ACKNOWLEDGED';
    state.existingCmd.acknowledged_at = new Date(fixedNowMs).toISOString();

    const executed = await deviceCommandDeliveryService.handleCommandAcknowledgement(
      { commandIdentifier: 'cmd_1', status: 'EXECUTED', relayState: 'OFF' },
      fixedNowMs + 1000
    );
    expect(executed).toEqual({ accepted: true, status: 'EXECUTED' });
    expect(state.deviceUpdates[0]?.relay_state).toBe('OFF');
    expect(state.sessionTransitions).toHaveLength(1);

    // Reject replayed ACK on terminal EXECUTED command
    state.existingCmd.command_status = 'EXECUTED';
    const replay = await deviceCommandDeliveryService.handleCommandAcknowledgement(
      { commandIdentifier: 'cmd_1', status: 'EXECUTED', relayState: 'OFF' },
      fixedNowMs + 2000
    );
    expect(replay.accepted).toBe(false);
    expect(replay.reason).toBe('ALREADY_TERMINAL');

    // Reject expired command ACK
    state.existingCmd = {
      id: 'cmd-expired',
      device_id: 'dev-uuid-1',
      owner_id: 'user-uuid-1',
      command_type: 'POWER_OFF',
      command_identifier: 'cmd_expired',
      command_status: 'PENDING',
      acknowledged_at: null,
      expires_at: new Date(fixedNowMs - 5_000).toISOString(),
    };
    const expiredAck = await deviceCommandDeliveryService.handleCommandAcknowledgement(
      { commandIdentifier: 'cmd_expired', status: 'ACKNOWLEDGED' },
      fixedNowMs
    );
    expect(expiredAck).toEqual({
      accepted: false,
      reason: 'COMMAND_EXPIRED',
      status: 'EXPIRED',
    });
  });
});
