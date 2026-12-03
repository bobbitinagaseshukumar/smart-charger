import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const SUPER_ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const READONLY_ID = '22222222-2222-4222-8222-222222222222';
const ORDINARY_USER_ID = '33333333-3333-4333-8333-333333333333';
const REAL_DEVICE_ID = '99999999-9999-4999-8999-999999999999';

const state = vi.hoisted(() => ({
  currentUserId: '11111111-1111-4111-8111-111111111111',
  currentEmail: 'super@smartswitch.test',
  adminRoles: [] as Array<Record<string, unknown>>,
  profiles: [] as Array<Record<string, unknown>>,
  realDevices: [] as Array<Record<string, unknown>>,
  realTelemetry: [] as Array<Record<string, unknown>>,
  realSessions: [] as Array<Record<string, unknown>>,
  realNotifications: [] as Array<Record<string, unknown>>,
  simDevices: [] as Array<Record<string, unknown>>,
  simTelemetry: [] as Array<Record<string, unknown>>,
  simSessions: [] as Array<Record<string, unknown>>,
  simEvents: [] as Array<Record<string, unknown>>,
  simScenarios: [] as Array<Record<string, unknown>>,
  auditLogs: [] as Array<Record<string, unknown>>,
  seq: 10,
}));

const createMockSupabase = vi.hoisted(() => {
  const applyFilters = (
    rows: Array<Record<string, unknown>>,
    filters: Array<{ op: string; col: string; val: unknown }>
  ) =>
    rows.filter((row) =>
      filters.every((f) => {
        const rv = row[f.col];
        if (f.op === 'eq') return rv === f.val;
        if (f.op === 'lt') return String(rv ?? '') < String(f.val);
        if (f.op === 'contains' && f.val && typeof f.val === 'object' && rv && typeof rv === 'object') {
          return Object.entries(f.val as Record<string, unknown>).every(
            ([k, v]) => (rv as Record<string, unknown>)[k] === v
          );
        }
        return true;
      })
    );

  const makeChain = (
    rowsSource: () => Array<Record<string, unknown>>,
    onUpdate?: (patch: Record<string, unknown>, filters: Array<{ op: string; col: string; val: unknown }>) => void,
    onInsert?: (item: Record<string, unknown>) => Record<string, unknown>,
    onDelete?: (filters: Array<{ op: string; col: string; val: unknown }>) => void
  ) => {
    const filters: Array<{ op: string; col: string; val: unknown }> = [];
    let limitN: number | null = null;

    const resolveRows = () => {
      let out = applyFilters(rowsSource(), filters);
      if (limitN !== null) out = out.slice(0, limitN);
      return { data: out, count: out.length, error: null };
    };

    const chain: Record<string, unknown> = {
      select: () => chain,
      eq: (col: string, val: unknown) => {
        filters.push({ op: 'eq', col, val });
        return chain;
      },
      lt: (col: string, val: unknown) => {
        filters.push({ op: 'lt', col, val });
        return chain;
      },
      contains: (col: string, val: unknown) => {
        filters.push({ op: 'contains', col, val });
        return chain;
      },
      order: () => chain,
      limit: (n: number) => {
        limitN = n;
        return chain;
      },
      maybeSingle: async () => ({
        data: applyFilters(rowsSource(), filters)[0] ?? null,
        error: null,
      }),
      single: async () => ({
        data: applyFilters(rowsSource(), filters)[0] ?? null,
        error: null,
      }),
      insert: (payload: Record<string, unknown> | Array<Record<string, unknown>>) => {
        const list = Array.isArray(payload) ? payload : [payload];
        const inserted = list.map((it) => (onInsert ? onInsert(it) : it));
        return {
          select: () => ({
            single: async () => ({ data: inserted[0], error: null }),
          }),
          then: (r: (v: { data: unknown; error: null }) => void) => Promise.resolve({ data: inserted, error: null }).then(r),
        };
      },
      update: (patch: Record<string, unknown>) => {
        const uFilters = [...filters];
        const upd: Record<string, unknown> = {
          eq: (col: string, val: unknown) => {
            uFilters.push({ op: 'eq', col, val });
            return upd;
          },
          select: () => ({
            single: async () => {
              onUpdate?.(patch, uFilters);
              return { data: applyFilters(rowsSource(), uFilters)[0] ?? null, error: null };
            },
          }),
          then: (r: (v: { error: null }) => void) => {
            onUpdate?.(patch, uFilters);
            return Promise.resolve({ error: null }).then(r);
          },
        };
        return upd;
      },
      delete: () => {
        const dFilters = [...filters];
        const del: Record<string, unknown> = {
          eq: (col: string, val: unknown) => {
            dFilters.push({ op: 'eq', col, val });
            return del;
          },
          lt: (col: string, val: unknown) => {
            dFilters.push({ op: 'lt', col, val });
            return del;
          },
          then: (r: (v: { error: null }) => void) => {
            onDelete?.(dFilters);
            return Promise.resolve({ error: null }).then(r);
          },
        };
        return del;
      },
      then: (r: (v: { data: unknown[]; count: number; error: null }) => void) => Promise.resolve(resolveRows()).then(r),
    };
    return chain;
  };

  return (s: typeof state) => ({
    auth: {
      getUser: async () => ({
        data: { user: { id: s.currentUserId, email: s.currentEmail } },
        error: null,
      }),
    },
    from: (table: string) => {
      if (table === 'admin_roles') return makeChain(() => s.adminRoles);
      if (table === 'profiles') return makeChain(() => s.profiles);
      if (table === 'devices') return makeChain(() => s.realDevices);
      if (table === 'device_telemetry') return makeChain(() => s.realTelemetry);
      if (table === 'charging_sessions') return makeChain(() => s.realSessions);
      if (table === 'notifications') return makeChain(() => s.realNotifications);
      if (table === 'simulator_virtual_devices') {
        return makeChain(
          () => s.simDevices,
          (patch, f) => {
            for (const row of applyFilters(s.simDevices, f)) Object.assign(row, patch);
          },
          (item) => {
            s.seq += 1;
            const id = `77777777-7777-4777-8777-7777777777${String(s.seq).padStart(2, '0')}`;
            const now = new Date().toISOString();
            const full = {
              id,
              bootloader_version: '1.1.0',
              ota_supported: true,
              rollback_supported: true,
              connection_status: 'online',
              ble_connected: true,
              wifi_connected: true,
              cloud_connected: true,
              internet_available: true,
              backend_available: true,
              websocket_connected: true,
              charging_state: 'OFF',
              automation_mode: 'AUTO_SOC',
              battery_min_pct: 0,
              battery_max_pct: 100,
              battery_increase_rate_per_min: 2,
              battery_decrease_rate_per_min: 0.5,
              telemetry_interval_sec: 30,
              telemetry_scenario: 'normal',
              usb_voltage_v: 5.05,
              usb_current_a: 0,
              power_w: 0,
              energy_wh: 0,
              temperature_c: 30,
              device_health: 'healthy',
              active_fault_code: null,
              safety_locked: false,
              automation_config: {},
              connectivity_config: {},
              simulated_clock_ms: 1796315000000,
              clock_paused: false,
              simulation_runtime_sec: 0,
              created_at: now,
              updated_at: now,
              ...item,
            };
            s.simDevices.push(full);
            return full;
          },
          (f) => {
            const toRemove = new Set(applyFilters(s.simDevices, f).map((r) => r.id));
            s.simDevices = s.simDevices.filter((r) => !toRemove.has(r.id));
          }
        );
      }
      if (table === 'simulator_telemetry_logs') {
        return makeChain(
          () => s.simTelemetry,
          undefined,
          (item) => {
            const full = { id: `stel-${s.simTelemetry.length + 1}`, created_at: new Date().toISOString(), ...item };
            s.simTelemetry.unshift(full);
            return full;
          },
          (f) => {
            const rem = new Set(applyFilters(s.simTelemetry, f).map((r) => r.id));
            s.simTelemetry = s.simTelemetry.filter((r) => !rem.has(r.id));
          }
        );
      }
      if (table === 'simulator_sessions') {
        return makeChain(
          () => s.simSessions,
          (patch, f) => {
            for (const row of applyFilters(s.simSessions, f)) Object.assign(row, patch);
          },
          (item) => {
            const full = { id: `ssess-${s.simSessions.length + 1}`, created_at: new Date().toISOString(), ...item };
            s.simSessions.unshift(full);
            return full;
          }
        );
      }
      if (table === 'simulator_events') {
        return makeChain(
          () => s.simEvents,
          undefined,
          (item) => {
            const full = { id: `sevt-${s.simEvents.length + 1}`, created_at: new Date().toISOString(), ...item };
            s.simEvents.unshift(full);
            return full;
          },
          (f) => {
            const rem = new Set(applyFilters(s.simEvents, f).map((r) => r.id));
            s.simEvents = s.simEvents.filter((r) => !rem.has(r.id));
          }
        );
      }
      if (table === 'simulator_scenario_runs') {
        return makeChain(
          () => s.simScenarios,
          undefined,
          (item) => {
            const full = { id: `srun-${s.simScenarios.length + 1}`, created_at: new Date().toISOString(), ...item };
            s.simScenarios.unshift(full);
            return full;
          }
        );
      }
      if (table === 'security_audit_logs') {
        return makeChain(
          () => s.auditLogs,
          undefined,
          (item) => {
            const full = { id: `aud-${s.auditLogs.length + 1}`, created_at: new Date().toISOString(), ...item };
            s.auditLogs.push(full);
            return full;
          }
        );
      }
      return makeChain(() => []);
    },
  });
});

vi.mock('../src/config/supabase.js', () => ({
  isSupabaseConfigured: () => true,
  createSupabaseAdminClient: () => createMockSupabase(state),
  createUserScopedSupabaseClient: () => createMockSupabase(state),
  checkDatabaseConnectivity: async () => 'connected',
}));

vi.mock('../src/config/postgres.js', () => ({
  checkPostgresConnectivity: async () => 'connected',
}));

import { createApp } from '../src/app.js';

const app = createApp();

describe('Prompt 23: Hardware Simulator, Virtual Device Environment & E2E Testing', () => {
  beforeEach(() => {
    state.currentUserId = SUPER_ADMIN_ID;
    state.currentEmail = 'super@smartswitch.test';
    state.adminRoles = [
      { user_id: SUPER_ADMIN_ID, role: 'super_admin', is_active: true, permissions: ['*'] },
      { user_id: READONLY_ID, role: 'read_only_admin', is_active: true, permissions: [] },
    ];
    state.profiles = [
      { id: SUPER_ADMIN_ID, email: 'super@smartswitch.test', full_name: 'Super Admin', account_status: 'active' },
      { id: ORDINARY_USER_ID, email: 'user@smartswitch.test', full_name: 'Customer', account_status: 'active' },
    ];
    state.realDevices = [{ id: REAL_DEVICE_ID, owner_id: ORDINARY_USER_ID, device_identifier: 'sw_real_prod_1' }];
    state.realTelemetry = [];
    state.realSessions = [];
    state.realNotifications = [];
    state.simDevices = [];
    state.simTelemetry = [];
    state.simSessions = [];
    state.simEvents = [];
    state.simScenarios = [];
    state.auditLogs = [];
  });

  it('blocks ordinary users & read-only admins from mutating simulator resources and rejects real device UUIDs', async () => {
    state.currentUserId = ORDINARY_USER_ID;
    const customerForbidden = await request(app)
      .get('/api/admin/simulator/devices')
      .set('Authorization', 'Bearer mock-user');
    expect(customerForbidden.status).toBe(403);

    state.currentUserId = READONLY_ID;
    const roCreate = await request(app)
      .post('/api/admin/simulator/devices')
      .set('Authorization', 'Bearer mock-ro')
      .send({ deviceName: 'Should fail' });
    expect(roCreate.status).toBe(403);

    state.currentUserId = SUPER_ADMIN_ID;
    const realTargetBlocked = await request(app)
      .post(`/api/admin/simulator/devices/${REAL_DEVICE_ID}/command`)
      .set('Authorization', 'Bearer mock-super')
      .send({ command: 'CHARGING_ON' });
    expect(realTargetBlocked.status).toBe(404);
    expect(realTargetBlocked.body.code).toBe('SIMULATOR_DEVICE_NOT_FOUND');
  });

  it('creates virtual device, tests telemetry/commands/faults/firmware/analytics isolation, and runs all 6 automated scenarios', async () => {
    // 1. Create virtual device
    const createRes = await request(app)
      .post('/api/admin/simulator/devices')
      .set('Authorization', 'Bearer mock-super')
      .send({ deviceName: 'Bench Sim 01', hardwareModel: 'SS-SIM-ESP32-V1', initialBatteryPct: 45 });
    expect(createRes.status).toBe(201);
    const vId = createRes.body.data.id as string;
    expect(createRes.body.data.isSimulated).toBe(true);
    expect(createRes.body.data.virtualDeviceCode).toMatch(/^sim_/);

    // 2. Run all 6 automated E2E scenarios (Normal, Disconnect, Stale, Temperature Fault, Firmware Failure, Offline Automation)
    const keys = [
      'SCENARIO_A_NORMAL_CHARGING',
      'SCENARIO_B_DEVICE_DISCONNECT',
      'SCENARIO_C_STALE_TELEMETRY',
      'SCENARIO_D_TEMPERATURE_FAULT',
      'SCENARIO_E_FIRMWARE_FAILURE',
      'SCENARIO_F_OFFLINE_AUTOMATION',
    ] as const;

    for (const key of keys) {
      const scRes = await request(app)
        .post(`/api/admin/simulator/devices/${vId}/scenarios`)
        .set('Authorization', 'Bearer mock-super')
        .send({ scenarioKey: key });
      expect(scRes.status).toBe(200);
      expect(scRes.body.data.isSimulated).toBe(true);
      expect(scRes.body.data.passed).toBe(true);
    }

    // 3. Test schedule & duration modes + idempotency dedup
    const schedRes = await request(app)
      .post(`/api/admin/simulator/devices/${vId}/command`)
      .set('Authorization', 'Bearer mock-super')
      .send({ command: 'SCHEDULE', scheduleStart: '00:00', scheduleEnd: '23:59', idempotencyKey: 'sim-cmd-uniq-1' });
    expect(schedRes.status).toBe(200);
    expect(schedRes.body.data.acknowledged).toBe(true);
    expect(schedRes.body.data.isSimulated).toBe(true);

    const dupRes = await request(app)
      .post(`/api/admin/simulator/devices/${vId}/command`)
      .set('Authorization', 'Bearer mock-super')
      .send({ command: 'SCHEDULE', scheduleStart: '00:00', scheduleEnd: '23:59', idempotencyKey: 'sim-cmd-uniq-1' });
    expect(dupRes.status).toBe(200);
    expect(dupRes.body.data.status).toBe('DUPLICATE_IGNORED_SIMULATED');

    // 4. Firmware OTA verification rejection + compatible upgrade + A/B rollback simulation
    const badSig = await request(app)
      .post(`/api/admin/simulator/devices/${vId}/firmware`)
      .set('Authorization', 'Bearer mock-super')
      .send({ scenario: 'invalid_signature' });
    expect(badSig.body.data.status).toBe('VERIFICATION_FAILED_SIMULATED');

    const okFw = await request(app)
      .post(`/api/admin/simulator/devices/${vId}/firmware`)
      .set('Authorization', 'Bearer mock-super')
      .send({ scenario: 'compatible_success', targetVersion: '1.2.0' });
    expect(okFw.body.data.status).toBe('COMPLETED_SIMULATED');
    expect(okFw.body.data.device.simulatedFirmwareVersion).toBe('1.2.0');

    // 5. Verify isolated analytics CSV export & zero contamination of production tables
    const csvRes = await request(app)
      .get(`/api/admin/simulator/devices/${vId}/analytics?format=csv`)
      .set('Authorization', 'Bearer mock-super');
    expect(csvRes.status).toBe(200);
    expect(csvRes.text).toContain('SIMULATED_ONLY');

    expect(state.realTelemetry).toHaveLength(0);
    expect(state.realSessions).toHaveLength(0);
    expect(state.realNotifications).toHaveLength(0);

    // 6. Require explicit confirmation to delete virtual device
    const badDel = await request(app)
      .delete(`/api/admin/simulator/devices/${vId}`)
      .set('Authorization', 'Bearer mock-super')
      .send({ confirmationText: 'NOPE' });
    expect(badDel.status).toBe(400);

    const okDel = await request(app)
      .delete(`/api/admin/simulator/devices/${vId}`)
      .set('Authorization', 'Bearer mock-super')
      .send({ confirmationText: 'DELETE SIMULATOR' });
    expect(okDel.status).toBe(200);
    expect(state.simDevices).toHaveLength(0);
  });
});
