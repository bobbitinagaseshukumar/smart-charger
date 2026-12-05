import { beforeEach, describe, expect, it, vi } from 'vitest';

const workerMocks = vi.hoisted(() => ({
  configs: [] as Array<Record<string, unknown>>,
  schedulesByDevice: new Map<string, Array<Record<string, unknown>>>(),
  telemetryByDevice: new Map<string, Record<string, unknown> | null>(),
  claimedWindowKeys: new Set<string>(),
  queryConfigsError: null as string | null,
  queryConfigsThrow: false,
  dispatchedCommands: [] as Array<Record<string, unknown>>,
  configUpdates: [] as Array<{ id: string; patch: Record<string, unknown> }>,
  deviceEvents: [] as Array<Record<string, unknown>>,
  notifications: [] as Array<Record<string, unknown>>,
}));

vi.mock('../../../config/env.js', () => ({
  getEnv: () => ({
    WORKER_BATCH_SIZE: 50,
    DEVICE_COMMAND_HMAC_SECRET: 'test-worker-hmac-secret',
  }),
}));

vi.mock('../../../config/supabase.js', () => ({
  createSupabaseAdminClient: () => ({
    from: (table: string) => {
      if (table === 'charging_configurations') {
        let eqMode: string | null = null;
        const chain: Record<string, unknown> = {
          select: () => chain,
          eq: (col: string, val: unknown) => {
            if (col === 'charging_mode') eqMode = String(val);
            return chain;
          },
          is: () => chain,
          limit: async () => {
            if (workerMocks.queryConfigsThrow) {
              throw new Error('Postgres connection dropped');
            }
            if (workerMocks.queryConfigsError) {
              return { data: null, error: { message: workerMocks.queryConfigsError } };
            }
            const filtered = eqMode
              ? workerMocks.configs.filter((c) => c.charging_mode === eqMode)
              : workerMocks.configs;
            return { data: filtered, error: null };
          },
        };
        return {
          ...chain,
          update: (patch: Record<string, unknown>) => {
            let targetId = '';
            let requiredDesired: string | null = null;
            const updChain: Record<string, unknown> = {
              eq: (col: string, val: unknown) => {
                if (col === 'id') targetId = String(val);
                if (col === 'desired_charging_state') requiredDesired = String(val);
                return updChain;
              },
              select: () => ({
                maybeSingle: async () => {
                  const row = workerMocks.configs.find((c) => c.id === targetId);
                  if (!row) return { data: null, error: null };
                  if (requiredDesired && row.desired_charging_state !== requiredDesired) {
                    return { data: null, error: null };
                  }
                  Object.assign(row, patch);
                  workerMocks.configUpdates.push({ id: targetId, patch });
                  return { data: { id: targetId }, error: null };
                },
              }),
              then: (resolve: (v: { error: null }) => void) => {
                const row = workerMocks.configs.find((c) => c.id === targetId);
                if (row && (!requiredDesired || row.desired_charging_state === requiredDesired)) {
                  Object.assign(row, patch);
                  workerMocks.configUpdates.push({ id: targetId, patch });
                }
                return Promise.resolve({ error: null }).then(resolve);
              },
            };
            return updChain;
          },
        };
      }

      if (table === 'charging_schedules') {
        let devId = '';
        let onlyEnabled = false;
        const selChain: Record<string, unknown> = {
          select: () => selChain,
          eq: (col: string, val: unknown) => {
            if (col === 'device_id') devId = String(val);
            if (col === 'enabled') onlyEnabled = Boolean(val);
            return selChain;
          },
          order: async () => {
            const list = workerMocks.schedulesByDevice.get(devId) ?? [];
            return {
              data: onlyEnabled ? list.filter((s) => Boolean(s.enabled)) : list,
              error: null,
            };
          },
        };
        return {
          ...selChain,
          update: (patch: Record<string, unknown>) => {
            let schedId = '';
            const updChain: Record<string, unknown> = {
              eq: (col: string, val: unknown) => {
                if (col === 'id') schedId = String(val);
                return updChain;
              },
              or: () => updChain,
              select: () => ({
                maybeSingle: async () => {
                  const winKey = String(patch.last_triggered_window_key ?? '');
                  const dedupKey = `${schedId}:${winKey}`;
                  if (workerMocks.claimedWindowKeys.has(dedupKey)) {
                    return { data: null, error: null };
                  }
                  workerMocks.claimedWindowKeys.add(dedupKey);
                  for (const list of workerMocks.schedulesByDevice.values()) {
                    const found = list.find((s) => s.id === schedId);
                    if (found) found.last_triggered_window_key = winKey;
                  }
                  return { data: { id: schedId }, error: null };
                },
              }),
            };
            return updChain;
          },
        };
      }

      if (table === 'device_telemetry') {
        let devId = '';
        const telChain: Record<string, unknown> = {
          select: () => telChain,
          eq: (col: string, val: unknown) => {
            if (col === 'device_id') devId = String(val);
            return telChain;
          },
          in: () => telChain,
          order: () => telChain,
          limit: () => telChain,
          maybeSingle: async () => ({
            data: workerMocks.telemetryByDevice.get(devId) ?? null,
            error: null,
          }),
        };
        return telChain;
      }

      if (table === 'device_events') {
        return {
          insert: async (ev: Record<string, unknown>) => {
            workerMocks.deviceEvents.push(ev);
            return { error: null };
          },
        };
      }

      return {};
    },
  }),
}));

vi.mock('../../notifications/services/notification-dispatcher.service.js', () => ({
  notificationDispatcherService: {
    dispatch: async (input: Record<string, unknown>) => {
      workerMocks.notifications.push(input);
      return { deduplicated: false };
    },
  },
}));

import { processScheduledCharging } from '../jobs/schedule.processor.js';
import { monitorStaleTelemetrySafety } from '../jobs/stale-telemetry.monitor.js';
import { UnifiedWorkerScheduler } from '../../../utils/workerScheduler.js';

describe('Background Automation Workers (Schedule, Stale Telemetry & Scheduler Lifecycle)', () => {
  beforeEach(() => {
    workerMocks.configs = [];
    workerMocks.schedulesByDevice.clear();
    workerMocks.telemetryByDevice.clear();
    workerMocks.claimedWindowKeys.clear();
    workerMocks.queryConfigsError = null;
    workerMocks.queryConfigsThrow = false;
    workerMocks.dispatchedCommands = [];
    workerMocks.configUpdates = [];
    workerMocks.deviceEvents = [];
    workerMocks.notifications = [];
  });

  const dispatchSpy = async (cmd: Record<string, unknown>) => {
    workerMocks.dispatchedCommands.push(cmd);
    return {
      commandId: `cmd_${workerMocks.dispatchedCommands.length}`,
      commandIdentifier: String(cmd.commandIdentifier),
      status: 'SENT' as const,
      transportUsed: 'websocket' as const,
    };
  };

  describe('Schedule Worker', () => {
    it('activates eligible recurring & timezone schedules once and prevents duplicate execution', async () => {
      // 2026-12-03 is Thursday. 23:00 Asia/Kolkata = 17:30 UTC
      const activeIstMs = new Date('2026-12-03T17:30:00.000Z').getTime();

      workerMocks.configs.push({
        id: 'cfg-s1',
        device_id: 'dev-s1',
        owner_id: 'owner-1',
        charging_mode: 'SCHEDULE',
        safety_locked: false,
        desired_charging_state: 'OFF',
        automation_state: 'WAITING_FOR_SCHEDULE',
        devices: {
          id: 'dev-s1',
          owner_id: 'owner-1',
          device_identifier: 'sw_sched_1',
          device_name: 'Night Charger',
          device_status: 'active',
          connection_status: 'online',
          relay_state: 'OFF',
          deleted_at: null,
        },
      });
      workerMocks.schedulesByDevice.set('dev-s1', [
        {
          id: 'sched-1111',
          schedule_name: 'Night Window',
          start_time: '22:00',
          end_time: '06:00',
          timezone: 'Asia/Kolkata',
          repeat_days: [4],
          repeat_weekly: true,
          is_one_time: false,
          scheduled_date: null,
          schedule_action: 'CHARGE_WINDOW',
          priority: 10,
          enabled: true,
          last_triggered_window_key: null,
        },
      ]);

      const firstRun = await processScheduledCharging({
        nowMs: activeIstMs,
        dispatchCommandFn: dispatchSpy,
      });
      expect(firstRun.activated).toBe(1);
      expect(workerMocks.dispatchedCommands).toHaveLength(1);
      expect(workerMocks.dispatchedCommands[0].commandType).toBe('POWER_ON');

      // Second tick during the same overnight window (Friday 02:00 IST = 2026-12-03T20:30Z) must NOT re-trigger
      const secondRun = await processScheduledCharging({
        nowMs: new Date('2026-12-03T20:30:00.000Z').getTime(),
        dispatchCommandFn: dispatchSpy,
      });
      expect(secondRun.activated).toBe(0);
      expect(workerMocks.dispatchedCommands).toHaveLength(1);
    });

    it('skips disabled schedules, avoids activating future schedules early, and enforces offline POWER_ON safety', async () => {
      const nowMs = new Date('2026-12-03T10:00:00.000Z').getTime(); // 10:00 UTC

      workerMocks.configs.push(
        {
          id: 'cfg-disabled',
          device_id: 'dev-disabled',
          owner_id: 'owner-1',
          charging_mode: 'SCHEDULE',
          safety_locked: false,
          desired_charging_state: 'OFF',
          devices: {
            id: 'dev-disabled',
            owner_id: 'owner-1',
            device_identifier: 'sw_disabled',
            device_status: 'active',
            connection_status: 'online',
            relay_state: 'OFF',
            deleted_at: null,
          },
        },
        {
          id: 'cfg-offline',
          device_id: 'dev-offline',
          owner_id: 'owner-1',
          charging_mode: 'SCHEDULE',
          safety_locked: false,
          desired_charging_state: 'OFF',
          devices: {
            id: 'dev-offline',
            owner_id: 'owner-1',
            device_identifier: 'sw_offline',
            device_status: 'active',
            connection_status: 'offline',
            relay_state: 'OFF',
            deleted_at: null,
          },
        }
      );

      workerMocks.schedulesByDevice.set('dev-disabled', [
        {
          id: 'sched-off',
          schedule_name: 'Disabled Now',
          start_time: '09:00',
          end_time: '12:00',
          timezone: 'UTC',
          repeat_days: [4],
          repeat_weekly: true,
          is_one_time: false,
          enabled: false,
        },
        {
          id: 'sched-future',
          schedule_name: 'Later Today',
          start_time: '14:00',
          end_time: '16:00',
          timezone: 'UTC',
          repeat_days: [4],
          repeat_weekly: true,
          is_one_time: false,
          enabled: true,
        },
      ]);

      workerMocks.schedulesByDevice.set('dev-offline', [
        {
          id: 'sched-offline-win',
          schedule_name: 'Offline Active',
          start_time: '09:00',
          end_time: '12:00',
          timezone: 'UTC',
          repeat_days: [4],
          repeat_weekly: true,
          is_one_time: false,
          enabled: true,
        },
      ]);

      const res = await processScheduledCharging({
        nowMs,
        dispatchCommandFn: dispatchSpy,
      });

      expect(res.activated).toBe(0);
      expect(res.skippedOffline).toBe(1);
      expect(workerMocks.dispatchedCommands).toHaveLength(0);
      expect(workerMocks.deviceEvents.some((e) => e.event_type === 'schedule_skipped_offline')).toBe(
        true
      );
    });

    it('handles database failures gracefully without crashing', async () => {
      workerMocks.queryConfigsError = 'timeout reading charging_configurations';
      const resErr = await processScheduledCharging({ dispatchCommandFn: dispatchSpy });
      expect(resErr.errors).toBe(1);

      workerMocks.queryConfigsError = null;
      workerMocks.queryConfigsThrow = true;
      const resThrow = await processScheduledCharging({ dispatchCommandFn: dispatchSpy });
      expect(resThrow.errors).toBe(1);
    });
  });

  describe('Stale Telemetry Safety Monitor', () => {
    const nowMs = new Date('2026-12-05T12:00:00.000Z').getTime();

    it('accepts fresh telemetry without issuing unnecessary safety cutoffs', async () => {
      workerMocks.configs.push({
        id: 'cfg-fresh',
        device_id: 'dev-fresh',
        owner_id: 'owner-1',
        charging_mode: 'AUTO_SOC',
        stale_telemetry_policy: 'PAUSE_AUTOMATION',
        desired_charging_state: 'ON',
        automation_state: 'ON',
        devices: {
          id: 'dev-fresh',
          owner_id: 'owner-1',
          device_identifier: 'sw_fresh',
          device_status: 'active',
          connection_status: 'online',
          relay_state: 'ON',
          deleted_at: null,
        },
      });
      workerMocks.telemetryByDevice.set('dev-fresh', {
        battery_percentage: 55,
        reported_at: new Date(nowMs - 2 * 60_000).toISOString(),
        source: 'phone_os_android',
      });

      const res = await monitorStaleTelemetrySafety({ nowMs, dispatchCommandFn: dispatchSpy });
      expect(res.freshCount).toBe(1);
      expect(res.safetyCutoffsRequested).toBe(0);
      expect(workerMocks.dispatchedCommands).toHaveLength(0);
    });

    it('applies stale telemetry policy cleanly, avoids duplicate OFF commands, and treats null battery safely', async () => {
      workerMocks.configs.push(
        {
          id: 'cfg-stale',
          device_id: 'dev-stale',
          owner_id: 'owner-1',
          charging_mode: 'AUTO_SOC',
          stale_telemetry_policy: 'PAUSE_AUTOMATION',
          desired_charging_state: 'ON',
          automation_state: 'ON',
          devices: {
            id: 'dev-stale',
            owner_id: 'owner-1',
            device_identifier: 'sw_stale',
            device_status: 'active',
            connection_status: 'online',
            relay_state: 'ON',
            deleted_at: null,
          },
        },
        {
          id: 'cfg-missing',
          device_id: 'dev-missing',
          owner_id: 'owner-1',
          charging_mode: 'AUTO_SOC',
          stale_telemetry_policy: 'HOLD_OFF',
          desired_charging_state: 'ON',
          automation_state: 'ON',
          devices: {
            id: 'dev-missing',
            owner_id: 'owner-1',
            device_identifier: 'sw_missing',
            device_status: 'active',
            connection_status: 'online',
            relay_state: 'ON',
            deleted_at: null,
          },
        },
        {
          id: 'cfg-keep',
          device_id: 'dev-keep',
          owner_id: 'owner-1',
          charging_mode: 'AUTO_SOC',
          stale_telemetry_policy: 'KEEP_LAST_SAFE_STATE',
          desired_charging_state: 'ON',
          automation_state: 'ON',
          devices: {
            id: 'dev-keep',
            owner_id: 'owner-1',
            device_identifier: 'sw_keep',
            device_status: 'active',
            connection_status: 'online',
            relay_state: 'ON',
            deleted_at: null,
          },
        }
      );

      workerMocks.telemetryByDevice.set('dev-stale', {
        battery_percentage: 42,
        reported_at: new Date(nowMs - 25 * 60_000).toISOString(),
        source: 'phone_os_android',
      });
      workerMocks.telemetryByDevice.set('dev-missing', {
        battery_percentage: null,
        reported_at: new Date(nowMs - 10_000).toISOString(),
        source: 'phone_os_ios',
      });
      workerMocks.telemetryByDevice.set('dev-keep', {
        battery_percentage: 45,
        reported_at: new Date(nowMs - 25 * 60_000).toISOString(),
        source: 'phone_os_android',
      });

      const first = await monitorStaleTelemetrySafety({ nowMs, dispatchCommandFn: dispatchSpy });
      expect(first.staleCount).toBe(2);
      expect(first.missingCount).toBe(1);
      expect(first.keptSafeStateCount).toBe(1);
      expect(first.safetyCutoffsRequested).toBe(2);
      expect(workerMocks.dispatchedCommands).toHaveLength(2);

      // Missing battery percentage must transition to WAITING_FOR_BATTERY_DATA, NEVER target completion
      const missingUpdate = workerMocks.configUpdates.find((u) => u.id === 'cfg-missing');
      expect(missingUpdate?.patch.automation_state).toBe('WAITING_FOR_BATTERY_DATA');
      expect(missingUpdate?.patch.desired_charging_state).toBe('OFF');

      // Subsequent sweep must NOT spam duplicate POWER_OFF commands when desired_charging_state is already OFF
      const second = await monitorStaleTelemetrySafety({
        nowMs: nowMs + 60_000,
        dispatchCommandFn: dispatchSpy,
      });
      expect(second.safetyCutoffsRequested).toBe(0);
      expect(workerMocks.dispatchedCommands).toHaveLength(2);
    });

    it('handles offline devices distinctly and survives database failures', async () => {
      workerMocks.configs.push({
        id: 'cfg-offdev',
        device_id: 'dev-offdev',
        owner_id: 'owner-1',
        charging_mode: 'AUTO_SOC',
        stale_telemetry_policy: 'PAUSE_AUTOMATION',
        desired_charging_state: 'ON',
        automation_state: 'ON',
        devices: {
          id: 'dev-offdev',
          owner_id: 'owner-1',
          device_identifier: 'sw_offdev',
          device_status: 'active',
          connection_status: 'offline',
          relay_state: 'ON',
          deleted_at: null,
        },
      });
      workerMocks.telemetryByDevice.set('dev-offdev', null);

      const res = await monitorStaleTelemetrySafety({ nowMs, dispatchCommandFn: dispatchSpy });
      expect(res.offlineDetected).toBe(1);
      const offUpdate = workerMocks.configUpdates.find((u) => u.id === 'cfg-offdev');
      expect(offUpdate?.patch.automation_state).toBe('DEVICE_OFFLINE');
      expect(
        workerMocks.deviceEvents.some((e) => e.event_type === 'stale_telemetry_device_offline')
      ).toBe(true);

      workerMocks.queryConfigsThrow = true;
      const errRes = await monitorStaleTelemetrySafety({ nowMs, dispatchCommandFn: dispatchSpy });
      expect(errRes.errors).toBe(1);
    });
  });

  describe('UnifiedWorkerScheduler', () => {
    it('prevents overlapping worker execution, isolates errors, and stops cleanly', async () => {
      let releaseSlowRun!: () => void;
      const slowBarrier = new Promise<void>((resolve) => {
        releaseSlowRun = resolve;
      });
      let scheduleInvocations = 0;

      const scheduler = new UnifiedWorkerScheduler({
        tickMs: 1000,
        jobs: [
          {
            key: 'schedule_sweep',
            intervalSeconds: 1,
            run: async () => {
              scheduleInvocations += 1;
              await slowBarrier;
            },
          },
          {
            key: 'stale_telemetry_sweep',
            intervalSeconds: 1,
            run: async () => {
              throw new Error('Isolated job error');
            },
          },
        ],
      });

      const baseMs = 1_700_000_000_000;
      const firstTick = scheduler.tickOnce(baseMs);
      expect(scheduler.getInFlightJobs()).toContain('schedule_sweep');

      // Second tick 2 seconds later while schedule_sweep is still running must NOT overlap
      await scheduler.tickOnce(baseMs + 2000);
      expect(scheduleInvocations).toBe(1);

      releaseSlowRun();
      await firstTick;
      expect(scheduler.getInFlightJobs()).toEqual([]);

      scheduler.start();
      scheduler.start(); // duplicate start ignored cleanly
      expect(scheduler.isRunning()).toBe(true);
      scheduler.stop();
      expect(scheduler.isRunning()).toBe(false);
    });
  });
});
