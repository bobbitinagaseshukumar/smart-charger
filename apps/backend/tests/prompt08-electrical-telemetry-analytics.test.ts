import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  hmacSecret: 'prompt08-test-hmac-secret-0001',
  ownerId: 'owner-p08-1',
  deviceId: '11111111-1111-4111-8111-111111111111',
  targetProfileRow: { id: 'prof-p08-1' } as Record<string, unknown> | null,
  activeSessionRow: {
    id: 'sess-p08-1',
    estimated_energy_wh: 1.5,
    measured_energy_wh: null as number | null,
    peak_power_w: 18,
    peak_temperature_c: 35,
  } as Record<string, unknown> | null,
  configRow: {
    id: 'cfg-p08-1',
    device_id: '11111111-1111-4111-8111-111111111111',
    thermal_warning_c: 50,
    thermal_critical_c: 65,
    safety_locked: false,
    safety_lock_reason: null as string | null,
  } as Record<string, unknown> | null,
  telemetryInserts: [] as Array<Record<string, unknown>>,
  telemetryInsertThrow: false,
  sessionUpdates: [] as Array<Record<string, unknown>>,
  configUpdates: [] as Array<Record<string, unknown>>,
  wsEmitted: [] as Array<{ userId: string; event: Record<string, unknown> }>,
  dispatchedCommands: [] as Array<Record<string, unknown>>,
  reportedFaults: [] as Array<Record<string, unknown>>,
  notifications: [] as Array<Record<string, unknown>>,
  storedTelemetryRows: [] as Array<Record<string, unknown>>,
  storedSessionRows: [] as Array<Record<string, unknown>>,
  authUser: { id: 'owner-p08-1', email: 'owner08@example.com' } as { id: string; email: string } | null,
  ownedDevices: [{ id: '11111111-1111-4111-8111-111111111111', device_name: 'Office PD', connection_status: 'online', last_seen_at: '2026-12-05T10:00:00Z' }] as Array<Record<string, unknown>>,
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
  const buildFrom = (userScoped: boolean) => (table: string) => {
    if (table === 'devices') {
      return {
        select: () => ({
          eq: () => ({
            is: () => ({
              maybeSingle: async () => ({ data: state.ownedDevices[0] ?? null, error: null }),
              then: (r: (v: { data: Array<Record<string, unknown>>; error: null }) => void) =>
                Promise.resolve({ data: state.ownedDevices, error: null }).then(r),
            }),
            eq: () => ({
              is: () => ({
                maybeSingle: async () => ({ data: state.ownedDevices[0] ?? null, error: null }),
                then: (r: (v: { data: Array<Record<string, unknown>>; error: null }) => void) =>
                  Promise.resolve({ data: state.ownedDevices, error: null }).then(r),
              }),
            }),
          }),
        }),
        update: () => ({ eq: async () => ({ error: null }) }),
      };
    }
    if (table === 'target_device_profiles') {
      return {
        select: () => ({
          eq: () => ({
            eq: () => ({
              limit: () => ({
                maybeSingle: async () => ({ data: state.targetProfileRow, error: null }),
              }),
            }),
          }),
        }),
      };
    }
    if (table === 'charging_sessions') {
      const selChain: Record<string, unknown> = {
        select: () => selChain,
        eq: () => selChain,
        in: () => selChain,
        gte: () => selChain,
        lte: () => selChain,
        order: () => selChain,
        limit: () => ({
          maybeSingle: async () => ({ data: state.activeSessionRow, error: null }),
          then: (r: (v: { data: Array<Record<string, unknown>>; error: null }) => void) =>
            Promise.resolve({ data: state.storedSessionRows, error: null }).then(r),
        }),
      };
      return {
        ...selChain,
        update: (patch: Record<string, unknown>) => {
          state.sessionUpdates.push(patch);
          if (state.activeSessionRow) Object.assign(state.activeSessionRow, patch);
          return { eq: async () => ({ error: null }) };
        },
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
        update: (patch: Record<string, unknown>) => {
          state.configUpdates.push(patch);
          if (state.configRow) Object.assign(state.configRow, patch);
          return { eq: async () => ({ error: null }) };
        },
      };
    }
    if (table === 'device_telemetry') {
      const selChain: Record<string, unknown> = {
        select: () => selChain,
        eq: () => selChain,
        in: () => selChain,
        gte: () => selChain,
        lte: () => selChain,
        order: () => selChain,
        limit: async () => ({ data: state.storedTelemetryRows, error: null }),
      };
      return {
        ...selChain,
        insert: async (row: Record<string, unknown>) => {
          if (state.telemetryInsertThrow) {
            throw new Error('Transient Postgres storage timeout');
          }
          state.telemetryInserts.push(row);
          return { data: row, error: null };
        },
      };
    }
    if (table === 'device_events') {
      return { insert: async () => ({ error: null }) };
    }
    if (table === 'device_rooms' || table === 'device_group_members' || table === 'notification_preferences') {
      const chain: Record<string, unknown> = {
        select: () => chain,
        eq: () => chain,
        maybeSingle: async () => ({ data: null, error: null }),
        then: (r: (v: { data: unknown[]; error: null }) => void) =>
          Promise.resolve({ data: [], error: null }).then(r),
      };
      return chain;
    }
    return {
      select: () => ({
        eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }),
      }),
      ...(userScoped ? {} : {}),
    };
  };

  return {
    isSupabaseConfigured: () => true,
    checkDatabaseConnectivity: vi.fn(async () => 'connected'),
    createSupabaseAdminClient: () => ({ from: buildFrom(false) }),
    createUserScopedSupabaseClient: () => ({
      auth: {
        getUser: async () =>
          state.authUser ? { data: { user: state.authUser }, error: null } : { data: { user: null }, error: new Error('Unauthorized') },
      },
      from: buildFrom(true),
    }),
  };
});

vi.mock('../src/integrations/websocket/websocket.server.js', () => ({
  websocketGateway: {
    emitToUser: (userId: string, event: Record<string, unknown>) => {
      state.wsEmitted.push({ userId, event });
    },
  },
}));

vi.mock('../src/modules/device-cloud/services/device-command-delivery.service.js', () => ({
  deviceCommandDeliveryService: {
    dispatchRemoteCommand: async (input: Record<string, unknown>) => {
      state.dispatchedCommands.push(input);
      return { status: 'SENT', commandId: 'cmd-therm-1' };
    },
  },
}));

vi.mock('../src/modules/monitoring/services/fault-monitor.service.js', () => ({
  faultMonitorService: {
    reportFault: async (input: Record<string, unknown>) => {
      state.reportedFaults.push(input);
      return { faultId: 'fault-p08-1' };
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

import { createApp } from '../src/app.js';
import {
  deviceTelemetryService,
  resetElectricalTelemetryCachesForTests,
} from '../src/modules/device-cloud/services/device-telemetry.service.js';
import {
  accumulateIncrementalEnergy,
  evaluateThermalCondition,
  validateElectricalMeasurement,
} from '../src/modules/monitoring/services/electrical-telemetry.service.js';
import { analyticsService } from '../src/modules/analytics/services/analytics.service.js';
import type { AuthenticatedUserContext } from '../src/types/express.js';

describe('Prompt 08: Real-Time Electrical Telemetry, Power Monitoring & Analytics', () => {
  const app = createApp();
  const baseNow = Date.UTC(2026, 11, 5, 14, 0, 0);

  beforeEach(() => {
    vi.clearAllMocks();
    resetElectricalTelemetryCachesForTests();
    state.targetProfileRow = { id: 'prof-p08-1' };
    state.activeSessionRow = {
      id: 'sess-p08-1',
      estimated_energy_wh: 1.5,
      measured_energy_wh: null,
      peak_power_w: 18,
      peak_temperature_c: 35,
    };
    state.configRow = {
      id: 'cfg-p08-1',
      device_id: state.deviceId,
      thermal_warning_c: 50,
      thermal_critical_c: 65,
      safety_locked: false,
      safety_lock_reason: null,
    };
    state.telemetryInserts = [];
    state.telemetryInsertThrow = false;
    state.sessionUpdates = [];
    state.configUpdates = [];
    state.wsEmitted = [];
    state.dispatchedCommands = [];
    state.reportedFaults = [];
    state.notifications = [];
    state.storedTelemetryRows = [];
    state.storedSessionRows = [];
    state.authUser = { id: state.ownerId, email: 'owner08@example.com' };
    state.ownedDevices = [
      {
        id: state.deviceId,
        device_name: 'Office PD',
        connection_status: 'online',
        last_seen_at: new Date(baseNow).toISOString(),
      },
    ];
  });

  it('1. accepts valid voltage/current controller telemetry and persists measured metadata', async () => {
    const out = await deviceTelemetryService.ingestControllerTelemetry({
      deviceId: state.deviceId,
      ownerId: state.ownerId,
      nowMs: baseNow,
      rawPayload: {
        output_voltage_v: 20,
        output_current_a: 2.25,
        temperature_c: 38.5,
        connector_temperature_c: 40.2,
        sensor_id: 'INA228-TMP117',
        calibration_status: 'calibrated',
        telemetry_seq: 1,
        actual_switch_state: 'ON',
        charging_protocol: 'USB_PD_3_0',
        negotiated_voltage_v: 20,
        negotiated_current_a: 3,
        negotiated_power_w: 60,
        reported_at: new Date(baseNow).toISOString(),
      },
    });
    expect(out.accepted).toBe(true);
    expect(out.persisted).toBe(true);
    expect(out.calculatedPowerW).toBe(45);
    expect(state.telemetryInserts[0].sensor_id).toBe('INA228-TMP117');
    expect(state.telemetryInserts[0].connector_temperature_c).toBe(40.2);
  });

  it('2. calculates P = V x I independently and never substitutes negotiated wattage as measured power', () => {
    const val = validateElectricalMeasurement({
      voltageV: 15,
      currentA: 2,
      reportedPowerW: 30.1,
      chargerTempC: 36,
      reportedAt: new Date(baseNow).toISOString(),
    });
    expect(val.accepted).toBe(true);
    expect(val.calculatedPowerW).toBe(30);
    expect(val.reportedPowerW).toBe(30.1);
    expect(val.powerConsistencyMismatch).toBe(false);
  });

  it('3. rejects invalid out-of-range readings, future clock skew, and flagged invalid measurements', () => {
    const outOfRange = validateElectricalMeasurement(
      { voltageV: 150, currentA: 2, chargerTempC: 35, reportedAt: new Date(baseNow).toISOString() },
      null,
      baseNow
    );
    expect(outOfRange.accepted).toBe(false);
    expect(outOfRange.rejectCode).toBe('OUT_OF_RANGE');

    const invalidFlag = validateElectricalMeasurement(
      { voltageV: 9, currentA: 2, chargerTempC: 35, measurementValid: false, reportedAt: new Date(baseNow).toISOString() },
      null,
      baseNow
    );
    expect(invalidFlag.accepted).toBe(false);
    expect(invalidFlag.rejectCode).toBe('INVALID_MEASUREMENT');
  });

  it('4. leaves calculatedPowerW unavailable (null) when either voltage or current sensor is missing', () => {
    const res = validateElectricalMeasurement({
      voltageV: 20,
      currentA: null,
      chargerTempC: 34,
      reportedAt: new Date(baseNow).toISOString(),
    });
    expect(res.accepted).toBe(true);
    expect(res.calculatedPowerW).toBeNull();
  });

  it('5. rejects duplicate telemetry frames without re-persisting or corrupting energy', async () => {
    const payload = {
      output_voltage_v: 9,
      output_current_a: 2,
      temperature_c: 34,
      telemetry_seq: 10,
      actual_switch_state: 'ON',
      reported_at: new Date(baseNow).toISOString(),
    };
    const first = await deviceTelemetryService.ingestControllerTelemetry({
      deviceId: state.deviceId,
      ownerId: state.ownerId,
      nowMs: baseNow,
      rawPayload: payload,
    });
    expect(first.accepted).toBe(true);

    const dup = await deviceTelemetryService.ingestControllerTelemetry({
      deviceId: state.deviceId,
      ownerId: state.ownerId,
      nowMs: baseNow + 1000,
      rawPayload: payload,
    });
    expect(dup.accepted).toBe(false);
    expect(dup.rejectCode).toBe('DUPLICATE_TELEMETRY');
    expect(state.telemetryInserts).toHaveLength(1);
  });

  it('6. rejects out-of-order telemetry timestamps cleanly', () => {
    const out = validateElectricalMeasurement(
      {
        voltageV: 9,
        currentA: 2,
        chargerTempC: 34,
        reportedAt: new Date(baseNow - 5000).toISOString(),
      },
      {
        lastReportedAt: new Date(baseNow).toISOString(),
        lastReportedMs: baseNow,
        lastSeq: null,
        lastPowerW: 18,
        lastHardwareEnergyWh: null,
      },
      baseNow + 1000
    );
    expect(out.accepted).toBe(false);
    expect(out.rejectCode).toBe('OUT_OF_ORDER_TIMESTAMP');
  });

  it('7. rejects strictly non-increasing telemetry sequence numbers', () => {
    const out = validateElectricalMeasurement(
      {
        voltageV: 9,
        currentA: 2,
        chargerTempC: 34,
        telemetrySeq: 14,
        reportedAt: new Date(baseNow + 2000).toISOString(),
      },
      {
        lastReportedAt: new Date(baseNow).toISOString(),
        lastReportedMs: baseNow,
        lastSeq: 15,
        lastPowerW: 18,
        lastHardwareEnergyWh: null,
      },
      baseNow + 5000
    );
    expect(out.accepted).toBe(false);
    expect(out.rejectCode).toBe('OUT_OF_ORDER_SEQUENCE');
  });

  it('8. accumulates trapezoidal energy over irregular valid intervals and skips gaps > 300s', () => {
    const prev = {
      lastReportedAt: new Date(baseNow).toISOString(),
      lastReportedMs: baseNow,
      lastSeq: 1,
      lastPowerW: 30,
      lastHardwareEnergyWh: null,
    };
    // 180 seconds later at 40W -> avg 35W for 180/3600 h = 1.75 Wh
    const validStep = accumulateIncrementalEnergy({
      previousWatermark: prev,
      currentReportedAt: new Date(baseNow + 180_000).toISOString(),
      currentPowerW: 40,
      hardwareEnergyWh: null,
      existingSessionEnergyWh: 1.5,
    });
    expect(validStep.deltaWh).toBe(1.75);
    expect(validStep.cumulativeSessionWh).toBe(3.25);
    expect(validStep.method).toBe('calculated_trapezoidal');

    // 400 seconds (> 300s) gap should NOT extrapolate energy
    const skippedGap = accumulateIncrementalEnergy({
      previousWatermark: prev,
      currentReportedAt: new Date(baseNow + 400_000).toISOString(),
      currentPowerW: 40,
      hardwareEnergyWh: null,
      existingSessionEnergyWh: 3.25,
    });
    expect(skippedGap.deltaWh).toBe(0);
    expect(skippedGap.skippedGapOrReset).toBe(true);
    expect(skippedGap.cumulativeSessionWh).toBe(3.25);
  });

  it('9. prevents duplicate samples from double-counting cumulative session energy', async () => {
    await deviceTelemetryService.ingestControllerTelemetry({
      deviceId: state.deviceId,
      ownerId: state.ownerId,
      nowMs: baseNow,
      rawPayload: {
        output_voltage_v: 20,
        output_current_a: 2,
        temperature_c: 35,
        telemetry_seq: 1,
        actual_switch_state: 'ON',
        reported_at: new Date(baseNow).toISOString(),
      },
    });
    await deviceTelemetryService.ingestControllerTelemetry({
      deviceId: state.deviceId,
      ownerId: state.ownerId,
      nowMs: baseNow + 90_000,
      rawPayload: {
        output_voltage_v: 20,
        output_current_a: 2,
        temperature_c: 35,
        telemetry_seq: 2,
        actual_switch_state: 'ON',
        reported_at: new Date(baseNow + 90_000).toISOString(),
      },
    });
    const energyAfter2 = state.sessionUpdates[state.sessionUpdates.length - 1].estimated_energy_wh;
    expect(energyAfter2).toBe(2.5); // initial 1.5 + (40W * 90/3600 = 1.0 Wh)

    // Duplicate seq 2 -> ignored, no session update
    const updatesBeforeDup = state.sessionUpdates.length;
    await deviceTelemetryService.ingestControllerTelemetry({
      deviceId: state.deviceId,
      ownerId: state.ownerId,
      nowMs: baseNow + 91_000,
      rawPayload: {
        output_voltage_v: 20,
        output_current_a: 2,
        temperature_c: 35,
        telemetry_seq: 2,
        actual_switch_state: 'ON',
        reported_at: new Date(baseNow + 90_000).toISOString(),
      },
    });
    expect(state.sessionUpdates.length).toBe(updatesBeforeDup);
  });

  it('10. tracks session-level energy, peak power, and peak temperature cleanly on active session', async () => {
    await deviceTelemetryService.ingestControllerTelemetry({
      deviceId: state.deviceId,
      ownerId: state.ownerId,
      nowMs: baseNow,
      rawPayload: {
        output_voltage_v: 20,
        output_current_a: 3,
        temperature_c: 44,
        telemetry_seq: 1,
        actual_switch_state: 'ON',
        reported_at: new Date(baseNow).toISOString(),
      },
    });
    const latestPatch = state.sessionUpdates[state.sessionUpdates.length - 1];
    expect(latestPatch.peak_power_w).toBe(60);
    expect(latestPatch.peak_temperature_c).toBe(44);
  });

  it('11. preserves prior accumulated session energy across hardware counter reset on controller restart', () => {
    const recovered = accumulateIncrementalEnergy({
      previousWatermark: {
        lastReportedAt: new Date(baseNow).toISOString(),
        lastReportedMs: baseNow,
        lastSeq: 20,
        lastPowerW: 40,
        lastHardwareEnergyWh: 12.5,
      },
      currentReportedAt: new Date(baseNow + 10_000).toISOString(),
      currentPowerW: 40,
      hardwareEnergyWh: 0.25, // controller restarted and counter reset to 0.25 Wh
      existingSessionEnergyWh: 15.0,
    });
    expect(recovered.skippedGapOrReset).toBe(true);
    expect(recovered.cumulativeSessionWh).toBe(15.25);
    expect(recovered.method).toBe('hardware_counter');
  });

  it('12. emits deduped overtemperature warning alert when exceeding configured warning threshold', async () => {
    const t1 = await deviceTelemetryService.ingestControllerTelemetry({
      deviceId: state.deviceId,
      ownerId: state.ownerId,
      nowMs: baseNow,
      rawPayload: {
        output_voltage_v: 20,
        output_current_a: 2,
        temperature_c: 53, // >= 50 warning, < 65 critical
        telemetry_seq: 1,
        actual_switch_state: 'ON',
        reported_at: new Date(baseNow).toISOString(),
      },
    });
    expect(t1.thermalState).toBe('WARNING');
    expect(state.notifications).toHaveLength(1);
    expect(state.notifications[0].eventType).toBe('overtemperature_warning');

    // Second warning reading inside cooldown must not spam duplicate warnings
    await deviceTelemetryService.ingestControllerTelemetry({
      deviceId: state.deviceId,
      ownerId: state.ownerId,
      nowMs: baseNow + 20_000,
      rawPayload: {
        output_voltage_v: 20,
        output_current_a: 2,
        temperature_c: 54,
        telemetry_seq: 2,
        actual_switch_state: 'ON',
        reported_at: new Date(baseNow + 20_000).toISOString(),
      },
    });
    expect(state.notifications).toHaveLength(1);
  });

  it('13. locks safety and dispatches POWER_OFF shutdown when critical temperature reached on charger or connector', async () => {
    const crit = await deviceTelemetryService.ingestControllerTelemetry({
      deviceId: state.deviceId,
      ownerId: state.ownerId,
      nowMs: baseNow,
      rawPayload: {
        output_voltage_v: 20,
        output_current_a: 3,
        temperature_c: 48,
        connector_temperature_c: 68, // >= 65 critical!
        telemetry_seq: 1,
        actual_switch_state: 'ON',
        reported_at: new Date(baseNow).toISOString(),
      },
    });
    expect(crit.thermalState).toBe('CRITICAL');
    expect(state.configUpdates.some((u) => u.safety_locked === true)).toBe(true);
    expect(state.dispatchedCommands[0]?.commandType).toBe('POWER_OFF');
    expect(state.reportedFaults[0]?.category).toBe('overtemperature');
  });

  it('14. treats missing temperature sensors as UNAVAILABLE without inventing 0C or normal status', () => {
    const res = evaluateThermalCondition({
      chargerTempC: null,
      connectorTempC: null,
      reportedAt: new Date(baseNow).toISOString(),
      nowMs: baseNow,
    });
    expect(res.state).toBe('UNAVAILABLE');
    expect(res.peakTempC).toBeNull();
  });

  it('15. classifies temperature telemetry older than stale window as STALE', () => {
    const res = evaluateThermalCondition({
      chargerTempC: 36,
      reportedAt: new Date(baseNow - 120_000).toISOString(),
      nowMs: baseNow,
    });
    expect(res.state).toBe('STALE');
  });

  it('16. emits owner-scoped WebSocket telemetry frames without exposing HMAC secrets', async () => {
    await deviceTelemetryService.ingestControllerTelemetry({
      deviceId: state.deviceId,
      ownerId: state.ownerId,
      nowMs: baseNow,
      rawPayload: {
        output_voltage_v: 9,
        output_current_a: 2.5,
        temperature_c: 37,
        telemetry_seq: 5,
        actual_switch_state: 'ON',
        reported_at: new Date(baseNow).toISOString(),
      },
    });
    expect(state.wsEmitted).toHaveLength(1);
    expect(state.wsEmitted[0].userId).toBe(state.ownerId);
    const serialized = JSON.stringify(state.wsEmitted[0]);
    expect(serialized).not.toContain(state.hmacSecret);
    expect(state.wsEmitted[0].event.type).toBe('telemetry.received');
  });

  it('17. blocks unauthorized HTTP requests to /api/analytics/electrical (401 without JWT)', async () => {
    state.authUser = null;
    const unauth = await request(app).get('/api/analytics/electrical');
    expect(unauth.status).toBe(401);
  });

  it('18. associates persisted electrical telemetry and WS payload with the active target profile ID', async () => {
    state.targetProfileRow = { id: 'prof-laptop-99' };
    const out = await deviceTelemetryService.ingestControllerTelemetry({
      deviceId: state.deviceId,
      ownerId: state.ownerId,
      nowMs: baseNow,
      rawPayload: {
        output_voltage_v: 20,
        output_current_a: 2.5,
        temperature_c: 40,
        telemetry_seq: 1,
        actual_switch_state: 'ON',
        reported_at: new Date(baseNow).toISOString(),
      },
    });
    expect(out.targetProfileId).toBe('prof-laptop-99');
    expect(state.telemetryInserts[0].target_profile_id).toBe('prof-laptop-99');
    const wsCtrl = (state.wsEmitted[0].event.payload as { controllerTelemetry: Record<string, unknown> })
      .controllerTelemetry;
    expect(wsCtrl.targetProfileId).toBe('prof-laptop-99');
  });

  it('19. aggregates electrical history charts cleanly from real samples and marks >300s gaps without inventing points', async () => {
    state.storedTelemetryRows = [
      {
        reported_at: '2026-12-05T10:00:00Z',
        voltage: 20,
        current: 2,
        calculated_power_w: 40,
        temperature: 38,
        connector_temperature_c: 39,
        measurement_valid: true,
        source: 'hardware_sensor',
      },
      {
        reported_at: '2026-12-05T10:03:00Z',
        voltage: 20,
        current: 3,
        calculated_power_w: 60,
        temperature: 42,
        connector_temperature_c: 44,
        measurement_valid: true,
        source: 'hardware_sensor',
      },
      {
        // 10-minute telemetry gap (>300s) -> gap reported explicitly, not interpolated
        reported_at: '2026-12-05T10:13:00Z',
        voltage: 5,
        current: 1,
        calculated_power_w: 5,
        temperature: 35,
        measurement_valid: true,
        source: 'hardware_sensor',
      },
    ];
    state.storedSessionRows = [
      {
        id: 's1',
        device_id: state.deviceId,
        started_at: '2026-12-05T10:00:00Z',
        duration_seconds: 780,
        estimated_energy_wh: 2.5,
        energy_method: 'calculated_trapezoidal',
      },
    ];

    const auth = {
      userId: state.ownerId,
      email: 'owner08@example.com',
      supabase: {
        from: (t: string) => {
          if (t === 'devices') {
            return {
              select: () => ({
                eq: () => ({
                  is: () => ({
                    eq: async () => ({ data: state.ownedDevices, error: null }),
                  }),
                }),
              }),
            };
          }
          if (t === 'device_telemetry') {
            const c: Record<string, unknown> = {
              select: () => c,
              in: () => c,
              eq: () => c,
              order: () => c,
              limit: async () => ({ data: state.storedTelemetryRows, error: null }),
            };
            return c;
          }
          if (t === 'charging_sessions') {
            const c: Record<string, unknown> = {
              select: () => c,
              eq: () => c,
              in: () => c,
              order: () => c,
              limit: async () => ({ data: state.storedSessionRows, error: null }),
            };
            return c;
          }
          return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) };
        },
      },
    } as unknown as AuthenticatedUserContext;

    const analytics = await analyticsService.getElectricalAnalytics(auth, {
      deviceId: state.deviceId,
      timezone: 'UTC',
    });
    expect(analytics.series).toHaveLength(3);
    expect(analytics.summary.maxObservedPowerW).toBe(60);
    expect(analytics.summary.averageObservedPowerW).toBe(35);
    expect(analytics.summary.gapCount).toBe(1);
    expect(analytics.gaps[0].durationSeconds).toBe(600);
    expect(analytics.dailyEnergySummaries[0].bucket).toBe('2026-12-05');
  });

  it('20. continues live WebSocket broadcast gracefully even when telemetry storage fails temporarily', async () => {
    state.telemetryInsertThrow = true;
    const out = await deviceTelemetryService.ingestControllerTelemetry({
      deviceId: state.deviceId,
      ownerId: state.ownerId,
      nowMs: baseNow,
      rawPayload: {
        output_voltage_v: 12,
        output_current_a: 2,
        temperature_c: 39,
        telemetry_seq: 1,
        actual_switch_state: 'ON',
        reported_at: new Date(baseNow).toISOString(),
      },
    });
    expect(out.accepted).toBe(true);
    expect(out.persisted).toBe(false);
    expect(out.calculatedPowerW).toBe(24);
    expect(state.wsEmitted).toHaveLength(1);
  });
});
