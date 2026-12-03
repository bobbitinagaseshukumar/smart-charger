import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const DEV_1 = '11111111-1111-4111-8111-111111111111';
const DEV_2 = '22222222-2222-4222-8222-222222222222';
const ROOM_1 = '33333333-3333-4333-8333-333333333333';
const GROUP_1 = '44444444-4444-4444-8444-444444444444';
const CMD_PENDING = '55555555-5555-4555-8555-555555555555';
const CMD_EXEC = '66666666-6666-4666-8666-666666666666';

const state = vi.hoisted(() => ({
  activeUserId: 'user-1',
  devices: [] as Array<Record<string, unknown>>,
  rooms: [] as Array<Record<string, unknown>>,
  groups: [] as Array<Record<string, unknown>>,
  memberships: [] as Array<Record<string, unknown>>,
  commands: [] as Array<Record<string, unknown>>,
  events: [] as Array<Record<string, unknown>>,
  telemetry: [] as Array<Record<string, unknown>>,
}));

vi.mock('../src/config/env.js', () => ({
  getEnv: () => ({
    NODE_ENV: 'test',
    PORT: 4000,
    SUPABASE_URL: 'https://test.supabase.co',
    SUPABASE_ANON_KEY: 'anon-test',
    SUPABASE_SERVICE_ROLE_KEY: 'service-test',
    DATABASE_URL: '',
    PG_SSL_REJECT_UNAUTHORIZED: 'false',
    CORS_ALLOWED_ORIGINS: 'http://localhost:5173',
    DEVICE_COMMAND_HMAC_SECRET: 'hmac-test-secret-0000000000000000',
    MQTT_BROKER_URL: '',
    MQTT_USERNAME: '',
    MQTT_PASSWORD: '',
    MQTT_CLIENT_ID_PREFIX: 'test',
    RATE_LIMIT_WINDOW_MS: 900000,
    RATE_LIMIT_MAX_REQUESTS: 200,
    AUTH_RATE_LIMIT_MAX: 30,
    EXPO_PUSH_ENABLED: 'false',
    EXPO_ACCESS_TOKEN: '',
    FIREBASE_PROJECT_ID: '',
    BREVO_API_KEY: '',
    BREVO_SENDER_EMAIL: '',
    BREVO_SENDER_NAME: 'SMART SWITCH',
    BREVO_WEBHOOK_SECRET: '',
    APP_WEB_URL: 'https://smart-charger.vercel.app',
    SUPPORT_EMAIL: 'support@smartswitch.test',
    ADMIN_USER_EMAILS: '',
    EMAIL_ALERT_COOLDOWN_SECONDS: 900,
    EMAIL_MAX_RETRIES: 3,
    EMAIL_ALERT_WEBHOOK_URL: '',
    TELEMETRY_RETENTION_DAYS: 90,
  }),
}));

vi.mock('../src/config/postgres.js', () => ({
  isPostgresConfigured: () => false,
  checkPostgresConnectivity: vi.fn(async () => 'not_configured'),
}));

function buildTableMock(table: string) {
  return {
    select: (_cols?: string, selectOpts?: { count?: string; head?: boolean }) => {
      const eqs: Record<string, unknown> = {};
      const ins: Record<string, unknown[]> = {};
      let orderCol: string | null = null;
      let orderAsc = true;
      let orExpr: string | null = null;

      const filterRows = () => {
        let rows: Array<Record<string, unknown>> = [];
        if (table === 'devices') rows = [...state.devices];
        else if (table === 'device_rooms') rows = [...state.rooms];
        else if (table === 'device_groups') rows = [...state.groups];
        else if (table === 'device_group_memberships') rows = [...state.memberships];
        else if (table === 'device_commands') rows = [...state.commands];
        else if (table === 'device_events') rows = [...state.events];
        else if (table === 'device_telemetry') rows = [...state.telemetry];

        rows = rows.filter((r) => {
          for (const [k, v] of Object.entries(eqs)) {
            if (r[k] !== v) return false;
          }
          for (const [k, vals] of Object.entries(ins)) {
            if (!vals.includes(r[k])) return false;
          }
          if (table === 'devices' && r.deleted_at) return false;
          if (orExpr && table === 'devices') {
            const match = orExpr.match(/%([^%]+)%/);
            const term = (match?.[1] ?? '').toLowerCase();
            if (term) {
              const hit =
                String(r.device_name ?? '').toLowerCase().includes(term) ||
                String(r.device_identifier ?? '').toLowerCase().includes(term) ||
                String(r.device_model ?? '').toLowerCase().includes(term);
              if (!hit) return false;
            }
          }
          return true;
        });

        if (orderCol) {
          rows.sort((a, b) => {
            const va = String(a[orderCol!] ?? '');
            const vb = String(b[orderCol!] ?? '');
            return orderAsc ? va.localeCompare(vb) : vb.localeCompare(va);
          });
        }
        return rows;
      };

      const chain: Record<string, any> = {
        eq: (k: string, v: unknown) => {
          eqs[k] = v;
          return chain;
        },
        in: (k: string, vals: unknown[]) => {
          ins[k] = vals;
          return chain;
        },
        is: (k: string, v: unknown) => {
          if (v === null) {
            // handled in filterRows cleanly for deleted_at
          }
          if (k === 'room_id' && v === null) eqs.room_id = null;
          return chain;
        },
        not: () => chain,
        or: (expr: string) => {
          orExpr = expr;
          return chain;
        },
        order: (col: string, opts?: { ascending?: boolean }) => {
          orderCol = col;
          orderAsc = opts?.ascending ?? true;
          return chain;
        },
        limit: () => chain,
        range: () => chain,
        single: async () => {
          const rows = filterRows();
          return rows[0] ? { data: rows[0], error: null } : { data: null, error: { message: 'not found' } };
        },
        maybeSingle: async () => {
          const rows = filterRows();
          return { data: rows[0] ?? null, error: null };
        },
        then: (resolve: (res: { data: unknown; count?: number; error: null }) => void) => {
          const rows = filterRows();
          if (selectOpts?.count === 'exact' && selectOpts?.head) {
            resolve({ data: null, count: rows.length, error: null });
          } else {
            resolve({ data: rows, count: rows.length, error: null });
          }
        },
      };
      return chain;
    },
    insert: (payload: Record<string, unknown> | Array<Record<string, unknown>>) => {
      const items = Array.isArray(payload) ? payload : [payload];
      const inserted: Array<Record<string, unknown>> = [];
      for (const item of items) {
        const now = new Date().toISOString();
        const row: Record<string, unknown> = {
          id:
            item.id ??
            (table === 'device_rooms'
              ? ROOM_1
              : table === 'device_groups'
              ? GROUP_1
              : `row-${Date.now()}-${Math.random()}`),
          created_at: now,
          updated_at: now,
          ...item,
        };
        if (table === 'device_rooms') {
          if (
            state.rooms.some(
              (r) =>
                r.owner_id === row.owner_id &&
                String(r.name).trim().toLowerCase() === String(row.name).trim().toLowerCase()
            )
          ) {
            return {
              select: () => ({
                single: async () => ({ data: null, error: { code: '23505', message: 'duplicate' } }),
              }),
            };
          }
          state.rooms.push(row);
        } else if (table === 'device_groups') {
          state.groups.push(row);
        } else if (table === 'device_group_memberships') {
          state.memberships.push(row);
        } else if (table === 'device_events') {
          state.events.unshift(row);
        } else if (table === 'device_commands') {
          state.commands.unshift(row);
        }
        inserted.push(row);
      }

      return {
        select: () => ({
          single: async () => ({ data: inserted[0], error: null }),
        }),
        then: (resolve: (res: { data: unknown; error: null }) => void) =>
          resolve({ data: inserted, error: null }),
      };
    },
    update: (patch: Record<string, unknown>) => {
      const eqs: Record<string, unknown> = {};
      const ins: Record<string, unknown[]> = {};
      const applyUpdate = () => {
        const list =
          table === 'devices'
            ? state.devices
            : table === 'device_rooms'
            ? state.rooms
            : table === 'device_groups'
            ? state.groups
            : table === 'device_commands'
            ? state.commands
            : [];
        const matched: Array<Record<string, unknown>> = [];
        for (const row of list) {
          const eqOk = Object.entries(eqs).every(([k, v]) => row[k] === v);
          const inOk = Object.entries(ins).every(([k, vals]) => vals.includes(row[k]));
          if (eqOk && inOk) {
            Object.assign(row, patch, { updated_at: new Date().toISOString() });
            matched.push(row);
          }
        }
        return matched;
      };
      const chain: Record<string, any> = {
        eq: (k: string, v: unknown) => {
          eqs[k] = v;
          return chain;
        },
        in: (k: string, vals: unknown[]) => {
          ins[k] = vals;
          return chain;
        },
        is: () => chain,
        select: () => ({
          single: async () => {
            const m = applyUpdate();
            return m[0] ? { data: m[0], error: null } : { data: null, error: { message: 'not found' } };
          },
          maybeSingle: async () => {
            const m = applyUpdate();
            return { data: m[0] ?? null, error: null };
          },
          then: (resolve: (r: { data: unknown[]; error: null }) => void) =>
            resolve({ data: applyUpdate(), error: null }),
        }),
        then: (resolve: (r: { data: unknown[]; error: null }) => void) =>
          resolve({ data: applyUpdate(), error: null }),
      };
      return chain;
    },
    delete: () => {
      const eqs: Record<string, unknown> = {};
      const applyDelete = () => {
        const prune = (arr: Array<Record<string, unknown>>) => {
          const removed: Array<Record<string, unknown>> = [];
          for (let i = arr.length - 1; i >= 0; i--) {
            if (Object.entries(eqs).every(([k, v]) => arr[i][k] === v)) {
              removed.push(arr[i]);
              arr.splice(i, 1);
            }
          }
          return removed;
        };
        if (table === 'device_rooms') return prune(state.rooms);
        if (table === 'device_groups') return prune(state.groups);
        if (table === 'device_group_memberships') return prune(state.memberships);
        return [];
      };
      const chain: Record<string, any> = {
        eq: (k: string, v: unknown) => {
          eqs[k] = v;
          return chain;
        },
        select: () => ({
          maybeSingle: async () => {
            const d = applyDelete();
            return { data: d[0] ?? null, error: null };
          },
        }),
        then: (resolve: (r: { error: null }) => void) => {
          applyDelete();
          resolve({ error: null });
        },
      };
      return chain;
    },
  };
}

vi.mock('../src/config/supabase.js', () => ({
  isSupabaseConfigured: () => true,
  checkDatabaseConnectivity: vi.fn(async () => 'connected'),
  createUserScopedSupabaseClient: () => ({
    auth: {
      getUser: vi.fn(async (token: string) => {
        if (!token || token === 'invalid') {
          return { data: { user: null }, error: { message: 'bad token' } };
        }
        return {
          data: { user: { id: state.activeUserId, email: `${state.activeUserId}@example.com` } },
          error: null,
        };
      }),
    },
    from: (table: string) => buildTableMock(table),
  }),
  createSupabaseAdminClient: () => ({
    from: (table: string) => buildTableMock(table),
  }),
}));

import { createApp } from '../src/app.js';

describe('Complete Device Management, Rooms, Groups, Network, Commands & Activity (Prompt 15)', () => {
  const app = createApp();

  beforeEach(() => {
    state.activeUserId = 'user-1';
    state.rooms = [];
    state.groups = [];
    state.memberships = [];
    state.devices = [
      {
        id: DEV_1,
        owner_id: 'user-1',
        room_id: null,
        device_identifier: 'sw_bedroom_01',
        device_name: 'Bedroom Charger',
        device_model: 'SMART-SWITCH-PRO',
        firmware_version: '2.1.0',
        device_status: 'active',
        provisioning_status: 'REGISTERED',
        connection_type: 'wifi',
        connection_status: 'online',
        bluetooth_state: 'disconnected',
        wifi_state: 'connected',
        cloud_state: 'connected',
        wifi_ssid: 'Home_Fiber_5G',
        relay_state: 'ON',
        last_state_seq: 12,
        last_seen_at: new Date().toISOString(),
        registered_at: '2026-12-01T10:00:00.000Z',
        deleted_at: null,
      },
      {
        id: DEV_2,
        owner_id: 'user-1',
        room_id: null,
        device_identifier: 'sw_office_02',
        device_name: 'Office Switch',
        device_model: 'SMART-SWITCH-GEN1',
        firmware_version: '1.9.4',
        device_status: 'active',
        provisioning_status: 'REGISTERED',
        connection_type: 'none',
        connection_status: 'offline',
        bluetooth_state: 'disconnected',
        wifi_state: 'disconnected',
        cloud_state: 'disconnected',
        wifi_ssid: null,
        relay_state: 'OFF',
        last_state_seq: 4,
        last_seen_at: '2026-12-02T08:00:00.000Z',
        registered_at: '2026-12-02T10:00:00.000Z',
        deleted_at: null,
      },
    ];
    state.telemetry = [
      {
        device_id: DEV_1,
        battery_percentage: 68,
        charging_state: 'charging',
        power_state: 'ON',
        connection_type: 'wifi',
        source: 'phone_os_android',
        reported_at: new Date().toISOString(),
      },
    ];
    state.commands = [
      {
        id: CMD_PENDING,
        device_id: DEV_1,
        owner_id: 'user-1',
        command_type: 'POWER_ON',
        command_payload: {},
        command_status: 'PENDING',
        command_identifier: 'cmd-pending-1',
        created_at: new Date().toISOString(),
        expires_at: new Date(Date.now() + 60_000).toISOString(),
      },
      {
        id: CMD_EXEC,
        device_id: DEV_1,
        owner_id: 'user-1',
        command_type: 'POWER_OFF',
        command_payload: {},
        command_status: 'EXECUTED',
        command_identifier: 'cmd-exec-1',
        created_at: new Date(Date.now() - 60_000).toISOString(),
        executed_at: new Date(Date.now() - 55_000).toISOString(),
        expires_at: new Date().toISOString(),
      },
    ];
    state.events = [
      {
        id: 'ev-1',
        device_id: DEV_1,
        event_type: 'DEVICE_REGISTERED',
        event_payload: {},
        event_source: 'user_action',
        occurred_at: '2026-12-01T10:00:00.000Z',
      },
    ];
  });

  it('manages rooms, rejects non-empty room deletion, supports bulk assignment, and filters/sorts multi-device list', async () => {
    // 1. Create room & reject duplicate
    const createRoom = await request(app)
      .post('/api/rooms')
      .set('Authorization', 'Bearer jwt')
      .send({ name: 'Bedroom' });
    expect(createRoom.status).toBe(201);
    expect(createRoom.body.data.name).toBe('Bedroom');

    const dupRoom = await request(app)
      .post('/api/rooms')
      .set('Authorization', 'Bearer jwt')
      .send({ name: 'bedroom' });
    expect(dupRoom.status).toBe(409);

    // 2. Rename room
    const renameRoom = await request(app)
      .patch(`/api/rooms/${ROOM_1}`)
      .set('Authorization', 'Bearer jwt')
      .send({ name: 'Master Bedroom' });
    expect(renameRoom.status).toBe(200);
    expect(renameRoom.body.data.name).toBe('Master Bedroom');

    // 3. Bulk move both devices into Master Bedroom
    const bulkAssign = await request(app)
      .post('/api/rooms/assign-bulk')
      .set('Authorization', 'Bearer jwt')
      .send({ deviceIds: [DEV_1, DEV_2], roomId: ROOM_1 });
    expect(bulkAssign.status).toBe(200);
    expect(bulkAssign.body.data.updatedCount).toBe(2);

    // 4. Attempting to delete non-empty room fails cleanly with 409 ROOM_NOT_EMPTY
    const delNonEmpty = await request(app)
      .delete(`/api/rooms/${ROOM_1}`)
      .set('Authorization', 'Bearer jwt');
    expect(delNonEmpty.status).toBe(409);
    expect(delNonEmpty.body.code).toBe('ROOM_NOT_EMPTY');

    // 5. Move devices out -> delete empty room succeeds
    await request(app)
      .post('/api/rooms/assign-bulk')
      .set('Authorization', 'Bearer jwt')
      .send({ deviceIds: [DEV_1, DEV_2], roomId: null });

    const delEmpty = await request(app)
      .delete(`/api/rooms/${ROOM_1}`)
      .set('Authorization', 'Bearer jwt');
    expect(delEmpty.status).toBe(200);

    // 6. Search & filter devices
    const searchRes = await request(app)
      .get('/api/devices?q=Office&connection_status=offline')
      .set('Authorization', 'Bearer jwt');
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.data).toHaveLength(1);
    expect(searchRes.body.data[0].publicDeviceId).toBe('sw_office_02');
  });

  it('renames device, updates safe Wi-Fi SSID label while rejecting Wi-Fi passwords, and records activity timeline', async () => {
    // Explicitly reject password fields over REST
    const unsafeRes = await request(app)
      .patch(`/api/devices/${DEV_1}`)
      .set('Authorization', 'Bearer jwt')
      .send({ wifi_ssid: 'MyRouter', wifi_password: 'NeverSendThisHere' });
    expect(unsafeRes.status).toBe(400);

    const patchRes = await request(app)
      .patch(`/api/devices/${DEV_1}`)
      .set('Authorization', 'Bearer jwt')
      .send({ name: 'Study Room Charger', wifiSsid: 'Upstairs_Mesh' });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.name).toBe('Study Room Charger');
    expect(patchRes.body.data.wifiSsid).toBe('Upstairs_Mesh');

    const detailRes = await request(app)
      .get(`/api/devices/${DEV_1}/detail`)
      .set('Authorization', 'Bearer jwt');
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.data.device.name).toBe('Study Room Charger');
    expect(detailRes.body.data.latestTelemetry.batteryPercentage).toBe(68);
    expect(detailRes.body.data.commands).toHaveLength(2);
    expect(detailRes.body.data.activity.some((a: { eventType: string }) => a.eventType === 'DEVICE_RENAMED')).toBe(true);
  });

  it('manages custom groups, reports honest offline status refresh, and cancels only pending/sent commands', async () => {
    const grpRes = await request(app)
      .post('/api/device-groups')
      .set('Authorization', 'Bearer jwt')
      .send({ name: 'Travel Kit', deviceIds: [DEV_1] });
    expect(grpRes.status).toBe(201);
    expect(grpRes.body.data.deviceIds).toEqual([DEV_1]);

    // Honest offline refresh (DEV_2 is offline)
    const offlineRefresh = await request(app)
      .post(`/api/devices/${DEV_2}/refresh-status`)
      .set('Authorization', 'Bearer jwt');
    expect(offlineRefresh.status).toBe(200);
    expect(offlineRefresh.body.data.refreshed).toBe(false);
    expect(offlineRefresh.body.data.status).toBe('offline');

    // Cancel pending command succeeds; cancel executed command fails 409
    const cancelPending = await request(app)
      .post(`/api/devices/${DEV_1}/commands/${CMD_PENDING}/cancel`)
      .set('Authorization', 'Bearer jwt');
    expect(cancelPending.status).toBe(200);
    expect(cancelPending.body.data.cancelled).toBe(true);

    const cancelExec = await request(app)
      .post(`/api/devices/${DEV_1}/commands/${CMD_EXEC}/cancel`)
      .set('Authorization', 'Bearer jwt');
    expect(cancelExec.status).toBe(409);

    // Ownership isolation check: different user cannot access DEV_1 detail
    state.activeUserId = 'other-user';
    const forbidden = await request(app)
      .get(`/api/devices/${DEV_1}/detail`)
      .set('Authorization', 'Bearer jwt');
    expect(forbidden.status).toBe(403);
  });
});
