import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  adaptiveChargingOptimizationService,
  resolveNextDepartureIso,
} from '../src/modules/automation/services/adaptive-charging-optimization.service.js';
import {
  buildBatteryLongevityInsights,
  computeChargingRateEstimate,
  HEALTH_AND_CYCLE_DISCLAIMER,
} from '../src/modules/analytics/services/battery-longevity-insights.service.js';

const OWNER_ID = '22222222-2222-4222-8222-222222222222';
const OTHER_USER_ID = '33333333-3333-4333-8333-333333333333';
const DEVICE_ID = '44444444-4444-4444-8444-444444444444';
const PROFILE_ID = '55555555-5555-4555-8555-555555555555';
const OTHER_PROFILE_ID = '66666666-6666-4666-8666-666666666666';
const DEVICE_IDENT = 'sw_p16_opt_001';

const state = vi.hoisted(() => ({
  currentUserId: '22222222-2222-4222-8222-222222222222',
  currentEmail: 'owner@smartswitch.test',
  profiles: [] as Array<Record<string, unknown>>,
  devices: [] as Array<Record<string, unknown>>,
  targetDeviceProfiles: [] as Array<Record<string, unknown>>,
  chargingConfigs: [] as Array<Record<string, unknown>>,
  chargingSchedules: [] as Array<Record<string, unknown>>,
  chargingSessions: [] as Array<Record<string, unknown>>,
  deviceTelemetry: [] as Array<Record<string, unknown>>,
  devicePowerCapabilities: [] as Array<Record<string, unknown>>,
  cableObservations: [] as Array<Record<string, unknown>>,
  usbPdContracts: [] as Array<Record<string, unknown>>,
  deviceFaults: [] as Array<Record<string, unknown>>,
  deviceCommands: [] as Array<Record<string, unknown>>,
  optimizationPreferences: [] as Array<Record<string, unknown>>,
  optimizationDecisions: [] as Array<Record<string, unknown>>,
  rateEstimates: [] as Array<Record<string, unknown>>,
  longevityInsights: [] as Array<Record<string, unknown>>,
  notifications: [] as Array<Record<string, unknown>>,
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
    onInsert?: (payload: Record<string, unknown>) => Record<string, unknown>
  ) => {
    const filters: Array<{ op: string; col: string; val: unknown }> = [];
    let limitN: number | null = null;
    let rangeSlice: [number, number] | null = null;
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
      if (rangeSlice) out = out.slice(rangeSlice[0], rangeSlice[1] + 1);
      else if (limitN !== null) out = out.slice(0, limitN);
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
      range: (f: number, t: number) => {
        rangeSlice = [f, t];
        return chain;
      },
      maybeSingle: async () => ({
        data: resolveRows().data[0] ?? null,
        error: null,
      }),
      single: async () => ({
        data: resolveRows().data[0] ?? null,
        error: null,
      }),
      insert: (payload: Record<string, unknown> | Array<Record<string, unknown>>) => {
        const items = Array.isArray(payload) ? payload : [payload];
        const inserted = items.map((item) => (onInsert ? onInsert(item) : item));
        return {
          select: () => ({
            single: async () => ({ data: inserted[0], error: null }),
            maybeSingle: async () => ({ data: inserted[0] ?? null, error: null }),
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
      then: (resolve: (v: { data: unknown[]; count: number; error: null }) => void) =>
        Promise.resolve(resolveRows()).then(resolve),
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
      if (table === 'profiles') return makeChain(() => s.profiles);
      if (table === 'devices') return makeChain(() => s.devices, defaultUpdate(() => s.devices));
      if (table === 'target_device_profiles') return makeChain(() => s.targetDeviceProfiles);
      if (table === 'charging_configurations') {
        return makeChain(() => s.chargingConfigs, defaultUpdate(() => s.chargingConfigs));
      }
      if (table === 'charging_schedules') return makeChain(() => s.chargingSchedules);
      if (table === 'charging_sessions') return makeChain(() => s.chargingSessions);
      if (table === 'device_telemetry') return makeChain(() => s.deviceTelemetry);
      if (table === 'device_power_capabilities') return makeChain(() => s.devicePowerCapabilities);
      if (table === 'cable_capability_observations') return makeChain(() => s.cableObservations);
      if (table === 'usb_pd_negotiated_contracts') return makeChain(() => s.usbPdContracts);
      if (table === 'device_faults') return makeChain(() => s.deviceFaults);
      if (table === 'device_commands') {
        return makeChain(
          () => s.deviceCommands,
          defaultUpdate(() => s.deviceCommands),
          (item) => {
            s.seq += 1;
            const full = { id: `cmd-${s.seq}`, created_at: new Date().toISOString(), ...item };
            s.deviceCommands.push(full);
            return full;
          }
        );
      }
      if (table === 'charging_optimization_preferences') {
        return makeChain(
          () => s.optimizationPreferences,
          defaultUpdate(() => s.optimizationPreferences),
          (item) => {
            s.seq += 1;
            const full = { id: `pref-${s.seq}`, ...item };
            s.optimizationPreferences.push(full);
            return full;
          }
        );
      }
      if (table === 'charging_optimization_decisions') {
        return makeChain(
          () => s.optimizationDecisions,
          undefined,
          (item) => {
            if (
              s.optimizationDecisions.some(
                (d) => d.device_id === item.device_id && d.decision_key === item.decision_key
              )
            ) {
              throw new Error('duplicate decision_key');
            }
            s.seq += 1;
            const full = { id: `dec-${s.seq}`, created_at: new Date().toISOString(), ...item };
            s.optimizationDecisions.push(full);
            return full;
          }
        );
      }
      if (table === 'charging_rate_estimates') {
        return makeChain(
          () => s.rateEstimates,
          undefined,
          (item) => {
            s.seq += 1;
            const full = { id: `rate-${s.seq}`, ...item };
            s.rateEstimates.push(full);
            return full;
          }
        );
      }
      if (table === 'battery_longevity_insights') {
        return makeChain(
          () => s.longevityInsights,
          undefined,
          (item) => {
            s.seq += 1;
            const full = { id: `ins-${s.seq}`, created_at: new Date().toISOString(), ...item };
            s.longevityInsights.push(full);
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

vi.mock('../src/modules/device-cloud/transports/websocket.transport.js', () => ({
  websocketCloudTransport: {
    sendToDevice: async () => true,
    isConnected: () => true,
  },
}));

vi.mock('../src/modules/device-cloud/transports/mqtt.transport.js', () => ({
  mqttCloudTransport: {
    sendToDevice: async () => false,
  },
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
  accessToken: 'owner-token',
  supabase: createMockSupabase(state) as never,
});

const FIXED_NOW_MS = new Date('2026-12-06T01:00:00.000Z').getTime();

function resetState() {
  state.currentUserId = OWNER_ID;
  state.currentEmail = 'owner@smartswitch.test';
  state.profiles = [
    { id: OWNER_ID, email: 'owner@smartswitch.test', full_name: 'Owner', account_status: 'active' },
    { id: OTHER_USER_ID, email: 'other@smartswitch.test', full_name: 'Other', account_status: 'active' },
  ];
  state.devices = [
    {
      id: DEVICE_ID,
      owner_id: OWNER_ID,
      device_identifier: DEVICE_IDENT,
      device_name: 'Smart Charger Opt 240W',
      connection_status: 'online',
      device_status: 'active',
      relay_state: 'OFF',
      connector_type: 'USB_C',
      usb_pd_generation: 'PD_3_1_EPR',
      negotiation_state: 'CONTRACT_ESTABLISHED',
      target_device_kind: 'laptop',
      target_detected_identity: 'Workstation Laptop',
      supply_max_power_w: 240,
      controller_max_power_w: 240,
      power_stage_max_power_w: 240,
      connector_max_power_w: 240,
      firmware_max_power_w: 240,
      cable_max_power_w: 240,
      device_max_power_w: 100,
      cable_emarker_verified: true,
      cable_max_voltage_v: 48,
      cable_max_current_a: 5,
      deleted_at: null,
    },
  ];
  state.targetDeviceProfiles = [
    {
      id: PROFILE_ID,
      owner_id: OWNER_ID,
      charger_device_id: DEVICE_ID,
      display_name: 'Workstation Laptop',
      category: 'laptop',
      is_controller_phone: false,
      device_max_power_w: 100,
      is_active: true,
    },
    {
      id: OTHER_PROFILE_ID,
      owner_id: OTHER_USER_ID,
      charger_device_id: '77777777-7777-4777-8777-777777777777',
      display_name: 'Stranger Tablet',
      category: 'tablet',
      is_active: false,
    },
  ];
  state.chargingConfigs = [
    {
      id: 'cfg-1',
      device_id: DEVICE_ID,
      owner_id: OWNER_ID,
      charging_mode: 'AUTO_SOC',
      start_percentage: 25,
      stop_percentage: 85,
      duration_minutes: 240,
      safety_locked: false,
      enabled: true,
    },
  ];
  state.chargingSchedules = [];
  state.chargingSessions = [];
  state.devicePowerCapabilities = [
    {
      id: 'pcap-1',
      device_id: DEVICE_ID,
      usb_pd_generation: 'PD_3_1_EPR',
      supported_modes: ['FIXED_PDO', 'PPS_APDO'],
      supply_max_power_w: 240,
      controller_max_power_w: 240,
      power_stage_max_power_w: 240,
      connector_max_power_w: 240,
      firmware_max_power_w: 240,
      target_max_power_w: 100,
      trust_source: 'controller_reported',
      verification_status: 'VERIFIED',
    },
  ];
  state.cableObservations = [
    {
      id: 'cbl-1',
      device_id: DEVICE_ID,
      emarker_present: true,
      emarker_verified: true,
      epr_capable: true,
      max_voltage_v: 48,
      max_current_a: 5,
      max_power_w: 240,
      observed_at: new Date(FIXED_NOW_MS).toISOString(),
    },
  ];
  state.usbPdContracts = [
    {
      id: 'con-1',
      device_id: DEVICE_ID,
      voltage_v: 20,
      current_a: 5,
      power_w: 100,
      negotiated_voltage_v: 20,
      negotiated_current_a: 5,
      negotiated_power_w: 100,
      power_mode: 'FIXED_PDO',
      is_active: true,
    },
  ];
  // 3 fresh verified OS_INTEGRATION samples (2 valid positive charging intervals: 20%->35% in 30m, 35%->50% in 30m => 30%/hr)
  // plus distinct hardware_sensor electrical/thermal telemetry at tail
  state.deviceTelemetry = [
    {
      id: 'tel-3',
      device_id: DEVICE_ID,
      target_profile_id: PROFILE_ID,
      source: 'os_integration',
      battery_percentage: 50,
      voltage: 20,
      current: 4.5,
      calculated_power_w: 90,
      temperature: 36,
      measurement_valid: true,
      power_state: 'ON',
      telemetry_seq: 3,
      reported_at: new Date(FIXED_NOW_MS - 60_000).toISOString(),
    },
    {
      id: 'tel-2',
      device_id: DEVICE_ID,
      target_profile_id: PROFILE_ID,
      source: 'os_integration',
      battery_percentage: 35,
      voltage: 20,
      current: 4.5,
      calculated_power_w: 90,
      temperature: 35,
      measurement_valid: true,
      power_state: 'ON',
      telemetry_seq: 2,
      reported_at: new Date(FIXED_NOW_MS - 31 * 60_000).toISOString(),
    },
    {
      id: 'tel-1',
      device_id: DEVICE_ID,
      target_profile_id: PROFILE_ID,
      source: 'os_integration',
      battery_percentage: 20,
      voltage: 20,
      current: 4.5,
      calculated_power_w: 90,
      temperature: 34,
      measurement_valid: true,
      power_state: 'ON',
      telemetry_seq: 1,
      reported_at: new Date(FIXED_NOW_MS - 61 * 60_000).toISOString(),
    },
    {
      id: 'tel-hw-0',
      device_id: DEVICE_ID,
      source: 'hardware_sensor',
      battery_percentage: null,
      voltage: 20,
      current: 4.5,
      calculated_power_w: 90,
      temperature: 36,
      measurement_valid: true,
      power_state: 'ON',
      reported_at: new Date(FIXED_NOW_MS - 15_000).toISOString(),
    },
  ];
  state.deviceFaults = [];
  state.deviceCommands = [];
  state.optimizationPreferences = [
    {
      id: 'pref-init',
      device_id: DEVICE_ID,
      owner_id: OWNER_ID,
      target_profile_id: PROFILE_ID,
      enabled: true,
      optimization_mode: 'STANDARD',
      start_below_percent: 25,
      stop_at_percent: 85,
      min_restart_threshold_percent: 20,
      max_target_percent: 95,
      full_charge_requested: false,
      hysteresis_percent: 5,
      max_charging_duration_minutes: 240,
      overnight_departure_time: '07:00',
      timezone: 'UTC',
      preference_version: 1,
    },
  ];
  state.optimizationDecisions = [];
  state.rateEstimates = [];
  state.longevityInsights = [];
  state.notifications = [];
  state.seq = 1;
}

describe('Prompt 16 — Intelligent Charging Optimization & Adaptive Longevity Engine', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(FIXED_NOW_MS);
    resetState();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // 1. Standard mode
  it('1. Standard mode holds when SoC inside hysteresis and stops cleanly at configured target', async () => {
    state.deviceTelemetry[0].battery_percentage = 85;
    state.devices[0].relay_state = 'ON';
    const res = await adaptiveChargingOptimizationService.evaluateOptimizationForDevice({
      deviceId: DEVICE_ID,
      ownerId: OWNER_ID,
      forceMode: 'STANDARD',
      nowMs: FIXED_NOW_MS,
    });
    expect(res.overview.decision.decisionStatus).toBe('HOLD_TARGET_REACHED');
    expect(res.overview.decision.recommendedAction).toBe('STOP_CHARGING');
    expect(res.overview.decision.targetPercent).toBe(85);
  });

  // 2. Battery longevity mode
  it('2. Battery longevity mode enforces min(stopAt, maxTargetPercent) and never exceeds configured ceiling', async () => {
    state.optimizationPreferences[0].stop_at_percent = 92;
    state.optimizationPreferences[0].max_target_percent = 80;
    state.deviceTelemetry[0].battery_percentage = 80;
    const res = await adaptiveChargingOptimizationService.evaluateOptimizationForDevice({
      deviceId: DEVICE_ID,
      ownerId: OWNER_ID,
      forceMode: 'BATTERY_LONGEVITY',
      nowMs: FIXED_NOW_MS,
    });
    expect(res.overview.decision.targetPercent).toBe(80);
    expect(res.overview.decision.decisionStatus).toBe('HOLD_TARGET_REACHED');
  });

  // 3. Full charge mode
  it('3. Full charge mode targets 100% and continues charging until genuine telemetry confirms 100%', async () => {
    state.deviceTelemetry[0].battery_percentage = 94;
    state.devices[0].relay_state = 'ON';
    const res = await adaptiveChargingOptimizationService.evaluateOptimizationForDevice({
      deviceId: DEVICE_ID,
      ownerId: OWNER_ID,
      forceMode: 'FULL_CHARGE',
      nowMs: FIXED_NOW_MS,
    });
    expect(res.overview.decision.targetPercent).toBe(100);
    expect(res.overview.decision.recommendedAction).toBe('START_CHARGING');
  });

  // 4. Overnight optimization (delayed start calculation vs tight window)
  it('4. Overnight mode computes deterministic delayed start from historical rate and warns on tight window', async () => {
    // 50% -> 85% = 35% at 30%/hr => 70m + 15m buffer = 85m before 07:00 UTC -> delayed start!
    const delayed = await adaptiveChargingOptimizationService.evaluateOptimizationForDevice({
      deviceId: DEVICE_ID,
      ownerId: OWNER_ID,
      forceMode: 'OVERNIGHT_OPTIMIZATION',
      nowMs: FIXED_NOW_MS,
    });
    expect(delayed.overview.decision.decisionStatus).toBe('DELAYED_OVERNIGHT');
    expect(delayed.overview.decision.estimatedDurationMinutes).toBe(70);
    expect(delayed.overview.decision.recommendedStartAt).toBeTruthy();

    // Tight window: departure in 30m when 70m needed -> immediate start + overnight_target_at_risk
    state.optimizationPreferences[0].overnight_departure_time = '01:30';
    const tight = await adaptiveChargingOptimizationService.evaluateOptimizationForDevice({
      deviceId: DEVICE_ID,
      ownerId: OWNER_ID,
      forceMode: 'OVERNIGHT_OPTIMIZATION',
      nowMs: FIXED_NOW_MS,
    });
    expect(tight.overview.decision.decisionStatus).toBe('ACTIVE_CHARGING');
    expect(state.notifications.some((n) => n.eventType === 'overnight_target_at_risk')).toBe(true);
  });

  // 5. Manual mode without telemetry
  it('5. Manual mode keeps passthrough operational when battery telemetry is unavailable while preserving safety', async () => {
    state.deviceTelemetry = [
      {
        id: 'tel-hw',
        device_id: DEVICE_ID,
        source: 'hardware_sensor',
        voltage: 20,
        current: 2,
        temperature: 34,
        measurement_valid: true,
        reported_at: new Date(FIXED_NOW_MS - 10_000).toISOString(),
      },
    ];
    const ok = await adaptiveChargingOptimizationService.evaluateOptimizationForDevice({
      deviceId: DEVICE_ID,
      ownerId: OWNER_ID,
      forceMode: 'MANUAL',
      nowMs: FIXED_NOW_MS,
    });
    expect(ok.overview.decision.decisionStatus).toBe('MANUAL_MODE');
    expect(ok.overview.decision.recommendedAction).toBe('MANUAL_PASSTHROUGH');
  });

  // 6. Valid telemetry acceptance & provenance
  it('6. accepts valid OS_INTEGRATION telemetry and populates telemetrySource cleanly', async () => {
    const res = await adaptiveChargingOptimizationService.evaluateOptimizationForDevice({
      deviceId: DEVICE_ID,
      ownerId: OWNER_ID,
      nowMs: FIXED_NOW_MS,
    });
    expect(res.overview.decision.telemetrySource).toBe('OS_INTEGRATION');
    expect(res.overview.decision.currentBatteryPercent).toBe(50);
  });

  // 7. Rejects MOBILE_LOCAL for non-phone target (laptop)
  it('7. rejects MOBILE_LOCAL phone battery readings when connected target is a laptop', async () => {
    state.deviceTelemetry = [
      {
        id: 'tel-mob',
        device_id: DEVICE_ID,
        source: 'phone_os_android',
        battery_percentage: 12,
        reported_at: new Date(FIXED_NOW_MS - 30_000).toISOString(),
      },
    ];
    const res = await adaptiveChargingOptimizationService.evaluateOptimizationForDevice({
      deviceId: DEVICE_ID,
      ownerId: OWNER_ID,
      forceMode: 'STANDARD',
      nowMs: FIXED_NOW_MS,
    });
    expect(res.overview.decision.decisionStatus).toBe('BLOCKED_TELEMETRY');
    expect(res.overview.decision.currentBatteryPercent).toBeNull();
    expect(res.overview.decision.limitations.some((l) => l.includes('MOBILE_LOCAL'))).toBe(true);
  });

  // 8. Rejects stale battery telemetry (>15m)
  it('8. rejects stale battery telemetry and alerts via battery_telemetry_stale_alert', async () => {
    state.deviceTelemetry = [
      {
        id: 'tel-stale',
        device_id: DEVICE_ID,
        target_profile_id: PROFILE_ID,
        source: 'os_integration',
        battery_percentage: 15,
        reported_at: new Date(FIXED_NOW_MS - 20 * 60_000).toISOString(),
      },
    ];
    const res = await adaptiveChargingOptimizationService.evaluateOptimizationForDevice({
      deviceId: DEVICE_ID,
      ownerId: OWNER_ID,
      forceMode: 'STANDARD',
      nowMs: FIXED_NOW_MS,
    });
    expect(res.overview.decision.decisionStatus).toBe('BLOCKED_TELEMETRY');
    expect(res.overview.decision.telemetryFreshness).toBe('STALE');
    expect(state.notifications.some((n) => n.eventType === 'battery_telemetry_stale_alert')).toBe(true);
  });

  // 9. Rejects invalid battery percentage (<0 or >100)
  it('9. rejects out-of-range battery percentage (108%) cleanly without triggering charge', async () => {
    state.deviceTelemetry[0].battery_percentage = 108;
    const res = await adaptiveChargingOptimizationService.evaluateOptimizationForDevice({
      deviceId: DEVICE_ID,
      ownerId: OWNER_ID,
      forceMode: 'STANDARD',
      nowMs: FIXED_NOW_MS,
    });
    expect(res.overview.decision.decisionStatus).toBe('BLOCKED_TELEMETRY');
    expect(res.overview.decision.telemetryFreshness).toBe('INVALID');
  });

  // 10. Rejects wrong target profile telemetry
  it('10. rejects battery telemetry tagged to a different target_profile_id', async () => {
    state.deviceTelemetry[0].target_profile_id = '99999999-9999-4999-8999-999999999999';
    const res = await adaptiveChargingOptimizationService.evaluateOptimizationForDevice({
      deviceId: DEVICE_ID,
      ownerId: OWNER_ID,
      forceMode: 'STANDARD',
      nowMs: FIXED_NOW_MS,
    });
    expect(res.overview.decision.decisionStatus).toBe('BLOCKED_TELEMETRY');
    expect(res.overview.decision.limitations.some((l) => l.includes('different target device profile'))).toBe(true);
  });

  // 11. Unknown target device handling
  it('11. surfaces UNKNOWN_DEVICE limitations when no active target profile exists', async () => {
    state.targetDeviceProfiles = [];
    state.devices[0].target_detected_identity = null;
    state.devices[0].target_device_kind = 'unverified';
    const res = await adaptiveChargingOptimizationService.evaluateOptimizationForDevice({
      deviceId: DEVICE_ID,
      ownerId: OWNER_ID,
      nowMs: FIXED_NOW_MS,
    });
    expect(res.overview.decision.targetDeviceName).toBe('UNKNOWN_DEVICE');
    expect(res.overview.decision.limitations.some((l) => l.includes('UNKNOWN_DEVICE'))).toBe(true);
  });

  // 12. Charging-rate estimation from multi-interval history
  it('12. computes charging rate estimate cleanly and separates input watts from battery rate', async () => {
    const rate = computeChargingRateEstimate({
      deviceId: DEVICE_ID,
      targetProfileId: PROFILE_ID,
      targetDeviceKind: 'laptop',
      telemetryRows: state.deviceTelemetry as never,
      measuredElectricalPowerW: 90,
      negotiatedPowerW: 100,
      verifiedMaxPowerW: 100,
      nowMs: FIXED_NOW_MS,
    });
    expect(rate.status).toBe('AVAILABLE');
    expect(rate.estimatedRatePctPerHour).toBeCloseTo(30, 0);
    expect(rate.measuredElectricalPowerW).toBe(90);
    expect(rate.sampleCount).toBe(2);
  });

  // 13. Insufficient samples => ESTIMATE_UNAVAILABLE & overnight never delays unsafely
  it('13. returns ESTIMATE_UNAVAILABLE for single reading and refuses to delay overnight start unsafely', async () => {
    state.deviceTelemetry = [state.deviceTelemetry[0]];
    const res = await adaptiveChargingOptimizationService.evaluateOptimizationForDevice({
      deviceId: DEVICE_ID,
      ownerId: OWNER_ID,
      forceMode: 'OVERNIGHT_OPTIMIZATION',
      nowMs: FIXED_NOW_MS,
    });
    expect(res.overview.rateEstimate.status).toBe('ESTIMATE_UNAVAILABLE');
    expect(res.overview.decision.decisionStatus).toBe('ESTIMATE_UNAVAILABLE');
    expect(res.overview.decision.recommendedAction).toBe('START_CHARGING');
  });

  // 14. Impossible charging-rate readings rejected
  it('14. rejects impossible (>300%/hr) or negative charging intervals from rate estimator', () => {
    const t0 = FIXED_NOW_MS - 30 * 60_000;
    const rate = computeChargingRateEstimate({
      deviceId: DEVICE_ID,
      targetProfileId: PROFILE_ID,
      targetDeviceKind: 'laptop',
      telemetryRows: [
        { battery_percentage: 10, reported_at: new Date(t0).toISOString(), source: 'os_integration', power_state: 'ON' },
        // +80% in 5 minutes = 960%/hr (impossible -> rejected)
        { battery_percentage: 90, reported_at: new Date(t0 + 5 * 60_000).toISOString(), source: 'os_integration', power_state: 'ON' },
        // Discharge interval -> rejected
        { battery_percentage: 70, reported_at: new Date(t0 + 15 * 60_000).toISOString(), source: 'os_integration', power_state: 'ON' },
      ],
      measuredElectricalPowerW: 60,
      negotiatedPowerW: 65,
      verifiedMaxPowerW: 100,
    });
    expect(rate.status).toBe('ESTIMATE_UNAVAILABLE');
    expect(rate.sampleCount).toBe(0);
  });

  // 15. Temperature warning behavior without claiming target battery temp
  it('15. flags charger thermal WARNING (>=55C) while keeping targetBatteryTemperatureC null when unmeasured', async () => {
    state.deviceTelemetry[3].temperature = 58;
    const res = await adaptiveChargingOptimizationService.evaluateOptimizationForDevice({
      deviceId: DEVICE_ID,
      ownerId: OWNER_ID,
      nowMs: FIXED_NOW_MS,
    });
    expect(res.overview.temperature.thermalStatus).toBe('WARNING');
    expect(res.overview.temperature.chargerTemperatureC).toBe(58);
    expect(res.overview.temperature.targetBatteryTemperatureC).toBeNull();
    expect(res.overview.temperature.thermalRestrictionReason).toMatch(/target battery temperature unknown/i);
  });

  // 16. Critical thermal safety block
  it('16. blocks charging with BLOCKED_SAFETY when critical charger temperature (>=70C) is measured', async () => {
    state.deviceTelemetry[3].temperature = 72;
    const res = await adaptiveChargingOptimizationService.evaluateOptimizationForDevice({
      deviceId: DEVICE_ID,
      ownerId: OWNER_ID,
      nowMs: FIXED_NOW_MS,
    });
    expect(res.overview.temperature.thermalStatus).toBe('CRITICAL');
    expect(res.overview.decision.decisionStatus).toBe('BLOCKED_SAFETY');
    expect(res.overview.decision.recommendedAction).toBe('BLOCKED');
  });

  // 17. Preference constraint validation & AUTO_SOC rejection on missing telemetry
  it('17. rejects invalid thresholds and rejects syncAutomationMode into AUTO_SOC when target telemetry unavailable', async () => {
    await expect(
      adaptiveChargingOptimizationService.updatePreferences(ownerAuth(), DEVICE_ID, {
        startBelowPercent: 90,
        stopAtPercent: 80,
      })
    ).rejects.toMatchObject({ statusCode: 400, code: 'INVALID_OPTIMIZATION_PREFERENCES' });

    state.deviceTelemetry = [];
    await expect(
      adaptiveChargingOptimizationService.updatePreferences(ownerAuth(), DEVICE_ID, {
        optimizationMode: 'BATTERY_LONGEVITY',
        syncAutomationMode: true,
      })
    ).rejects.toMatchObject({ statusCode: 422, code: 'TARGET_TELEMETRY_UNAVAILABLE' });
  });

  // 18. Start/stop hysteresis
  it('18. holds off cleanly inside hysteresis band to avoid ON/OFF relay chatter', async () => {
    state.devices[0].relay_state = 'OFF';
    // At 50% (above start 25%, below stop 85%) -> hold off
    const holdRes = await adaptiveChargingOptimizationService.evaluateOptimizationForDevice({
      deviceId: DEVICE_ID,
      ownerId: OWNER_ID,
      nowMs: FIXED_NOW_MS,
    });
    expect(holdRes.overview.decision.recommendedAction).toBe('HOLD_OFF');

    // At 20% (below start 25%) -> start charging
    state.deviceTelemetry[0].battery_percentage = 20;
    const startRes = await adaptiveChargingOptimizationService.evaluateOptimizationForDevice({
      deviceId: DEVICE_ID,
      ownerId: OWNER_ID,
      nowMs: FIXED_NOW_MS,
    });
    expect(startRes.overview.decision.recommendedAction).toBe('START_CHARGING');
  });

  // 19. Schedule mode & DST-aware timezone handling
  it('19. evaluates SCHEDULE mode and resolves DST-safe IANA departure wall-clock times', async () => {
    const nyIso = resolveNextDepartureIso(
      '07:30',
      'America/New_York',
      new Date('2026-03-08T05:00:00.000Z').getTime() // Spring-forward DST Sunday!
    );
    expect(nyIso).toMatch(/^2026-03-08T11:30:00/); // EDT UTC-4 at 07:30 -> 11:30 UTC!

    state.chargingSchedules.push({
      id: 'sched-1',
      device_id: DEVICE_ID,
      schedule_name: 'Night Tariff',
      start_time: '00:00',
      end_time: '04:00',
      timezone: 'UTC',
      repeat_days: [0, 1, 2, 3, 4, 5, 6],
      repeat_weekly: true,
      is_one_time: false,
      enabled: true,
    });
    const res = await adaptiveChargingOptimizationService.evaluateOptimizationForDevice({
      deviceId: DEVICE_ID,
      ownerId: OWNER_ID,
      forceMode: 'SCHEDULE',
      nowMs: FIXED_NOW_MS,
    });
    expect(res.overview.decision.decisionStatus).toBe('ACTIVE_CHARGING');
    expect(res.overview.decision.recommendedAction).toBe('START_CHARGING');
  });

  // 20. Duplicate execution claim prevention
  it('20. executes remote POWER_ON at most once per decision bucket via atomic decision_key', async () => {
    state.deviceTelemetry[0].battery_percentage = 15;
    state.devices[0].relay_state = 'OFF';
    const first = await adaptiveChargingOptimizationService.evaluateOptimizationForDevice({
      deviceId: DEVICE_ID,
      ownerId: OWNER_ID,
      executeDecision: true,
      persistArtifacts: true,
      nowMs: FIXED_NOW_MS,
    });
    const second = await adaptiveChargingOptimizationService.evaluateOptimizationForDevice({
      deviceId: DEVICE_ID,
      ownerId: OWNER_ID,
      executeDecision: true,
      persistArtifacts: true,
      nowMs: FIXED_NOW_MS + 10_000,
    });
    expect(first.overview.decision.commandDispatched).toBe(true);
    expect(second.overview.decision.commandDispatched).toBe(false);
    expect(state.deviceCommands).toHaveLength(1);
  });

  // 21. Manual override precedence
  it('21. yields priority to active manual override over adaptive optimization', async () => {
    state.chargingConfigs[0].override_state = 'ON';
    state.chargingConfigs[0].override_policy = 'UNTIL_CANCELLED';
    state.chargingConfigs[0].override_started_at = new Date(FIXED_NOW_MS - 60_000).toISOString();
    state.deviceTelemetry[0].battery_percentage = 90;
    const res = await adaptiveChargingOptimizationService.evaluateOptimizationForDevice({
      deviceId: DEVICE_ID,
      ownerId: OWNER_ID,
      executeDecision: true,
      nowMs: FIXED_NOW_MS,
    });
    expect(res.overview.decision.recommendedAction).toBe('START_CHARGING');
    expect(res.overview.decision.explanation).toMatch(/Manual override/i);
    expect(res.overview.decision.commandDispatched).toBe(false);
  });

  // 22. Safety lock override
  it('22. blocks optimization and dispatches safety notification when safety_locked is active', async () => {
    state.chargingConfigs[0].safety_locked = true;
    state.chargingConfigs[0].safety_lock_reason = 'Relay weld suspicion';
    const res = await adaptiveChargingOptimizationService.evaluateOptimizationForDevice({
      deviceId: DEVICE_ID,
      ownerId: OWNER_ID,
      executeDecision: true,
      nowMs: FIXED_NOW_MS,
    });
    expect(res.overview.decision.decisionStatus).toBe('BLOCKED_SAFETY');
    expect(res.overview.decision.commandDispatched).toBe(false);
    expect(state.notifications.some((n) => n.eventType === 'optimization_blocked_by_safety')).toBe(true);
  });

  // 23. Verified power-limit integration
  it('23. preserves verified 7-component charger/cable/target power limits in rate metadata', async () => {
    const res = await adaptiveChargingOptimizationService.evaluateOptimizationForDevice({
      deviceId: DEVICE_ID,
      ownerId: OWNER_ID,
      nowMs: FIXED_NOW_MS,
    });
    expect(res.overview.rateEstimate.verifiedMaxPowerW).toBe(100);
    expect(res.overview.rateEstimate.measuredElectricalPowerW).toBe(90);
    expect(res.overview.rateEstimate.negotiatedPowerW).toBe(100);
  });

  // 24. Notification deduplication
  it('24. deduplicates identical optimization notifications within the same state/target', async () => {
    state.deviceTelemetry[0].battery_percentage = 85;
    await adaptiveChargingOptimizationService.evaluateOptimizationForDevice({
      deviceId: DEVICE_ID,
      ownerId: OWNER_ID,
      nowMs: FIXED_NOW_MS,
    });
    await adaptiveChargingOptimizationService.evaluateOptimizationForDevice({
      deviceId: DEVICE_ID,
      ownerId: OWNER_ID,
      nowMs: FIXED_NOW_MS + 5_000,
    });
    const reached = state.notifications.filter((n) => n.eventType === 'charging_target_reached');
    expect(reached).toHaveLength(1);
  });

  // 25. Owner authorization & cross-user isolation
  it('25. blocks unauthorized user access to optimization routes and non-owned target profiles', async () => {
    await expect(
      adaptiveChargingOptimizationService.updatePreferences(ownerAuth(), DEVICE_ID, {
        targetProfileId: OTHER_PROFILE_ID,
      })
    ).rejects.toMatchObject({ statusCode: 403, code: 'FORBIDDEN' });

    state.currentUserId = OTHER_USER_ID;
    state.currentEmail = 'other@smartswitch.test';
    const app = createApp();
    const res = await request(app)
      .get(`/api/devices/${DEVICE_ID}/optimization/overview`)
      .set('Authorization', 'Bearer other-token');
    expect([403, 404]).toContain(res.status);
  });

  // 26. RLS & migration 056 verification
  it('26. defines owner-scoped RLS and constraints across all 4 tables in migration 056', () => {
    const sqlPath = join(
      process.cwd(),
      '../../supabase/migrations/056_adaptive_charging_optimization.sql'
    );
    const sql = readFileSync(sqlPath, 'utf8');
    expect(sql).toMatch(/charging_optimization_preferences/i);
    expect(sql).toMatch(/charging_optimization_decisions/i);
    expect(sql).toMatch(/charging_rate_estimates/i);
    expect(sql).toMatch(/battery_longevity_insights/i);
    expect(sql).toMatch(/ENABLE ROW LEVEL SECURITY/i);
    expect(sql).toMatch(/uq_charging_opt_decisions_key/i);
    expect(sql).toMatch(/optimization_plan_created/i);
    expect(sql).toMatch(/overnight_target_at_risk/i);
  });

  // 27. Battery longevity insights non-fabrication
  it('27. generates informational longevity insights with explicit health/cycle non-fabrication disclaimer', () => {
    const insights = buildBatteryLongevityInsights({
      deviceId: DEVICE_ID,
      targetProfileId: PROFILE_ID,
      configuredStopPercent: 98,
      maxTargetPercent: 85,
      telemetryRows: [{ battery_percentage: 98, reported_at: new Date().toISOString(), temperature: 57 }],
      sessions: [
        { id: 's1', started_at: new Date().toISOString(), stopped_at: null, duration_seconds: 400, ending_battery_percentage: 98, session_status: 'completed' },
        { id: 's2', started_at: new Date().toISOString(), stopped_at: null, duration_seconds: 500, ending_battery_percentage: 99, session_status: 'completed' },
        { id: 's3', started_at: new Date().toISOString(), stopped_at: null, duration_seconds: 450, ending_battery_percentage: 96, session_status: 'completed' },
        { id: 's4', started_at: new Date().toISOString(), stopped_at: null, duration_seconds: 600, ending_battery_percentage: 97, session_status: 'completed' },
      ],
    });
    expect(insights.some((i) => i.insightCode === 'FREQUENT_HIGH_SOC_CHARGING')).toBe(true);
    expect(insights.some((i) => i.insightCode === 'REPEATED_SHORT_SESSIONS')).toBe(true);
    expect(insights.some((i) => i.insightCode === 'HIGH_CHARGER_TEMP_EXPOSURE')).toBe(true);
    expect(insights.every((i) => i.isInformationalOnly)).toBe(true);
    expect(HEALTH_AND_CYCLE_DISCLAIMER).toMatch(/cannot be calculated or estimated/i);
  });

  // 28. Full Express API route coverage & missing telemetry regression
  it('28. serves all 7 /optimization endpoints cleanly over Express', async () => {
    const app = createApp();
    const ovRes = await request(app)
      .get(`/api/devices/${DEVICE_ID}/optimization/overview`)
      .set('Authorization', 'Bearer token');
    expect(ovRes.status).toBe(200);
    expect(ovRes.body.data.preferences.optimizationMode).toBe('STANDARD');

    const putRes = await request(app)
      .put(`/api/devices/${DEVICE_ID}/optimization/preferences`)
      .set('Authorization', 'Bearer token')
      .send({ optimizationMode: 'BATTERY_LONGEVITY', stopAtPercent: 80, maxTargetPercent: 85 });
    expect(putRes.status).toBe(200);

    const assessRes = await request(app)
      .post(`/api/devices/${DEVICE_ID}/optimization/assess`)
      .set('Authorization', 'Bearer token')
      .send({});
    expect(assessRes.status).toBe(200);

    const decRes = await request(app)
      .get(`/api/devices/${DEVICE_ID}/optimization/decisions`)
      .set('Authorization', 'Bearer token');
    expect(decRes.status).toBe(200);
    expect(decRes.body.data.items.length).toBeGreaterThanOrEqual(1);

    const rateRes = await request(app)
      .get(`/api/devices/${DEVICE_ID}/optimization/rate-estimate`)
      .set('Authorization', 'Bearer token');
    expect(rateRes.status).toBe(200);

    const insRes = await request(app)
      .get(`/api/devices/${DEVICE_ID}/optimization/insights`)
      .set('Authorization', 'Bearer token');
    expect(insRes.status).toBe(200);
    expect(insRes.body.data.healthAndCycleDisclaimer).toBeTruthy();

    const toggleRes = await request(app)
      .post(`/api/devices/${DEVICE_ID}/optimization/profile-toggle`)
      .set('Authorization', 'Bearer token')
      .send({ targetProfileId: PROFILE_ID, enabled: false });
    expect(toggleRes.status).toBe(200);
    expect(toggleRes.body.data.enabled).toBe(false);
  });
});
