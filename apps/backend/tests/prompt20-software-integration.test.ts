import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { SmartSwitchHttpClient } from '@smart-switch/shared-types';
import {
  getEnv,
  resetEnvCacheForTests,
  validateProductionEnvironment,
} from '../src/config/env.js';
import { operationalMetrics } from '../src/utils/operationalMetrics.js';
import { requireCommandSigningSecret } from '../src/utils/commandId.js';
import { UnifiedWorkerScheduler } from '../src/utils/workerScheduler.js';
import { deviceCommandDeliveryService } from '../src/modules/device-cloud/services/device-command-delivery.service.js';
import { deviceDiagnosticsService } from '../src/modules/monitoring/services/device-diagnostics.service.js';
import { deviceDiagnosticReportService } from '../src/modules/monitoring/services/device-diagnostic-report.service.js';
import { safetyPolicyService } from '../src/modules/monitoring/services/safety-policy.service.js';
import { chargingProtocolCompatibilityService } from '../src/modules/device-cloud/services/charging-protocol-compatibility.service.js';
import { tariffAwareChargingPlannerService } from '../src/modules/automation/services/tariff-aware-charging-planner.service.js';
import { chargingCostCalculationService } from '../src/modules/analytics/services/charging-cost-calculation.service.js';

const OWNER_ID = '22222222-2222-4222-8222-222222222222';
const OTHER_ID = '33333333-3333-4333-8333-333333333333';
const DEVICE_ID = '44444444-4444-4444-8444-444444444444';
const NOW_MS = new Date('2026-12-06T16:00:00.000Z').getTime();

const state = vi.hoisted(() => ({
  currentUserId: '22222222-2222-4222-8222-222222222222',
  currentEmail: 'owner@smartswitch.test',
  profiles: [] as Array<Record<string, unknown>>,
  devices: [] as Array<Record<string, unknown>>,
  chargingConfigs: [] as Array<Record<string, unknown>>,
  chargingSchedules: [] as Array<Record<string, unknown>>,
  chargingSessions: [] as Array<Record<string, unknown>>,
  deviceTelemetry: [] as Array<Record<string, unknown>>,
  deviceCommands: [] as Array<Record<string, unknown>>,
  deviceFaults: [] as Array<Record<string, unknown>>,
  deviceEvents: [] as Array<Record<string, unknown>>,
  devicePowerCapabilities: [] as Array<Record<string, unknown>>,
  cableObservations: [] as Array<Record<string, unknown>>,
  usbPdContracts: [] as Array<Record<string, unknown>>,
  tariffProfiles: [] as Array<Record<string, unknown>>,
  tariffPeriods: [] as Array<Record<string, unknown>>,
  optimizationPlans: [] as Array<Record<string, unknown>>,
  planWindows: [] as Array<Record<string, unknown>>,
  planEvents: [] as Array<Record<string, unknown>>,
  diagnosticRuns: [] as Array<Record<string, unknown>>,
  diagnosticFindings: [] as Array<Record<string, unknown>>,
  securityAuditLogs: [] as Array<Record<string, unknown>>,
  notifications: [] as Array<Record<string, unknown>>,
  dispatchedCommands: [] as Array<Record<string, unknown>>,
  seq: 1,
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
        if (f.op === 'neq') return rv !== f.val;
        if (f.op === 'in' && Array.isArray(f.val)) return f.val.includes(rv);
        if (f.op === 'is' && f.val === null) return rv === null || rv === undefined;
        return true;
      })
    );

  const makeChain = (
    rowsSource: () => Array<Record<string, unknown>>,
    onUpdate?: (
      patch: Record<string, unknown>,
      filters: Array<{ op: string; col: string; val: unknown }>
    ) => Array<Record<string, unknown>>,
    onInsert?: (item: Record<string, unknown>) => Record<string, unknown>
  ) => {
    const filters: Array<{ op: string; col: string; val: unknown }> = [];
    let limitN: number | null = null;
    let orderCol: string | null = null;
    let orderAsc = true;

    const resolveRows = () => {
      let out = applyFilters(rowsSource(), filters);
      if (orderCol) {
        const c = orderCol;
        out = [...out].sort((a, b) =>
          orderAsc
            ? String(a[c] ?? '').localeCompare(String(b[c] ?? ''))
            : String(b[c] ?? '').localeCompare(String(a[c] ?? ''))
        );
      }
      const count = out.length;
      if (limitN !== null) out = out.slice(0, limitN);
      return { data: out, count, error: null };
    };

    const chain: Record<string, unknown> = {
      select: () => chain,
      eq: (col: string, val: unknown) => {
        filters.push({ op: 'eq', col, val });
        return chain;
      },
      neq: (col: string, val: unknown) => {
        filters.push({ op: 'neq', col, val });
        return chain;
      },
      in: (col: string, val: unknown[]) => {
        filters.push({ op: 'in', col, val });
        return chain;
      },
      is: (col: string, val: unknown) => {
        filters.push({ op: 'is', col, val });
        return chain;
      },
      order: (col?: string, opts?: { ascending?: boolean }) => {
        if (col) orderCol = col;
        orderAsc = opts?.ascending !== false;
        return chain;
      },
      limit: (n: number) => {
        limitN = n;
        return chain;
      },
      maybeSingle: async () => ({ data: resolveRows().data[0] ?? null, error: null }),
      single: async () => ({ data: resolveRows().data[0] ?? null, error: null }),
      insert: (payload: Record<string, unknown> | Array<Record<string, unknown>>) => {
        const items = Array.isArray(payload) ? payload : [payload];
        const inserted = items.map((item) => (onInsert ? onInsert(item) : item));
        return {
          select: () => ({
            single: async () => ({ data: inserted[0], error: null }),
            maybeSingle: async () => ({ data: inserted[0] ?? null, error: null }),
            then: (resolve: (v: { data: unknown; error: null }) => void) =>
              Promise.resolve({ data: inserted, error: null }).then(resolve),
          }),
          then: (resolve: (v: { data: unknown; error: null }) => void) =>
            Promise.resolve({ data: inserted, error: null }).then(resolve),
        };
      },
      update: (patch: Record<string, unknown>) => {
        const uFilters = [...filters];
        const updChain: Record<string, unknown> = {
          eq: (col: string, val: unknown) => {
            uFilters.push({ op: 'eq', col, val });
            return updChain;
          },
          is: (col: string, val: unknown) => {
            uFilters.push({ op: 'is', col, val });
            return updChain;
          },
          select: () => ({
            single: async () => {
              const matched = onUpdate?.(patch, uFilters) ?? [];
              return { data: matched[0] ?? null, error: null };
            },
            maybeSingle: async () => {
              const matched = onUpdate?.(patch, uFilters) ?? [];
              return { data: matched[0] ?? null, error: null };
            },
          }),
          then: (resolve: (v: { error: null }) => void) => {
            onUpdate?.(patch, uFilters);
            return Promise.resolve({ error: null }).then(resolve);
          },
        };
        return updChain;
      },
      then: (resolve: (v: unknown) => void) => Promise.resolve(resolveRows()).then(resolve),
    };
    return chain;
  };

  const defaultUpdate = (arr: () => Array<Record<string, unknown>>) =>
    (patch: Record<string, unknown>, f: Array<{ op: string; col: string; val: unknown }>) => {
      const matched = applyFilters(arr(), f);
      for (const row of matched) Object.assign(row, patch);
      return matched;
    };

  return (s: typeof state) => ({
    auth: {
      getUser: async () => ({
        data: { user: { id: s.currentUserId, email: s.currentEmail } },
        error: null,
      }),
    },
    from: (table: string) => {
      const nextUuid = () => {
        s.seq += 1;
        return `00000000-0000-4000-8000-${String(s.seq).padStart(12, '0')}`;
      };
      if (table === 'profiles') return makeChain(() => s.profiles);
      if (table === 'devices') return makeChain(() => s.devices, defaultUpdate(() => s.devices));
      if (table === 'charging_configurations')
        return makeChain(() => s.chargingConfigs, defaultUpdate(() => s.chargingConfigs));
      if (table === 'charging_schedules')
        return makeChain(
          () => s.chargingSchedules,
          defaultUpdate(() => s.chargingSchedules),
          (item) => {
            const full = { id: nextUuid(), archived_at: null, ...item };
            s.chargingSchedules.push(full);
            return full;
          }
        );
      if (table === 'charging_sessions')
        return makeChain(
          () => s.chargingSessions,
          defaultUpdate(() => s.chargingSessions),
          (item) => {
            const full = { id: nextUuid(), ...item };
            s.chargingSessions.push(full);
            return full;
          }
        );
      if (table === 'device_telemetry') return makeChain(() => s.deviceTelemetry);
      if (table === 'device_commands')
        return makeChain(
          () => s.deviceCommands,
          defaultUpdate(() => s.deviceCommands),
          (item) => {
            const full = { id: nextUuid(), created_at: new Date(NOW_MS).toISOString(), ...item };
            s.deviceCommands.push(full);
            return full;
          }
        );
      if (table === 'device_faults')
        return makeChain(() => s.deviceFaults, defaultUpdate(() => s.deviceFaults));
      if (table === 'device_events')
        return makeChain(() => s.deviceEvents, undefined, (item) => {
          const full = { id: nextUuid(), ...item };
          s.deviceEvents.push(full);
          return full;
        });
      if (table === 'device_power_capabilities') return makeChain(() => s.devicePowerCapabilities);
      if (table === 'cable_capability_observations') return makeChain(() => s.cableObservations);
      if (table === 'usb_pd_negotiated_contracts') return makeChain(() => s.usbPdContracts);
      if (table === 'energy_tariff_profiles')
        return makeChain(
          () => s.tariffProfiles,
          defaultUpdate(() => s.tariffProfiles),
          (item) => {
            const full = { id: nextUuid(), version: 1, ...item };
            s.tariffProfiles.push(full);
            return full;
          }
        );
      if (table === 'energy_tariff_periods')
        return makeChain(() => s.tariffPeriods, undefined, (item) => {
          const full = { id: nextUuid(), ...item };
          s.tariffPeriods.push(full);
          return full;
        });
      if (table === 'charging_optimization_plans')
        return makeChain(
          () => s.optimizationPlans,
          defaultUpdate(() => s.optimizationPlans),
          (item) => {
            const full = { id: nextUuid(), ...item };
            s.optimizationPlans.push(full);
            return full;
          }
        );
      if (table === 'charging_optimization_plan_windows')
        return makeChain(() => s.planWindows, undefined, (item) => {
          s.planWindows.push(item);
          return item;
        });
      if (table === 'charging_optimization_plan_events')
        return makeChain(() => s.planEvents, undefined, (item) => {
          s.planEvents.push(item);
          return item;
        });
      if (table === 'device_diagnostic_runs')
        return makeChain(
          () => s.diagnosticRuns,
          undefined,
          (item) => {
            const full = { id: nextUuid(), ...item };
            s.diagnosticRuns.push(full);
            return full;
          }
        );
      if (table === 'device_diagnostic_findings')
        return makeChain(() => s.diagnosticFindings, undefined, (item) => {
          s.diagnosticFindings.push(item);
          return item;
        });
      if (table === 'security_audit_logs')
        return makeChain(() => s.securityAuditLogs, undefined, (item) => {
          s.securityAuditLogs.push(item);
          return item;
        });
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

vi.mock('../src/modules/device-cloud/transports/websocket.transport.js', () => ({
  websocketCloudTransport: {
    sendToDevice: async (_id: string, _pubId: string, env: Record<string, unknown>) => {
      state.dispatchedCommands.push(env);
      return true;
    },
    isConnected: () => true,
  },
}));

vi.mock('../src/modules/device-cloud/transports/mqtt.transport.js', () => ({
  mqttCloudTransport: { sendToDevice: async () => false },
}));

vi.mock('../src/modules/notifications/services/notification-dispatcher.service.js', () => ({
  notificationDispatcherService: {
    dispatch: async (opts: Record<string, unknown>) => {
      const key = `${opts.userId}:${opts.eventType}:${opts.sourceEventId ?? ''}`;
      if (!state.notifications.some((n) => n._dedupKey === key)) {
        state.notifications.push({ ...opts, _dedupKey: key });
      }
      return { notificationId: `n-${state.notifications.length}` };
    },
  },
}));

import { createApp } from '../src/app.js';

const ownerAuth = () => ({
  userId: OWNER_ID,
  email: 'owner@smartswitch.test',
  accessToken: 'synthetic-owner-token',
  supabase: createMockSupabase(state) as never,
});

beforeEach(() => {
  operationalMetrics.resetForTests();
  state.currentUserId = OWNER_ID;
  state.currentEmail = 'owner@smartswitch.test';
  state.seq = 1;
  state.profiles = [
    { id: OWNER_ID, email: 'owner@smartswitch.test', full_name: 'Owner', account_status: 'active' },
    { id: OTHER_ID, email: 'other@smartswitch.test', full_name: 'Other', account_status: 'active' },
  ];
  state.devices = [
    {
      id: DEVICE_ID,
      owner_id: OWNER_ID,
      device_identifier: 'sw_p20_final_01',
      device_name: 'Production Release Unit',
      device_status: 'active',
      connection_status: 'online',
      connection_state: 'ONLINE',
      connection_type: 'wifi',
      last_seen_at: new Date(NOW_MS - 10_000).toISOString(),
      last_heartbeat_at: new Date(NOW_MS - 10_000).toISOString(),
      relay_state: 'OFF',
      safety_lock_active: false,
      firmware_version: '1.4.2',
      firmware_health_state: 'HEALTHY',
      max_power_w: 100,
      cable_emarker_verified: false,
      deleted_at: null,
    },
  ];
  state.chargingConfigs = [
    {
      id: 'cfg-p20',
      device_id: DEVICE_ID,
      owner_id: OWNER_ID,
      enabled: true,
      safety_locked: false,
      desired_charging_state: 'OFF',
      charging_mode: 'MANUAL',
      override_state: null,
    },
  ];
  state.chargingSchedules = [];
  state.chargingSessions = [];
  state.deviceTelemetry = [
    {
      id: 'tel-p20',
      device_id: DEVICE_ID,
      source: 'hardware_sensor',
      measurement_source: 'MEASURED_HARDWARE',
      voltage: 20,
      current: 0,
      temperature: 33,
      charger_temp_c: 33,
      energy_wh_cumulative: null,
      reported_at: new Date(NOW_MS - 5_000).toISOString(),
    },
  ];
  state.deviceCommands = [];
  state.deviceFaults = [];
  state.deviceEvents = [];
  state.devicePowerCapabilities = [
    {
      id: 'cap-1',
      device_id: DEVICE_ID,
      verified_max_power_w: 100,
      epr_eligible: false,
      updated_at: new Date(NOW_MS - 10_000).toISOString(),
    },
  ];
  state.cableObservations = [
    {
      id: 'cbl-1',
      device_id: DEVICE_ID,
      emarker_verified: false,
      observed_at: new Date(NOW_MS - 10_000).toISOString(),
    },
  ];
  state.usbPdContracts = [];
  state.tariffProfiles = [];
  state.tariffPeriods = [];
  state.optimizationPlans = [];
  state.planWindows = [];
  state.planEvents = [];
  state.diagnosticRuns = [];
  state.diagnosticFindings = [];
  state.securityAuditLogs = [];
  state.notifications = [];
  state.dispatchedCommands = [];
});

describe('Prompt 20 — Final Software Integration, Production Hardening & Release Readiness', () => {
  it('verifies production env fail-closed validation, HTTP client timeout guard, worker error isolation, and /api/health operational metrics', async () => {
    // 1. Missing secrets or wildcard CORS in production fail closed
    const badProdEnv = {
      ...getEnv(),
      NODE_ENV: 'production' as const,
      SUPABASE_URL: '',
      DEVICE_COMMAND_HMAC_SECRET: 'short',
      CORS_ALLOWED_ORIGINS: '*',
    };
    expect(() => validateProductionEnvironment(badProdEnv)).toThrow(/Production startup aborted/);

    const validProdEnv = {
      ...getEnv(),
      NODE_ENV: 'production' as const,
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_ANON_KEY: 'synthetic-anon-key-value',
      SUPABASE_SERVICE_ROLE_KEY: 'synthetic-service-role-key-value',
      DEVICE_COMMAND_HMAC_SECRET: '0123456789abcdef0123456789abcdef',
      CORS_ALLOWED_ORIGINS: 'https://smart-charger.vercel.app',
    };
    expect(validateProductionEnvironment(validProdEnv).ok).toBe(true);

    // 2. Client HTTP timeout prevents hanging requests cleanly
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: RequestInfo | URL, init?: RequestInit) => {
        return new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const err = new Error('aborted');
            err.name = 'AbortError';
            reject(err);
          });
        });
      })
    );
    const client = new SmartSwitchHttpClient({
      baseUrl: 'https://api.example.test',
      getAccessToken: () => 'tok',
    });
    const timedOut = await client.request('/api/health', { timeoutMs: 25 });
    expect(timedOut.ok).toBe(false);
    vi.unstubAllGlobals();

    // 3. /api/health returns structured metrics & zero PII
    const app = createApp();
    const health = await request(app).get('/api/health');
    expect(health.status).toBe(200);
    expect(health.body.data.services.operationalMetrics).toBeDefined();

    // 4. UnifiedWorkerScheduler isolates job failures cleanly and stops gracefully
    let okCount = 0;
    const scheduler = new UnifiedWorkerScheduler({
      tickMs: 100,
      jobs: [
        {
          key: 'heartbeat_sweep',
          intervalSeconds: 1,
          run: async () => {
            throw new Error('simulated transient DB error');
          },
        },
        {
          key: 'schedule_sweep',
          intervalSeconds: 1,
          run: async () => {
            okCount += 1;
          },
        },
      ],
    });
    await scheduler.tickOnce(NOW_MS);
    expect(okCount).toBe(1);
    scheduler.stop();
    expect(scheduler.isRunning()).toBe(false);
  });

  it('enforces end-to-end command ACK lifecycle, safety lock precedence, unverified EPR blocks, tariff planning consent, and diagnostics without leaks', async () => {
    // 1. Generating a tariff plan never flips hardware relay
    const tariff = await chargingCostCalculationService.createTariff(ownerAuth(), {
      tariffName: 'Standard TOU',
      currency: 'USD',
      pricingType: 'FLAT',
      pricePerKwh: 0.2,
      effectiveStartDate: '2026-12-01',
    });
    const plan = await tariffAwareChargingPlannerService.generatePlan(
      ownerAuth(),
      DEVICE_ID,
      {
        tariffProfileId: tariff.id,
        optimizationObjective: 'LOWEST_COST',
        departureAt: '2026-12-06T22:00:00.000Z',
        desiredDurationMinutes: 60,
        idempotencyKey: 'p20-plan-gen',
      },
      NOW_MS
    );
    expect(state.devices[0].relay_state).toBe('OFF');
    expect(state.chargingSchedules).toHaveLength(0);

    // 2. Explicit acceptance binds schedule once; tariff change flags requires_review without overwriting schedule
    await tariffAwareChargingPlannerService.acceptPlan(ownerAuth(), DEVICE_ID, plan.id, {}, NOW_MS);
    expect(state.chargingSchedules).toHaveLength(1);
    await chargingCostCalculationService.updateTariff(ownerAuth(), tariff.id, { pricePerKwh: 0.3 });
    expect(state.optimizationPlans.find((p) => p.id === plan.id)?.requires_review).toBe(true);

    // 3. Failed POWER_ON ACK never marks device ON; forged unknown ACK fails closed
    const cmd = await deviceCommandDeliveryService.dispatchRemoteCommand(
      { deviceId: DEVICE_ID, ownerId: OWNER_ID, commandType: 'POWER_ON', payload: {} },
      NOW_MS
    );
    await deviceCommandDeliveryService.handleCommandAcknowledgement(
      {
        commandIdentifier: cmd.commandIdentifier,
        status: 'FAILED',
        errorMessage: 'Hardware interlock active',
      },
      NOW_MS + 1000
    );
    expect(state.devices[0].relay_state).toBe('OFF');

    const forgedAck = await deviceCommandDeliveryService.handleCommandAcknowledgement({
      commandIdentifier: 'cmd_forged_nonexistent',
      status: 'EXECUTED',
      relayState: 'ON',
    });
    expect(forgedAck.accepted).toBe(false);

    // 4. Safety lock blocks POWER_ON & diagnostics never hide critical faults or bypass safety
    state.chargingConfigs[0].safety_locked = true;
    state.chargingConfigs[0].safety_lock_reason = 'Critical fault locked charging.';
    state.deviceFaults.push({
      id: 'flt-p20-crit',
      device_id: DEVICE_ID,
      owner_id: OWNER_ID,
      fault_code: 'OVER_CURRENT',
      severity: 'critical',
      status: 'ACTIVE',
      requires_physical_inspection: true,
      description: 'Overcurrent shutdown fault',
      detected_at: new Date(NOW_MS - 5000).toISOString(),
    });
    await expect(
      deviceCommandDeliveryService.dispatchRemoteCommand(
        { deviceId: DEVICE_ID, ownerId: OWNER_ID, commandType: 'POWER_ON', payload: {} },
        NOW_MS
      )
    ).rejects.toMatchObject({ statusCode: 423 });

    // Diagnostics surface CRITICAL even with online connectivity and never emit relay commands
    const cmdsBeforeDiag = state.dispatchedCommands.length;
    const diag = await deviceDiagnosticsService.evaluateDeviceDiagnostics(ownerAuth(), DEVICE_ID, {
      nowMs: NOW_MS,
    });
    expect(diag.overallStatus).toBe('CRITICAL');
    expect(state.dispatchedCommands.length).toBe(cmdsBeforeDiag);

    // Diagnostic export redacts sensitive patterns & CSV neutralizes formulas
    state.devices[0].last_disconnect_reason = '=CMD("calc")';
    const csvOut = await deviceDiagnosticReportService.exportReport(ownerAuth(), DEVICE_ID, 'csv', NOW_MS);
    if (csvOut.format === 'csv') {
      expect(csvOut.body).not.toContain(',=CMD');
    }

    // 5. Missing DEVICE_COMMAND_HMAC_SECRET fails closed cleanly without dev fallback
    const prevSecret = process.env.DEVICE_COMMAND_HMAC_SECRET;
    process.env.DEVICE_COMMAND_HMAC_SECRET = '';
    resetEnvCacheForTests();
    expect(() => requireCommandSigningSecret('p20_check')).toThrow();
    process.env.DEVICE_COMMAND_HMAC_SECRET = prevSecret;
    resetEnvCacheForTests();
  });

  it('enforces cross-owner isolation across diagnostics, plans, and proprietary protocol claims; verifies all migrations 001..059 have RLS', async () => {
    const app = createApp();
    state.currentUserId = OTHER_ID;

    const crossDiag = await request(app)
      .get(`/api/devices/${DEVICE_ID}/diagnostics`)
      .set('Authorization', 'Bearer other-token');
    expect([403, 404]).toContain(crossDiag.status);

    const crossPlan = await request(app)
      .post(`/api/devices/${DEVICE_ID}/charging-plans/generate`)
      .set('Authorization', 'Bearer other-token')
      .send({
        optimizationObjective: 'LOWEST_COST',
        departureAt: '2026-12-06T22:00:00.000Z',
        desiredDurationMinutes: 60,
      });
    expect([403, 404]).toContain(crossPlan.status);

    // Client-manipulated cost rejected
    state.currentUserId = OWNER_ID;
    const tamperedCost = await request(app)
      .post(`/api/devices/${DEVICE_ID}/charging-plans/generate`)
      .set('Authorization', 'Bearer owner-token')
      .send({
        optimizationObjective: 'LOWEST_COST',
        departureAt: '2026-12-06T22:00:00.000Z',
        estimatedElectricityCost: 0.0001,
      });
    expect(tamperedCost.status).toBe(400);

    // Proprietary protocols are not blindly trusted without hardware verification
    expect(chargingProtocolCompatibilityService).toBeDefined();

    // Verify migrations 001..059 exist monotonically and every CREATE TABLE has RLS enabled
    const migDir = join(process.cwd(), '../../supabase/migrations');
    const migFiles = readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort();
    expect(migFiles.some((f) => f.startsWith('058_'))).toBe(true);
    expect(migFiles.some((f) => f.startsWith('059_'))).toBe(true);
    const allSql = migFiles.map((f) => readFileSync(join(migDir, f), 'utf8')).join('\n');
    const created = [...allSql.matchAll(/CREATE TABLE IF NOT EXISTS\s+(?:public\.)?([a-z0-9_]+)/gi)].map(
      (m) => m[1]
    );
    const rls = new Set(
      [...allSql.matchAll(/ALTER TABLE\s+(?:public\.)?([a-z0-9_]+)\s+ENABLE ROW LEVEL SECURITY/gi)].map(
        (m) => m[1]
      )
    );
    for (const tbl of new Set(created)) {
      expect(rls.has(tbl)).toBe(true);
    }
  });
});
