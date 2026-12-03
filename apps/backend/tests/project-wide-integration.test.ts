import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const ADMIN_ID = '22222222-2222-4222-8222-222222222222';
const DEV_ID = '33333333-3333-4333-8333-333333333333';

const state = vi.hoisted(() => ({
  uid: '11111111-1111-4111-8111-111111111111',
  email: 'user@smartswitch.test',
  profiles: [] as Array<Record<string, unknown>>,
  adminRoles: [] as Array<Record<string, unknown>>,
  devices: [] as Array<Record<string, unknown>>,
  simDevices: [] as Array<Record<string, unknown>>,
  helpArticles: [] as Array<Record<string, unknown>>,
  helpFaqs: [] as Array<Record<string, unknown>>,
}));

const makeSb = vi.hoisted(() => {
  const apply = (rows: Array<Record<string, unknown>>, filters: Array<{ op: string; col: string; val: unknown }>) =>
    rows.filter((r) =>
      filters.every((f) => {
        if (f.op === 'eq') return r[f.col] === f.val;
        if (f.op === 'is' && f.val === null) return r[f.col] === null || r[f.col] === undefined;
        return true;
      })
    );

  const chain = (src: () => Array<Record<string, unknown>>) => {
    const filters: Array<{ op: string; col: string; val: unknown }> = [];
    const c: Record<string, unknown> = {
      select: () => c,
      eq: (col: string, val: unknown) => {
        filters.push({ op: 'eq', col, val });
        return c;
      },
      in: () => c,
      gte: () => c,
      lte: () => c,
      neq: () => c,
      not: () => c,
      or: () => c,
      range: () => c,
      is: (col: string, val: unknown) => {
        filters.push({ op: 'is', col, val });
        return c;
      },
      order: () => c,
      limit: () => c,
      maybeSingle: async () => ({ data: apply(src(), filters)[0] ?? null, error: null }),
      single: async () => ({ data: apply(src(), filters)[0] ?? null, error: null }),
      insert: (p: Record<string, unknown>) => ({
        select: () => ({ single: async () => ({ data: p, error: null }) }),
        then: (r: (v: { data: unknown; error: null }) => void) => Promise.resolve({ data: p, error: null }).then(r),
      }),
      then: (r: (v: { data: unknown[]; count: number; error: null }) => void) => {
        const d = apply(src(), filters);
        return Promise.resolve({ data: d, count: d.length, error: null }).then(r);
      },
    };
    return c;
  };

  return (s: typeof state) => ({
    auth: {
      getUser: async () => ({
        data: { user: { id: s.uid, email: s.email, app_metadata: { provider: 'email', providers: ['email'] } } },
        error: null,
      }),
    },
    from: (table: string) => {
      if (table === 'profiles') return chain(() => s.profiles);
      if (table === 'admin_roles') return chain(() => s.adminRoles);
      if (table === 'devices') return chain(() => s.devices);
      if (table === 'simulator_virtual_devices') return chain(() => s.simDevices);
      if (table === 'help_articles') return chain(() => s.helpArticles);
      if (table === 'help_faqs') return chain(() => s.helpFaqs);
      return chain(() => []);
    },
  });
});

vi.mock('../src/config/supabase.js', () => ({
  isSupabaseConfigured: () => true,
  createSupabaseAdminClient: () => makeSb(state),
  createUserScopedSupabaseClient: () => makeSb(state),
  checkDatabaseConnectivity: async () => 'connected',
}));

vi.mock('../src/config/postgres.js', () => ({
  checkPostgresConnectivity: async () => 'connected',
}));

import { createApp } from '../src/app.js';

const app = createApp();

describe('Prompt 24: Project-Wide Cross-Module Integration & Platform Contracts', () => {
  beforeEach(() => {
    state.uid = USER_ID;
    state.email = 'user@smartswitch.test';
    state.profiles = [
      { id: USER_ID, email: 'user@smartswitch.test', full_name: 'Integration User', account_status: 'active' },
      { id: ADMIN_ID, email: 'admin@smartswitch.test', full_name: 'Integration Admin', account_status: 'active' },
    ];
    state.adminRoles = [{ user_id: ADMIN_ID, role: 'super_admin', is_active: true, permissions: ['*'] }];
    state.devices = [
      {
        id: DEV_ID,
        owner_id: USER_ID,
        device_identifier: 'sw_int_p24_01',
        device_name: 'Main Charger',
        device_model: 'SS-ESP32-V1',
        hardware_revision: 'rev-a',
        firmware_version: '1.0.0',
        ota_supported: false,
        ota_transport: 'none',
        rollback_supported: false,
        device_status: 'active',
        connection_status: 'offline',
        relay_state: 'OFF',
        deleted_at: null,
      },
    ];
    state.simDevices = [
      {
        id: '44444444-4444-4444-8444-444444444444',
        virtual_device_code: 'sim_int_01',
        device_name: 'Sim Bench',
        hardware_model: 'SS-SIM-ESP32-V1',
        hardware_revision: 'rev-sim-a',
        simulated_firmware_version: '1.0.0',
        bootloader_version: '1.1.0',
        ota_supported: true,
        rollback_supported: true,
        is_simulated: true,
        simulation_status: 'stopped',
        connection_status: 'online',
        ble_connected: true,
        wifi_connected: true,
        cloud_connected: true,
        internet_available: true,
        backend_available: true,
        websocket_connected: true,
        charging_state: 'OFF',
        automation_mode: 'AUTO_SOC',
        start_percentage: 20,
        stop_percentage: 80,
        simulated_battery_pct: 50,
        battery_min_pct: 0,
        battery_max_pct: 100,
        battery_increase_rate_per_min: 2,
        battery_decrease_rate_per_min: 0.5,
        telemetry_interval_sec: 30,
        telemetry_scenario: 'normal',
        energy_wh: 0,
        device_health: 'healthy',
        safety_locked: false,
        automation_config: {},
        connectivity_config: {},
        simulated_clock_ms: 1796315000000,
        clock_paused: false,
        simulation_runtime_sec: 0,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
    ];
    state.helpArticles = [
      {
        id: 'art-1',
        slug: 'bluetooth-pairing-guide',
        category_key: 'bluetooth',
        category_label: 'Bluetooth & Pairing',
        title: 'Bluetooth Pairing Guide',
        summary: 'How to pair SMART SWITCH over BLE.',
        steps: ['Turn on Bluetooth'],
        warnings: [],
        related_slugs: [],
        is_popular: true,
        updated_at: new Date().toISOString(),
      },
    ];
    state.helpFaqs = [];
  });

  it('verifies public endpoints, customer journeys, honest firmware capability reporting, and admin/simulator boundaries', async () => {
    // 1. Platform health + public firmware verification key + public help center
    const health = await request(app).get('/api/health');
    expect(health.status).toBe(200);
    expect(health.body.data.status).toBe('ok');

    const pubKey = await request(app).get('/api/firmware/public-key');
    expect(pubKey.status).toBe(200);
    expect(pubKey.body.data.publicKeyPem).toContain('PUBLIC KEY');

    const help = await request(app).get('/api/help?q=bluetooth');
    expect(help.status).toBe(200);

    // 2. Customer authenticated journey: profile, devices, analytics, firmware compatibility block, notifications, export
    const me = await request(app).get('/api/me').set('Authorization', 'Bearer jwt-user');
    expect(me.status).toBe(200);
    expect(me.body.data.email).toBe('user@smartswitch.test');

    const devs = await request(app).get('/api/devices').set('Authorization', 'Bearer jwt-user');
    expect(devs.status).toBe(200);
    expect(devs.body.data).toHaveLength(1);

    const fwChk = await request(app).get(`/api/devices/${DEV_ID}/firmware/check`).set('Authorization', 'Bearer jwt-user');
    expect(fwChk.status).toBe(200);
    expect(fwChk.body.data.otaSupported).toBe(false);
    expect(fwChk.body.data.safetyReady).toBe(false);

    const analytics = await request(app).get('/api/analytics/overview').set('Authorization', 'Bearer jwt-user');
    expect(analytics.status).toBe(200);
    expect(analytics.body.data.overview.hasMeasuredEnergyData).toBe(false);

    const exportRes = await request(app).get('/api/me/export').set('Authorization', 'Bearer jwt-user');
    expect(exportRes.status).toBe(200);
    expect(exportRes.body.data.devices).toHaveLength(1);

    // 3. Ordinary customer CANNOT reach Admin Portal or Simulator endpoints
    const custAdmin = await request(app).get('/api/admin/dashboard/overview').set('Authorization', 'Bearer jwt-user');
    expect(custAdmin.status).toBe(403);
    const custSim = await request(app).get('/api/admin/simulator/devices').set('Authorization', 'Bearer jwt-user');
    expect(custSim.status).toBe(403);

    // 4. Super Admin accesses Admin overview + isolated simulator environment
    state.uid = ADMIN_ID;
    state.email = 'admin@smartswitch.test';
    const admOver = await request(app).get('/api/admin/dashboard/overview').set('Authorization', 'Bearer jwt-admin');
    expect(admOver.status).toBe(200);
    const admSim = await request(app).get('/api/admin/simulator/devices').set('Authorization', 'Bearer jwt-admin');
    expect(admSim.status).toBe(200);
    expect(admSim.body.data[0].isSimulated).toBe(true);
  });
});
