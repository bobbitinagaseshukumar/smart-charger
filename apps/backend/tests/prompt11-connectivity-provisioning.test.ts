import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { computeHmacSignature, hashSecret } from '../src/utils/commandId.js';

const state = vi.hoisted(() => ({
  hmacSecret: 'prompt11-test-signing-secret-0001',
  ownerId: 'owner-p11-1',
  attackerId: 'attacker-p11-2',
  deviceId: '11111111-1111-4111-8111-111111111111',
  deviceIdentifier: 'sw_p11_charger_01',
  claimCode: 'CLAIM-P11-9988',
  authUser: { id: 'owner-p11-1', email: 'owner11@example.com' } as { id: string; email: string } | null,
  devices: [] as Array<Record<string, unknown>>,
  credentials: [] as Array<Record<string, unknown>>,
  pairingSessions: [] as Array<Record<string, unknown>>,
  configs: [] as Array<Record<string, unknown>>,
  commands: [] as Array<Record<string, unknown>>,
  events: [] as Array<Record<string, unknown>>,
  ownershipHistory: [] as Array<Record<string, unknown>>,
  auditLogs: [] as Array<Record<string, unknown>>,
  notifications: [] as Array<Record<string, unknown>>,
  wsSentToDevice: [] as Array<Record<string, unknown>>,
  wsDisconnectedDeviceIds: [] as string[],
  wsDeviceOpen: true,
  nextCounter: 1,
}));

vi.mock('../src/config/env.js', () => ({
  getEnv: () => ({
    NODE_ENV: 'test',
    DEVICE_COMMAND_HMAC_SECRET: state.hmacSecret,
    WORKER_BATCH_SIZE: 50,
    RATE_LIMIT_WINDOW_MS: 60_000,
    RATE_LIMIT_MAX_REQUESTS: 1000,
    AUTH_RATE_LIMIT_MAX: 1000,
    DEVICE_HEARTBEAT_INTERVAL_SECONDS: 30,
    DEVICE_OFFLINE_TIMEOUT_SECONDS: 90,
    DEVICE_DEGRADED_TELEMETRY_SECONDS: 300,
    DEVICE_EXTENDED_OFFLINE_MINUTES: 30,
    CORS_ALLOWED_ORIGINS: 'http://localhost:5173',
  }),
}));

vi.mock('../src/config/supabase.js', () => {
  const buildChain = (table: string) => {
    const filters: Array<(row: Record<string, unknown>) => boolean> = [];
    let pendingUpdate: Record<string, unknown> | null = null;
    let pendingDelete = false;
    let pendingInsert: Array<Record<string, unknown>> | null = null;

    const getCollection = () => {
      switch (table) {
        case 'devices':
          return state.devices;
        case 'device_internal_credentials':
          return state.credentials;
        case 'device_pairing_sessions':
          return state.pairingSessions;
        case 'charging_configurations':
          return state.configs;
        case 'device_commands':
          return state.commands;
        case 'device_events':
          return state.events;
        case 'device_ownership_history':
          return state.ownershipHistory;
        case 'security_audit_logs':
          return state.auditLogs;
        case 'notifications':
          return state.notifications;
        default:
          return [];
      }
    };

    const runExec = () => {
      const col = getCollection();
      if (pendingInsert) {
        const inserted = pendingInsert.map((item) => {
          const row = {
            id:
              item.id ??
              `33333333-3333-4333-8333-${String(state.nextCounter++).padStart(12, '0')}`,
            created_at: item.created_at ?? new Date().toISOString(),
            ...item,
          };
          col.push(row);
          return row;
        });
        return { data: inserted, error: null };
      }

      const matched = col.filter((r) => filters.every((f) => f(r)));
      if (pendingDelete) {
        for (const m of matched) {
          const idx = col.indexOf(m);
          if (idx >= 0) col.splice(idx, 1);
        }
        return { data: matched, error: null };
      }
      if (pendingUpdate) {
        for (const m of matched) {
          Object.assign(m, pendingUpdate);
        }
        return { data: matched, error: null };
      }
      return { data: matched, error: null };
    };

    const chain: Record<string, unknown> = {
      select: () => chain,
      eq: (col: string, val: unknown) => {
        filters.push((r) => r[col] === val);
        return chain;
      },
      in: (col: string, vals: unknown[]) => {
        filters.push((r) => vals.includes(r[col]));
        return chain;
      },
      is: (col: string, val: unknown) => {
        filters.push((r) => (r[col] ?? null) === val);
        return chain;
      },
      order: () => chain,
      limit: () => chain,
      insert: (payload: Record<string, unknown> | Array<Record<string, unknown>>) => {
        pendingInsert = Array.isArray(payload) ? payload : [payload];
        return chain;
      },
      update: (payload: Record<string, unknown>) => {
        pendingUpdate = payload;
        return chain;
      },
      delete: () => {
        pendingDelete = true;
        return chain;
      },
      single: async () => {
        const res = runExec();
        const first = res.data?.[0] ?? null;
        return first
          ? { data: first, error: null }
          : { data: null, error: { message: 'Not found' } };
      },
      maybeSingle: async () => {
        const res = runExec();
        return { data: res.data?.[0] ?? null, error: null };
      },
      then: (resolve: (val: { data: Array<Record<string, unknown>>; error: null }) => void) => {
        resolve(runExec());
      },
    };
    return chain;
  };

  const client = {
    auth: {
      getUser: async () => ({
        data: { user: state.authUser },
        error: state.authUser ? null : { message: 'Unauthorized' },
      }),
    },
    from: (table: string) => buildChain(table),
  };

  return {
    isSupabaseConfigured: () => true,
    checkDatabaseConnectivity: vi.fn(async () => 'connected'),
    createSupabaseAdminClient: () => client,
    createUserScopedSupabaseClient: () => client,
  };
});

vi.mock('../src/integrations/websocket/websocket.server.js', () => ({
  websocketGateway: {
    attach: vi.fn(),
    onDeviceConnected: vi.fn(),
    onDeviceDisconnected: vi.fn(),
    onDeviceMessage: vi.fn(),
    hasDeviceSocket: () => state.wsDeviceOpen,
    sendToDevice: (_id: string, envelope: Record<string, unknown>) => {
      if (!state.wsDeviceOpen) return false;
      state.wsSentToDevice.push(envelope);
      return true;
    },
    emitToUser: vi.fn(),
    disconnectDevice: (deviceId: string) => {
      state.wsDisconnectedDeviceIds.push(deviceId);
      state.wsDeviceOpen = false;
      return true;
    },
  },
}));

vi.mock('../src/modules/device-cloud/transports/websocket.transport.js', () => ({
  websocketCloudTransport: {
    sendToDevice: async (_id: string, _ident: string, envelope: Record<string, unknown>) => {
      if (!state.wsDeviceOpen) return false;
      state.wsSentToDevice.push(envelope);
      return true;
    },
  },
}));

vi.mock('../src/modules/device-cloud/transports/mqtt.transport.js', () => ({
  mqttCloudTransport: {
    sendToDevice: async () => false,
  },
}));

import { createApp } from '../src/app.js';
import { deviceHeartbeatService } from '../src/modules/device-cloud/services/device-heartbeat.service.js';
import { deviceConnectionService } from '../src/modules/device-cloud/services/device-connection.service.js';
import { deviceCommandDeliveryService } from '../src/modules/device-cloud/services/device-command-delivery.service.js';
import { deviceReconciliationService } from '../src/modules/device-cloud/services/device-reconciliation.service.js';
import { deviceAuthService } from '../src/modules/device-cloud/services/device-auth.service.js';
import { pairingService } from '../src/services/pairing.service.js';

const app = createApp();

describe('Prompt 11 — Device Connectivity, Provisioning, Reconnection & Remote Control (Simulated Fixtures)', () => {
  const initialAuthHash = hashSecret('device-hw-secret-p11');

  beforeEach(() => {
    vi.restoreAllMocks();
    state.authUser = { id: state.ownerId, email: 'owner11@example.com' };
    state.nextCounter = 1;
    state.wsDeviceOpen = true;
    state.wsSentToDevice = [];
    state.wsDisconnectedDeviceIds = [];
    state.devices = [
      {
        id: state.deviceId,
        owner_id: null,
        device_identifier: state.deviceIdentifier,
        device_name: 'Unclaimed Studio PD Charger',
        device_model: 'SMART-SWITCH-GEN1',
        device_status: 'unclaimed',
        provisioning_status: 'UNREGISTERED',
        connection_type: 'none',
        connection_status: 'offline',
        connection_state: 'UNKNOWN',
        relay_state: 'OFF',
        last_seen_at: null,
        last_heartbeat_at: null,
        last_telemetry_at: null,
        last_command_ack_at: null,
        deleted_at: null,
      },
    ];
    state.credentials = [
      {
        device_id: state.deviceId,
        claim_code_hash: hashSecret(state.claimCode),
        device_auth_hash: initialAuthHash,
        revoked_at: null,
        credential_version: 1,
      },
    ];
    state.pairingSessions = [];
    state.configs = [];
    state.commands = [];
    state.events = [];
    state.ownershipHistory = [];
    state.auditLogs = [];
    state.notifications = [];
  });

  it('1. registers an unclaimed device cleanly with ownership ledger & audit record (no secret leaked)', async () => {
    const res = await request(app)
      .post('/api/devices')
      .set('Authorization', 'Bearer token-1')
      .send({
        device_identifier: state.deviceIdentifier,
        device_name: 'Office Desk Charger',
        claim_code: state.claimCode,
      });

    expect(res.status).toBe(201);
    expect(res.body.data.owner_id).toBe(state.ownerId);
    expect(JSON.stringify(res.body.data)).not.toContain(initialAuthHash);
    expect(state.ownershipHistory.some((h) => h.event_type === 'REGISTERED')).toBe(true);
    expect(state.auditLogs.some((a) => a.action === 'DEVICE_REGISTERED')).toBe(true);
  });

  it('2. rejects duplicate registration once device is already claimed', async () => {
    state.devices[0].owner_id = state.ownerId;
    state.devices[0].device_status = 'active';

    const dupRes = await request(app)
      .post('/api/devices')
      .set('Authorization', 'Bearer token-1')
      .send({
        device_identifier: state.deviceIdentifier,
        device_name: 'Duplicate',
        claim_code: state.claimCode,
      });
    expect(dupRes.status).toBe(409);
  });

  it('3. rejects unauthorized claiming with wrong claim code and records denied audit log', async () => {
    const res = await request(app)
      .post('/api/devices')
      .set('Authorization', 'Bearer token-1')
      .send({
        device_identifier: state.deviceIdentifier,
        device_name: 'Intruder Charger',
        claim_code: 'WRONG-CLAIM-000',
      });
    expect(res.status).toBe(403);
    expect(state.devices[0].owner_id).toBeNull();
    expect(state.auditLogs.some((a) => a.action === 'DEVICE_CLAIM_REJECTED')).toBe(true);
  });

  it('4. enforces owner isolation on device reads and remote commands', async () => {
    state.devices[0].owner_id = state.ownerId;
    state.devices[0].device_status = 'active';
    state.authUser = { id: state.attackerId, email: 'attacker@example.com' };

    const detailRes = await request(app)
      .get(`/api/devices/${state.deviceId}/detail`)
      .set('Authorization', 'Bearer attacker-token');
    expect(detailRes.status).toBe(403);

    await expect(
      deviceCommandDeliveryService.dispatchRemoteCommand({
        deviceId: state.deviceId,
        ownerId: state.attackerId,
        commandType: 'POWER_ON',
        payload: {},
      })
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it('5. rejects expired QR codes and expired pairing sessions cleanly', async () => {
    const expiredQrRes = await request(app)
      .post('/api/pairing/validate-qr')
      .set('Authorization', 'Bearer token-1')
      .send({
        raw_qr_payload: `smartswitch://pair?v=1&pid=${state.deviceIdentifier}&claim=${state.claimCode}&exp=1600000000`,
      });
    expect(expiredQrRes.status).toBe(410);

    const expiredSessionId = '55555555-5555-4555-8555-555555555551';
    state.pairingSessions.push({
      id: expiredSessionId,
      device_id: state.deviceId,
      user_id: state.ownerId,
      pairing_status: 'initiated',
      expires_at: new Date(Date.now() - 60_000).toISOString(),
    });

    const proof = computeHmacSignature(initialAuthHash, `${expiredSessionId}:${state.deviceId}`);
    const completeRes = await request(app)
      .post(`/api/pairing/sessions/${expiredSessionId}/complete`)
      .set('Authorization', 'Bearer token-1')
      .send({ device_proof: proof });
    expect(completeRes.status).toBe(410);
  });

  it('6. prevents replay of consumed pairing references and finalized sessions', async () => {
    const ref = 'ref-single-use-12345';
    const firstRes = await request(app)
      .post('/api/pairing/sessions')
      .set('Authorization', 'Bearer token-1')
      .send({
        device_identifier: state.deviceIdentifier,
        claim_code: state.claimCode,
        pairing_method: 'qr',
        provisioning_reference: ref,
      });
    expect(firstRes.status).toBe(201);

    const replayRefRes = await request(app)
      .post('/api/pairing/sessions')
      .set('Authorization', 'Bearer token-1')
      .send({
        device_identifier: state.deviceIdentifier,
        claim_code: state.claimCode,
        pairing_method: 'qr',
        provisioning_reference: ref,
      });
    expect(replayRefRes.status).toBe(409);

    const sid = firstRes.body.data.session.id as string;
    const proof = computeHmacSignature(initialAuthHash, `${sid}:${state.deviceId}`);
    const complete1 = await request(app)
      .post(`/api/pairing/sessions/${sid}/complete`)
      .set('Authorization', 'Bearer token-1')
      .send({ device_proof: proof });
    expect(complete1.status).toBe(200);

    const completeReplay = await request(app)
      .post(`/api/pairing/sessions/${sid}/complete`)
      .set('Authorization', 'Bearer token-1')
      .send({ device_proof: proof });
    expect(completeReplay.status).toBe(409);
  });

  it('7. validates QR payloads and rejects QR codes containing Wi-Fi passwords or HMAC secrets', async () => {
    const validQr = await request(app)
      .post('/api/pairing/validate-qr')
      .set('Authorization', 'Bearer token-1')
      .send({
        raw_qr_payload: `smartswitch://pair?v=1&pid=${state.deviceIdentifier}&claim=${state.claimCode}&ref=ref_ok_1`,
      });
    expect(validQr.status).toBe(200);
    expect(validQr.body.data.publicDeviceId).toBe(state.deviceIdentifier);

    const leakedHmacQr = await request(app)
      .post('/api/pairing/validate-qr')
      .set('Authorization', 'Bearer token-1')
      .send({
        raw_qr_payload: JSON.stringify({
          v: 1,
          pid: state.deviceIdentifier,
          claim_code: state.claimCode,
          wifi_password: 'MySecretPassword',
          hmac_secret: 'super-secret',
        }),
      });
    expect(leakedHmacQr.status).toBe(400);
  });

  it('8. tracks Wi-Fi provisioning status honestly (never sets ONLINE on credential submit alone)', async () => {
    const mockAuth = {
      userId: state.ownerId,
      email: 'owner11@example.com',
      accessToken: 'token-1',
      supabase: createApp as never,
    };
    const sid1 = '66666666-6666-4666-8666-666666666661';
    const sid2 = '66666666-6666-4666-8666-666666666662';
    state.pairingSessions.push(
      {
        id: sid1,
        device_id: state.deviceId,
        user_id: state.ownerId,
        pairing_status: 'initiated',
        expires_at: new Date(Date.now() + 300_000).toISOString(),
      },
      {
        id: sid2,
        device_id: state.deviceId,
        user_id: state.ownerId,
        pairing_status: 'initiated',
        expires_at: new Date(Date.now() + 300_000).toISOString(),
      }
    );

    const failWifi = await pairingService.reportWifiProvisioningStatus(mockAuth as never, sid1, {
      status: 'invalid_credentials',
      connection_type: 'wifi',
    });
    expect(failWifi.pairingStatus).toBe('failed');
    expect(state.devices[0].connection_status).toBe('offline');

    // Connected Wi-Fi report moves to CONNECTING until real controller heartbeat confirms ONLINE
    const okWifi = await pairingService.reportWifiProvisioningStatus(mockAuth as never, sid2, {
      status: 'connected',
      connection_type: 'wifi',
    });
    expect(okWifi.pairingStatus).toBe('completed');
    expect(state.devices[0].connection_status).toBe('reconnecting');
    expect(state.devices[0].connection_state).toBe('CONNECTING');
  });

  it('11. processes fresh controller heartbeats into ONLINE state with updated last_heartbeat_at', async () => {
    state.devices[0].owner_id = state.ownerId;
    state.devices[0].device_status = 'active';
    const nowMs = Date.UTC(2026, 4, 6, 10, 0, 0);

    const hb = await deviceHeartbeatService.processHeartbeat(
      {
        device_identifier: state.deviceIdentifier,
        firmware_version: '2.0.1',
        protocol_version: 1,
        uptime_seconds: 600,
        wifi_connected: true,
        cloud_connected: true,
        wifi_rssi_dbm: -52,
        controller_health: 'ok',
        last_applied_automation_version: 2,
        actual_output_state: 'OFF',
        timestamp: new Date(nowMs).toISOString(),
      },
      nowMs
    );

    expect(hb.accepted).toBe(true);
    if (hb.accepted) {
      expect(hb.connectionState).toBe('ONLINE');
    }
    expect(state.devices[0].connection_state).toBe('ONLINE');
    expect(state.devices[0].last_heartbeat_at).toBe(new Date(nowMs).toISOString());
  });

  it('12. marks online device with stale telemetry as DEGRADED instead of offline disconnection', async () => {
    state.devices[0].owner_id = state.ownerId;
    state.devices[0].device_status = 'active';
    const nowMs = Date.UTC(2026, 4, 6, 10, 10, 0);
    state.devices[0].last_telemetry_at = new Date(nowMs - 400_000).toISOString();

    const hb = await deviceHeartbeatService.processHeartbeat(
      {
        device_identifier: state.deviceIdentifier,
        firmware_version: '2.0.1',
        protocol_version: 1,
        uptime_seconds: 1200,
        wifi_connected: true,
        cloud_connected: true,
        wifi_rssi_dbm: -55,
        controller_health: 'ok',
        last_applied_automation_version: 2,
        actual_output_state: 'ON',
        timestamp: new Date(nowMs).toISOString(),
      },
      nowMs
    );

    expect(hb.accepted).toBe(true);
    if (hb.accepted) {
      expect(hb.connectionStatus).toBe('online');
      expect(hb.connectionState).toBe('DEGRADED');
    }
    expect(state.devices[0].connection_status).toBe('online');
    expect(state.devices[0].connection_state).toBe('DEGRADED');
  });

  it('13. transitions missing heartbeats across CONNECTING -> OFFLINE on timeout', async () => {
    state.devices[0].owner_id = state.ownerId;
    state.devices[0].device_status = 'active';
    const baseMs = Date.UTC(2026, 4, 6, 11, 0, 0);
    state.devices[0].connection_status = 'online';
    state.devices[0].connection_state = 'ONLINE';
    state.devices[0].last_seen_at = new Date(baseMs).toISOString();
    state.devices[0].last_heartbeat_at = new Date(baseMs).toISOString();

    await deviceConnectionService.transitionStatus({
      deviceId: state.deviceId,
      ownerId: state.ownerId,
      status: 'reconnecting',
      connectionState: 'CONNECTING',
      reason: 'Temporary Wi-Fi drop',
      nowIso: new Date(baseMs + 5_000).toISOString(),
    });
    expect(state.devices[0].connection_status).toBe('reconnecting');
    expect(state.devices[0].connection_state).toBe('CONNECTING');

    const sweep = await deviceHeartbeatService.markMissedHeartbeatsOffline(baseMs + 120_000, 90);
    expect(sweep.markedOfflineIds).toContain(state.deviceId);
    expect(state.devices[0].connection_status).toBe('offline');
    expect(state.devices[0].connection_state).toBe('OFFLINE');
  });

  it('14. restores ONLINE connection state after temporary network loss without inventing telemetry', async () => {
    state.devices[0].owner_id = state.ownerId;
    state.devices[0].device_status = 'active';
    state.devices[0].connection_status = 'offline';
    state.devices[0].connection_state = 'OFFLINE';

    const nowMs = Date.UTC(2026, 4, 6, 12, 0, 0);
    await deviceConnectionService.markConnected({
      deviceId: state.deviceId,
      ownerId: state.ownerId,
      connectionType: 'wifi',
      wasDisconnected: true,
      nowIso: new Date(nowMs).toISOString(),
    });
    expect(state.devices[0].connection_status).toBe('online');
    expect(state.devices[0].connection_state).toBe('ONLINE');
    expect(state.devices[0].last_telemetry_at).toBeNull();
  });

  it('15. rejects duplicate/replayed command acknowledgements cleanly', async () => {
    state.devices[0].owner_id = state.ownerId;
    state.devices[0].device_status = 'active';
    state.devices[0].connection_status = 'online';

    const dispatch = await deviceCommandDeliveryService.dispatchRemoteCommand({
      deviceId: state.deviceId,
      ownerId: state.ownerId,
      commandType: 'POWER_OFF',
      payload: {},
      commandIdentifier: 'cmd-p11-ack-1',
    });

    const ack1 = await deviceCommandDeliveryService.handleCommandAcknowledgement({
      commandIdentifier: dispatch.commandIdentifier,
      status: 'EXECUTED',
      relayState: 'OFF',
    });
    expect(ack1.accepted).toBe(true);

    const ackReplay = await deviceCommandDeliveryService.handleCommandAcknowledgement({
      commandIdentifier: dispatch.commandIdentifier,
      status: 'EXECUTED',
      relayState: 'OFF',
    });
    expect(ackReplay.accepted).toBe(false);
    expect(ackReplay.reason).toBe('ALREADY_TERMINAL');
  });

  it('16. handles delayed acknowledgements on expired commands as COMMAND_EXPIRED', async () => {
    const nowMs = Date.UTC(2026, 4, 6, 13, 0, 0);
    state.commands.push({
      id: 'cmd-delay-1',
      device_id: state.deviceId,
      owner_id: state.ownerId,
      command_type: 'POWER_ON',
      command_payload: {},
      command_status: 'SENT',
      command_identifier: 'cmd-p11-delayed',
      expires_at: new Date(nowMs - 30_000).toISOString(),
    });

    const lateAck = await deviceCommandDeliveryService.handleCommandAcknowledgement(
      {
        commandIdentifier: 'cmd-p11-delayed',
        status: 'ACKNOWLEDGED',
      },
      nowMs
    );
    expect(lateAck.accepted).toBe(false);
    expect(lateAck.reason).toBe('COMMAND_EXPIRED');
    expect(state.commands[0].command_status).toBe('EXPIRED');
  });

  it('17. expires stale pending POWER_ON commands on reconnection instead of blinding turning power ON', async () => {
    const nowMs = Date.UTC(2026, 4, 6, 14, 0, 0);
    state.commands.push({
      id: 'cmd-reconnect-on',
      device_id: state.deviceId,
      owner_id: state.ownerId,
      command_type: 'POWER_ON',
      command_payload: {},
      command_status: 'PENDING',
      command_identifier: 'cmd-p11-pending-on',
      expires_at: new Date(nowMs + 120_000).toISOString(),
      created_at: new Date(nowMs - 10_000).toISOString(),
    });

    const summary = await deviceReconciliationService.reconcileOnReconnect({
      deviceId: state.deviceId,
      deviceIdentifier: state.deviceIdentifier,
      nowMs,
    });
    expect(summary.expiredCommandIds).toContain('cmd-reconnect-on');
    expect(state.wsSentToDevice).toHaveLength(0);
    expect(state.commands[0].command_status).toBe('EXPIRED');
  });

  it('18. rotates and revokes device credentials while disconnecting live WebSocket and recording audit history', async () => {
    state.devices[0].owner_id = state.ownerId;
    state.devices[0].device_status = 'active';
    state.devices[0].connection_status = 'online';

    const rotRes = await request(app)
      .post(`/api/devices/${state.deviceId}/rotate-credentials`)
      .set('Authorization', 'Bearer token-1');
    expect(rotRes.status).toBe(200);
    expect(rotRes.body.data.rotated).toBe(true);
    expect(state.wsDisconnectedDeviceIds).toContain(state.deviceId);
    expect(state.credentials[0].device_auth_hash).not.toBe(initialAuthHash);
    expect(state.ownershipHistory.some((h) => h.event_type === 'CREDENTIALS_ROTATED')).toBe(true);

    // Revoke access
    const revRes = await request(app)
      .post(`/api/devices/${state.deviceId}/revoke`)
      .set('Authorization', 'Bearer token-1');
    expect(revRes.status).toBe(200);
    expect(revRes.body.data.revoked).toBe(true);

    // Revoked credentials must fail closed at WebSocket device handshake
    const nowMs = Date.now();
    const sig = computeHmacSignature(initialAuthHash, `${state.deviceIdentifier}:${nowMs}`);
    const wsAuth = await deviceAuthService.authenticateHandshake(
      {
        deviceIdentifier: state.deviceIdentifier,
        timestampMs: nowMs,
        signature: sig,
      },
      nowMs
    );
    expect(wsAuth).toEqual({ authenticated: false, reason: 'OWNERSHIP_REVOKED' });
  });

  it('19. enforces pairingRateLimiter (429) on repeated provisioning/registration attempts', async () => {
    let hit429 = false;
    for (let i = 0; i < 20; i++) {
      const r = await request(app)
        .post('/api/pairing/validate-qr')
        .set('Authorization', 'Bearer token-1')
        .send({ raw_qr_payload: 'invalid' });
      if (r.status === 429) {
        hit429 = true;
        break;
      }
    }
    expect(hit429).toBe(true);
  });
});
