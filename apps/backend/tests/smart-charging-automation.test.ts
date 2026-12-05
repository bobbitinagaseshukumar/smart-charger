import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AutomationMachineState, AutomationMode, DurationStatus, OverridePolicy, SyncStatus, TelemetryFreshness, WinningRuleCategory } from '../src/modules/automation/domain/automation.enums.js';
import { evaluateDeviceAutomation } from '../src/modules/automation/engine/automation.engine.js';
import { detectScheduleConflicts, evaluateSchedules } from '../src/modules/automation/engine/schedule.evaluator.js';
import { evaluateBatteryThreshold } from '../src/modules/automation/engine/threshold.evaluator.js';
import type { DeviceAutomationContext, ScheduleDefinition } from '../src/modules/automation/domain/automation.types.js';

const DEV_UUID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SCHED_UUID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const mockState = vi.hoisted(() => ({
  userId: 'user-p16',
  configRow: {
    id: 'cfg-1',
    device_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    owner_id: 'user-p16',
    start_percentage: 20,
    stop_percentage: 85,
    charging_mode: 'AUTO_SOC',
    duration_minutes: 60,
    auto_revert_to_auto: true,
    stale_telemetry_policy: 'PAUSE_AUTOMATION',
    enabled: true,
    configuration_version: 2,
    applied_version: 2,
    sync_status: 'SYNCHRONIZED',
    last_synced_at: '2026-12-03T10:00:00Z',
    idempotency_key: null,
    override_state: null,
    override_policy: null,
    override_started_at: null,
    override_expires_at: null,
    override_reason: null,
    duration_started_at: null,
    duration_expires_at: null,
    duration_status: 'IDLE',
    duration_off_dispatched_at: null,
    safety_locked: false,
    safety_lock_reason: null,
    desired_charging_state: 'OFF',
    automation_state: 'OFF',
    last_winning_rule: 'SAFE_DEFAULT_OFF',
    last_decision_reason: 'Initial state',
    updated_at: '2026-12-03T10:00:00Z',
  } as Record<string, unknown>,
  schedules: [] as Array<Record<string, unknown>>,
  rules: [] as Array<Record<string, unknown>>,
  commands: [
    {
      id: 'cmd-1',
      command_type: 'POWER_OFF',
      command_status: 'ACKNOWLEDGED',
      command_payload: { reason: 'Target stop reached' },
      failure_reason: null,
      issued_at: '2026-12-03T12:00:00Z',
      acked_at: '2026-12-03T12:00:02Z',
    },
  ],
}));

const createMockClient = vi.hoisted(() => {
  return (state: {
    userId: string;
    configRow: Record<string, unknown>;
    schedules: Array<Record<string, unknown>>;
    rules: Array<Record<string, unknown>>;
    commands: Array<Record<string, unknown>>;
  }) => {
    const devRow = {
      id: DEV_UUID,
      owner_id: state.userId,
      device_identifier: 'sw_p16_01',
      device_name: 'Office Smart Switch',
      device_status: 'active',
      connection_status: 'online',
      relay_state: 'OFF',
      last_seen_at: new Date().toISOString(),
    };

    const chainFor = (singleData: unknown, listData: unknown[] = []) => {
      const node: Record<string, unknown> = {
        select: () => node,
        eq: () => node,
        is: () => node,
        in: () => node,
        order: () => node,
        limit: () => node,
        maybeSingle: async () => ({ data: singleData, error: null }),
        single: async () => ({ data: singleData, error: null }),
        then: (resolve: (val: { data: unknown[]; error: null }) => void) =>
          Promise.resolve({ data: listData, error: null }).then(resolve),
      };
      return node;
    };

    return {
      auth: {
        getUser: async () => ({
          data: { user: { id: state.userId, email: 'p16@example.com' } },
          error: null,
        }),
      },
      from: (table: string) => {
        if (table === 'devices') return chainFor(devRow, [devRow]);
        if (table === 'charging_configurations') {
          return {
            ...chainFor(state.configRow, [state.configRow]),
            update: () => chainFor(state.configRow),
            insert: (payload: Record<string, unknown>) => {
              state.configRow = {
                ...state.configRow,
                ...payload,
                configuration_version: Number(state.configRow.configuration_version ?? 0) + 1,
              };
              return chainFor(state.configRow);
            },
          };
        }
        if (table === 'charging_schedules') {
          return {
            ...chainFor(state.schedules[0] ?? null, state.schedules),
            update: (updates: Record<string, unknown>) =>
              chainFor({
                id: SCHED_UUID,
                device_id: DEV_UUID,
                owner_id: state.userId,
                schedule_name: 'Night Charge',
                start_time: '22:00',
                end_time: '06:00',
                timezone: 'UTC',
                repeat_days: [1, 2, 3, 4, 5],
                repeat_weekly: true,
                enabled: true,
                ...updates,
              }),
          };
        }
        if (table === 'automation_rules') {
          return {
            ...chainFor(state.rules[0] ?? null, state.rules),
            insert: (payload: Record<string, unknown>) =>
              chainFor({
                id: 'rule-new-1',
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
                ...payload,
              }),
          };
        }
        if (table === 'device_commands') return chainFor(null, state.commands);
        return chainFor(null, []);
      },
    };
  };
});

vi.mock('../src/config/supabase.js', () => ({
  isSupabaseConfigured: () => true,
  createSupabaseAdminClient: () => createMockClient(mockState),
  createSupabaseUserClient: () => createMockClient(mockState),
}));

vi.mock('../src/middleware/authenticate.js', () => ({
  authenticateUser: (req: { auth?: unknown }, _res: unknown, next: () => void) => {
    req.auth = {
      userId: mockState.userId,
      email: 'p16@example.com',
      role: 'user',
      supabase: createMockClient(mockState),
    };
    next();
  },
}));

import { createApp } from '../src/app.js';
import { resetEnvCacheForTests } from '../src/config/env.js';

function baseCtx(overrides: Partial<DeviceAutomationContext> = {}): DeviceAutomationContext {
  const nowIso = '2026-12-03T14:00:00.000Z';
  return {
    deviceId: DEV_UUID,
    deviceIdentifier: 'sw_p16_01',
    isOnline: true,
    confirmedRelayState: 'OFF',
    lastConfirmedCommandId: null,
    mode: AutomationMode.AUTO_SOC,
    thresholds: { startPercentage: 20, stopPercentage: 85 },
    previousDecision: 'OFF',
    telemetry: {
      percentage: 18,
      reportedAt: nowIso,
      source: 'phone_os_android',
    },
    schedules: [],
    manualOverride: null,
    duration: {
      status: DurationStatus.IDLE,
      durationMinutes: 60,
      startedAt: null,
      expiresAt: null,
      offDispatchedAt: null,
    },
    safety: {
      hardwareFault: false,
      safetyLocked: false,
      safetyLockReason: null,
      explicitSafetyShutdown: false,
    },
    configurationVersion: 1,
    appliedVersion: 1,
    syncStatus: SyncStatus.SYNCHRONIZED,
    staleTelemetryPolicy: 'PAUSE_AUTOMATION',
    nowMs: new Date(nowIso).getTime(),
    ...overrides,
  };
}

describe('Prompt 16 Smart Charging Automation & Scheduling Engine', () => {
  const app = createApp();

  beforeEach(() => {
    mockState.configRow.charging_mode = 'AUTO_SOC';
    mockState.configRow.stale_telemetry_policy = 'PAUSE_AUTOMATION';
    mockState.configRow.configuration_version = 2;
  });

  it('enforces start < stop threshold hysteresis and pauses safely when telemetry is stale or missing', () => {
    const startDecision = evaluateDeviceAutomation(
      baseCtx({ telemetry: { percentage: 18, reportedAt: '2026-12-03T14:00:00.000Z', source: 'phone_os_android' } })
    );
    expect(startDecision.desiredState).toBe('ON');
    expect(startDecision.winningRule).toBe(WinningRuleCategory.AUTO_THRESHOLD);

    const hysteresisKeepOn = evaluateDeviceAutomation(
      baseCtx({
        previousDecision: 'ON',
        telemetry: { percentage: 55, reportedAt: '2026-12-03T14:00:00.000Z', source: 'phone_os_android' },
      })
    );
    expect(hysteresisKeepOn.desiredState).toBe('ON');

    const stopDecision = evaluateDeviceAutomation(
      baseCtx({
        previousDecision: 'ON',
        telemetry: { percentage: 85, reportedAt: '2026-12-03T14:00:00.000Z', source: 'phone_os_android' },
      })
    );
    expect(stopDecision.desiredState).toBe('OFF');

    // Stale (>15m old) with PAUSE_AUTOMATION turns OFF and waits for battery telemetry
    const stalePaused = evaluateDeviceAutomation(
      baseCtx({
        previousDecision: 'ON',
        staleTelemetryPolicy: 'PAUSE_AUTOMATION',
        telemetry: { percentage: 40, reportedAt: '2026-12-03T13:30:00.000Z', source: 'phone_os_android' },
      })
    );
    expect(stalePaused.desiredState).toBe('OFF');
    expect(stalePaused.machineState).toBe(AutomationMachineState.WAITING_FOR_BATTERY_DATA);
    expect(stalePaused.telemetryFreshness).toBe(TelemetryFreshness.STALE);

    // Stale with KEEP_LAST_SAFE_STATE preserves safe decision, unless hardware safety blocks
    const staleKeepSafe = evaluateBatteryThreshold({
      thresholds: { startPercentage: 20, stopPercentage: 85 },
      previousDecision: 'ON',
      staleTelemetryPolicy: 'KEEP_LAST_SAFE_STATE',
      telemetry: { percentage: 40, reportedAt: '2026-12-03T13:30:00.000Z', source: 'phone_os_android' },
      nowMs: new Date('2026-12-03T14:00:00.000Z').getTime(),
    });
    expect(staleKeepSafe.canDecide).toBe(true);
    expect(staleKeepSafe.desiredState).toBe('ON');
  });

  it('honors PAUSED mode while keeping hardware safety locks higher priority than all overrides', () => {
    const paused = evaluateDeviceAutomation(
      baseCtx({ mode: AutomationMode.PAUSED })
    );
    expect(paused.desiredState).toBe('OFF');
    expect(paused.machineState).toBe(AutomationMachineState.PAUSED);

    const safetyBlocked = evaluateDeviceAutomation(
      baseCtx({
        mode: AutomationMode.PAUSED,
        manualOverride: {
          state: 'ON',
          policy: OverridePolicy.UNTIL_CANCELLED,
          startedAt: '2026-12-03T13:55:00.000Z',
          expiresAt: null,
          originatingUserId: 'user-p16',
          reason: 'User forced ON',
        },
        safety: {
          hardwareFault: false,
          safetyLocked: true,
          safetyLockReason: 'Thermal protection lock engaged',
          explicitSafetyShutdown: false,
        },
      })
    );
    expect(safetyBlocked.desiredState).toBe('OFF');
    expect(safetyBlocked.machineState).toBe(AutomationMachineState.SAFETY_LOCKED);
    expect(safetyBlocked.winningRule).toBe(WinningRuleCategory.HARDWARE_SAFETY_LOCK);
  });

  it('evaluates overnight schedules, timezone DST wall-clock, STOP_ONLY priority, and overlap conflicts', () => {
    const schedules: ScheduleDefinition[] = [
      {
        id: 's1',
        scheduleName: 'Overnight Charge',
        startTime: '22:00',
        endTime: '06:00',
        timezone: 'Asia/Kolkata',
        repeatDays: [4], // Thursday night -> Friday morning
        repeatWeekly: true,
        isOneTime: false,
        scheduledDate: null,
        scheduleAction: 'CHARGE_WINDOW',
        priority: 10,
        enabled: true,
      },
      {
        id: 's2',
        scheduleName: 'Peak Tariff Block',
        startTime: '23:00',
        endTime: '02:00',
        timezone: 'Asia/Kolkata',
        repeatDays: [4],
        repeatWeekly: true,
        isOneTime: false,
        scheduledDate: null,
        scheduleAction: 'STOP_ONLY',
        priority: 50,
        enabled: true,
      },
    ];

    const conflicts = detectScheduleConflicts(schedules);
    expect(conflicts.s1).toContain('s2');
    expect(conflicts.s2).toContain('s1');

    // 2026-12-03 is Thursday; 23:30 Asia/Kolkata = 18:00Z -> higher priority STOP_ONLY holds OFF
    const peakBlocked = evaluateSchedules(schedules, new Date('2026-12-03T18:00:00.000Z').getTime());
    expect(peakBlocked.isActive).toBe(false);
    expect(peakBlocked.activeSchedule?.id).toBe('s2');

    // 2026-12-04 03:30 Asia/Kolkata = 2026-12-03T22:00:00Z -> overnight continues past midnight
    const postMidnight = evaluateSchedules(schedules, new Date('2026-12-03T22:00:00.000Z').getTime());
    expect(postMidnight.isActive).toBe(true);
    expect(postMidnight.activeSchedule?.id).toBe('s1');
  });

  it('expires duration sessions automatically after configured deadline', () => {
    const active = evaluateDeviceAutomation(
      baseCtx({
        mode: AutomationMode.DURATION,
        duration: {
          status: DurationStatus.ACTIVE,
          durationMinutes: 45,
          startedAt: '2026-12-03T13:30:00.000Z',
          expiresAt: '2026-12-03T14:15:00.000Z',
          offDispatchedAt: null,
        },
        nowMs: new Date('2026-12-03T14:00:00.000Z').getTime(),
      })
    );
    expect(active.desiredState).toBe('ON');
    expect(active.machineState).toBe(AutomationMachineState.DURATION_ACTIVE);
    expect(active.durationExpired).toBe(false);

    const expired = evaluateDeviceAutomation(
      baseCtx({
        mode: AutomationMode.DURATION,
        duration: {
          status: DurationStatus.ACTIVE,
          durationMinutes: 45,
          startedAt: '2026-12-03T13:00:00.000Z',
          expiresAt: '2026-12-03T13:45:00.000Z',
          offDispatchedAt: null,
        },
        nowMs: new Date('2026-12-03T14:00:00.000Z').getTime(),
      })
    );
    expect(expired.desiredState).toBe('OFF');
    expect(expired.durationExpired).toBe(true);
  });

  it('serves normalized automation rule, PATCH schedule, custom rules, and history routes', async () => {
    process.env.DEVICE_COMMAND_HMAC_SECRET = 'test-smart-auto-hmac-secret-01';
    resetEnvCacheForTests();
    const getRes = await request(app)
      .get(`/api/devices/${DEV_UUID}/automation`)
      .set('Authorization', 'Bearer token');
    expect(getRes.status).toBe(200);
    expect(getRes.body.data.rule.mode).toBe('AUTO_SOC');
    expect(getRes.body.data.rule.staleTelemetryPolicy).toBe('PAUSE_AUTOMATION');

    const putPaused = await request(app)
      .put(`/api/devices/${DEV_UUID}/automation`)
      .set('Authorization', 'Bearer token')
      .send({
        charging_mode: 'PAUSED',
        start_percentage: 25,
        stop_percentage: 80,
        duration_minutes: 90,
        auto_revert_to_auto: true,
        stale_telemetry_policy: 'HOLD_OFF',
      });
    expect(putPaused.status).toBe(200);
    expect(putPaused.body.data.rule.mode).toBe('PAUSED');
    expect(putPaused.body.data.rule.staleTelemetryPolicy).toBe('HOLD_OFF');

    const patchSched = await request(app)
      .patch(`/api/devices/${DEV_UUID}/schedules/${SCHED_UUID}`)
      .set('Authorization', 'Bearer token')
      .send({ enabled: false, schedule_action: 'STOP_ONLY', priority: 35 });
    expect(patchSched.status).toBe(200);
    expect(patchSched.body.data.scheduleAction).toBe('STOP_ONLY');
    expect(patchSched.body.data.priority).toBe(35);

    const postRule = await request(app)
      .post(`/api/devices/${DEV_UUID}/automation/rules`)
      .set('Authorization', 'Bearer token')
      .send({
        rule_name: 'Low Battery Night Start',
        rule_type: 'low_battery_auto_start',
        trigger_condition: { thresholdPercent: 20 },
        action: { command: 'POWER_ON' },
        priority: 30,
        enabled: true,
      });
    expect(postRule.status).toBe(201);
    expect(postRule.body.data.ruleName).toBe('Low Battery Night Start');

    const histRes = await request(app)
      .get(`/api/devices/${DEV_UUID}/automation/history`)
      .set('Authorization', 'Bearer token');
    expect(histRes.status).toBe(200);
    expect(histRes.body.data[0].title).toContain('POWER_OFF');
    expect(histRes.body.data[0].outcome).toBe('SUCCESS');
  });
});
