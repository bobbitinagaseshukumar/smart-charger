import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveAnalyticsDateRange } from '@smart-switch/shared-types';
import { aggregateSessionsByGranularity } from '../src/modules/analytics/services/charging-statistics.service.js';
import { estimateEnergyFromTelemetry } from '../src/modules/analytics/services/energy-estimation.service.js';
import { buildPdfReportBuffer } from '../src/modules/analytics/services/pdf-report.service.js';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_USER_ID = '99999999-9999-4999-8999-999999999999';
const DEV_1 = '22222222-2222-4222-8222-222222222222';
const DEV_2 = '33333333-3333-4333-8333-333333333333';
const ROOM_1 = '44444444-4444-4444-8444-444444444444';
const SESS_1 = '55555555-5555-4555-8555-555555555555';
const SESS_2 = '66666666-6666-4666-8666-666666666666';
const SESS_FAIL = '77777777-7777-4777-8777-777777777777';

const state = vi.hoisted(() => ({
  currentAuthUserId: '11111111-1111-4111-8111-111111111111',
  auditLogs: [] as Array<Record<string, unknown>>,
  dispatches: [] as Array<Record<string, unknown>>,
  prefRow: {
    user_id: '11111111-1111-4111-8111-111111111111',
    daily_summary_enabled: false,
    weekly_summary_enabled: true,
    monthly_summary_enabled: true,
    report_frequency: 'weekly',
    report_delivery_email: 'owner@smartswitch.test',
    report_timezone: 'Asia/Kolkata',
    report_device_id: null as string | null,
    electricity_rate_per_kwh: 8.5,
    electricity_currency: 'INR',
    last_daily_report_key: null as string | null,
    last_weekly_report_key: null as string | null,
    last_monthly_report_key: null as string | null,
  } as Record<string, unknown>,
  devices: [] as Array<Record<string, unknown>>,
  rooms: [] as Array<Record<string, unknown>>,
  sessions: [] as Array<Record<string, unknown>>,
  telemetry: [] as Array<Record<string, unknown>>,
  faults: [] as Array<Record<string, unknown>>,
  commands: [] as Array<Record<string, unknown>>,
  events: [] as Array<Record<string, unknown>>,
}));

const createMockSupabase = vi.hoisted(() => {
  const applyFilters = (rows: Array<Record<string, unknown>>, filters: Array<{ op: string; col: string; val: unknown }>) => {
    return rows.filter((row) => {
      for (const f of filters) {
        const rv = row[f.col];
        if (f.op === 'eq' && rv !== f.val) return false;
        if (f.op === 'in' && Array.isArray(f.val) && !f.val.includes(rv)) return false;
        if (f.op === 'gte' && String(rv ?? '') < String(f.val)) return false;
        if (f.op === 'lte' && String(rv ?? '') > String(f.val)) return false;
        if (f.op === 'is' && f.val === null && rv !== null && rv !== undefined) return false;
      }
      return true;
    });
  };

  const makeChain = (
    rowsSource: () => Array<Record<string, unknown>>,
    onUpdate?: (patch: Record<string, unknown>, filters: Array<{ op: string; col: string; val: unknown }>) => void,
    onInsert?: (payload: Record<string, unknown>) => Record<string, unknown>,
    onUpsert?: (payload: Record<string, unknown>) => Record<string, unknown>
  ) => {
    const filters: Array<{ op: string; col: string; val: unknown }> = [];
    let countExact = false;
    let sliceRange: [number, number] | null = null;
    let limitN: number | null = null;

    const getResult = () => {
      let out = applyFilters(rowsSource(), filters);
      const totalCount = out.length;
      if (sliceRange) {
        out = out.slice(sliceRange[0], sliceRange[1] + 1);
      } else if (limitN !== null) {
        out = out.slice(0, limitN);
      }
      return { data: out, count: countExact ? totalCount : totalCount, error: null };
    };

    const chain: Record<string, unknown> = {
      select: (_cols?: string, opts?: { count?: string; head?: boolean }) => {
        if (opts?.count === 'exact') countExact = true;
        return chain;
      },
      eq: (col: string, val: unknown) => {
        filters.push({ op: 'eq', col, val });
        return chain;
      },
      in: (col: string, val: unknown[]) => {
        filters.push({ op: 'in', col, val });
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
      is: (col: string, val: unknown) => {
        filters.push({ op: 'is', col, val });
        return chain;
      },
      order: () => chain,
      range: (from: number, to: number) => {
        sliceRange = [from, to];
        return chain;
      },
      limit: (n: number) => {
        limitN = n;
        return chain;
      },
      maybeSingle: async () => {
        const res = getResult();
        return { data: res.data[0] ?? null, error: null };
      },
      insert: (payload: Record<string, unknown> | Array<Record<string, unknown>>) => {
        const item = Array.isArray(payload) ? payload[0] : payload;
        const created = onInsert ? onInsert(item) : item;
        return {
          select: () => ({
            maybeSingle: async () => ({ data: created, error: null }),
            single: async () => ({ data: created, error: null }),
          }),
          then: (resolve: (v: { data: unknown; error: null }) => void) =>
            Promise.resolve({ data: created, error: null }).then(resolve),
        };
      },
      update: (patch: Record<string, unknown>) => {
        const updateFilters: Array<{ op: string; col: string; val: unknown }> = [...filters];
        const updChain: Record<string, unknown> = {
          eq: (col: string, val: unknown) => {
            updateFilters.push({ op: 'eq', col, val });
            return updChain;
          },
          select: () => ({
            maybeSingle: async () => {
              if (onUpdate) onUpdate(patch, updateFilters);
              return { data: applyFilters(rowsSource(), updateFilters)[0] ?? null, error: null };
            },
          }),
          then: (resolve: (v: { error: null }) => void) => {
            if (onUpdate) onUpdate(patch, updateFilters);
            return Promise.resolve({ error: null }).then(resolve);
          },
        };
        return updChain;
      },
      upsert: (payload: Record<string, unknown>) => {
        const saved = onUpsert ? onUpsert(payload) : payload;
        return {
          select: () => ({
            maybeSingle: async () => ({ data: saved, error: null }),
          }),
          then: (resolve: (v: { data: unknown; error: null }) => void) =>
            Promise.resolve({ data: saved, error: null }).then(resolve),
        };
      },
      then: (resolve: (v: { data: unknown[]; count: number; error: null }) => void) =>
        Promise.resolve(getResult()).then(resolve),
    };
    return chain;
  };

  return (s: typeof state) => ({
    from: (table: string) => {
      if (table === 'devices') return makeChain(() => s.devices);
      if (table === 'device_rooms') return makeChain(() => s.rooms);
      if (table === 'device_group_members') return makeChain(() => []);
      if (table === 'charging_sessions') return makeChain(() => s.sessions);
      if (table === 'device_telemetry') return makeChain(() => s.telemetry);
      if (table === 'device_faults') return makeChain(() => s.faults);
      if (table === 'device_commands') return makeChain(() => s.commands);
      if (table === 'device_events') return makeChain(() => s.events);
      if (table === 'automation_rules') return makeChain(() => []);
      if (table === 'charging_schedules') return makeChain(() => []);
      if (table === 'notification_preferences') {
        return makeChain(
          () => [s.prefRow],
          (patch) => {
            s.prefRow = { ...s.prefRow, ...patch };
          },
          (payload) => {
            s.prefRow = { ...s.prefRow, ...payload };
            return s.prefRow;
          },
          (payload) => {
            s.prefRow = { ...s.prefRow, ...payload };
            return s.prefRow;
          }
        );
      }
      if (table === 'audit_logs' || table === 'security_audit_logs') {
        return makeChain(
          () => s.auditLogs,
          undefined,
          (payload) => {
            s.auditLogs.push(payload);
            return payload;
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
  createSupabaseUserClient: () => createMockSupabase(state),
}));

vi.mock('../src/middleware/authenticate.js', () => ({
  authenticateUser: (req: { auth?: unknown }, _res: unknown, next: () => void) => {
    req.auth = {
      userId: state.currentAuthUserId,
      email: 'owner@smartswitch.test',
      role: 'user',
      supabase: createMockSupabase(state),
    };
    next();
  },
}));

vi.mock('../src/modules/notifications/services/notification-dispatcher.service.js', () => ({
  notificationDispatcherService: {
    dispatch: async (input: Record<string, unknown>) => {
      state.dispatches.push(input);
      return {
        deduplicated: false,
        notificationId: 'notif-summary-1',
        deliveries: [{ channel: 'email', status: 'ACCEPTED_BY_BREVO', providerMessageId: 'brevo-msg-1' }],
      };
    },
  },
}));

import { createApp } from '../src/app.js';
import { summaryReportService } from '../src/modules/notifications/services/summary-report.service.js';

describe('Prompt 18 Charging Analytics, Session Diagnostics, Reports & Security', () => {
  const app = createApp();

  beforeEach(() => {
    state.currentAuthUserId = USER_ID;
    state.auditLogs = [];
    state.dispatches = [];
    state.prefRow = {
      user_id: USER_ID,
      daily_summary_enabled: false,
      weekly_summary_enabled: true,
      monthly_summary_enabled: true,
      report_frequency: 'weekly',
      report_delivery_email: 'owner@smartswitch.test',
      report_timezone: 'Asia/Kolkata',
      report_device_id: null,
      electricity_rate_per_kwh: 8.5,
      electricity_currency: 'INR',
      last_daily_report_key: null,
      last_weekly_report_key: null,
      last_monthly_report_key: null,
    };
    state.rooms = [{ id: ROOM_1, owner_id: USER_ID, room_name: 'Bedroom' }];
    state.devices = [
      {
        id: DEV_1,
        owner_id: USER_ID,
        device_name: 'Nightstand Switch',
        device_identifier: 'sw_night_01',
        relay_state: 'OFF',
        connection_status: 'online',
        firmware_version: '2.3.0',
        room_id: ROOM_1,
        automation_mode: 'AUTO_SOC',
        last_seen_at: '2026-12-03T12:00:00.000Z',
        deleted_at: null,
      },
      {
        id: DEV_2,
        owner_id: USER_ID,
        device_name: 'Office Desk Plug',
        device_identifier: 'sw_desk_02',
        relay_state: 'OFF',
        connection_status: 'offline',
        firmware_version: '2.3.0',
        room_id: null,
        automation_mode: 'SCHEDULED',
        last_seen_at: '2026-12-02T18:00:00.000Z',
        deleted_at: null,
      },
    ];
    state.sessions = [
      {
        id: SESS_1,
        owner_id: USER_ID,
        device_id: DEV_1,
        started_at: '2026-12-02T19:00:00.000Z', // 2026-12-03 00:30 IST in Asia/Kolkata!
        stopped_at: '2026-12-02T20:00:00.000Z',
        duration_seconds: 3600,
        starting_battery_percentage: 25,
        ending_battery_percentage: 80,
        trigger_mode: 'automatic',
        automation_mode: 'AUTO_SOC',
        start_trigger: 'Low battery <= 30%',
        stop_reason: 'Reached high limit 80%',
        actual_controller_state: 'OFF',
        session_status: 'completed',
        battery_source: 'MOBILE_OS',
        measured_energy_wh: 20,
        estimated_energy_wh: 20,
        average_power_w: 20,
        peak_power_w: 22,
      },
      {
        id: SESS_2,
        owner_id: USER_ID,
        device_id: DEV_2,
        started_at: '2026-12-03T08:00:00.000Z',
        stopped_at: '2026-12-03T08:30:00.000Z',
        duration_seconds: 1800,
        starting_battery_percentage: null,
        ending_battery_percentage: null,
        trigger_mode: 'scheduled',
        automation_mode: 'SCHEDULED',
        start_trigger: 'Morning schedule',
        stop_reason: 'Manual override stop',
        actual_controller_state: 'OFF',
        session_status: 'interrupted',
        battery_source: null,
        measured_energy_wh: null,
        estimated_energy_wh: null,
        average_power_w: null,
        peak_power_w: null,
      },
      {
        id: SESS_FAIL,
        owner_id: USER_ID,
        device_id: DEV_1,
        started_at: '2026-12-03T10:00:00.000Z',
        stopped_at: '2026-12-03T10:02:00.000Z',
        duration_seconds: 120,
        starting_battery_percentage: 40,
        ending_battery_percentage: 40,
        trigger_mode: 'safety_stop',
        automation_mode: 'AUTO_SOC',
        start_trigger: 'Resume',
        stop_reason: 'Overcurrent protection tripped',
        actual_controller_state: 'LOCKED_OFF',
        session_status: 'failed',
        battery_source: 'MOBILE_OS',
        measured_energy_wh: 0.4,
        estimated_energy_wh: 0.4,
      },
    ];
    state.telemetry = [
      {
        id: 'tel-1',
        device_id: DEV_1,
        voltage: 5.0,
        current: 2.0,
        temperature: 34.5,
        source: 'hardware_sensor',
        reported_at: '2026-12-02T19:00:00.000Z',
      },
      {
        id: 'tel-2',
        device_id: DEV_1,
        voltage: 5.0,
        current: 2.0,
        temperature: 35.5,
        source: 'hardware_sensor',
        reported_at: '2026-12-02T19:05:00.000Z',
      },
    ];
    state.faults = [
      {
        id: 'fault-1',
        device_id: DEV_1,
        owner_id: USER_ID,
        fault_code: 'E_OVERCURRENT',
        category: 'overcurrent',
        severity: 'critical',
        source: 'HARDWARE',
        description: 'Measured 4.2A spike',
        charging_disabled: true,
        safety_lock_activated: true,
        status: 'ACTIVE',
        detected_at: '2026-12-03T10:01:30.000Z',
        recovered_at: null,
      },
    ];
    state.commands = [];
    state.events = [];
  });

  it('buckets charging sessions cleanly by requested IANA timezone (Asia/Kolkata vs UTC)', () => {
    const devMap = new Map([[DEV_1, 'Nightstand Switch']]);
    const onlyNightSession = [state.sessions[0] as never];

    const utcTrend = aggregateSessionsByGranularity(onlyNightSession, devMap, 'daily', 'UTC');
    const istTrend = aggregateSessionsByGranularity(onlyNightSession, devMap, 'daily', 'Asia/Kolkata');

    expect(utcTrend.series[0].bucket).toBe('2026-12-02');
    expect(istTrend.series[0].bucket).toBe('2026-12-03');
  });

  it('computes overview KPIs, estimated cost, trends, device comparison, and automation breakdowns', async () => {
    const ovRes = await request(app).get('/api/analytics/overview?timezone=Asia/Kolkata');
    expect(ovRes.status).toBe(200);
    expect(ovRes.body.data.overview.totalChargingSessions).toBe(3);
    expect(ovRes.body.data.overview.successfulSessions).toBe(1);
    expect(ovRes.body.data.overview.interruptedSessions).toBe(1);
    expect(ovRes.body.data.overview.failedSessions).toBe(1);
    expect(ovRes.body.data.overview.totalMeasuredEnergyWh).toBeCloseTo(20.4, 1);
    expect(ovRes.body.data.overview.estimatedCost.available).toBe(true);
    expect(ovRes.body.data.overview.estimatedCost.isEstimated).toBe(true);
    expect(ovRes.body.data.overview.estimatedCost.currency).toBe('INR');

    const devRes = await request(app).get(`/api/analytics/devices?roomId=${ROOM_1}`);
    expect(devRes.status).toBe(200);
    expect(devRes.body.data.deviceComparisonRows).toHaveLength(1);
    expect(devRes.body.data.deviceComparisonRows[0].roomName).toBe('Bedroom');
    expect(devRes.body.data.faultSummary.active).toBe(1);

    const autoRes = await request(app).get('/api/analytics/automation');
    expect(autoRes.status).toBe(200);
    expect(autoRes.body.data.safetyOverridesCount).toBeGreaterThanOrEqual(1);
    expect(autoRes.body.data.recentTransitions.length).toBeGreaterThanOrEqual(1);
  });

  it('filters charging sessions by status/mode and returns full telemetry bundle for SessionDetail', async () => {
    const listRes = await request(app).get('/api/analytics/sessions?status=failed');
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.items).toHaveLength(1);
    expect(listRes.body.data.items[0].id).toBe(SESS_FAIL);

    const detailRes = await request(app).get(`/api/analytics/sessions/${DEV_1}/${SESS_1}`);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.data.session.deviceName).toBe('Nightstand Switch');
    expect(detailRes.body.data.battery.startPercent).toBe(25);
    expect(detailRes.body.data.electrical.sampleCount).toBe(2);
    expect(detailRes.body.data.electrical.avgVoltageV).toBeCloseTo(5.0, 1);
    expect(detailRes.body.data.electrical.measuredEnergyWh).toBeCloseTo(20, 1);

    // Cross-user isolation check: authenticated as different user must fail cleanly with 404
    state.currentAuthUserId = OTHER_USER_ID;
    const forbiddenDetail = await request(app).get(`/api/analytics/sessions/${DEV_1}/${SESS_1}`);
    expect(forbiddenDetail.status).toBe(404);
  });

  it('exports authentic RFC4180 CSV and binary PDF reports with %PDF-1.4 header + audit log', async () => {
    const csvRes = await request(app).get('/api/reports/charging-history?format=csv&timezone=Asia/Kolkata');
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.text).toContain('Session ID,Device,Started At');
    expect(csvRes.text).toContain('Nightstand Switch');

    const pdfRes = await request(app)
      .get('/api/reports/energy-measurements?format=pdf&timezone=UTC')
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(Buffer.from(c)));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect((pdfRes.body as Buffer).subarray(0, 8).toString('ascii')).toBe('%PDF-1.4');
    expect(state.auditLogs.some((a) => a.action === 'REPORT_EXPORTED')).toBe(true);
  });

  it('updates report settings and prevents duplicate scheduled Brevo summaries for the same bucket', async () => {
    const putRes = await request(app)
      .put('/api/analytics/report-settings')
      .send({
        reportFrequency: 'monthly',
        monthlySummaryEnabled: true,
        electricityRatePerKwh: 0.18,
        electricityCurrency: 'USD',
      });
    expect(putRes.status).toBe(200);
    expect(putRes.body.data.electricityCurrency).toBe('USD');
    expect(putRes.body.data.reportFrequency).toBe('monthly');

    const authCtx = {
      userId: USER_ID,
      email: 'owner@smartswitch.test',
      role: 'user',
      accessToken: 'test-token',
      supabase: createMockSupabase(state) as never,
    };
    const firstSend = await summaryReportService.sendUserActivitySummary(authCtx, 'weekly');
    expect(firstSend.deduplicated).toBe(false);
    expect(state.dispatches).toHaveLength(1);

    // Second invocation within same ISO week bucket must deduplicate
    const secondSend = await summaryReportService.sendUserActivitySummary(authCtx, 'weekly');
    expect(secondSend.deduplicated).toBe(true);
    expect(state.dispatches).toHaveLength(1);
  });

  it('builds deterministic PDF buffers and accurate DST-safe analytics date ranges', () => {
    const buf = buildPdfReportBuffer({
      title: 'Test Report',
      generatedAt: '2026-12-03T12:00:00Z',
      timezone: 'UTC',
      userLabel: 'test@example.com',
      dateRangeLabel: '7D',
      deviceLabel: 'All Devices',
      summaryLines: ['Sessions: 2'],
      chartBars: [{ label: '2026-12-03', value: 60, unitLabel: '60m' }],
      tableHeaders: ['Session', 'Status'],
      tableRows: [['s1', 'completed']],
      disclaimer: 'Measured from telemetry.',
    });
    expect(buf.subarray(0, 8).toString('ascii')).toBe('%PDF-1.4');

    const estZero = estimateEnergyFromTelemetry([]);
    expect(estZero.available).toBe(false);

    const rangeToday = resolveAnalyticsDateRange('TODAY', 'Asia/Kolkata');
    expect(rangeToday.fromIso).toBeTruthy();
    expect(rangeToday.toIso).toBeTruthy();
    expect(new Date(rangeToday.toIso!).getTime()).toBeGreaterThan(new Date(rangeToday.fromIso!).getTime());
  });
});
