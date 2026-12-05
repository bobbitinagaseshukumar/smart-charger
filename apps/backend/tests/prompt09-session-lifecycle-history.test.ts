import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  hmacSecret: 'prompt09-test-hmac-secret-0001',
  ownerId: 'owner-p09-1',
  otherOwnerId: 'owner-p09-2',
  deviceId: '11111111-1111-4111-8111-111111111111',
  sessionId: '22222222-2222-4222-8222-222222222222',
  sessions: [] as Array<Record<string, unknown>>,
  targetProfiles: [] as Array<Record<string, unknown>>,
  telemetryRows: [] as Array<Record<string, unknown>>,
  faultRows: [] as Array<Record<string, unknown>>,
  eventRows: [] as Array<Record<string, unknown>>,
  commandRows: [] as Array<Record<string, unknown>>,
  notifications: [] as Array<Record<string, unknown>>,
  authUser: { id: 'owner-p09-1', email: 'owner09@example.com' } as { id: string; email: string } | null,
}));

vi.mock('../src/config/env.js', () => ({
  getEnv: () => ({
    NODE_ENV: 'test',
    DEVICE_COMMAND_HMAC_SECRET: state.hmacSecret,
    WORKER_BATCH_SIZE: 50,
    CORS_ALLOWED_ORIGINS: 'http://localhost:5173',
  }),
}));

vi.mock('../src/config/supabase.js', () => {
  const queryTable = (table: string) => {
    if (table === 'charging_sessions') {
      const filters: Array<(row: Record<string, unknown>) => boolean> = [];
      const chain: Record<string, unknown> = {
        select: () => chain,
        eq: (col: string, val: unknown) => {
          filters.push((r) => r[col] === val);
          return chain;
        },
        order: () => chain,
        limit: () => chain,
        range: async () => {
          const matched = state.sessions.filter((r) => filters.every((f) => f(r)));
          return { data: matched, count: matched.length, error: null };
        },
        maybeSingle: async () => {
          const matched = state.sessions.find((r) => filters.every((f) => f(r)));
          return { data: matched ?? null, error: null };
        },
        then: (res: (v: { data: Array<Record<string, unknown>>; error: null }) => void) => {
          const matched = state.sessions.filter((r) => filters.every((f) => f(r)));
          return Promise.resolve({ data: matched, error: null }).then(res);
        },
      };
      return {
        ...chain,
        insert: (row: Record<string, unknown>) => {
          const created = {
            id: `sess-${state.sessions.length + 1}`,
            ...row,
          };
          state.sessions.push(created);
          return {
            select: () => ({
              single: async () => ({ data: { id: created.id }, error: null }),
            }),
          };
        },
        update: (patch: Record<string, unknown>) => {
          const updFilters: Array<(row: Record<string, unknown>) => boolean> = [];
          const updChain: Record<string, unknown> = {
            eq: (col: string, val: unknown) => {
              updFilters.push((r) => r[col] === val);
              return updChain;
            },
            select: () => ({
              maybeSingle: async () => {
                const match = state.sessions.find((r) => updFilters.every((f) => f(r)));
                if (!match) return { data: null, error: null };
                Object.assign(match, patch);
                return { data: { id: match.id }, error: null };
              },
            }),
            then: (res: (v: { data: null; error: null }) => void) => {
              for (const row of state.sessions) {
                if (updFilters.every((f) => f(row))) {
                  Object.assign(row, patch);
                }
              }
              return Promise.resolve({ data: null, error: null }).then(res);
            },
          };
          return updChain;
        },
      };
    }

    if (table === 'target_device_profiles') {
      const filters: Array<(row: Record<string, unknown>) => boolean> = [];
      const chain: Record<string, unknown> = {
        select: () => chain,
        eq: (col: string, val: unknown) => {
          filters.push((r) => r[col] === val);
          return chain;
        },
        limit: () => chain,
        maybeSingle: async () => ({
          data: state.targetProfiles.find((r) => filters.every((f) => f(r))) ?? null,
          error: null,
        }),
      };
      return chain;
    }

    if (table === 'device_telemetry') {
      const filters: Array<(row: Record<string, unknown>) => boolean> = [];
      const chain: Record<string, unknown> = {
        select: () => chain,
        eq: (col: string, val: unknown) => {
          filters.push((r) => r[col] === val);
          return chain;
        },
        gte: (col: string, val: string) => {
          filters.push((r) => String(r[col] ?? '') >= val);
          return chain;
        },
        lte: (col: string, val: string) => {
          filters.push((r) => String(r[col] ?? '') <= val);
          return chain;
        },
        order: () => chain,
        limit: () => chain,
        then: (res: (v: { data: unknown[]; error: null }) => void) =>
          Promise.resolve({
            data: state.telemetryRows.filter((r) => filters.every((f) => f(r))),
            error: null,
          }).then(res),
      };
      return chain;
    }

    if (table === 'devices') {
      return {
        select: () => ({
          eq: () => ({
            is: () => ({
              maybeSingle: async () => ({
                data: {
                  id: state.deviceId,
                  owner_id: state.ownerId,
                  device_name: 'Studio Charger',
                  device_identifier: 'sw_p09_01',
                  relay_state: 'OFF',
                  connection_status: 'online',
                  firmware_version: '1.2.0',
                },
                error: null,
              }),
              then: (res: (v: { data: unknown[]; error: null }) => void) =>
                Promise.resolve({
                  data: [
                    {
                      id: state.deviceId,
                      device_name: 'Studio Charger',
                      device_identifier: 'sw_p09_01',
                    },
                  ],
                  error: null,
                }).then(res),
            }),
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  id: state.deviceId,
                  device_name: 'Studio Charger',
                  device_identifier: 'sw_p09_01',
                  relay_state: 'OFF',
                  connection_status: 'online',
                  firmware_version: '1.2.0',
                },
                error: null,
              }),
            }),
          }),
        }),
      };
    }

    if (table === 'device_faults') {
      const chain: Record<string, unknown> = {
        select: () => chain,
        eq: () => chain,
        gte: () => chain,
        lte: () => chain,
        order: () => chain,
        then: (res: (v: { data: unknown[]; error: null }) => void) =>
          Promise.resolve({ data: state.faultRows, error: null }).then(res),
      };
      return chain;
    }

    if (table === 'device_events') {
      const chain: Record<string, unknown> = {
        select: () => chain,
        eq: () => chain,
        gte: () => chain,
        lte: () => chain,
        order: () => chain,
        limit: async () => ({ data: state.eventRows, error: null }),
      };
      return chain;
    }

    if (table === 'device_commands') {
      const chain: Record<string, unknown> = {
        select: () => chain,
        eq: () => chain,
        in: () => chain,
        gte: () => chain,
        lte: () => chain,
        order: async () => ({ data: state.commandRows, error: null }),
      };
      return chain;
    }

    return {
      select: () => ({
        eq: () => ({
          eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }),
          maybeSingle: async () => ({ data: null, error: null }),
        }),
      }),
    };
  };

  return {
    isSupabaseConfigured: () => true,
    checkDatabaseConnectivity: vi.fn(async () => 'connected'),
    createSupabaseAdminClient: () => ({ from: queryTable }),
    createUserScopedSupabaseClient: () => ({
      auth: {
        getUser: async () =>
          state.authUser
            ? { data: { user: state.authUser }, error: null }
            : { data: { user: null }, error: new Error('Unauthorized') },
      },
      from: queryTable,
    }),
  };
});

vi.mock('../src/modules/notifications/services/notification-dispatcher.service.js', () => ({
  notificationDispatcherService: {
    dispatch: async (input: Record<string, unknown>) => {
      state.notifications.push(input);
      return { delivered: true };
    },
  },
}));

vi.mock('../src/modules/device-cloud/repositories/device-cloud.repository.js', () => ({
  deviceCloudRepository: {
    findDeviceWithCredentials: async () => ({
      device: {
        id: state.deviceId,
        owner_id: state.ownerId,
        device_identifier: 'sw_p09_01',
        connection_status: 'offline',
        firmware_version: '1.2.0',
        last_seen_at: '2026-12-05T15:00:00Z',
      },
    }),
    updateDeviceHeartbeatState: async () => undefined,
  },
}));

import { createApp } from '../src/app.js';
import { createSupabaseAdminClient } from '../src/config/supabase.js';
import { chargingSessionService } from '../src/modules/charging-history/services/charging-session.service.js';
import { sessionReconciliationService } from '../src/modules/charging-history/services/session-reconciliation.service.js';
import { chargingHistoryService } from '../src/modules/charging-history/services/charging-history.service.js';
import { computeSessionOverview } from '../src/modules/analytics/services/charging-statistics.service.js';
import { deviceHeartbeatService } from '../src/modules/device-cloud/services/device-heartbeat.service.js';
import { deviceReconciliationService } from '../src/modules/device-cloud/services/device-reconciliation.service.js';
import { recoverLifecycleAfterRestart } from '../src/modules/automation/engine/charging.state-machine.js';
import type { AuthenticatedUserContext } from '../src/types/express.js';

describe('Prompt 09: Charging Session Lifecycle, History & Detailed Reporting', () => {
  const app = createApp();

  const makeAuth = (userId = state.ownerId): AuthenticatedUserContext =>
    ({
      userId,
      email: 'owner09@example.com',
      supabase: {
        from: createSupabaseAdminClient().from,
      },
    }) as unknown as AuthenticatedUserContext;

  beforeEach(() => {
    vi.clearAllMocks();
    state.sessions = [];
    state.targetProfiles = [
      {
        id: 'prof-laptop-1',
        charger_device_id: state.deviceId,
        category: 'laptop',
        display_name: 'MacBook Pro 14',
        detected_protocol: 'USB_PD_3_0',
        negotiated_voltage_v: 20,
        negotiated_current_a: 3,
        negotiated_power_w: 60,
        start_percent: 25,
        stop_percent: 80,
        is_active: true,
      },
    ];
    state.telemetryRows = [];
    state.faultRows = [];
    state.eventRows = [];
    state.commandRows = [];
    state.notifications = [];
    state.authUser = { id: state.ownerId, email: 'owner09@example.com' };
  });

  it('1. creates charging session only upon confirmed hardware ON transition (with snapshot metadata)', async () => {
    expect(state.sessions).toHaveLength(0);
    const onOutcome = await chargingSessionService.handleConfirmedRelayTransition({
      deviceId: state.deviceId,
      ownerId: state.ownerId,
      previousState: 'OFF',
      newState: 'ON',
      triggerMode: 'duration',
      automationMode: 'DURATION',
      triggerLabel: 'user_duration_start',
      sourceEventId: 'cmd_on_1',
      commandId: 'cmd-uuid-on-1',
      requestedPowerW: 45,
      occurredAt: '2026-12-05T15:00:00Z',
    });
    expect(onOutcome.action).toBe('started');
    expect(state.sessions).toHaveLength(1);
    expect(state.sessions[0].session_status).toBe('active');
    expect(state.sessions[0].start_command_id).toBe('cmd-uuid-on-1');
  });

  it('2. closes charging session only on confirmed hardware OFF and persists energy, power, and temp stats', async () => {
    await chargingSessionService.handleConfirmedRelayTransition({
      deviceId: state.deviceId,
      ownerId: state.ownerId,
      previousState: 'OFF',
      newState: 'ON',
      triggerMode: 'manual',
      sourceEventId: 'cmd_on_2',
      occurredAt: '2026-12-05T15:00:00Z',
    });
    state.telemetryRows = [
      {
        device_id: state.deviceId,
        reported_at: '2026-12-05T15:01:00Z',
        voltage: 20,
        current: 2,
        calculated_power_w: 40,
        temperature: 41,
        connector_temperature_c: 43,
        source: 'hardware_sensor',
        measurement_valid: true,
      },
      {
        device_id: state.deviceId,
        reported_at: '2026-12-05T15:04:00Z',
        voltage: 20,
        current: 3,
        calculated_power_w: 60,
        temperature: 45,
        connector_temperature_c: 47,
        source: 'hardware_sensor',
        measurement_valid: true,
      },
    ];
    const offOutcome = await chargingSessionService.handleConfirmedRelayTransition({
      deviceId: state.deviceId,
      ownerId: state.ownerId,
      previousState: 'ON',
      newState: 'OFF',
      triggerMode: 'manual',
      stopReason: 'user_stopped',
      sourceEventId: 'cmd_off_2',
      commandId: 'cmd-uuid-off-2',
      occurredAt: '2026-12-05T15:05:00Z',
    });
    expect(offOutcome.action).toBe('closed');
    expect(state.sessions[0].session_status).toBe('completed');
    expect(state.sessions[0].duration_seconds).toBe(300);
    expect(state.sessions[0].peak_power_w).toBe(60);
    expect(state.sessions[0].average_power_w).toBe(50);
    expect(state.sessions[0].peak_connector_temperature_c).toBe(47);
    expect(state.sessions[0].stop_command_id).toBe('cmd-uuid-off-2');
  });

  it('3. deduplicates repeated ON acknowledgements and avoids creating multiple active sessions', async () => {
    const first = await chargingSessionService.handleConfirmedRelayTransition({
      deviceId: state.deviceId,
      ownerId: state.ownerId,
      previousState: 'OFF',
      newState: 'ON',
      sourceEventId: 'cmd_on_dup',
      occurredAt: '2026-12-05T15:00:00Z',
    });
    const replaySameEvent = await chargingSessionService.handleConfirmedRelayTransition({
      deviceId: state.deviceId,
      ownerId: state.ownerId,
      previousState: 'OFF',
      newState: 'ON',
      sourceEventId: 'cmd_on_dup',
      occurredAt: '2026-12-05T15:00:02Z',
    });
    const anotherOnWhileActive = await chargingSessionService.handleConfirmedRelayTransition({
      deviceId: state.deviceId,
      ownerId: state.ownerId,
      previousState: 'OFF',
      newState: 'ON',
      sourceEventId: 'cmd_on_second',
      occurredAt: '2026-12-05T15:00:05Z',
    });
    expect(first.action).toBe('started');
    expect(replaySameEvent.action).toBe('deduplicated');
    expect(anotherOnWhileActive.action).toBe('already_active');
    expect(state.sessions).toHaveLength(1);
  });

  it('4. ignores duplicate OFF acknowledgements without overwriting finalized session metadata', async () => {
    state.sessions.push({
      id: 'sess-closed-1',
      device_id: state.deviceId,
      owner_id: state.ownerId,
      started_at: '2026-12-05T14:00:00Z',
      stopped_at: '2026-12-05T14:30:00Z',
      session_status: 'completed',
      stop_reason: 'user_stopped',
    });
    const replayOff = await chargingSessionService.handleConfirmedRelayTransition({
      deviceId: state.deviceId,
      ownerId: state.ownerId,
      previousState: 'ON',
      newState: 'OFF',
      stopReason: 'safety_cutoff',
      sourceEventId: 'cmd_off_replay',
    });
    expect(replayOff.action).toBe('no_active_session');
    expect(state.sessions[0].stop_reason).toBe('user_stopped');
  });

  it('5. handles delayed OFF acknowledgement using confirmed hardware stop time accurately', async () => {
    state.sessions.push({
      id: 'sess-delayed-1',
      device_id: state.deviceId,
      owner_id: state.ownerId,
      started_at: '2026-12-05T15:00:00Z',
      session_status: 'active',
    });
    const out = await chargingSessionService.handleConfirmedRelayTransition({
      deviceId: state.deviceId,
      ownerId: state.ownerId,
      previousState: 'ON',
      newState: 'OFF',
      stopReason: 'duration_elapsed',
      sourceEventId: 'cmd_off_delayed',
      occurredAt: '2026-12-05T15:45:00Z',
    });
    expect(out.action).toBe('closed');
    expect(state.sessions[0].stopped_at).toBe('2026-12-05T15:45:00Z');
    expect(state.sessions[0].duration_seconds).toBe(2700);
  });

  it('6. never falsely closes an active session merely because controller disconnected without OFF confirmation', async () => {
    state.sessions.push({
      id: 'sess-online-1',
      device_id: state.deviceId,
      owner_id: state.ownerId,
      started_at: '2026-12-05T15:00:00Z',
      session_status: 'active',
    });
    const onCheck = await sessionReconciliationService.reconcileOpenSessions({
      deviceId: state.deviceId,
      reportedRelayState: 'ON',
    });
    expect(onCheck.reconciledCount).toBe(0);
    expect(state.sessions[0].session_status).toBe('active');
  });

  it('7. supports backend restart recovery for in-flight lifecycle & reconnect reconciliation', async () => {
    const recovered = recoverLifecycleAfterRestart({
      isOnline: true,
      relayState: 'ON',
      durationStatus: 'ACTIVE',
    });
    expect(recovered.lifecycleState).toBe('CHARGING');

    state.sessions.push({
      id: 'sess-reconcile-restart',
      device_id: state.deviceId,
      owner_id: state.ownerId,
      started_at: '2026-12-05T14:50:00Z',
      session_status: 'active',
    });
    const recon = await deviceReconciliationService.reconcileOnReconnect({
      deviceId: state.deviceId,
      deviceIdentifier: 'sw_p09_01',
      reportedRelayState: 'OFF',
      lastSeenAtIso: '2026-12-05T15:05:00Z',
    });
    expect(recon.reconciledSessionIds).toContain('sess-reconcile-restart');
    expect(state.sessions[0].session_status).toBe('interrupted');
    expect(state.sessions[0].stop_reason).toBe('controller_restart');
  });

  it('8. recovers open sessions safely when controller heartbeat reports OFF after reboot', async () => {
    state.sessions.push({
      id: 'sess-hb-reboot',
      device_id: state.deviceId,
      owner_id: state.ownerId,
      started_at: '2026-12-05T14:55:00Z',
      session_status: 'active',
    });
    await deviceHeartbeatService.processHeartbeat({
      device_identifier: 'sw_p09_01',
      firmware_version: '1.2.0',
      protocol_version: 1,
      uptime_seconds: 5,
      wifi_connected: true,
      cloud_connected: true,
      controller_health: 'ok',
      last_applied_automation_version: 1,
      actual_output_state: 'OFF',
      timestamp: '2026-12-05T15:10:00Z',
    });
    expect(state.sessions[0].session_status).toBe('interrupted');
    expect(state.sessions[0].ending_battery_percentage).toBeNull();
  });

  it('9. records unexpected relay OFF transitions as interrupted unexpected_off', async () => {
    state.sessions.push({
      id: 'sess-unexp-off',
      device_id: state.deviceId,
      owner_id: state.ownerId,
      started_at: '2026-12-05T15:00:00Z',
      session_status: 'active',
    });
    const res = await sessionReconciliationService.reconcileOpenSessions({
      deviceId: state.deviceId,
      reportedRelayState: 'OFF',
      reconnectedAtIso: '2026-12-05T15:20:00Z',
      reason: 'unexpected_off',
    });
    expect(res.reconciledCount).toBe(1);
    expect(state.sessions[0].stop_reason).toBe('unexpected_off');
    expect(state.sessions[0].session_status).toBe('interrupted');
  });

  it('10. closes safety shutdown FAULT events as interrupted with safety_cutoff reason', async () => {
    state.sessions.push({
      id: 'sess-fault-stop',
      device_id: state.deviceId,
      owner_id: state.ownerId,
      started_at: '2026-12-05T15:00:00Z',
      session_status: 'active',
    });
    const res = await chargingSessionService.handleConfirmedRelayTransition({
      deviceId: state.deviceId,
      ownerId: state.ownerId,
      previousState: 'ON',
      newState: 'FAULT',
      stopReason: 'safety_cutoff',
      sourceEventId: 'cmd_fault_off',
      occurredAt: '2026-12-05T15:12:00Z',
    });
    expect(res.action).toBe('closed');
    expect(state.sessions[0].session_status).toBe('interrupted');
    expect(state.sessions[0].stop_reason).toBe('safety_cutoff');
  });

  it('11. snapshots active target profile identity, category, and negotiated capabilities at session start', async () => {
    await chargingSessionService.handleConfirmedRelayTransition({
      deviceId: state.deviceId,
      ownerId: state.ownerId,
      previousState: 'OFF',
      newState: 'ON',
      sourceEventId: 'cmd_snap_1',
    });
    expect(state.sessions[0].target_profile_id).toBe('prof-laptop-1');
    expect(state.sessions[0].target_category_snapshot).toBe('laptop');
    expect(state.sessions[0].target_display_name_snapshot).toBe('MacBook Pro 14');
    expect(state.sessions[0].negotiated_power_w).toBe(60);
  });

  it('12. isolates session electrical telemetry and excludes mismatched target_profile_id samples', async () => {
    state.sessions.push({
      id: state.sessionId,
      device_id: state.deviceId,
      owner_id: state.ownerId,
      target_profile_id: 'prof-laptop-1',
      target_category_snapshot: 'laptop',
      target_display_name_snapshot: 'MacBook Pro 14',
      started_at: '2026-12-05T15:00:00Z',
      stopped_at: '2026-12-05T15:10:00Z',
      session_status: 'completed',
    });
    state.telemetryRows = [
      {
        device_id: state.deviceId,
        reported_at: '2026-12-05T15:02:00Z',
        voltage: 20,
        current: 2.5,
        temperature: 40,
        target_profile_id: 'prof-laptop-1',
        charging_session_id: state.sessionId,
        measurement_valid: true,
      },
      {
        device_id: state.deviceId,
        // Leaked sample from previous target device -> must be excluded
        reported_at: '2026-12-05T15:03:00Z',
        voltage: 5,
        current: 1,
        temperature: 30,
        target_profile_id: 'prof-old-earbuds',
        charging_session_id: state.sessionId,
        measurement_valid: true,
      },
    ];
    const detail = await chargingHistoryService.getSessionDetail(
      makeAuth(),
      state.deviceId,
      state.sessionId
    );
    expect(detail.electrical.samples).toHaveLength(1);
    expect(detail.electrical.samples[0].powerW).toBe(50);
  });

  it('13. computes per-target-device, per-category energy, peak/avg power, and telemetry coverage stats', () => {
    const overview = computeSessionOverview(
      [{ id: state.deviceId, device_name: 'Studio Charger', connection_status: 'online', last_seen_at: '2026-12-05T15:00:00Z' }],
      [
        {
          id: 's1',
          device_id: state.deviceId,
          started_at: '2026-12-05T10:00:00Z',
          stopped_at: '2026-12-05T10:30:00Z',
          duration_seconds: 1800,
          trigger_mode: 'duration',
          session_status: 'completed',
          stop_reason: 'duration_elapsed',
          estimated_energy_wh: 22.5,
          peak_power_w: 60,
          average_power_w: 45,
          target_profile_id: 'p1',
          target_category_snapshot: 'laptop',
          target_display_name_snapshot: 'MacBook Pro',
          incomplete_telemetry: false,
        },
        {
          id: 's2',
          device_id: state.deviceId,
          started_at: '2026-12-05T12:00:00Z',
          stopped_at: '2026-12-05T12:15:00Z',
          duration_seconds: 900,
          trigger_mode: 'manual',
          session_status: 'interrupted',
          stop_reason: 'safety_cutoff',
          estimated_energy_wh: null,
          peak_power_w: null,
          average_power_w: null,
          target_profile_id: 'p2',
          target_category_snapshot: 'earbuds',
          target_display_name_snapshot: 'Earbuds Case',
          incomplete_telemetry: true,
        },
      ],
      { ratePerKwh: 0.2, currency: 'USD', faultCount: 1 }
    );
    expect(overview.peakObservedPowerW).toBe(60);
    expect(overview.averageObservedPowerW).toBe(45);
    expect(overview.safetyShutdownCount).toBe(1);
    expect(overview.telemetryCoveragePercent).toBe(50);
    expect(overview.perTargetDeviceBreakdown).toHaveLength(2);
    expect(overview.perCategoryEnergyBreakdown.find((c) => c.category === 'laptop')?.totalEnergyWh).toBe(22.5);
  });

  it('14. marks incomplete_telemetry when closing a session without hardware electrical samples', async () => {
    state.sessions.push({
      id: 'sess-no-tel',
      device_id: state.deviceId,
      owner_id: state.ownerId,
      started_at: '2026-12-05T15:00:00Z',
      session_status: 'active',
    });
    const out = await chargingSessionService.handleConfirmedRelayTransition({
      deviceId: state.deviceId,
      ownerId: state.ownerId,
      previousState: 'ON',
      newState: 'OFF',
      stopReason: 'user_stopped',
      sourceEventId: 'cmd_no_tel_off',
      occurredAt: '2026-12-05T15:10:00Z',
    });
    expect(out.action).toBe('closed');
    expect(state.sessions[0].incomplete_telemetry).toBe(true);
    expect(state.sessions[0].estimated_energy_wh).toBeNull();
  });

  it('15. preserves historical target identity snapshots when a target profile is archived or deleted', async () => {
    state.targetProfiles = []; // Target profile archived / no longer active
    state.sessions.push({
      id: state.sessionId,
      device_id: state.deviceId,
      owner_id: state.ownerId,
      target_profile_id: 'prof-archived-7',
      target_category_snapshot: 'tablet',
      target_display_name_snapshot: 'Old iPad Air (Archived)',
      started_at: '2026-12-01T10:00:00Z',
      stopped_at: '2026-12-01T11:00:00Z',
      duration_seconds: 3600,
      trigger_mode: 'manual',
      session_status: 'completed',
      estimated_energy_wh: 18.2,
    });
    const listRes = await chargingHistoryService.listDeviceSessions(makeAuth(), state.deviceId, {});
    expect(listRes.items).toHaveLength(1);
    expect(listRes.items[0].targetDisplayName).toBe('Old iPad Air (Archived)');
    expect(listRes.items[0].targetCategory).toBe('tablet');
  });

  it('19. keeps archived target profile detail inspectable via getSessionDetail without deleting records', async () => {
    state.targetProfiles = [];
    state.sessions.push({
      id: state.sessionId,
      device_id: state.deviceId,
      owner_id: state.ownerId,
      target_profile_id: 'prof-archived-7',
      target_category_snapshot: 'tablet',
      target_display_name_snapshot: 'Old iPad Air (Archived)',
      started_at: '2026-12-01T10:00:00Z',
      stopped_at: '2026-12-01T11:00:00Z',
      duration_seconds: 3600,
      trigger_mode: 'manual',
      session_status: 'completed',
      estimated_energy_wh: 18.2,
    });
    const detail = await chargingHistoryService.getSessionDetail(
      makeAuth(),
      state.deviceId,
      state.sessionId
    );
    expect(detail.session.targetDisplayName).toBe('Old iPad Air (Archived)');
    expect(detail.session.targetProfileId).toBe('prof-archived-7');
  });

  it('16. enforces owner authorization on history routes and detail lookups', async () => {
    state.authUser = null;
    const httpUnauth = await request(app).get('/api/analytics/sessions');
    expect(httpUnauth.status).toBe(401);

    state.sessions.push({
      id: state.sessionId,
      device_id: state.deviceId,
      owner_id: state.ownerId,
      started_at: '2026-12-05T15:00:00Z',
      session_status: 'completed',
    });
    await expect(
      chargingHistoryService.getSessionDetail(makeAuth(state.otherOwnerId), state.deviceId, state.sessionId)
    ).rejects.toMatchObject({ statusCode: 404, code: 'SESSION_NOT_FOUND' });
  });

  it('17. supports filtered, searched, and paginated history queries cleanly', async () => {
    state.sessions.push(
      {
        id: 'sess-filter-1',
        device_id: state.deviceId,
        owner_id: state.ownerId,
        target_profile_id: 'p1',
        target_category_snapshot: 'laptop',
        target_display_name_snapshot: 'Work MacBook',
        started_at: '2026-12-05T10:00:00Z',
        trigger_mode: 'duration',
        session_status: 'completed',
        stop_reason: 'duration_elapsed',
      },
      {
        id: 'sess-filter-2',
        device_id: state.deviceId,
        owner_id: state.ownerId,
        target_profile_id: 'p2',
        target_category_snapshot: 'smartphone',
        target_display_name_snapshot: 'Pixel Phone',
        started_at: '2026-12-05T12:00:00Z',
        trigger_mode: 'manual',
        session_status: 'interrupted',
        stop_reason: 'user_stopped',
      }
    );
    const filtered = await chargingHistoryService.listDeviceSessions(makeAuth(), undefined, {
      category: 'laptop',
      search: 'macbook',
      page: '1',
      limit: '10',
    });
    expect(filtered.items).toHaveLength(1);
    expect(filtered.items[0].id).toBe('sess-filter-1');
  });

  it('18. returns linked command audit, faults, and device events in session timeline', async () => {
    state.sessions.push({
      id: state.sessionId,
      device_id: state.deviceId,
      owner_id: state.ownerId,
      started_at: '2026-12-05T15:00:00Z',
      stopped_at: '2026-12-05T15:10:00Z',
      session_status: 'interrupted',
      stop_reason: 'safety_cutoff',
    });
    state.faultRows = [
      { id: 'f1', fault_code: 'OVER_TEMP', description: 'Critical 70C cutoff', detected_at: '2026-12-05T15:09:00Z' },
    ];
    state.eventRows = [
      { id: 'e1', event_type: 'safety_shutdown', summary: 'Thermal cutoff', created_at: '2026-12-05T15:09:01Z' },
    ];
    state.commandRows = [
      { id: 'c1', command_type: 'POWER_ON', command_status: 'EXECUTED', issued_at: '2026-12-05T15:00:00Z', acked_at: '2026-12-05T15:00:01Z' },
      { id: 'c2', command_type: 'POWER_OFF', command_status: 'EXECUTED', issued_at: '2026-12-05T15:09:00Z', acked_at: '2026-12-05T15:09:01Z' },
    ];
    const detail = await chargingHistoryService.getSessionDetail(
      makeAuth(),
      state.deviceId,
      state.sessionId
    );
    expect(detail.faults).toHaveLength(1);
    expect(detail.events).toHaveLength(1);
    expect(detail.automation.startCommand?.id).toBe('c1');
    expect(detail.automation.stopCommand?.id).toBe('c2');
  });

  it('20. performs idempotent reconciliation when called multiple times', async () => {
    state.sessions.push({
      id: 'sess-idem-1',
      device_id: state.deviceId,
      owner_id: state.ownerId,
      started_at: '2026-12-05T15:00:00Z',
      session_status: 'active',
    });
    const first = await sessionReconciliationService.reconcileOpenSessions({
      deviceId: state.deviceId,
      reportedRelayState: 'OFF',
      reconnectedAtIso: '2026-12-05T15:30:00Z',
    });
    const second = await sessionReconciliationService.reconcileOpenSessions({
      deviceId: state.deviceId,
      reportedRelayState: 'OFF',
      reconnectedAtIso: '2026-12-05T15:35:00Z',
    });
    expect(first.reconciledCount).toBe(1);
    expect(second.reconciledCount).toBe(0);
    expect(state.sessions[0].stopped_at).toBe('2026-12-05T15:30:00.000Z');
  });
});
