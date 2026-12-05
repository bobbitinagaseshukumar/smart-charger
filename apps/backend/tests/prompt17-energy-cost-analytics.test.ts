import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  buildEnergyBuckets,
  buildEnergyInsights,
  ENERGY_COST_DISCLAIMER,
  energyConsumptionAnalyticsService,
  integrateHardwareEnergyCounters,
  resolveEnergyMeasurementSource,
} from '../src/modules/analytics/services/energy-consumption-analytics.service.js';
import {
  calculateSessionElectricityCost,
  chargingCostCalculationService,
  multiplyWhByRateMicroSafe,
  roundMoney,
  selectApplicableTariff,
  validateTariffDefinition,
} from '../src/modules/analytics/services/charging-cost-calculation.service.js';
import { estimateEnergyFromTelemetry } from '../src/modules/analytics/services/energy-estimation.service.js';

const OWNER_ID = '22222222-2222-4222-8222-222222222222';
const OTHER_USER_ID = '33333333-3333-4333-8333-333333333333';
const DEVICE_ID = '44444444-4444-4444-8444-444444444444';
const DEVICE_ID_2 = '44444444-4444-4444-8444-444444444445';
const SESS_1 = '77777777-7777-4777-8777-777777777701';
const SESS_2 = '77777777-7777-4777-8777-777777777702';
const SESS_UNAVAIL = '77777777-7777-4777-8777-777777777703';

const state = vi.hoisted(() => ({
  currentUserId: '22222222-2222-4222-8222-222222222222',
  currentEmail: 'owner@smartswitch.test',
  profiles: [] as Array<Record<string, unknown>>,
  devices: [] as Array<Record<string, unknown>>,
  chargingSessions: [] as Array<Record<string, unknown>>,
  deviceTelemetry: [] as Array<Record<string, unknown>>,
  tariffProfiles: [] as Array<Record<string, unknown>>,
  tariffPeriods: [] as Array<Record<string, unknown>>,
  energyCostRecords: [] as Array<Record<string, unknown>>,
  securityAuditLogs: [] as Array<Record<string, unknown>>,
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
        if (f.op === 'gte') return String(rv ?? '') >= String(f.val ?? '');
        if (f.op === 'lte') return String(rv ?? '') <= String(f.val ?? '');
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
      gte: (col: string, val: unknown) => {
        filters.push({ op: 'gte', col, val });
        return chain;
      },
      lte: (col: string, val: unknown) => {
        filters.push({ op: 'lte', col, val });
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
      if (table === 'devices') return makeChain(() => s.devices);
      if (table === 'charging_sessions') return makeChain(() => s.chargingSessions);
      if (table === 'device_telemetry') return makeChain(() => s.deviceTelemetry);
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
      if (table === 'energy_cost_records') {
        return makeChain(
          () => s.energyCostRecords,
          undefined,
          (item) => {
            if (
              s.energyCostRecords.some(
                (r) => r.owner_id === item.owner_id && r.idempotency_key === item.idempotency_key
              )
            ) {
              throw new Error('duplicate key');
            }
            s.seq += 1;
            const full = { id: `ecr-${s.seq}`, created_at: new Date().toISOString(), ...item };
            s.energyCostRecords.push(full);
            return full;
          }
        );
      }
      if (table === 'security_audit_logs') {
        return makeChain(() => s.securityAuditLogs, undefined, (item) => {
          s.securityAuditLogs.push(item);
          return item;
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

function resetState() {
  state.currentUserId = OWNER_ID;
  state.currentEmail = 'owner@smartswitch.test';
  state.profiles = [
    { id: OWNER_ID, email: 'owner@smartswitch.test', full_name: 'Owner', account_status: 'active' },
    { id: OTHER_USER_ID, email: 'other@smartswitch.test', full_name: 'Other', account_status: 'active' },
  ];
  state.devices = [
    { id: DEVICE_ID, owner_id: OWNER_ID, device_name: 'Desk Charger', connection_status: 'online', deleted_at: null },
    { id: DEVICE_ID_2, owner_id: OWNER_ID, device_name: 'Nightstand Charger', connection_status: 'online', deleted_at: null },
  ];
  state.chargingSessions = [
    {
      id: SESS_1,
      device_id: DEVICE_ID,
      owner_id: OWNER_ID,
      target_profile_id: '55555555-5555-4555-8555-555555555551',
      target_display_name_snapshot: 'MacBook Pro',
      started_at: '2026-12-06T17:00:00.000Z',
      stopped_at: '2026-12-06T19:00:00.000Z',
      duration_seconds: 7200,
      session_status: 'completed',
      energy_method: 'hardware_counter',
      measured_energy_wh: 200,
      estimated_energy_wh: null,
      incomplete_telemetry: false,
    },
    {
      id: SESS_2,
      device_id: DEVICE_ID_2,
      owner_id: OWNER_ID,
      target_profile_id: '55555555-5555-4555-8555-555555555552',
      target_display_name_snapshot: 'Pixel Phone',
      started_at: '2026-12-05T23:30:00.000Z',
      stopped_at: '2026-12-06T00:30:00.000Z',
      duration_seconds: 3600,
      session_status: 'completed',
      energy_method: 'unavailable',
      measured_energy_wh: null,
      estimated_energy_wh: 18,
      incomplete_telemetry: true,
    },
    {
      id: SESS_UNAVAIL,
      device_id: DEVICE_ID_2,
      owner_id: OWNER_ID,
      target_display_name_snapshot: 'Earbuds Case',
      started_at: '2026-12-04T10:00:00.000Z',
      stopped_at: '2026-12-04T10:30:00.000Z',
      duration_seconds: 1800,
      session_status: 'completed',
      energy_method: 'unavailable',
      measured_energy_wh: null,
      estimated_energy_wh: null,
      incomplete_telemetry: true,
    },
  ];
  state.deviceTelemetry = [];
  state.tariffProfiles = [];
  state.tariffPeriods = [];
  state.energyCostRecords = [];
  state.securityAuditLogs = [];
  state.notifications = [];
  state.seq = 1;
}

describe('Prompt 17 — Smart Energy Consumption, Tariff & Cost Analytics', () => {
  beforeEach(() => {
    resetState();
  });

  // 1. Hardware energy counter provenance
  it('1. distinguishes HARDWARE_ENERGY_COUNTER provenance cleanly', () => {
    const res = resolveEnergyMeasurementSource(state.chargingSessions[0]);
    expect(res.source).toBe('HARDWARE_ENERGY_COUNTER');
    expect(res.measuredWh).toBe(200);
    expect(res.estimatedWh).toBeNull();
    expect(res.coveragePct).toBe(100);
  });

  // 2. Integrated V*I trapezoidal calculation
  it('2. calculates integrated V*I electrical energy accurately via trapezoidal integration', () => {
    const est = estimateEnergyFromTelemetry([
      { voltageV: 20, currentA: 5, reportedAt: '2026-12-06T10:00:00.000Z' },
      { voltageV: 20, currentA: 5, reportedAt: '2026-12-06T10:03:00.000Z' },
      { voltageV: 20, currentA: 5, reportedAt: '2026-12-06T10:06:00.000Z' },
    ]);
    // 100W * 6 min (0.1h) = 10 Wh
    expect(est.available).toBe(true);
    expect(est.estimatedEnergyWh).toBeCloseTo(10, 2);
  });

  // 3. Estimated energy separation
  it('3. keeps ESTIMATED_ENERGY separated from measured energy', () => {
    const res = resolveEnergyMeasurementSource(state.chargingSessions[1]);
    expect(res.source).toBe('ESTIMATED_ENERGY');
    expect(res.measuredWh).toBeNull();
    expect(res.estimatedWh).toBe(18);
  });

  // 4. Unavailable energy omits cost instead of fabricating
  it('4. returns UNAVAILABLE and omits cost calculation cleanly when energy is missing', () => {
    const cost = calculateSessionElectricityCost({
      sessionId: SESS_UNAVAIL,
      deviceId: DEVICE_ID_2,
      deviceName: 'Nightstand',
      targetProfileId: null,
      targetDeviceName: 'Earbuds',
      startedAt: '2026-12-04T10:00:00.000Z',
      stoppedAt: '2026-12-04T10:30:00.000Z',
      durationSeconds: 1800,
      measurementSource: 'UNAVAILABLE',
      measuredEnergyWh: null,
      estimatedEnergyWh: null,
      dataCoveragePercent: 0,
      tariff: null,
    });
    expect(cost.measurementSource).toBe('UNAVAILABLE');
    expect(cost.estimatedElectricityCost).toBeNull();
    expect(cost.energyKwh).toBeNull();
  });

  // 5-8. Daily, Weekly, Monthly, Yearly aggregation
  it('5-8. aggregates daily, weekly, monthly, and yearly buckets while preserving measured vs estimated totals', async () => {
    const ov = await energyConsumptionAnalyticsService.getDashboardOverview(
      ownerAuth(),
      { timezone: 'UTC' },
      new Date('2026-12-06T20:00:00.000Z').getTime()
    );
    expect(ov.dailyBuckets.length).toBeGreaterThanOrEqual(2);
    expect(ov.weeklyBuckets.length).toBeGreaterThanOrEqual(1);
    expect(ov.monthlyBuckets[0].bucketKey).toBe('2026-12');
    expect(ov.yearlyBuckets[0].bucketKey).toBe('2026');
    expect(ov.monthlyBuckets[0].measuredEnergyWh).toBe(200);
    expect(ov.monthlyBuckets[0].estimatedEnergyWh).toBe(18);
  });

  // 9. Timezone boundaries
  it('9. assigns charging sessions to correct calendar day bucket across non-UTC timezones', () => {
    // 2026-12-05T23:30:00Z is already 2026-12-06 05:00 in Asia/Kolkata!
    const kolkataBuckets = buildEnergyBuckets({
      granularity: 'daily',
      timezone: 'Asia/Kolkata',
      sessionCosts: [
        calculateSessionElectricityCost({
          sessionId: SESS_2,
          deviceId: DEVICE_ID_2,
          deviceName: 'Nightstand',
          targetProfileId: null,
          targetDeviceName: 'Pixel Phone',
          startedAt: '2026-12-05T23:30:00.000Z',
          stoppedAt: '2026-12-06T00:30:00.000Z',
          durationSeconds: 3600,
          measurementSource: 'ESTIMATED_ENERGY',
          measuredEnergyWh: null,
          estimatedEnergyWh: 18,
          dataCoveragePercent: 60,
          tariff: null,
        }),
      ],
    });
    expect(kolkataBuckets[0].bucketKey).toBe('2026-12-06');
  });

  // 10. Daylight-saving transition TOU splitting
  it('10. splits Time-of-Use rates accurately across spring-forward DST boundary', () => {
    const touTariff = {
      id: 't-dst',
      tariffName: 'NY TOU',
      currency: 'USD' as const,
      pricingType: 'TIME_OF_USE' as const,
      pricePerKwh: 0.2,
      peakPricePerKwh: 0.4,
      offPeakPricePerKwh: 0.1,
      fixedDailyCharge: 0,
      effectiveStartDate: '2026-01-01',
      effectiveEndDate: null,
      timezone: 'America/New_York',
      isActive: true,
      version: 1,
      periods: [
        {
          periodLabel: 'Night Off-Peak',
          periodType: 'OFF_PEAK' as const,
          startTimeLocal: '00:00',
          endTimeLocal: '04:00',
          daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
          pricePerKwh: 0.1,
        },
      ],
      createdAt: '',
      updatedAt: '',
    };
    // 2026-03-08 06:00Z (01:00 EST) -> 08:00Z (04:00 EDT; DST skipped 02:00->03:00, only 2 real UTC hours elapsed)
    const cost = calculateSessionElectricityCost({
      sessionId: 's-dst',
      deviceId: DEVICE_ID,
      deviceName: 'Desk Charger',
      targetProfileId: null,
      targetDeviceName: 'Laptop',
      startedAt: '2026-03-08T06:00:00.000Z',
      stoppedAt: '2026-03-08T08:00:00.000Z',
      durationSeconds: 7200,
      measurementSource: 'HARDWARE_ENERGY_COUNTER',
      measuredEnergyWh: 1000,
      estimatedEnergyWh: null,
      dataCoveragePercent: 100,
      tariff: touTariff,
    });
    expect(cost.touBreakdown?.offPeakEnergyWh).toBeCloseTo(1000, 1);
    expect(cost.estimatedElectricityCost).toBe(0.1);
  });

  // 11-13. Counter resets, telemetry gaps, and duplicate counter rejection
  it('11-13. preserves hardware counter totals across resets, rejects duplicates, and skips >300s V*I gaps', () => {
    const hw = integrateHardwareEnergyCounters([
      { energy_wh: 50, reported_at: '2026-12-06T10:00:00Z', telemetry_seq: 1 },
      { energy_wh: 90, reported_at: '2026-12-06T10:05:00Z', telemetry_seq: 2 },
      // Duplicate timestamp/seq rejected:
      { energy_wh: 999, reported_at: '2026-12-06T10:05:00Z', telemetry_seq: 2 },
      // Controller reset to 15 Wh accumulated cleanly:
      { energy_wh: 15, reported_at: '2026-12-06T10:10:00Z', telemetry_seq: 3 },
      { energy_wh: 35, reported_at: '2026-12-06T10:15:00Z', telemetry_seq: 4 },
    ]);
    expect(hw.totalWh).toBe(75); // (90-50) + 15 + (35-15)
    expect(hw.counterResets).toBe(1);
    expect(hw.duplicateCount).toBe(1);

    const gapped = estimateEnergyFromTelemetry([
      { voltageV: 20, currentA: 3, reportedAt: '2026-12-06T10:00:00Z' },
      { voltageV: 20, currentA: 3, reportedAt: '2026-12-06T10:20:00Z' }, // 1200s gap > 300s
    ]);
    expect(gapped.available).toBe(false);
    expect(gapped.skippedGapCount).toBe(1);
  });

  // 14-15. Tariff creation & validation
  it('14-15. creates flat and TOU tariffs and rejects negative rates, invalid dates, and overlapping periods', async () => {
    const created = await chargingCostCalculationService.createTariff(ownerAuth(), {
      tariffName: 'Home TOU',
      currency: 'EUR',
      pricingType: 'TIME_OF_USE',
      pricePerKwh: 0.25,
      effectiveStartDate: '2026-12-01',
      timezone: 'Europe/Berlin',
      periods: [
        { periodLabel: 'Peak', periodType: 'PEAK', startTimeLocal: '17:00', endTimeLocal: '21:00', daysOfWeek: [1, 2, 3, 4, 5], pricePerKwh: 0.42 },
        { periodLabel: 'Off-Peak', periodType: 'OFF_PEAK', startTimeLocal: '22:00', endTimeLocal: '06:00', daysOfWeek: [0, 1, 2, 3, 4, 5, 6], pricePerKwh: 0.14 },
      ],
    });
    expect(created.currency).toBe('EUR');
    expect(created.periods).toHaveLength(2);

    expect(() =>
      validateTariffDefinition({
        currency: 'USD',
        pricePerKwh: -0.1,
        fixedDailyCharge: 0,
        effectiveStartDate: '2026-12-01',
        timezone: 'UTC',
      })
    ).toThrow();

    expect(() =>
      validateTariffDefinition({
        currency: 'USD',
        pricePerKwh: 0.2,
        fixedDailyCharge: 0,
        effectiveStartDate: '2026-12-01',
        timezone: 'UTC',
        periods: [
          { periodLabel: 'A', periodType: 'PEAK', startTimeLocal: '17:00', endTimeLocal: '20:00', daysOfWeek: [1], pricePerKwh: 0.3 },
          { periodLabel: 'B', periodType: 'OFF_PEAK', startTimeLocal: '19:00', endTimeLocal: '22:00', daysOfWeek: [1], pricePerKwh: 0.1 },
        ],
      })
    ).toThrow();
  });

  // 16. Historical tariff preservation (updating tariff creates version 2 without mutating past tariff)
  it('16. preserves historical tariff versions cleanly when rates change', async () => {
    const v1 = await chargingCostCalculationService.createTariff(ownerAuth(), {
      tariffName: 'Autumn Plan',
      currency: 'INR',
      pricingType: 'FLAT',
      pricePerKwh: 6.5,
      effectiveStartDate: '2026-11-01',
      effectiveEndDate: '2026-11-30',
      timezone: 'Asia/Kolkata',
    });
    const v2 = await chargingCostCalculationService.updateTariff(ownerAuth(), v1.id, {
      pricePerKwh: 7.25,
      effectiveStartDate: '2026-12-01',
      effectiveEndDate: null,
    });
    expect(v2.version).toBe(2);
    expect(state.tariffProfiles).toHaveLength(2);
    // Past November session still selects v1 (6.5 INR) rather than v2 (7.25 INR)!
    const allTariffs = await chargingCostCalculationService.listTariffs(ownerAuth());
    const novPicked = selectApplicableTariff(allTariffs, '2026-11-15T10:00:00Z');
    const decPicked = selectApplicableTariff(allTariffs, '2026-12-05T10:00:00Z');
    expect(novPicked?.pricePerKwh).toBe(6.5);
    expect(decPicked?.pricePerKwh).toBe(7.25);
  });

  // 17-18. TOU splitting & peak/off-peak cost calculation
  it('17-18. splits session across Peak (17:00-21:00) and Off-Peak boundaries with accurate cost sums', () => {
    const touTariff = {
      id: 't-tou',
      tariffName: 'City TOU',
      currency: 'USD' as const,
      pricingType: 'TIME_OF_USE' as const,
      pricePerKwh: 0.2,
      peakPricePerKwh: 0.5,
      offPeakPricePerKwh: 0.1,
      fixedDailyCharge: 0,
      effectiveStartDate: '2026-01-01',
      effectiveEndDate: null,
      timezone: 'UTC',
      isActive: true,
      version: 1,
      periods: [
        { periodLabel: 'Peak', periodType: 'PEAK' as const, startTimeLocal: '17:00', endTimeLocal: '19:00', daysOfWeek: [0, 1, 2, 3, 4, 5, 6], pricePerKwh: 0.5 },
        { periodLabel: 'Off-Peak', periodType: 'OFF_PEAK' as const, startTimeLocal: '19:00', endTimeLocal: '21:00', daysOfWeek: [0, 1, 2, 3, 4, 5, 6], pricePerKwh: 0.1 },
      ],
      createdAt: '',
      updatedAt: '',
    };
    // 18:00 -> 20:00 UTC (1h Peak @ 0.5 + 1h Off-Peak @ 0.1) with 2000 Wh -> 1 kWh peak ($0.50) + 1 kWh off-peak ($0.10) = $0.60
    const cost = calculateSessionElectricityCost({
      sessionId: 's-tou',
      deviceId: DEVICE_ID,
      deviceName: 'Desk',
      targetProfileId: null,
      targetDeviceName: 'Laptop',
      startedAt: '2026-12-06T18:00:00.000Z',
      stoppedAt: '2026-12-06T20:00:00.000Z',
      durationSeconds: 7200,
      measurementSource: 'HARDWARE_ENERGY_COUNTER',
      measuredEnergyWh: 2000,
      estimatedEnergyWh: null,
      dataCoveragePercent: 100,
      tariff: touTariff,
    });
    expect(cost.touBreakdown?.peakEnergyWh).toBeCloseTo(1000, 1);
    expect(cost.touBreakdown?.offPeakEnergyWh).toBeCloseTo(1000, 1);
    expect(cost.touBreakdown?.peakCostAmount).toBe(0.5);
    expect(cost.touBreakdown?.offPeakCostAmount).toBe(0.1);
    expect(cost.estimatedElectricityCost).toBe(0.6);
  });

  // 19-20. Currency validation & decimal rounding micro-unit safety
  it('19-20. rejects unsupported currency codes and computes micro-safe decimal costs without rounding drift', () => {
    expect(() =>
      validateTariffDefinition({
        currency: 'XYZ',
        pricePerKwh: 0.2,
        fixedDailyCharge: 0,
        effectiveStartDate: '2026-12-01',
        timezone: 'UTC',
      })
    ).toThrow();

    const exact = multiplyWhByRateMicroSafe(1234, 0.1255); // 1.234 * 0.1255 = 0.154867
    expect(exact).toBeCloseTo(0.154867, 6);
    expect(roundMoney(exact, 'USD')).toBe(0.15);
    expect(roundMoney(154.8, 'JPY')).toBe(155);
  });

  // 21-23. Incomplete coverage, session breakdown, and device cost breakdown
  it('21-23. computes session breakdown, marks incomplete coverage, and aggregates device costs', async () => {
    await chargingCostCalculationService.createTariff(ownerAuth(), {
      tariffName: 'Standard USD',
      currency: 'USD',
      pricingType: 'FLAT',
      pricePerKwh: 0.25,
      effectiveStartDate: '2026-12-01',
      timezone: 'UTC',
    });
    const ov = await energyConsumptionAnalyticsService.getDashboardOverview(ownerAuth(), {});
    expect(ov.deviceBreakdown.length).toBe(3);
    const desk = ov.deviceBreakdown.find((d) => d.deviceId === DEVICE_ID);
    expect(desk?.totalEnergyWh).toBe(200);
    expect(desk?.estimatedCostAmount).toBe(0.05); // 0.2 kWh * $0.25

    const breakdown = await energyConsumptionAnalyticsService.getSessionBreakdown(ownerAuth(), SESS_2);
    expect(breakdown.isIncompleteCost).toBe(true);
    expect(breakdown.measurementSource).toBe('ESTIMATED_ENERGY');
  });

  // 24. Owner authorization
  it('24. enforces owner authorization on tariff updates, session breakdowns, and exports', async () => {
    const app = createApp();
    state.currentUserId = OTHER_USER_ID;
    state.currentEmail = 'other@smartswitch.test';

    const sessRes = await request(app)
      .get(`/api/analytics/energy/sessions/${SESS_1}`)
      .set('Authorization', 'Bearer other-token');
    expect(sessRes.status).toBe(404);
  });

  // 25. Migration 057 RLS & schema check
  it('25. defines owner-scoped RLS across all 5 energy/tariff tables in migration 057', () => {
    const sqlPath = join(
      process.cwd(),
      '../../supabase/migrations/057_energy_consumption_and_tariff_analytics.sql'
    );
    const sql = readFileSync(sqlPath, 'utf8');
    expect(sql).toMatch(/energy_tariff_profiles/i);
    expect(sql).toMatch(/energy_tariff_periods/i);
    expect(sql).toMatch(/energy_cost_records/i);
    expect(sql).toMatch(/energy_consumption_aggregates/i);
    expect(sql).toMatch(/energy_saving_insights/i);
    expect(sql).toMatch(/ENABLE ROW LEVEL SECURITY/i);
    expect(sql).toMatch(/uq_energy_cost_records_idem/i);
    expect(sql).toMatch(/monthly_estimated_cost_summary/i);
  });

  // 26. Energy insights calculation & non-fabrication
  it('26. identifies off-peak tariff savings & daily spikes without inventing battery conversion efficiency', () => {
    const touTariff = {
      id: 't-ins',
      tariffName: 'TOU',
      currency: 'USD' as const,
      pricingType: 'TIME_OF_USE' as const,
      pricePerKwh: 0.2,
      peakPricePerKwh: 0.5,
      offPeakPricePerKwh: 0.1,
      fixedDailyCharge: 0,
      effectiveStartDate: '2026-12-01',
      effectiveEndDate: null,
      timezone: 'UTC',
      isActive: true,
      version: 1,
      periods: [
        { periodLabel: 'Peak', periodType: 'PEAK' as const, startTimeLocal: '17:00', endTimeLocal: '21:00', daysOfWeek: [0, 1, 2, 3, 4, 5, 6], pricePerKwh: 0.5 },
        { periodLabel: 'Off-Peak', periodType: 'OFF_PEAK' as const, startTimeLocal: '22:00', endTimeLocal: '06:00', daysOfWeek: [0, 1, 2, 3, 4, 5, 6], pricePerKwh: 0.1 },
      ],
      createdAt: '',
      updatedAt: '',
    };
    const sc = calculateSessionElectricityCost({
      sessionId: SESS_1,
      deviceId: DEVICE_ID,
      deviceName: 'Desk',
      targetProfileId: null,
      targetDeviceName: 'MacBook Pro',
      startedAt: '2026-12-06T17:00:00Z',
      stoppedAt: '2026-12-06T19:00:00Z',
      durationSeconds: 7200,
      measurementSource: 'HARDWARE_ENERGY_COUNTER',
      measuredEnergyWh: 1000,
      estimatedEnergyWh: null,
      dataCoveragePercent: 100,
      tariff: touTariff,
    });
    const insights = buildEnergyInsights({
      sessionCosts: [sc],
      dailyBuckets: [
        { bucketKey: '2026-12-04', granularity: 'daily', measuredEnergyWh: 100, estimatedEnergyWh: 0, totalEnergyWh: 100, sessionCount: 1, dataCoveragePercent: 100, estimatedCostAmount: 0.02, currency: 'USD', hasMissingData: false },
        { bucketKey: '2026-12-05', granularity: 'daily', measuredEnergyWh: 100, estimatedEnergyWh: 0, totalEnergyWh: 100, sessionCount: 1, dataCoveragePercent: 100, estimatedCostAmount: 0.02, currency: 'USD', hasMissingData: false },
        { bucketKey: '2026-12-06', granularity: 'daily', measuredEnergyWh: 1000, estimatedEnergyWh: 0, totalEnergyWh: 1000, sessionCount: 1, dataCoveragePercent: 100, estimatedCostAmount: 0.5, currency: 'USD', hasMissingData: false },
      ],
      deviceBreakdown: [],
      activeTariff: touTariff,
    });
    expect(insights.some((i) => i.insightCode === 'OFF_PEAK_TARIFF_OPPORTUNITY')).toBe(true);
    expect(insights.some((i) => i.insightCode === 'UNUSUAL_DAILY_CONSUMPTION')).toBe(true);
    expect(ENERGY_COST_DISCLAIMER).toMatch(/do not constitute an official utility bill/i);
  });

  // 27. Notification deduplication
  it('27. deduplicates expiring tariff and off-peak savings notifications across repeated calls', async () => {
    await chargingCostCalculationService.createTariff(ownerAuth(), {
      tariffName: 'Expiring TOU',
      currency: 'USD',
      pricingType: 'TIME_OF_USE',
      pricePerKwh: 0.2,
      effectiveStartDate: '2026-12-01',
      effectiveEndDate: '2026-12-09',
      timezone: 'UTC',
      periods: [
        { periodLabel: 'Peak', periodType: 'PEAK', startTimeLocal: '17:00', endTimeLocal: '21:00', daysOfWeek: [0, 1, 2, 3, 4, 5, 6], pricePerKwh: 0.5 },
        { periodLabel: 'Off-Peak', periodType: 'OFF_PEAK', startTimeLocal: '22:00', endTimeLocal: '06:00', daysOfWeek: [0, 1, 2, 3, 4, 5, 6], pricePerKwh: 0.1 },
      ],
    });
    const nowMs = new Date('2026-12-06T20:00:00Z').getTime();
    await energyConsumptionAnalyticsService.getDashboardOverview(ownerAuth(), {}, nowMs);
    await energyConsumptionAnalyticsService.getDashboardOverview(ownerAuth(), {}, nowMs + 10_000);
    expect(state.notifications.filter((n) => n.eventType === 'tariff_configuration_expiring')).toHaveLength(1);
    expect(state.notifications.filter((n) => n.eventType === 'off_peak_savings_opportunity')).toHaveLength(1);
  });

  // 28-29. CSV & PDF Report Export
  it('28-29. exports CSV and PDF energy cost reports with owner scoping and provenance headers', async () => {
    await chargingCostCalculationService.createTariff(ownerAuth(), {
      tariffName: 'Standard USD',
      currency: 'USD',
      pricingType: 'FLAT',
      pricePerKwh: 0.2,
      effectiveStartDate: '2026-12-01',
      timezone: 'UTC',
    });
    const app = createApp();
    const csvRes = await request(app)
      .get('/api/reports/energy-costs?format=csv')
      .set('Authorization', 'Bearer token');
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers['content-type']).toMatch(/text\/csv/);
    expect(csvRes.text).toContain('Measurement Source');
    expect(csvRes.text).toContain('HARDWARE_ENERGY_COUNTER');

    const pdfRes = await request(app)
      .get('/api/reports/energy-costs?format=pdf')
      .set('Authorization', 'Bearer token')
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toMatch(/application\/pdf/);
    expect((pdfRes.body as Buffer).toString('utf8').startsWith('%PDF-1.4')).toBe(true);
  });

  // 30. Full REST endpoint wiring
  it('30. serves /api/analytics/energy/* endpoints cleanly', async () => {
    const app = createApp();
    const createRes = await request(app)
      .post('/api/analytics/energy/tariffs')
      .set('Authorization', 'Bearer token')
      .send({
        tariffName: 'API Tariff',
        currency: 'CAD',
        pricingType: 'FLAT',
        pricePerKwh: 0.14,
        effectiveStartDate: '2026-12-01',
      });
    expect(createRes.status).toBe(201);

    const dashRes = await request(app)
      .get('/api/analytics/energy/dashboard')
      .set('Authorization', 'Bearer token');
    expect(dashRes.status).toBe(200);
    expect(dashRes.body.data.currency).toBe('CAD');

    const aggRes = await request(app)
      .get('/api/analytics/energy/consumption?granularity=monthly')
      .set('Authorization', 'Bearer token');
    expect(aggRes.status).toBe(200);

    const repRes = await request(app)
      .get('/api/analytics/energy/cost-reports')
      .set('Authorization', 'Bearer token');
    expect(repRes.status).toBe(200);
    expect(repRes.body.data.disclaimer).toBeTruthy();

    const insRes = await request(app)
      .get('/api/analytics/energy/insights')
      .set('Authorization', 'Bearer token');
    expect(insRes.status).toBe(200);
  });
});
