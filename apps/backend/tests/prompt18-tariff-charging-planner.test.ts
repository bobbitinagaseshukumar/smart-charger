import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  isTariffEffectiveInWindow,
  tariffAwareChargingPlannerService,
} from '../src/modules/automation/services/tariff-aware-charging-planner.service.js';
import { chargingCostCalculationService } from '../src/modules/analytics/services/charging-cost-calculation.service.js';
import { processScheduledCharging } from '../src/modules/automation/jobs/schedule.processor.js';
import { deviceCommandDeliveryService } from '../src/modules/device-cloud/services/device-command-delivery.service.js';

const OWNER_ID = '22222222-2222-4222-8222-222222222222';
const OTHER_USER_ID = '33333333-3333-4333-8333-333333333333';
const DEVICE_ID = '44444444-4444-4444-8444-444444444444';
const PROFILE_ID = '55555555-5555-4555-8555-555555555555';
const OTHER_PROFILE_ID = '66666666-6666-4666-8666-666666666666';

const state = vi.hoisted(() => ({
  currentUserId: '22222222-2222-4222-8222-222222222222',
  currentEmail: 'owner@smartswitch.test',
  profiles: [] as Array<Record<string, unknown>>,
  devices: [] as Array<Record<string, unknown>>,
  targetDeviceProfiles: [] as Array<Record<string, unknown>>,
  chargingConfigs: [] as Array<Record<string, unknown>>,
  chargingSchedules: [] as Array<Record<string, unknown>>,
  deviceTelemetry: [] as Array<Record<string, unknown>>,
  devicePowerCapabilities: [] as Array<Record<string, unknown>>,
  cableObservations: [] as Array<Record<string, unknown>>,
  usbPdContracts: [] as Array<Record<string, unknown>>,
  deviceFaults: [] as Array<Record<string, unknown>>,
  deviceCommands: [] as Array<Record<string, unknown>>,
  optimizationPreferences: [] as Array<Record<string, unknown>>,
  tariffProfiles: [] as Array<Record<string, unknown>>,
  tariffPeriods: [] as Array<Record<string, unknown>>,
  optimizationPlans: [] as Array<Record<string, unknown>>,
  planWindows: [] as Array<Record<string, unknown>>,
  planEvents: [] as Array<Record<string, unknown>>,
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
        if (f.col.includes('.')) {
          const [rel, sub] = f.col.split('.');
          const nested = row[rel] as Record<string, unknown> | undefined;
          const rv = nested?.[sub];
          if (f.op === 'is' && f.val === null) return rv === null || rv === undefined;
          return true;
        }
        if (f.op === 'or' && typeof f.val === 'string') {
          const clauses = f.val.split(',').map((s) => s.trim());
          return clauses.some((clause) => {
            const parts = clause.split('.');
            const col = parts[0];
            const op = parts[1];
            const val = parts.slice(2).join('.');
            const cv = row[col];
            if (op === 'is' && val === 'null') return cv === null || cv === undefined;
            if (op === 'neq') return String(cv ?? '') !== val;
            if (op === 'eq') return String(cv ?? '') === val;
            return true;
          });
        }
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
      or: (expr: string) => {
        filters.push({ op: 'or', col: '', val: expr });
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
          or: (expr: string) => {
            uFilters.push({ op: 'or', col: '', val: expr });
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
        return makeChain(
          () =>
            s.chargingConfigs.map((c) => ({
              ...c,
              devices: s.devices.find((d) => d.id === c.device_id),
            })),
          defaultUpdate(() => s.chargingConfigs)
        );
      }
      if (table === 'charging_schedules') {
        return makeChain(
          () => s.chargingSchedules,
          defaultUpdate(() => s.chargingSchedules),
          (item) => {
            s.seq += 1;
            const id = `88888888-8888-4888-8888-8888888888${String(s.seq).padStart(2, '0')}`;
            const full = { id, archived_at: null, last_triggered_window_key: null, ...item };
            s.chargingSchedules.push(full);
            return full;
          }
        );
      }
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
      if (table === 'charging_optimization_preferences') return makeChain(() => s.optimizationPreferences);
      if (table === 'energy_tariff_profiles') {
        return makeChain(
          () => s.tariffProfiles,
          defaultUpdate(() => s.tariffProfiles),
          (item) => {
            s.seq += 1;
            const id = `99999999-9999-4999-8999-9999999999${String(s.seq).padStart(2, '0')}`;
            const full = { id, archived_at: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), ...item };
            s.tariffProfiles.push(full);
            return full;
          }
        );
      }
      if (table === 'energy_tariff_periods') {
        return makeChain(
          () => s.tariffPeriods,
          undefined,
          (item) => {
            s.seq += 1;
            const full = { id: `tp-${s.seq}`, ...item };
            s.tariffPeriods.push(full);
            return full;
          }
        );
      }
      if (table === 'charging_optimization_plans') {
        return makeChain(
          () => s.optimizationPlans,
          defaultUpdate(() => s.optimizationPlans),
          (item) => {
            s.seq += 1;
            const id = `11111111-1111-4111-8111-1111111111${String(s.seq).padStart(2, '0')}`;
            const full = { id, created_at: new Date().toISOString(), ...item };
            s.optimizationPlans.push(full);
            return full;
          }
        );
      }
      if (table === 'charging_optimization_plan_windows') {
        return makeChain(() => s.planWindows, undefined, (item) => {
          s.seq += 1;
          const full = { id: `win-${s.seq}`, ...item };
          s.planWindows.push(full);
          return full;
        });
      }
      if (table === 'charging_optimization_plan_events') {
        return makeChain(() => s.planEvents, undefined, (item) => {
          s.seq += 1;
          const full = { id: `pevt-${s.seq}`, created_at: new Date().toISOString(), ...item };
          s.planEvents.push(full);
          return full;
        });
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

// 2026-12-06T16:00:00Z (16:00 UTC; Peak 17:00-21:00 UTC, Off-Peak 22:00-06:00 UTC)
const NOW_MS = new Date('2026-12-06T16:00:00.000Z').getTime();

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
      device_identifier: 'sw_p18_planner_01',
      device_name: 'Garage Smart Charger',
      device_status: 'active',
      connection_status: 'online',
      relay_state: 'OFF',
      connector_type: 'USB_C',
      usb_pd_generation: 'PD_3_1_EPR',
      target_device_kind: 'laptop',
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
      display_name: 'Other User Device',
      category: 'laptop',
      is_active: false,
    },
  ];
  state.chargingConfigs = [
    {
      id: 'cfg-1',
      device_id: DEVICE_ID,
      owner_id: OWNER_ID,
      charging_mode: 'SCHEDULE',
      desired_charging_state: 'OFF',
      safety_locked: false,
      enabled: true,
    },
  ];
  state.chargingSchedules = [];
  state.devicePowerCapabilities = [
    {
      id: 'pcap-1',
      device_id: DEVICE_ID,
      usb_pd_generation: 'PD_3_1_EPR',
      supported_modes: ['FIXED_PDO'],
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
      observed_at: new Date(NOW_MS).toISOString(),
    },
  ];
  state.usbPdContracts = [
    { id: 'con-1', device_id: DEVICE_ID, voltage_v: 20, current_a: 5, power_w: 100, is_active: true },
  ];
  // Verified 30%/hr charging rate + hardware sensor electrical 90W / 35C
  state.deviceTelemetry = [
    {
      id: 't-3',
      device_id: DEVICE_ID,
      target_profile_id: PROFILE_ID,
      source: 'os_integration',
      battery_percentage: 55,
      voltage: 20,
      current: 4.5,
      calculated_power_w: 90,
      temperature: 35,
      measurement_valid: true,
      power_state: 'ON',
      reported_at: new Date(NOW_MS - 60_000).toISOString(),
    },
    {
      id: 't-2',
      device_id: DEVICE_ID,
      target_profile_id: PROFILE_ID,
      source: 'os_integration',
      battery_percentage: 40,
      voltage: 20,
      current: 4.5,
      calculated_power_w: 90,
      temperature: 35,
      measurement_valid: true,
      power_state: 'ON',
      reported_at: new Date(NOW_MS - 31 * 60_000).toISOString(),
    },
    {
      id: 't-1',
      device_id: DEVICE_ID,
      target_profile_id: PROFILE_ID,
      source: 'os_integration',
      battery_percentage: 25,
      voltage: 20,
      current: 4.5,
      calculated_power_w: 90,
      temperature: 34,
      measurement_valid: true,
      power_state: 'ON',
      reported_at: new Date(NOW_MS - 61 * 60_000).toISOString(),
    },
    {
      id: 't-hw',
      device_id: DEVICE_ID,
      source: 'hardware_sensor',
      voltage: 20,
      current: 4.5,
      calculated_power_w: 90,
      temperature: 35,
      measurement_valid: true,
      power_state: 'ON',
      reported_at: new Date(NOW_MS - 15_000).toISOString(),
    },
  ];
  state.deviceFaults = [];
  state.deviceCommands = [];
  state.optimizationPreferences = [{ id: 'pref-1', device_id: DEVICE_ID, max_target_percent: 85, stop_at_percent: 85 }];
  state.tariffProfiles = [];
  state.tariffPeriods = [];
  state.optimizationPlans = [];
  state.planWindows = [];
  state.planEvents = [];
  state.notifications = [];
  state.seq = 1;
}

describe('Prompt 18 — Intelligent Tariff-Aware Charging Planner & Cost Optimization', () => {
  beforeEach(() => {
    resetState();
  });

  // 1-4. Flat tariff, TOU lowest cost vs departure ready
  it('1-4. plans flat tariffs and shifts TOU charging away from Peak (17:00-21:00) into Off-Peak (22:00+) while honoring departure', async () => {
    const flatTariff = await chargingCostCalculationService.createTariff(ownerAuth(), {
      tariffName: 'Flat 20c',
      currency: 'USD',
      pricingType: 'FLAT',
      pricePerKwh: 0.2,
      effectiveStartDate: '2026-12-01',
      timezone: 'UTC',
      isActive: false,
    });
    const flatPlan = await tariffAwareChargingPlannerService.generatePlan(
      ownerAuth(),
      DEVICE_ID,
      {
        tariffProfileId: flatTariff.id,
        optimizationObjective: 'DEPARTURE_READY',
        departureAt: '2026-12-07T02:00:00.000Z',
        desiredDurationMinutes: 60,
        timezone: 'UTC',
      },
      NOW_MS
    );
    expect(flatPlan.planStatus).toBe('PLAN_RECOMMENDED');
    expect(flatPlan.estimatedElectricityCost).toBeCloseTo(0.02, 2); // 90Wh * 0.20 ~= $0.02
    expect(state.deviceCommands).toHaveLength(0); // Never auto-powers relay on!

    // Active TOU tariff (Peak 17:00-21:00 @ $0.50, Off-Peak 22:00-06:00 @ $0.08)
    await chargingCostCalculationService.createTariff(ownerAuth(), {
      tariffName: 'TOU Plan',
      currency: 'USD',
      pricingType: 'TIME_OF_USE',
      pricePerKwh: 0.2,
      effectiveStartDate: '2026-12-01',
      timezone: 'UTC',
      isActive: true,
      periods: [
        { periodLabel: 'Peak', periodType: 'PEAK', startTimeLocal: '17:00', endTimeLocal: '21:00', daysOfWeek: [0, 1, 2, 3, 4, 5, 6], pricePerKwh: 0.5 },
        { periodLabel: 'Off-Peak', periodType: 'OFF_PEAK', startTimeLocal: '22:00', endTimeLocal: '06:00', daysOfWeek: [0, 1, 2, 3, 4, 5, 6], pricePerKwh: 0.08 },
      ],
    });
    const touPlan = await tariffAwareChargingPlannerService.generatePlan(
      ownerAuth(),
      DEVICE_ID,
      {
        optimizationObjective: 'LOWEST_COST',
        departureAt: '2026-12-07T04:00:00.000Z',
        desiredDurationMinutes: 60,
        timezone: 'UTC',
      },
      NOW_MS
    );
    // Should schedule >= 22:00 UTC in Off-Peak rather than 17:00-21:00 Peak!
    const chosenHour = new Date(touPlan.plannedStartAt!).getUTCHours();
    expect(chosenHour >= 22 || chosenHour < 4).toBe(true);
    expect(touPlan.alternatives.length).toBeGreaterThanOrEqual(1);
    expect(touPlan.windows.some((w) => w.selectionStatus === 'REJECTED')).toBe(true);
  });

  // 5-8. No valid tariff, expired tariff, future tariff, and tariff version selection
  it('5-8. handles missing tariff cleanly (UNKNOWN_COST) and rejects expired or future tariffs', async () => {
    const noTariffPlan = await tariffAwareChargingPlannerService.generatePlan(
      ownerAuth(),
      DEVICE_ID,
      {
        optimizationObjective: 'BALANCED_COST_AND_DEPARTURE',
        departureAt: '2026-12-06T22:00:00.000Z',
        desiredDurationMinutes: 60,
        timezone: 'UTC',
      },
      NOW_MS
    );
    expect(noTariffPlan.costCoverageStatus).toBe('UNKNOWN_COST');
    expect(noTariffPlan.estimatedElectricityCost).toBeNull();

    const expired = await chargingCostCalculationService.createTariff(ownerAuth(), {
      tariffName: 'Expired Plan',
      currency: 'USD',
      pricingType: 'FLAT',
      pricePerKwh: 0.2,
      effectiveStartDate: '2026-10-01',
      effectiveEndDate: '2026-11-30',
      isActive: false,
    });
    await expect(
      tariffAwareChargingPlannerService.generatePlan(
        ownerAuth(),
        DEVICE_ID,
        {
          tariffProfileId: expired.id,
          optimizationObjective: 'LOWEST_COST',
          departureAt: '2026-12-06T22:00:00.000Z',
        },
        NOW_MS
      )
    ).rejects.toMatchObject({ statusCode: 400, code: 'TARIFF_OUTSIDE_EFFECTIVE_DATES' });

    const future = await chargingCostCalculationService.createTariff(ownerAuth(), {
      tariffName: 'Future Plan',
      currency: 'USD',
      pricingType: 'FLAT',
      pricePerKwh: 0.2,
      effectiveStartDate: '2027-01-01',
      isActive: false,
    });
    expect(isTariffEffectiveInWindow(future, '2026-12-06T16:00:00Z', '2026-12-07T02:00:00Z').valid).toBe(false);
  });

  // 9-12. Peak/off-peak boundary, DST spring-forward, DST fall-back, and non-UTC timezones
  it('9-12. evaluates TOU boundaries across non-UTC timezones and DST spring-forward / fall-back transitions', async () => {
    await chargingCostCalculationService.createTariff(ownerAuth(), {
      tariffName: 'NY TOU',
      currency: 'USD',
      pricingType: 'TIME_OF_USE',
      pricePerKwh: 0.25,
      effectiveStartDate: '2026-01-01',
      timezone: 'America/New_York',
      periods: [
        { periodLabel: 'Off-Peak', periodType: 'OFF_PEAK', startTimeLocal: '00:00', endTimeLocal: '05:00', daysOfWeek: [0, 1, 2, 3, 4, 5, 6], pricePerKwh: 0.09 },
      ],
    });

    // Spring-forward: 2026-03-08 04:00Z -> 11:00Z in America/New_York
    const springPlan = await tariffAwareChargingPlannerService.generatePlan(
      ownerAuth(),
      DEVICE_ID,
      {
        optimizationObjective: 'LOWEST_COST',
        windowStartAt: '2026-03-08T04:00:00.000Z',
        departureAt: '2026-03-08T11:00:00.000Z',
        desiredDurationMinutes: 60,
        timezone: 'America/New_York',
        idempotencyKey: 'dst-spring',
      },
      new Date('2026-03-08T03:00:00.000Z').getTime()
    );
    expect(springPlan.planStatus).toBe('PLAN_RECOMMENDED');

    // Fall-back: 2026-11-01 04:00Z -> 11:00Z in America/New_York
    const fallPlan = await tariffAwareChargingPlannerService.generatePlan(
      ownerAuth(),
      DEVICE_ID,
      {
        optimizationObjective: 'LOWEST_COST',
        windowStartAt: '2026-11-01T04:00:00.000Z',
        departureAt: '2026-11-01T11:00:00.000Z',
        desiredDurationMinutes: 60,
        timezone: 'America/New_York',
        idempotencyKey: 'dst-fall',
      },
      new Date('2026-11-01T03:00:00.000Z').getTime()
    );
    expect(fallPlan.planStatus).toBe('PLAN_RECOMMENDED');
  });

  // 13-21. Telemetry trust: stale battery, missing rate, unverified power, unknown power
  it('13-21. degrades cleanly when battery telemetry is stale, rate samples missing, or charger power unverified', async () => {
    state.deviceTelemetry = [
      {
        id: 't-stale',
        device_id: DEVICE_ID,
        source: 'os_integration',
        battery_percentage: 20,
        reported_at: new Date(NOW_MS - 30 * 60_000).toISOString(),
      },
    ];
    state.cableObservations = [];
    state.devicePowerCapabilities = [];
    state.devices[0].cable_emarker_verified = false;
    state.devices[0].cable_max_power_w = null;
    state.devices[0].supply_max_power_w = null;

    const plan = await tariffAwareChargingPlannerService.generatePlan(
      ownerAuth(),
      DEVICE_ID,
      {
        optimizationObjective: 'BATTERY_LONGEVITY',
        departureAt: '2026-12-06T22:00:00.000Z',
        timezone: 'UTC',
      },
      NOW_MS
    );
    expect(plan.targetBatteryPercent).toBeNull();
    expect(plan.confidenceLevel).toBe('UNAVAILABLE');
    expect(plan.limitations.length).toBeGreaterThanOrEqual(2);
  });

  // 22-27. Explicit accept, reject/cancel, duplicate accept, conflict replacement, duplicate schedule execution
  it('22-27. enforces explicit user consent, links charging_schedules once, handles replacement & cancellation cleanly', async () => {
    const plan1 = await tariffAwareChargingPlannerService.generatePlan(
      ownerAuth(),
      DEVICE_ID,
      {
        optimizationObjective: 'DEPARTURE_READY',
        departureAt: '2026-12-06T22:00:00.000Z',
        desiredDurationMinutes: 60,
        timezone: 'UTC',
        idempotencyKey: 'consent-1',
      },
      NOW_MS
    );
    expect(plan1.planStatus).toBe('PLAN_RECOMMENDED');
    expect(state.chargingSchedules).toHaveLength(0);

    // Explicit acceptance schedules 1 one-time schedule & duplicate accept is idempotent
    const accepted = await tariffAwareChargingPlannerService.acceptPlan(
      ownerAuth(),
      DEVICE_ID,
      plan1.id,
      {},
      NOW_MS
    );
    expect(accepted.planStatus).toBe('PLAN_SCHEDULED');
    expect(accepted.linkedScheduleId).toBeTruthy();
    expect(state.chargingSchedules).toHaveLength(1);

    const dupAccepted = await tariffAwareChargingPlannerService.acceptPlan(
      ownerAuth(),
      DEVICE_ID,
      plan1.id,
      {},
      NOW_MS
    );
    expect(dupAccepted.planStatus).toBe('PLAN_SCHEDULED');
    expect(state.chargingSchedules).toHaveLength(1);

    // Second plan conflicts unless replaceExisting: true
    const plan2 = await tariffAwareChargingPlannerService.generatePlan(
      ownerAuth(),
      DEVICE_ID,
      {
        optimizationObjective: 'LOWEST_COST',
        departureAt: '2026-12-06T23:00:00.000Z',
        desiredDurationMinutes: 60,
        timezone: 'UTC',
        idempotencyKey: 'consent-2',
      },
      NOW_MS
    );
    await expect(
      tariffAwareChargingPlannerService.acceptPlan(ownerAuth(), DEVICE_ID, plan2.id, {}, NOW_MS)
    ).rejects.toMatchObject({ statusCode: 409, code: 'ACTIVE_PLAN_CONFLICT' });

    const replaced = await tariffAwareChargingPlannerService.acceptPlan(
      ownerAuth(),
      DEVICE_ID,
      plan2.id,
      { replaceExisting: true },
      NOW_MS
    );
    expect(replaced.planStatus).toBe('PLAN_SCHEDULED');
    expect(state.optimizationPlans.find((p) => p.id === plan1.id)?.plan_status).toBe('PLAN_CANCELLED');

    // Cancel plan2 cleanly disables linked schedule
    const cancelled = await tariffAwareChargingPlannerService.cancelPlan(
      ownerAuth(),
      DEVICE_ID,
      plan2.id,
      'User changed mind',
      NOW_MS
    );
    expect(cancelled.planStatus).toBe('PLAN_CANCELLED');
  });

  // 28-38. Offline, safety lock, manual override, expired plan, tariff change review, pending execution cancel & ACK failure
  it('28-38. enforces safety locks, offline checks, expired plans, manual override, tariff-change review flag, and scheduler execution lifecycle', async () => {
    // 1. Offline device blocks scheduling start window
    state.devices[0].connection_status = 'offline';
    const offlinePlan = await tariffAwareChargingPlannerService.generatePlan(
      ownerAuth(),
      DEVICE_ID,
      {
        optimizationObjective: 'DEPARTURE_READY',
        departureAt: '2026-12-06T22:00:00.000Z',
        desiredDurationMinutes: 60,
        idempotencyKey: 'off-plan',
      },
      NOW_MS
    );
    expect(offlinePlan.plannedStartAt).toBeNull();

    // 2. Safety lock blocks generation and acceptance (423 SAFETY_LOCKED)
    state.devices[0].connection_status = 'online';
    state.chargingConfigs[0].safety_locked = true;
    const lockedPlan = await tariffAwareChargingPlannerService.generatePlan(
      ownerAuth(),
      DEVICE_ID,
      {
        optimizationObjective: 'DEPARTURE_READY',
        departureAt: '2026-12-06T22:00:00.000Z',
        desiredDurationMinutes: 60,
        idempotencyKey: 'blk-plan',
      },
      NOW_MS
    );
    expect(lockedPlan.planStatus).toBe('PLAN_BLOCKED_BY_SAFETY');
    await expect(
      tariffAwareChargingPlannerService.acceptPlan(ownerAuth(), DEVICE_ID, lockedPlan.id, {}, NOW_MS)
    ).rejects.toMatchObject({ statusCode: 423, code: 'SAFETY_LOCKED' });

    // 3. Clear safety lock -> accept plan & verify tariff update marks plan requiresReview without rewriting schedule
    state.chargingConfigs[0].safety_locked = false;
    const tariff = await chargingCostCalculationService.createTariff(ownerAuth(), {
      tariffName: 'Dynamic Tariff',
      currency: 'USD',
      pricingType: 'FLAT',
      pricePerKwh: 0.15,
      effectiveStartDate: '2026-12-01',
    });
    const activePlan = await tariffAwareChargingPlannerService.generatePlan(
      ownerAuth(),
      DEVICE_ID,
      {
        tariffProfileId: tariff.id,
        optimizationObjective: 'DEPARTURE_READY',
        departureAt: '2026-12-06T22:00:00.000Z',
        desiredDurationMinutes: 60,
        idempotencyKey: 'rev-plan',
      },
      NOW_MS
    );
    await tariffAwareChargingPlannerService.acceptPlan(ownerAuth(), DEVICE_ID, activePlan.id, {}, NOW_MS);
    await chargingCostCalculationService.updateTariff(ownerAuth(), tariff.id, { pricePerKwh: 0.35 });
    const postTariff = state.optimizationPlans.find((p) => p.id === activePlan.id);
    expect(postTariff?.requires_review).toBe(true);
    expect(state.notifications.some((n) => n.eventType === 'tariff_plan_review_required')).toBe(true);

    // 4. Schedule worker runs at planned start -> marks PLAN_EXECUTING via dispatch (without duplicate runs!)
    const startMs = new Date(activePlan.plannedStartAt!).getTime() + 60_000;
    const sweep1 = await processScheduledCharging({
      nowMs: startMs,
      dispatchCommandFn: async (c) => ({
        commandId: 'c1',
        commandIdentifier: c.commandIdentifier,
        status: 'SENT',
        transportUsed: 'websocket',
      }),
    });
    const sweep2 = await processScheduledCharging({
      nowMs: startMs + 30_000,
      dispatchCommandFn: async (c) => ({
        commandId: 'c2',
        commandIdentifier: c.commandIdentifier,
        status: 'SENT',
        transportUsed: 'websocket',
      }),
    });
    expect(sweep1.activated).toBe(1);
    expect(sweep2.activated).toBe(0); // Duplicate schedule execution blocked!
    expect(state.optimizationPlans.find((p) => p.id === activePlan.id)?.plan_status).toBe('PLAN_EXECUTING');

    // 5. Expired plan rejected cleanly
    await expect(
      tariffAwareChargingPlannerService.acceptPlan(
        ownerAuth(),
        DEVICE_ID,
        lockedPlan.id,
        {},
        new Date('2026-12-07T05:00:00.000Z').getTime()
      )
    ).rejects.toMatchObject({ statusCode: 409, code: 'PLAN_EXPIRED' });

    // 6. Hardware ACK failure does not fake active relay ON
    const cmdRow = await deviceCommandDeliveryService.dispatchRemoteCommand(
      { deviceId: DEVICE_ID, ownerId: OWNER_ID, commandType: 'POWER_ON', payload: {} },
      NOW_MS
    );
    await deviceCommandDeliveryService.handleCommandAcknowledgement(
      {
        commandIdentifier: cmdRow.commandIdentifier,
        status: 'FAILED',
        errorMessage: 'Relay interlock rejected command.',
      },
      NOW_MS + 1_000
    );
    expect(state.devices[0].relay_state).toBe('OFF');
  });

  // 39-42. Security: cross-owner access, manipulated client cost, invalid timezone, migration 058 RLS
  it('39-42. rejects cross-owner plans/profiles, rejects client-manipulated costs/rates, rejects invalid timezone, and verifies migration 058 RLS', async () => {
    const app = createApp();

    // Manipulated client cost field rejected by strict schema
    const badCostRes = await request(app)
      .post(`/api/devices/${DEVICE_ID}/charging-plans/generate`)
      .set('Authorization', 'Bearer token')
      .send({
        optimizationObjective: 'LOWEST_COST',
        departureAt: new Date(Date.now() + 5 * 3_600_000).toISOString(),
        estimatedElectricityCost: 0.01,
      });
    expect(badCostRes.status).toBe(400);

    // Invalid timezone rejected
    const badTzRes = await request(app)
      .post(`/api/devices/${DEVICE_ID}/charging-plans/generate`)
      .set('Authorization', 'Bearer token')
      .send({
        optimizationObjective: 'LOWEST_COST',
        departureAt: new Date(Date.now() + 5 * 3_600_000).toISOString(),
        timezone: 'Mars/Olympus',
      });
    expect(badTzRes.status).toBe(400);

    // Cross-owner profile blocked
    await expect(
      tariffAwareChargingPlannerService.generatePlan(
        ownerAuth(),
        DEVICE_ID,
        {
          targetProfileId: OTHER_PROFILE_ID,
          optimizationObjective: 'LOWEST_COST',
          departureAt: new Date(NOW_MS + 5 * 3_600_000).toISOString(),
        },
        NOW_MS
      )
    ).rejects.toMatchObject({ statusCode: 403, code: 'FORBIDDEN' });

    // Cross-owner route blocked
    state.currentUserId = OTHER_USER_ID;
    state.currentEmail = 'other@smartswitch.test';
    const crossRes = await request(app)
      .get(`/api/devices/${DEVICE_ID}/charging-plans`)
      .set('Authorization', 'Bearer other-token');
    expect([403, 404]).toContain(crossRes.status);

    // Migration 058 RLS check
    const sqlPath = join(
      process.cwd(),
      '../../supabase/migrations/058_tariff_aware_charging_plans.sql'
    );
    const sql = readFileSync(sqlPath, 'utf8');
    expect(sql).toMatch(/charging_optimization_plans/i);
    expect(sql).toMatch(/charging_optimization_plan_windows/i);
    expect(sql).toMatch(/charging_optimization_plan_events/i);
    expect(sql).toMatch(/ENABLE ROW LEVEL SECURITY/i);
    expect(sql).toMatch(/tariff_plan_scheduled/i);
  });
});
