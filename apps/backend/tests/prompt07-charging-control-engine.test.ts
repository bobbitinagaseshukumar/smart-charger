import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  hmacSecret: 'prompt07-test-hmac-secret-0001',
  deviceRow: {
    id: 'dev-p07-1',
    owner_id: 'owner-p07-1',
    device_identifier: 'sw_p07_01',
    connection_status: 'online',
    device_status: 'active',
    relay_state: 'OFF',
    connector_type: 'USB_C',
    detected_protocol: 'USB_PD_3_0',
    negotiated_voltage_v: 9,
    negotiated_current_a: 3,
    negotiated_power_w: 27,
    charger_max_power_w: 65,
    cable_max_power_w: 60,
    device_max_power_w: 45,
  } as Record<string, unknown>,
  configRow: {
    id: 'cfg-p07-1',
    device_id: 'dev-p07-1',
    owner_id: 'owner-p07-1',
    charging_mode: 'AUTO_SOC',
    start_percentage: 20,
    stop_percentage: 85,
    duration_minutes: 30,
    auto_revert_to_auto: true,
    enabled: true,
    safety_locked: false,
    safety_lock_reason: null as string | null,
    duration_status: 'IDLE',
    duration_expires_at: null as string | null,
  } as Record<string, unknown> | null,
  commands: [] as Array<Record<string, unknown>>,
  notifications: [] as Array<Record<string, unknown>>,
  wsEvents: [] as Array<Record<string, unknown>>,
  sessionCalls: [] as Array<Record<string, unknown>>,
  wsTransportResult: true,
}));

vi.mock('../src/config/env.js', () => ({
  getEnv: () => ({
    NODE_ENV: 'test',
    DEVICE_COMMAND_HMAC_SECRET: state.hmacSecret,
    WORKER_BATCH_SIZE: 50,
  }),
}));

vi.mock('../src/config/supabase.js', () => ({
  createSupabaseAdminClient: () => ({
    from: (table: string) => {
      if (table === 'devices') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                is: () => ({
                  maybeSingle: async () => ({ data: state.deviceRow, error: null }),
                }),
              }),
            }),
          }),
          update: () => ({
            eq: async () => ({ error: null }),
          }),
        };
      }
      if (table === 'charging_configurations') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: state.configRow, error: null }),
              }),
            }),
          }),
        };
      }
      if (table === 'device_commands') {
        let eqIdentifier: string | null = null;
        let eqId: string | null = null;
        let inStatuses: string[] | null = null;
        let ltExpires: string | null = null;
        const selectChain: Record<string, unknown> = {
          eq: (col: string, val: unknown) => {
            if (col === 'command_identifier') eqIdentifier = String(val);
            if (col === 'id') eqId = String(val);
            return selectChain;
          },
          in: (_col: string, vals: string[]) => {
            inStatuses = vals;
            return selectChain;
          },
          lt: (_col: string, val: string) => {
            ltExpires = val;
            return selectChain;
          },
          limit: async () => {
            const matches = state.commands.filter((c) => {
              const statusOk = !inStatuses || inStatuses.includes(String(c.command_status));
              const expOk =
                !ltExpires ||
                (typeof c.expires_at === 'string' && String(c.expires_at) < ltExpires);
              return statusOk && expOk;
            });
            return { data: matches, error: null };
          },
          maybeSingle: async () => {
            const match = state.commands.find(
              (c) =>
                (eqIdentifier && c.command_identifier === eqIdentifier) ||
                (eqId && c.id === eqId)
            );
            return { data: match ?? null, error: null };
          },
        };
        return {
          select: () => selectChain,
          insert: (row: Record<string, unknown>) => {
            const created = { id: `cmd-${state.commands.length + 1}`, ...row };
            state.commands.push(created);
            return {
              select: () => ({
                single: async () => ({ data: { id: created.id }, error: null }),
              }),
            };
          },
          update: (patch: Record<string, unknown>) => {
            let targetId: string | null = null;
            const updChain: Record<string, unknown> = {
              eq: (col: string, val: unknown) => {
                if (col === 'id') targetId = String(val);
                return updChain;
              },
              in: () => updChain,
              select: () => ({
                maybeSingle: async () => {
                  const row = state.commands.find((c) => c.id === targetId);
                  if (!row) return { data: null, error: null };
                  Object.assign(row, patch);
                  return { data: { id: row.id }, error: null };
                },
              }),
              then: (resolve: (v: { error: null }) => void) => {
                const row = state.commands.find((c) => c.id === targetId);
                if (row) Object.assign(row, patch);
                return Promise.resolve({ error: null }).then(resolve);
              },
            };
            return updChain;
          },
        };
      }
      if (table === 'device_events') {
        return { insert: async () => ({ error: null }) };
      }
      return {};
    },
  }),
}));

vi.mock('../src/modules/device-cloud/transports/websocket.transport.js', () => ({
  websocketCloudTransport: {
    sendToDevice: async () => state.wsTransportResult,
  },
}));

vi.mock('../src/modules/device-cloud/transports/mqtt.transport.js', () => ({
  mqttCloudTransport: {
    sendToDevice: async () => false,
  },
}));

vi.mock('../src/integrations/websocket/websocket.server.js', () => ({
  websocketGateway: {
    emitToUser: (_userId: string, event: Record<string, unknown>) => {
      state.wsEvents.push(event);
    },
  },
}));

vi.mock('../src/modules/notifications/services/notification-dispatcher.service.js', () => ({
  notificationDispatcherService: {
    dispatch: async (input: Record<string, unknown>) => {
      state.notifications.push(input);
      return { delivered: true };
    },
  },
}));

vi.mock('../src/modules/charging-history/services/charging-session.service.js', () => ({
  chargingSessionService: {
    handleConfirmedRelayTransition: async (input: Record<string, unknown>) => {
      state.sessionCalls.push(input);
      return { action: input.newState === 'ON' ? 'session_opened' : 'session_closed' };
    },
  },
}));

import {
  deriveChargingLifecycleState,
  recoverLifecycleAfterRestart,
  transitionChargingLifecycleState,
  validateChargingStateTransition,
} from '../src/modules/automation/engine/charging.state-machine.js';
import { evaluateDeviceAutomation } from '../src/modules/automation/engine/automation.engine.js';
import { evaluateDurationSession } from '../src/modules/automation/engine/duration.evaluator.js';
import { evaluateSchedules } from '../src/modules/automation/engine/schedule.evaluator.js';
import { evaluateBatteryThreshold } from '../src/modules/automation/engine/threshold.evaluator.js';
import {
  AutomationMode,
  DurationStatus,
  SyncStatus,
  TelemetryFreshness,
} from '../src/modules/automation/domain/automation.enums.js';
import { evaluateChargingPowerLimits } from '../src/modules/device-cloud/services/power-validation.service.js';
import { deviceCommandDeliveryService } from '../src/modules/device-cloud/services/device-command-delivery.service.js';
import { targetProfileService } from '../src/services/target-profile.service.js';
import { ApiError } from '../src/utils/ApiError.js';
import type { AuthenticatedUserContext } from '../src/types/express.js';

describe('Prompt 07: Universal Charging Control Engine & Safe Power Management', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.deviceRow = {
      id: 'dev-p07-1',
      owner_id: 'owner-p07-1',
      device_identifier: 'sw_p07_01',
      connection_status: 'online',
      device_status: 'active',
      relay_state: 'OFF',
      connector_type: 'USB_C',
      detected_protocol: 'USB_PD_3_0',
      negotiated_voltage_v: 9,
      negotiated_current_a: 3,
      negotiated_power_w: 27,
      charger_max_power_w: 65,
      cable_max_power_w: 60,
      device_max_power_w: 45,
    };
    state.configRow = {
      id: 'cfg-p07-1',
      device_id: 'dev-p07-1',
      owner_id: 'owner-p07-1',
      charging_mode: 'AUTO_SOC',
      start_percentage: 20,
      stop_percentage: 85,
      duration_minutes: 30,
      auto_revert_to_auto: true,
      enabled: true,
      safety_locked: false,
      safety_lock_reason: null,
      duration_status: 'IDLE',
      duration_expires_at: null,
    };
    state.commands = [];
    state.notifications = [];
    state.wsEvents = [];
    state.sessionCalls = [];
    state.wsTransportResult = true;
  });

  it('1. validates permitted charging lifecycle transitions across full charge cycle', () => {
    let cur = transitionChargingLifecycleState('IDLE', 'READY');
    cur = transitionChargingLifecycleState(cur, 'STARTING');
    cur = transitionChargingLifecycleState(cur, 'AWAITING_HARDWARE_ACK');
    cur = transitionChargingLifecycleState(cur, 'CHARGING');
    cur = transitionChargingLifecycleState(cur, 'STOPPING');
    cur = transitionChargingLifecycleState(cur, 'COMPLETED');
    cur = transitionChargingLifecycleState(cur, 'READY');
    expect(cur).toBe('READY');
  });

  it('2. rejects invalid charging lifecycle transitions (safety lock to charging, idle to completed)', () => {
    expect(() => validateChargingStateTransition('SAFETY_LOCKED', 'CHARGING')).toThrow(
      'Invalid charging lifecycle transition'
    );
    expect(() => validateChargingStateTransition('IDLE', 'COMPLETED')).toThrow(
      'Invalid charging lifecycle transition'
    );
    expect(() => validateChargingStateTransition('STOPPING', 'CHARGING')).toThrow(
      'Invalid charging lifecycle transition'
    );
  });

  it('3. manual POWER_ON enters SENT/STARTING and does not claim CHARGING until EXECUTED ACK', async () => {
    const dispatch = await deviceCommandDeliveryService.dispatchRemoteCommand({
      deviceId: 'dev-p07-1',
      ownerId: 'owner-p07-1',
      commandType: 'POWER_ON',
      payload: { reason: 'manual_user_on' },
      commandIdentifier: 'cmd_p07_manual_on',
    });
    expect(dispatch.status).toBe('SENT');
    expect(state.sessionCalls).toHaveLength(0);
    expect(
      deriveChargingLifecycleState({
        isOnline: true,
        relayState: 'OFF',
        pendingCommandType: 'POWER_ON',
        pendingCommandStatus: dispatch.status,
      })
    ).toBe('STARTING');
  });

  it('4. manual POWER_OFF keeps STOPPING state and only closes session after hardware EXECUTED OFF ACK', async () => {
    state.deviceRow.relay_state = 'ON';
    const dispatch = await deviceCommandDeliveryService.dispatchRemoteCommand({
      deviceId: 'dev-p07-1',
      ownerId: 'owner-p07-1',
      commandType: 'POWER_OFF',
      payload: { reason: 'user_stopped', mode: 'MANUAL_OFF' },
      commandIdentifier: 'cmd_p07_manual_off',
    });
    expect(dispatch.status).toBe('SENT');
    expect(
      deriveChargingLifecycleState({
        isOnline: true,
        relayState: 'ON',
        pendingCommandType: 'POWER_OFF',
        pendingCommandStatus: 'SENT',
      })
    ).toBe('STOPPING');
    expect(state.sessionCalls).toHaveLength(0);

    const ack = await deviceCommandDeliveryService.handleCommandAcknowledgement({
      commandIdentifier: 'cmd_p07_manual_off',
      status: 'EXECUTED',
      relayState: 'OFF',
    });
    expect(ack.accepted).toBe(true);
    expect(state.sessionCalls).toHaveLength(1);
    expect(state.sessionCalls[0].newState).toBe('OFF');
  });

  it('5. accepts delayed ACK within TTL and rejects expired delayed ACK past expires_at', async () => {
    const nowMs = Date.UTC(2026, 11, 5, 10, 0, 0);
    await deviceCommandDeliveryService.dispatchRemoteCommand(
      {
        deviceId: 'dev-p07-1',
        ownerId: 'owner-p07-1',
        commandType: 'POWER_ON',
        payload: { mode: 'DURATION' },
        commandIdentifier: 'cmd_p07_delayed_ok',
        ttlSeconds: 30,
      },
      nowMs
    );
    const okAck = await deviceCommandDeliveryService.handleCommandAcknowledgement(
      { commandIdentifier: 'cmd_p07_delayed_ok', status: 'EXECUTED', relayState: 'ON' },
      nowMs + 20_000
    );
    expect(okAck).toEqual({ accepted: true, status: 'EXECUTED' });

    await deviceCommandDeliveryService.dispatchRemoteCommand(
      {
        deviceId: 'dev-p07-1',
        ownerId: 'owner-p07-1',
        commandType: 'POWER_ON',
        payload: { mode: 'DURATION' },
        commandIdentifier: 'cmd_p07_delayed_late',
        ttlSeconds: 15,
      },
      nowMs
    );
    const lateAck = await deviceCommandDeliveryService.handleCommandAcknowledgement(
      { commandIdentifier: 'cmd_p07_delayed_late', status: 'ACKNOWLEDGED' },
      nowMs + 25_000
    );
    expect(lateAck).toEqual({
      accepted: false,
      reason: 'COMMAND_EXPIRED',
      status: 'EXPIRED',
    });
  });

  it('6. rejects duplicate command ACKs and duplicate command identifiers with conflict', async () => {
    await deviceCommandDeliveryService.dispatchRemoteCommand({
      deviceId: 'dev-p07-1',
      ownerId: 'owner-p07-1',
      commandType: 'POWER_ON',
      payload: {},
      commandIdentifier: 'cmd_p07_dup_check',
    });
    await expect(
      deviceCommandDeliveryService.dispatchRemoteCommand({
        deviceId: 'dev-p07-1',
        ownerId: 'owner-p07-1',
        commandType: 'POWER_ON',
        payload: {},
        commandIdentifier: 'cmd_p07_dup_check',
        onDuplicate: 'reject_conflict',
      })
    ).rejects.toMatchObject({ statusCode: 409, code: 'DUPLICATE_COMMAND' });

    await deviceCommandDeliveryService.handleCommandAcknowledgement({
      commandIdentifier: 'cmd_p07_dup_check',
      status: 'EXECUTED',
      relayState: 'ON',
    });
    const replay = await deviceCommandDeliveryService.handleCommandAcknowledgement({
      commandIdentifier: 'cmd_p07_dup_check',
      status: 'EXECUTED',
      relayState: 'ON',
    });
    expect(replay).toEqual({ accepted: false, reason: 'ALREADY_TERMINAL' });
  });

  it('7. sweeps overdue unacknowledged commands to EXPIRED and notifies owner', async () => {
    const issuedAtMs = Date.UTC(2026, 11, 5, 11, 0, 0);
    await deviceCommandDeliveryService.dispatchRemoteCommand(
      {
        deviceId: 'dev-p07-1',
        ownerId: 'owner-p07-1',
        commandType: 'POWER_ON',
        payload: {},
        commandIdentifier: 'cmd_p07_timeout_1',
        ttlSeconds: 10,
      },
      issuedAtMs
    );

    const sweep = await deviceCommandDeliveryService.sweepExpiredCommands(issuedAtMs + 20_000, 50);
    expect(sweep.expiredCount).toBe(1);
    expect(sweep.safetyTimeoutCount).toBe(0);
    expect(state.commands[0].command_status).toBe('EXPIRED');
    expect(state.wsEvents.some((e) => e.type === 'command.failed')).toBe(true);
    expect(state.notifications[0].eventType).toBe('charging_command_unacknowledged');
  });

  it('8. evaluates timed duration expiry accurately without assuming completion while relay stays ON', () => {
    const startMs = Date.UTC(2026, 11, 5, 12, 0, 0);
    const expiresAt = new Date(startMs + 30 * 60_000).toISOString();
    const active = evaluateDurationSession(
      {
        status: DurationStatus.ACTIVE,
        durationMinutes: 30,
        startedAt: new Date(startMs).toISOString(),
        expiresAt,
        offDispatchedAt: null,
      },
      startMs + 10 * 60_000
    );
    expect(active.isActive).toBe(true);
    expect(active.remainingSeconds).toBe(1200);

    const expired = evaluateDurationSession(
      {
        status: DurationStatus.ACTIVE,
        durationMinutes: 30,
        startedAt: new Date(startMs).toISOString(),
        expiresAt,
        offDispatchedAt: null,
      },
      startMs + 31 * 60_000
    );
    expect(expired.expiredNow).toBe(true);
    expect(expired.remainingSeconds).toBe(0);
  });

  it('9. recovers duration/in-flight lifecycle state safely after simulated server restart', () => {
    const nowMs = Date.UTC(2026, 11, 5, 12, 40, 0);
    const recoveredInFlight = recoverLifecycleAfterRestart({
      isOnline: true,
      relayState: 'OFF',
      latestCommand: {
        commandType: 'POWER_ON',
        commandStatus: 'ACKNOWLEDGED',
        expiresAt: new Date(nowMs + 20_000).toISOString(),
      },
      durationStatus: DurationStatus.ACTIVE,
      nowMs,
    });
    expect(recoveredInFlight.lifecycleState).toBe('AWAITING_HARDWARE_ACK');
    expect(recoveredInFlight.expiredInFlightCommand).toBe(false);

    const recoveredExpired = recoverLifecycleAfterRestart({
      isOnline: true,
      relayState: 'OFF',
      latestCommand: {
        commandType: 'POWER_ON',
        commandStatus: 'SENT',
        expiresAt: new Date(nowMs - 5_000).toISOString(),
      },
      nowMs,
    });
    expect(recoveredExpired.lifecycleState).toBe('FAILED');
    expect(recoveredExpired.expiredInFlightCommand).toBe(true);
  });

  it('10. executes recurring weekly schedules deterministically per weekday window', () => {
    const satUtcMs = Date.UTC(2026, 11, 5, 22, 15, 0); // Saturday = 6 in 2026-12-05
    const evalActive = evaluateSchedules(
      [
        {
          id: 'sched-rec-1',
          scheduleName: 'Night Charge',
          startTime: '22:00',
          endTime: '06:00',
          timezone: 'UTC',
          repeatDays: [6],
          repeatWeekly: true,
          isOneTime: false,
          scheduledDate: null,
          scheduleAction: 'CHARGE_WINDOW',
          priority: 10,
          enabled: true,
        },
      ],
      satUtcMs
    );
    expect(evalActive.isActive).toBe(true);
    expect(evalActive.windowKey).toBeTruthy();
  });

  it('11. evaluates timezone-aware schedules in the configured IANA timezone', () => {
    // 2026-12-05 17:00 UTC == 22:30 IST (Asia/Kolkata, +05:30) on Saturday Dec 5
    const utcMs = Date.UTC(2026, 11, 5, 17, 0, 0);
    const evalIst = evaluateSchedules(
      [
        {
          id: 'sched-ist-1',
          scheduleName: 'IST Night Window',
          startTime: '22:00',
          endTime: '23:00',
          timezone: 'Asia/Kolkata',
          repeatDays: [6],
          repeatWeekly: true,
          isOneTime: false,
          scheduledDate: null,
          scheduleAction: 'CHARGE_WINDOW',
          priority: 10,
          enabled: true,
        },
      ],
      utcMs
    );
    expect(evalIst.isActive).toBe(true);
  });

  it('12. stops charging automatically when verified battery percentage meets stop threshold', () => {
    const res = evaluateBatteryThreshold({
      telemetry: { percentage: 85, reportedAt: '2026-12-05T10:00:00Z', source: 'phone_os_android' },
      thresholds: { startPercentage: 20, stopPercentage: 85 },
      previousDecision: 'ON',
      nowMs: Date.parse('2026-12-05T10:01:00Z'),
    });
    expect(res.desiredState).toBe('OFF');
    expect(res.telemetry.freshness).toBe(TelemetryFreshness.FRESH);
  });

  it('13. restarts charging below start threshold and preserves hysteresis inside [start, stop)', () => {
    const startRes = evaluateBatteryThreshold({
      telemetry: { percentage: 20, reportedAt: '2026-12-05T10:00:00Z', source: 'phone_os_android' },
      thresholds: { startPercentage: 20, stopPercentage: 85 },
      previousDecision: 'OFF',
      nowMs: Date.parse('2026-12-05T10:01:00Z'),
    });
    expect(startRes.desiredState).toBe('ON');

    const holdOnRes = evaluateBatteryThreshold({
      telemetry: { percentage: 55, reportedAt: '2026-12-05T10:00:00Z', source: 'phone_os_android' },
      thresholds: { startPercentage: 20, stopPercentage: 85 },
      previousDecision: 'ON',
      nowMs: Date.parse('2026-12-05T10:01:00Z'),
    });
    expect(holdOnRes.desiredState).toBe('ON');
  });

  it('14. blocks AUTO_SOC activation when battery telemetry is missing/unavailable', () => {
    const out = evaluateDeviceAutomation({
      deviceId: 'dev-p07-1',
      deviceIdentifier: 'sw_p07_01',
      isOnline: true,
      confirmedRelayState: 'OFF',
      lastConfirmedCommandId: null,
      mode: AutomationMode.AUTO_SOC,
      thresholds: { startPercentage: 20, stopPercentage: 85 },
      previousDecision: 'ON',
      telemetry: { percentage: null, reportedAt: null, source: null },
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
    });
    expect(out.desiredState).toBe('OFF');
  });

  it('15. turns charging OFF safely when AUTO_SOC battery telemetry becomes stale (>15 min)', () => {
    const staleReport = '2026-12-05T09:30:00Z';
    const nowMs = Date.parse('2026-12-05T10:00:00Z');
    const res = evaluateBatteryThreshold({
      telemetry: { percentage: 40, reportedAt: staleReport, source: 'phone_os_android' },
      thresholds: { startPercentage: 20, stopPercentage: 85 },
      previousDecision: 'ON',
      nowMs,
      staleTelemetryPolicy: 'PAUSE_AUTOMATION',
    });
    expect(res.telemetry.freshness).toBe(TelemetryFreshness.STALE);
    expect(res.desiredState).toBe('OFF');
  });

  it('16. validates requested power against lowest verified charger/cable/device ceiling', async () => {
    // charger=65W, cable=60W, device=45W -> lowest cap is 45W
    const check = evaluateChargingPowerLimits({
      chargerMaxPowerW: 65,
      cableMaxPowerW: 60,
      deviceMaxPowerW: 45,
      requestedPowerW: 60,
      detectedProtocol: 'USB_PD_3_0',
    });
    expect(check.allowed).toBe(false);
    expect(check.code).toBe('POWER_LIMIT_EXCEEDED');
    expect(check.maxVerifiedPowerW).toBe(45);
    expect(check.limitingComponent).toBe('device');

    await expect(
      deviceCommandDeliveryService.dispatchRemoteCommand({
        deviceId: 'dev-p07-1',
        ownerId: 'owner-p07-1',
        commandType: 'POWER_ON',
        payload: { requested_power_w: 60 },
        commandIdentifier: 'cmd_p07_overpower',
      })
    ).rejects.toMatchObject({ statusCode: 422, code: 'POWER_LIMIT_EXCEEDED' });
  });

  it('17. refuses to assume 240W when component capabilities are unknown or protocol is unsupported', () => {
    const unknownCaps = evaluateChargingPowerLimits({
      chargerMaxPowerW: null,
      cableMaxPowerW: null,
      deviceMaxPowerW: null,
      requestedPowerW: 65,
      detectedProtocol: 'UNKNOWN',
    });
    expect(unknownCaps.allowed).toBe(false);
    expect(unknownCaps.code).toBe('POWER_LIMIT_UNVERIFIED');
    expect(unknownCaps.maxVerifiedPowerW).toBeNull();

    const safeBaseline = evaluateChargingPowerLimits({
      chargerMaxPowerW: null,
      cableMaxPowerW: null,
      deviceMaxPowerW: null,
      requestedPowerW: 10,
      detectedProtocol: 'USB_DEFAULT_5V',
    });
    expect(safeBaseline.allowed).toBe(true);

    const unsupportedProto = evaluateChargingPowerLimits({
      chargerMaxPowerW: 100,
      cableMaxPowerW: 100,
      deviceMaxPowerW: 100,
      requestedPowerW: 80,
      detectedProtocol: 'UNSUPPORTED',
    });
    expect(unsupportedProto.allowed).toBe(false);
    expect(unsupportedProto.code).toBe('UNSUPPORTED_PROTOCOL');
  });

  it('18. blocks POWER_ON under hardware safety lock while still permitting POWER_OFF safety shutdowns', async () => {
    state.configRow = {
      ...state.configRow,
      safety_locked: true,
      safety_lock_reason: 'Thermal cutout above 65C',
    };
    await expect(
      deviceCommandDeliveryService.dispatchRemoteCommand({
        deviceId: 'dev-p07-1',
        ownerId: 'owner-p07-1',
        commandType: 'POWER_ON',
        payload: {},
        commandIdentifier: 'cmd_p07_locked_on',
      })
    ).rejects.toMatchObject({ statusCode: 423, code: 'SAFETY_LOCKED' });

    const offRes = await deviceCommandDeliveryService.dispatchRemoteCommand({
      deviceId: 'dev-p07-1',
      ownerId: 'owner-p07-1',
      commandType: 'POWER_OFF',
      payload: { reason: 'safety_cutoff_clear' },
      commandIdentifier: 'cmd_p07_locked_off',
    });
    expect(offRes.status).toBe('SENT');
  });

  it('19. escalates failed/timed-out safety shutdown commands with controller_safety_shutdown alert', async () => {
    const issuedAtMs = Date.UTC(2026, 11, 5, 13, 0, 0);
    await deviceCommandDeliveryService.dispatchRemoteCommand(
      {
        deviceId: 'dev-p07-1',
        ownerId: 'owner-p07-1',
        commandType: 'POWER_OFF',
        payload: { reason: 'stale_telemetry_safety_cutoff' },
        commandIdentifier: 'cmd_p07_safety_timeout',
        ttlSeconds: 10,
      },
      issuedAtMs
    );

    const sweep = await deviceCommandDeliveryService.sweepExpiredCommands(issuedAtMs + 25_000, 50);
    expect(sweep.expiredCount).toBe(1);
    expect(sweep.safetyTimeoutCount).toBe(1);
    expect(state.notifications[0].eventType).toBe('controller_safety_shutdown');
    expect(String(state.notifications[0].message)).toContain('Safety shutdown command timed out');
  });

  it('20. blocks switching to a new active target device while output relay is ON (preserving session history boundary)', async () => {
    const mockAuth = {
      userId: 'owner-p07-1',
      email: 'owner@example.com',
      supabase: {
        from: (table: string) => {
          if (table === 'devices') {
            return {
              select: () => ({
                eq: () => ({
                  eq: () => ({
                    is: () => ({
                      maybeSingle: async () => ({
                        data: { ...state.deviceRow, relay_state: 'ON' },
                        error: null,
                      }),
                    }),
                  }),
                }),
              }),
            };
          }
          if (table === 'device_telemetry') {
            return {
              select: () => ({
                eq: () => ({
                  order: () => ({
                    limit: () => ({
                      maybeSingle: async () => ({ data: null, error: null }),
                    }),
                  }),
                }),
              }),
            };
          }
          if (table === 'target_device_profiles') {
            return {
              select: () => ({
                eq: () => ({
                  eq: async () => ({ data: [], error: null }),
                }),
              }),
            };
          }
          return {};
        },
      },
    } as unknown as AuthenticatedUserContext;

    await expect(
      targetProfileService.createProfile(mockAuth, 'dev-p07-1', {
        category: 'laptop',
        displayName: 'Work Laptop',
        preferredMode: 'DURATION',
        activateNow: true,
      })
    ).rejects.toBeInstanceOf(ApiError);
  });
});
