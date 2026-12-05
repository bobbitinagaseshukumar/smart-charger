import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  ownerId: 'owner-p10-1',
  otherOwnerId: 'owner-p10-2',
  deviceId: '11111111-1111-4111-8111-111111111111',
  profileId1: '22222222-2222-4222-8222-222222222221',
  profileId2: '22222222-2222-4222-8222-222222222222',
  authUser: { id: 'owner-p10-1', email: 'owner10@example.com' } as { id: string; email: string } | null,
  devices: [] as Array<Record<string, unknown>>,
  configs: [] as Array<Record<string, unknown>>,
  rules: [] as Array<Record<string, unknown>>,
  executions: [] as Array<Record<string, unknown>>,
  schedules: [] as Array<Record<string, unknown>>,
  targetProfiles: [] as Array<Record<string, unknown>>,
  telemetryRows: [] as Array<Record<string, unknown>>,
  commands: [] as Array<Record<string, unknown>>,
  events: [] as Array<Record<string, unknown>>,
  faults: [] as Array<Record<string, unknown>>,
  notifications: [] as Array<Record<string, unknown>>,
  nextIdCounter: 1,
}));

vi.mock('../src/config/env.js', () => ({
  getEnv: () => ({
    NODE_ENV: 'test',
    DEVICE_COMMAND_HMAC_SECRET: 'prompt10-test-secret-key-0001',
    WORKER_BATCH_SIZE: 50,
    RATE_LIMIT_WINDOW_MS: 60_000,
    RATE_LIMIT_MAX_REQUESTS: 1000,
    AUTH_RATE_LIMIT_MAX: 1000,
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
        case 'charging_configurations':
          return state.configs;
        case 'automation_rules':
          return state.rules;
        case 'automation_rule_executions':
          return state.executions;
        case 'charging_schedules':
          return state.schedules;
        case 'target_device_profiles':
          return state.targetProfiles;
        case 'device_telemetry':
          return state.telemetryRows;
        case 'device_commands':
          return state.commands;
        case 'device_events':
          return state.events;
        case 'device_faults':
          return state.faults;
        case 'notifications':
          return state.notifications;
        default:
          return [];
      }
    };

    const runExec = () => {
      const col = getCollection();

      if (pendingInsert) {
        for (const item of pendingInsert) {
          if (table === 'automation_rule_executions' && item.rule_id && item.window_key) {
            const dup = col.find(
              (r) => r.rule_id === item.rule_id && r.window_key === item.window_key
            );
            if (dup) {
              return {
                data: null,
                error: { message: 'duplicate key value violates unique constraint uq_automation_rule_exec_window' },
              };
            }
          }
        }
        const inserted = pendingInsert.map((item) => {
          const row = {
            id: item.id ?? `33333333-3333-4333-8333-${String(state.nextIdCounter++).padStart(12, '0')}`,
            created_at: item.created_at ?? new Date().toISOString(),
            updated_at: item.updated_at ?? new Date().toISOString(),
            retry_count: item.retry_count ?? 0,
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
          Object.assign(m, pendingUpdate, { updated_at: new Date().toISOString() });
        }
        return { data: matched, error: null };
      }

      // Attach joined `devices` for worker query `automation_rules` -> `devices!inner`
      const hydrated = matched.map((row) => {
        if (table === 'automation_rules' && !row.devices) {
          const dev = state.devices.find((d) => d.id === row.device_id);
          return dev ? { ...row, devices: dev } : row;
        }
        return row;
      });
      return { data: hydrated, error: null };
    };

    const chain: Record<string, unknown> = {
      select: () => chain,
      eq: (col: string, val: unknown) => {
        filters.push((r) => r[col] === val);
        return chain;
      },
      neq: (col: string, val: unknown) => {
        filters.push((r) => r[col] !== val);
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
      not: (col: string, _op: string, val: unknown) => {
        filters.push((r) => r[col] !== val && r[col] !== undefined);
        return chain;
      },
      or: () => chain,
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
        if (res.error) return { data: null, error: res.error };
        const first = res.data?.[0] ?? null;
        return first
          ? { data: first, error: null }
          : { data: null, error: { message: 'Row not found' } };
      },
      maybeSingle: async () => {
        const res = runExec();
        if (res.error) return { data: null, error: res.error };
        return { data: res.data?.[0] ?? null, error: null };
      },
      then: (resolve: (val: { data: Array<Record<string, unknown>> | null; error: unknown }) => void) => {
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

import { createApp } from '../src/app.js';
import {
  evaluateCustomRuleSet,
  evaluateSingleCustomRule,
  type CustomAutomationRuleRecord,
} from '../src/modules/automation/engine/rule-evaluator.js';
import {
  detectMissedSchedules,
  evaluateSchedules,
  getNextScheduleRunIso,
} from '../src/modules/automation/engine/schedule.evaluator.js';
import { createDurationDeadline } from '../src/modules/automation/engine/duration.evaluator.js';
import { evaluateBatteryThreshold } from '../src/modules/automation/engine/threshold.evaluator.js';
import { processAutomationRules } from '../src/modules/automation/jobs/automation-rule.processor.js';
import { TelemetryFreshness } from '../src/modules/automation/domain/automation.enums.js';
import { notificationDispatcherService } from '../src/modules/notifications/services/notification-dispatcher.service.js';

const app = createApp();

describe('Prompt 10 — Advanced Automation Rules, Schedules & Smart Control', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    state.authUser = { id: state.ownerId, email: 'owner10@example.com' };
    state.nextIdCounter = 1;
    state.devices = [
      {
        id: state.deviceId,
        owner_id: state.ownerId,
        device_identifier: 'SS-P10-001',
        device_name: 'Studio PD Charger',
        connection_status: 'online',
        relay_state: 'OFF',
        target_device_kind: 'laptop',
        deleted_at: null,
      },
    ];
    state.configs = [
      {
        id: 'cfg-p10-1',
        device_id: state.deviceId,
        owner_id: state.ownerId,
        enabled: true,
        charging_mode: 'AUTO_SOC',
        start_percentage: 20,
        stop_percentage: 85,
        duration_minutes: 60,
        auto_revert_to_auto: true,
        configuration_version: 2,
        applied_version: 2,
        sync_status: 'SYNCHRONIZED',
        desired_charging_state: 'OFF',
        automation_state: 'OFF',
        safety_locked: false,
        safety_lock_reason: null,
        override_state: null,
        override_policy: null,
        override_started_at: null,
        override_expires_at: null,
        override_reason: null,
        duration_status: 'IDLE',
        duration_started_at: null,
        duration_expires_at: null,
        duration_off_dispatched_at: null,
        updated_at: new Date().toISOString(),
      },
    ];
    state.targetProfiles = [
      {
        id: state.profileId1,
        device_id: state.deviceId,
        owner_id: state.ownerId,
        display_name: 'Work Laptop',
        category: 'laptop',
        is_active: true,
      },
      {
        id: state.profileId2,
        device_id: state.deviceId,
        owner_id: state.otherOwnerId,
        display_name: 'Other User Device',
        category: 'tablet',
        is_active: false,
      },
    ];
    state.rules = [];
    state.executions = [];
    state.schedules = [];
    state.telemetryRows = [];
    state.commands = [];
    state.events = [];
    state.faults = [];
    state.notifications = [];
  });

  it('1. creates and persists a structured custom automation rule with target profile & timezone', async () => {
    const res = await request(app)
      .post(`/api/devices/${state.deviceId}/automation/rules`)
      .set('Authorization', 'Bearer token-10')
      .send({
        rule_name: 'Laptop Low Battery Start',
        description: 'Start charging when laptop battery hits 25%',
        target_profile_id: state.profileId1,
        rule_type: 'BATTERY_THRESHOLD',
        trigger_condition: { startPercentage: 25, stopPercentage: 85 },
        action: { command: 'POWER_ON' },
        priority: 40,
        timezone: 'America/New_York',
        execution_limits: { cooldownMinutes: 10, maxRetries: 2 },
        enabled: true,
      });

    expect(res.status).toBe(201);
    expect(res.body.data.ruleName).toBe('Laptop Low Battery Start');
    expect(res.body.data.targetProfileId).toBe(state.profileId1);
    expect(res.body.data.timezone).toBe('America/New_York');
    expect(res.body.data.priority).toBe(40);
  });

  it('2. rejects invalid thresholds, bad timezones, and safety-lock bypass attempts', async () => {
    const badRange = await request(app)
      .post(`/api/devices/${state.deviceId}/automation/rules`)
      .set('Authorization', 'Bearer token-10')
      .send({
        rule_name: 'Broken Threshold',
        rule_type: 'BATTERY_THRESHOLD',
        trigger_condition: { startPercentage: 85, stopPercentage: 80 },
        action: { command: 'POWER_ON' },
      });
    expect(badRange.status).toBe(400);

    const bypassAttempt = await request(app)
      .post(`/api/devices/${state.deviceId}/automation/rules`)
      .set('Authorization', 'Bearer token-10')
      .send({
        rule_name: 'Bypass Safety',
        rule_type: 'TEMPERATURE_GUARD',
        trigger_condition: { maxTempC: 60 },
        action: { command: 'POWER_ON', bypassSafetyLock: true },
      });
    expect(bypassAttempt.status).toBe(400);

    const badTz = await request(app)
      .post(`/api/devices/${state.deviceId}/automation/rules`)
      .set('Authorization', 'Bearer token-10')
      .send({
        rule_name: 'Bad Timezone',
        rule_type: 'TIME_BASED',
        trigger_condition: { startTime: '08:00', endTime: '10:00' },
        action: { command: 'POWER_ON' },
        timezone: 'Mars/Olympus',
      });
    expect(badTz.status).toBe(400);
  });

  it('3. evaluates active same-day and overnight schedules accurately', () => {
    const schedules = [
      {
        id: 'sch-1',
        scheduleName: 'Night Off-Peak',
        startTime: '22:00',
        endTime: '06:00',
        timezone: 'UTC',
        repeatDays: [1, 2, 3, 4, 5],
        repeatWeekly: true,
        isOneTime: false,
        scheduledDate: null,
        enabled: true,
      },
    ];
    // Tuesday 02:30 UTC (from Monday 22:00 overnight start)
    const tuesdayNight = Date.UTC(2026, 4, 5, 2, 30, 0);
    const out = evaluateSchedules(schedules, tuesdayNight);
    expect(out.isActive).toBe(true);
    expect(out.activeSchedule?.id).toBe('sch-1');

    // Tuesday 12:00 UTC outside window
    const tuesdayNoon = Date.UTC(2026, 4, 5, 12, 0, 0);
    expect(evaluateSchedules(schedules, tuesdayNoon).isActive).toBe(false);
  });

  it('4. calculates next schedule run across DST spring-forward skipped hour in America/New_York', () => {
    // 2026-03-08 is US DST spring forward: 02:00 jumps straight to 03:00
    const beforeSpringMs = Date.UTC(2026, 2, 8, 5, 0, 0); // 00:00 EST
    const nextIso = getNextScheduleRunIso(
      {
        id: 'dst-spring',
        scheduleName: 'Spring Gap',
        startTime: '02:30',
        endTime: '04:00',
        timezone: 'America/New_York',
        repeatDays: [0, 1, 2, 3, 4, 5, 6],
        repeatWeekly: true,
        isOneTime: false,
        scheduledDate: null,
        enabled: true,
      },
      beforeSpringMs
    );
    expect(nextIso).not.toBeNull();
    // 02:30 doesn't exist so first post-gap instant (03:00 EDT = 07:00Z) triggers cleanly
    expect(new Date(nextIso!).getUTCHours()).toBe(7);
  });

  it('5. detects missed schedules when controller/backend was offline during start time', () => {
    const nowMs = Date.UTC(2026, 4, 5, 10, 30, 0); // 10:30 UTC
    const missed = detectMissedSchedules(
      [
        {
          id: 'sch-miss-1',
          scheduleName: 'Morning Top-Up',
          startTime: '09:00',
          endTime: '11:00',
          timezone: 'UTC',
          repeatDays: [0, 1, 2, 3, 4, 5, 6],
          repeatWeekly: true,
          isOneTime: false,
          scheduledDate: null,
          enabled: true,
          lastTriggeredWindowKey: null,
        },
      ],
      nowMs - 3_600_000 * 3,
      nowMs
    );
    expect(missed).toHaveLength(1);
    expect(missed[0].scheduleId).toBe('sch-miss-1');
  });

  it('6. enforces timed duration boundaries deterministically', () => {
    const startMs = Date.UTC(2026, 4, 5, 12, 0, 0);
    const deadline = createDurationDeadline(90, startMs);
    expect(deadline.durationMinutes).toBe(90);
    expect(new Date(deadline.expiresAt!).getTime()).toBe(startMs + 90 * 60_000);
  });

  it('7. triggers battery threshold start, hysteresis hold, and stop from verified target telemetry', () => {
    const nowMs = Date.UTC(2026, 4, 5, 14, 0, 0);
    const freshLow = {
      percentage: 18,
      reportedAt: new Date(nowMs - 30_000).toISOString(),
      source: 'hardware_sensor',
    };
    const startEval = evaluateBatteryThreshold({
      thresholds: { startPercentage: 20, stopPercentage: 85 },
      previousDecision: 'OFF',
      telemetry: freshLow,
      nowMs,
    });
    expect(startEval.desiredState).toBe('ON');

    const hysteresisEval = evaluateBatteryThreshold({
      thresholds: { startPercentage: 20, stopPercentage: 85 },
      previousDecision: 'ON',
      telemetry: { ...freshLow, percentage: 55 },
      nowMs,
    });
    expect(hysteresisEval.desiredState).toBe('ON');

    const stopEval = evaluateBatteryThreshold({
      thresholds: { startPercentage: 20, stopPercentage: 85 },
      previousDecision: 'ON',
      telemetry: { ...freshLow, percentage: 86 },
      nowMs,
    });
    expect(stopEval.desiredState).toBe('OFF');
  });

  it('8. blocks battery threshold rules when target battery telemetry is unavailable or stale', () => {
    const rule: CustomAutomationRuleRecord = {
      id: 'rule-bat-1',
      deviceId: state.deviceId,
      ruleName: 'Target SOC Start',
      ruleType: 'BATTERY_THRESHOLD',
      triggerCondition: { startPercentage: 30, stopPercentage: 85 },
      action: { command: 'POWER_ON' },
      priority: 50,
      enabled: true,
    };

    const res = evaluateSingleCustomRule(rule, {
      deviceId: state.deviceId,
      isOnline: true,
      relayState: 'OFF',
      safetyLocked: false,
      hardwareFault: false,
      telemetry: {
        freshness: TelemetryFreshness.UNAVAILABLE,
        percentage: null,
        reportedAt: null,
        reason: 'Phone battery cannot represent target laptop.',
        source: null,
        sourceCategory: 'UNAVAILABLE',
      },
    });
    expect(res.matched).toBe(false);
    expect(res.blocked).toBe(true);
    expect(res.blockedReason).toContain('unavailable');
  });

  it('9. resolves rule priority and breaks equal-priority ON/OFF ties in favor of safety OFF', () => {
    const nowMs = Date.UTC(2026, 4, 5, 14, 0, 0);
    const rules: CustomAutomationRuleRecord[] = [
      {
        id: 'rule-a',
        deviceId: state.deviceId,
        ruleName: 'Turn ON at Low SoC',
        ruleType: 'BATTERY_THRESHOLD',
        triggerCondition: { startPercentage: 40, stopPercentage: 90 },
        action: { command: 'POWER_ON' },
        priority: 50,
        enabled: true,
      },
      {
        id: 'rule-b',
        deviceId: state.deviceId,
        ruleName: 'High Temp Cut Off',
        ruleType: 'TEMPERATURE_GUARD',
        triggerCondition: { maxTempC: 50 },
        action: { command: 'POWER_OFF' },
        priority: 50, // equal priority
        enabled: true,
      },
    ];

    const out = evaluateCustomRuleSet(rules, {
      deviceId: state.deviceId,
      isOnline: true,
      relayState: 'ON',
      safetyLocked: false,
      hardwareFault: false,
      chargerTempC: 54,
      telemetry: {
        freshness: TelemetryFreshness.FRESH,
        percentage: 25,
        reportedAt: new Date(nowMs - 10_000).toISOString(),
        reason: 'Fresh',
        source: 'hardware_sensor',
        sourceCategory: 'DEVICE_HARDWARE',
      },
      nowMs,
    });
    expect(out.selectedRule?.ruleId).toBe('rule-b');
    expect(out.desiredState).toBe('OFF');
  });

  it('10. prevents any custom POWER_ON rule from bypassing active hardware safety lock', () => {
    const out = evaluateCustomRuleSet(
      [
        {
          id: 'rule-high-prio',
          deviceId: state.deviceId,
          ruleName: 'Force Charge',
          ruleType: 'BATTERY_THRESHOLD',
          triggerCondition: { startPercentage: 90, stopPercentage: 100 },
          action: { command: 'POWER_ON' },
          priority: 100,
          enabled: true,
        },
      ],
      {
        deviceId: state.deviceId,
        isOnline: true,
        relayState: 'OFF',
        safetyLocked: true,
        safetyLockReason: 'Overcurrent protection tripped',
        hardwareFault: true,
        telemetry: {
          freshness: TelemetryFreshness.FRESH,
          percentage: 10,
          reportedAt: new Date().toISOString(),
          reason: 'Fresh',
          source: 'hardware_sensor',
          sourceCategory: 'DEVICE_HARDWARE',
        },
      }
    );
    expect(out.selectedRule).toBeNull();
    expect(out.blockedRules).toHaveLength(1);
    expect(out.blockedRules[0].blockedReason).toContain('Overcurrent');
  });

  it('11. manual override takes precedence and clearing it dispatches automation_resumed notification', async () => {
    vi.spyOn(notificationDispatcherService, 'dispatch').mockResolvedValue({
      deduplicated: false,
      notificationId: 'notif-resume-1',
      deliveries: [],
    });

    state.configs[0].override_state = 'OFF';
    state.configs[0].override_policy = 'UNTIL_CANCELLED';

    const clearRes = await request(app)
      .delete(`/api/devices/${state.deviceId}/automation/manual-override`)
      .set('Authorization', 'Bearer token-10');

    expect(clearRes.status).toBe(200);
    expect(clearRes.body.data.cleared).toBe(true);
    expect(state.configs[0].override_state).toBeNull();
    expect(notificationDispatcherService.dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ eventType: 'automation_resumed', deviceId: state.deviceId })
    );
  });

  it('12. edits, disables/enables, and archives rule while preserving past execution history', async () => {
    const createRes = await request(app)
      .post(`/api/devices/${state.deviceId}/automation/rules`)
      .set('Authorization', 'Bearer token-10')
      .send({
        rule_name: 'Archiveable Rule',
        rule_type: 'BATTERY_THRESHOLD',
        trigger_condition: { startPercentage: 20, stopPercentage: 80 },
        action: { command: 'POWER_ON' },
        priority: 30,
      });
    const ruleId = createRes.body.data.id as string;

    state.executions.push({
      id: 'exec-preserve-1',
      rule_id: ruleId,
      owner_id: state.ownerId,
      device_id: state.deviceId,
      rule_name: 'Archiveable Rule',
      rule_type: 'BATTERY_THRESHOLD',
      selected_action: 'POWER_ON',
      execution_result: 'EXECUTED',
      executed_at: new Date().toISOString(),
    });

    const patchRes = await request(app)
      .patch(`/api/automation/${ruleId}`)
      .set('Authorization', 'Bearer token-10')
      .send({ rule_name: 'Updated Rule Name', priority: 55 });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.ruleName).toBe('Updated Rule Name');

    const archRes = await request(app)
      .post(`/api/automation/${ruleId}/archive`)
      .set('Authorization', 'Bearer token-10');
    expect(archRes.status).toBe(200);
    expect(archRes.body.data.enabled).toBe(false);
    expect(archRes.body.data.archivedAt).not.toBeNull();

    const activeList = await request(app)
      .get(`/api/devices/${state.deviceId}/automation/rules`)
      .set('Authorization', 'Bearer token-10');
    expect(activeList.body.data).toHaveLength(0);

    const execHist = await request(app)
      .get(`/api/devices/${state.deviceId}/automation/rules/executions`)
      .set('Authorization', 'Bearer token-10');
    expect(execHist.status).toBe(200);
    expect(execHist.body.data).toHaveLength(1);
    expect(execHist.body.data[0].ruleId).toBe(ruleId);
  });

  it('13. prevents duplicate command execution via atomic DB window_key claim across worker passes', async () => {
    const nowMs = Date.UTC(2026, 4, 5, 16, 0, 0);
    state.rules.push({
      id: '44444444-4444-4444-8444-444444444441',
      owner_id: state.ownerId,
      device_id: state.deviceId,
      target_profile_id: state.profileId1,
      rule_name: 'Auto Start at 20%',
      rule_type: 'BATTERY_THRESHOLD',
      trigger_condition: { startPercentage: 25, stopPercentage: 85 },
      action: { command: 'POWER_ON' },
      priority: 60,
      enabled: true,
      retry_count: 0,
      execution_limits: { maxRetries: 3 },
    });
    state.telemetryRows.push({
      device_id: state.deviceId,
      battery_percentage: 15,
      source: 'hardware_sensor',
      reported_at: new Date(nowMs - 20_000).toISOString(),
      device_association_verified: true,
    });

    const dispatchMock = vi.fn().mockResolvedValue({
      commandId: 'cmd-p10-1',
      commandIdentifier: 'rule-cmd-1',
      status: 'SENT',
      transportUsed: 'WS',
    });

    const first = await processAutomationRules({ nowMs, dispatchCommand: dispatchMock });
    const second = await processAutomationRules({ nowMs: nowMs + 10_000, dispatchCommand: dispatchMock });

    expect(first.executed).toBe(1);
    expect(second.executed).toBe(0);
    expect(dispatchMock).toHaveBeenCalledTimes(1);
  });

  it('14. stops endless retries after maxRetries ceiling and notifies automation_execution_failed', async () => {
    const nowMs = Date.UTC(2026, 4, 5, 16, 0, 0);
    vi.spyOn(notificationDispatcherService, 'dispatch').mockResolvedValue({
      deduplicated: false,
      notificationId: 'notif-fail-1',
      deliveries: [],
    });

    state.rules.push({
      id: '44444444-4444-4444-8444-444444444442',
      owner_id: state.ownerId,
      device_id: state.deviceId,
      rule_name: 'Failing Rule',
      rule_type: 'BATTERY_THRESHOLD',
      trigger_condition: { startPercentage: 30, stopPercentage: 85 },
      action: { command: 'POWER_ON' },
      priority: 40,
      enabled: true,
      retry_count: 1,
      execution_limits: { maxRetries: 2 },
    });
    state.telemetryRows.push({
      device_id: state.deviceId,
      battery_percentage: 20,
      source: 'hardware_sensor',
      reported_at: new Date(nowMs - 15_000).toISOString(),
      device_association_verified: true,
    });

    const failingDispatch = vi.fn().mockRejectedValue(new Error('Controller timeout'));
    const pass1 = await processAutomationRules({ nowMs, dispatchCommand: failingDispatch });
    expect(pass1.errors).toBe(1);
    expect(state.rules[0].retry_count).toBe(2);
    expect(notificationDispatcherService.dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ eventType: 'automation_execution_failed' })
    );

    const pass2 = await processAutomationRules({
      nowMs: nowMs + 600_000,
      dispatchCommand: failingDispatch,
    });
    expect(pass2.skippedRetryCeiling).toBe(1);
    expect(failingDispatch).toHaveBeenCalledTimes(1);
  });

  it('15. blocks unauthorized cross-owner modification or access to automation rules', async () => {
    state.rules.push({
      id: '44444444-4444-4444-8444-444444444443',
      owner_id: state.ownerId,
      device_id: state.deviceId,
      rule_name: 'Owner 1 Rule',
      rule_type: 'BATTERY_THRESHOLD',
      trigger_condition: { startPercentage: 20, stopPercentage: 80 },
      action: { command: 'POWER_ON' },
      priority: 10,
      enabled: true,
    });

    state.authUser = { id: state.otherOwnerId, email: 'attacker@example.com' };
    const patchAttempt = await request(app)
      .patch('/api/automation/44444444-4444-4444-8444-444444444443')
      .set('Authorization', 'Bearer other-token')
      .send({ priority: 99 });
    expect(patchAttempt.status).toBe(404);
  });

  it('16. returns combined automation history including rule execution records', async () => {
    state.executions.push({
      id: 'exec-hist-1',
      rule_id: 'rule-h1',
      owner_id: state.ownerId,
      device_id: state.deviceId,
      rule_name: 'Night Rule',
      rule_type: 'TIME_BASED',
      selected_action: 'POWER_ON',
      execution_result: 'EXECUTED',
      hardware_ack_status: 'ACKNOWLEDGED',
      executed_at: new Date().toISOString(),
    });
    const res = await request(app)
      .get(`/api/devices/${state.deviceId}/automation/history`)
      .set('Authorization', 'Bearer token-10');
    expect(res.status).toBe(200);
    expect(res.body.data.some((e: { id: string }) => e.id === 'rex_exec-hist-1')).toBe(true);
  });

  it('17. suppresses rules scoped to an inactive or mismatched target device profile', () => {
    const rule: CustomAutomationRuleRecord = {
      id: 'rule-prof-mismatch',
      deviceId: state.deviceId,
      targetProfileId: state.profileId2,
      ruleName: 'Tablet Specific',
      ruleType: 'BATTERY_THRESHOLD',
      triggerCondition: { startPercentage: 30, stopPercentage: 80 },
      action: { command: 'POWER_ON' },
      priority: 80,
      enabled: true,
    };

    const out = evaluateSingleCustomRule(rule, {
      deviceId: state.deviceId,
      isOnline: true,
      relayState: 'OFF',
      safetyLocked: false,
      hardwareFault: false,
      activeTargetProfileId: state.profileId1,
      telemetry: {
        freshness: TelemetryFreshness.FRESH,
        percentage: 15,
        reportedAt: new Date().toISOString(),
        reason: 'Fresh',
        source: 'hardware_sensor',
        sourceCategory: 'DEVICE_HARDWARE',
      },
    });
    expect(out.matched).toBe(false);
    expect(out.blocked).toBe(true);
  });

  it('18. blocks premature rule re-execution during active cooldown window', () => {
    const nowMs = Date.UTC(2026, 4, 5, 18, 0, 0);
    const out = evaluateSingleCustomRule(
      {
        id: 'rule-cd-1',
        deviceId: state.deviceId,
        ruleName: 'Cooldown Rule',
        ruleType: 'BATTERY_THRESHOLD',
        triggerCondition: { startPercentage: 40, stopPercentage: 90 },
        action: { command: 'POWER_ON' },
        priority: 30,
        enabled: true,
        executionLimits: { cooldownMinutes: 20 },
        lastExecutedAt: new Date(nowMs - 5 * 60_000).toISOString(),
      },
      {
        deviceId: state.deviceId,
        isOnline: true,
        relayState: 'OFF',
        safetyLocked: false,
        hardwareFault: false,
        telemetry: {
          freshness: TelemetryFreshness.FRESH,
          percentage: 20,
          reportedAt: new Date(nowMs).toISOString(),
          reason: 'Fresh',
          source: 'hardware_sensor',
          sourceCategory: 'DEVICE_HARDWARE',
        },
        nowMs,
      }
    );
    expect(out.blocked).toBe(true);
    expect(out.blockedReason).toContain('Cooldown');
  });

  it('19. temperature guard custom rule triggers POWER_OFF even against high relay temp', () => {
    const out = evaluateCustomRuleSet(
      [
        {
          id: 'rule-temp-1',
          deviceId: state.deviceId,
          ruleName: 'Connector Thermal Cut',
          ruleType: 'TEMPERATURE_GUARD',
          triggerCondition: { maxTempC: 58 },
          action: { command: 'POWER_OFF' },
          priority: 95,
          enabled: true,
        },
      ],
      {
        deviceId: state.deviceId,
        isOnline: true,
        relayState: 'ON',
        safetyLocked: false,
        hardwareFault: false,
        connectorTempC: 61,
        telemetry: {
          freshness: TelemetryFreshness.UNAVAILABLE,
          percentage: null,
          reportedAt: null,
          reason: 'Unavailable',
          source: null,
          sourceCategory: 'UNAVAILABLE',
        },
      }
    );
    expect(out.selectedRule?.ruleId).toBe('rule-temp-1');
    expect(out.desiredState).toBe('OFF');
  });

  it('20. creates schedules returning nextRunAt and rejects unowned target_profile_id', async () => {
    const okRes = await request(app)
      .post(`/api/devices/${state.deviceId}/schedules`)
      .set('Authorization', 'Bearer token-10')
      .send({
        schedule_name: 'Morning Charge',
        start_time: '07:00',
        end_time: '09:00',
        timezone: 'UTC',
        target_profile_id: state.profileId1,
        repeat_days: [1, 2, 3, 4, 5],
        repeat_weekly: true,
        enabled: true,
      });
    expect(okRes.status).toBe(201);
    expect(okRes.body.data.nextRunAt).toBeTruthy();

    const deniedRes = await request(app)
      .post(`/api/devices/${state.deviceId}/schedules`)
      .set('Authorization', 'Bearer token-10')
      .send({
        schedule_name: 'Cross User Profile Schedule',
        start_time: '10:00',
        end_time: '12:00',
        timezone: 'UTC',
        target_profile_id: state.profileId2,
        repeat_days: [1],
        repeat_weekly: true,
        enabled: true,
      });
    expect(deniedRes.status).toBe(404);
  });
});
