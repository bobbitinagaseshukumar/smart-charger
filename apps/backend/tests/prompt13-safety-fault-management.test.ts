import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  evaluateTelemetrySafetyRules,
  safetyPolicyService,
  validateSafetyPolicyInput,
  DEFAULT_SAFETY_POLICY,
} from '../src/modules/monitoring/services/safety-policy.service.js';
import { faultMonitorService } from '../src/modules/monitoring/services/fault-monitor.service.js';
import {
  deviceTelemetryService,
  resetElectricalTelemetryCachesForTests,
} from '../src/modules/device-cloud/services/device-telemetry.service.js';
import { deviceCommandDeliveryService } from '../src/modules/device-cloud/services/device-command-delivery.service.js';
import { deviceReconciliationService } from '../src/modules/device-cloud/services/device-reconciliation.service.js';
import { processScheduledCharging } from '../src/modules/automation/jobs/schedule.processor.js';
import { processAutomationRules } from '../src/modules/automation/jobs/automation-rule.processor.js';
import { firmwareService } from '../src/modules/firmware/services/firmware.service.js';

const SUPER_ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const OWNER_ID = '22222222-2222-4222-8222-222222222222';
const OTHER_USER_ID = '33333333-3333-4333-8333-333333333333';
const DEVICE_ID = '44444444-4444-4444-8444-444444444444';
const DEVICE_IDENT = 'sw_p13_safety_001';

const state = vi.hoisted(() => ({
  currentUserId: '22222222-2222-4222-8222-222222222222',
  currentEmail: 'owner@smartswitch.test',
  adminRoles: [] as Array<Record<string, unknown>>,
  profiles: [] as Array<Record<string, unknown>>,
  devices: [] as Array<Record<string, unknown>>,
  deviceCredentials: [] as Array<Record<string, unknown>>,
  chargingConfigs: [] as Array<Record<string, unknown>>,
  chargingSchedules: [] as Array<Record<string, unknown>>,
  automationRules: [] as Array<Record<string, unknown>>,
  automationRuleExecutions: [] as Array<Record<string, unknown>>,
  chargingSessions: [] as Array<Record<string, unknown>>,
  deviceTelemetry: [] as Array<Record<string, unknown>>,
  deviceFaults: [] as Array<Record<string, unknown>>,
  deviceFaultEvents: [] as Array<Record<string, unknown>>,
  safetyPolicies: [] as Array<Record<string, unknown>>,
  safetyEvaluations: [] as Array<Record<string, unknown>>,
  safetyRecoveryAttempts: [] as Array<Record<string, unknown>>,
  deviceCommands: [] as Array<Record<string, unknown>>,
  deviceEvents: [] as Array<Record<string, unknown>>,
  firmwareJobs: [] as Array<Record<string, unknown>>,
  firmwareReleases: [] as Array<Record<string, unknown>>,
  securityAuditLogs: [] as Array<Record<string, unknown>>,
  wsMessages: [] as Array<Record<string, unknown>>,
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
        if (f.op === 'lt') return String(rv ?? '') < String(f.val ?? '');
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
        filters.push({ op: 'eq', col: col.includes('.') ? col.split('.').pop()! : col, val });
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
      lt: (col: string, val: unknown) => {
        filters.push({ op: 'lt', col, val });
        return chain;
      },
      or: () => chain,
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
          in: (col: string, val: unknown[]) => {
            uFilters.push({ op: 'in', col, val });
            return updChain;
          },
          or: () => updChain,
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

  const attachDevice = (rows: Array<Record<string, unknown>>) =>
    rows.map((r) => ({
      ...r,
      devices: state.devices.find((d) => d.id === r.device_id) ?? state.devices[0],
    }));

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
      if (table === 'admin_roles') return makeChain(() => s.adminRoles);
      if (table === 'profiles') return makeChain(() => s.profiles);
      if (table === 'devices') {
        return makeChain(
          () => s.devices,
          defaultUpdate(() => s.devices)
        );
      }
      if (table === 'device_internal_credentials') return makeChain(() => s.deviceCredentials);
      if (table === 'charging_configurations') {
        return makeChain(
          () => attachDevice(s.chargingConfigs),
          defaultUpdate(() => s.chargingConfigs)
        );
      }
      if (table === 'charging_schedules') {
        return makeChain(
          () => s.chargingSchedules,
          defaultUpdate(() => s.chargingSchedules)
        );
      }
      if (table === 'automation_rules') {
        return makeChain(
          () => attachDevice(s.automationRules),
          defaultUpdate(() => s.automationRules)
        );
      }
      if (table === 'automation_rule_executions') {
        return makeChain(
          () => s.automationRuleExecutions,
          defaultUpdate(() => s.automationRuleExecutions),
          (item) => {
            s.seq += 1;
            const full = { id: `exec-${s.seq}`, ...item };
            s.automationRuleExecutions.push(full);
            return full;
          }
        );
      }
      if (table === 'charging_sessions') return makeChain(() => s.chargingSessions);
      if (table === 'device_telemetry') {
        return makeChain(
          () => s.deviceTelemetry,
          undefined,
          (item) => {
            s.seq += 1;
            const full = { id: `tel-${s.seq}`, ...item };
            s.deviceTelemetry.push(full);
            return full;
          }
        );
      }
      if (table === 'device_faults') {
        return makeChain(
          () => s.deviceFaults,
          defaultUpdate(() => s.deviceFaults),
          (item) => {
            s.seq += 1;
            const id = `99999999-9999-4999-8999-9999999999${String(s.seq).padStart(2, '0')}`;
            const full = { id, ...item };
            s.deviceFaults.push(full);
            return full;
          }
        );
      }
      if (table === 'device_fault_events') {
        return makeChain(
          () => s.deviceFaultEvents,
          undefined,
          (item) => {
            s.seq += 1;
            const full = { id: `fevt-${s.seq}`, created_at: new Date().toISOString(), ...item };
            s.deviceFaultEvents.push(full);
            return full;
          }
        );
      }
      if (table === 'safety_policies') {
        return makeChain(
          () => s.safetyPolicies,
          defaultUpdate(() => s.safetyPolicies),
          (item) => {
            s.seq += 1;
            const full = { id: `pol-${s.seq}`, created_at: new Date().toISOString(), ...item };
            s.safetyPolicies.push(full);
            return full;
          }
        );
      }
      if (table === 'safety_evaluations') {
        return makeChain(
          () => s.safetyEvaluations,
          undefined,
          (item) => {
            s.seq += 1;
            const full = { id: `seval-${s.seq}`, evaluated_at: new Date().toISOString(), ...item };
            s.safetyEvaluations.push(full);
            return full;
          }
        );
      }
      if (table === 'safety_recovery_attempts') {
        return makeChain(
          () => s.safetyRecoveryAttempts,
          undefined,
          (item) => {
            s.seq += 1;
            const full = { id: `rec-${s.seq}`, created_at: new Date().toISOString(), ...item };
            s.safetyRecoveryAttempts.push(full);
            return full;
          }
        );
      }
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
      if (table === 'device_events') {
        return makeChain(
          () => s.deviceEvents,
          undefined,
          (item) => {
            const full = { id: `devt-${s.deviceEvents.length + 1}`, ...item };
            s.deviceEvents.push(full);
            return full;
          }
        );
      }
      if (table === 'firmware_update_jobs') return makeChain(() => s.firmwareJobs);
      if (table === 'firmware_releases') return makeChain(() => s.firmwareReleases);
      if (table === 'security_audit_logs') {
        return makeChain(
          () => s.securityAuditLogs,
          undefined,
          (item) => {
            const full = { id: `aud-${s.securityAuditLogs.length + 1}`, ...item };
            s.securityAuditLogs.push(full);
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

vi.mock('../src/integrations/websocket/websocket.server.js', () => ({
  websocketGateway: {
    emitToUser: (userId: string, event: Record<string, unknown>) => {
      state.wsMessages.push({ userId, ...event });
    },
    isDeviceConnected: () => true,
    sendCommandToDevice: () => true,
  },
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
      const key = opts.sourceEventId;
      if (key && state.notifications.some((n) => n.sourceEventId === key)) {
        return { suppressed: true };
      }
      state.notifications.push(opts);
      return { suppressed: false, notificationId: `notif-${state.notifications.length}` };
    },
  },
}));

import { createApp } from '../src/app.js';

function resetAll() {
  resetElectricalTelemetryCachesForTests();
  state.currentUserId = OWNER_ID;
  state.currentEmail = 'owner@smartswitch.test';
  state.adminRoles = [
    { user_id: SUPER_ADMIN_ID, role: 'super_admin', is_active: true, permissions: ['*'] },
  ];
  state.profiles = [
    { id: SUPER_ADMIN_ID, email: 'admin@smartswitch.test', full_name: 'Admin', account_status: 'active' },
    { id: OWNER_ID, email: 'owner@smartswitch.test', full_name: 'Owner', account_status: 'active' },
    { id: OTHER_USER_ID, email: 'other@smartswitch.test', full_name: 'Other', account_status: 'active' },
  ];
  state.devices = [
    {
      id: DEVICE_ID,
      owner_id: OWNER_ID,
      device_identifier: DEVICE_IDENT,
      device_name: 'Universal Charger 240W',
      device_model: 'SS-ESP32-V1',
      hardware_revision: 'rev-c',
      firmware_version: '2.0.0',
      bootloader_version: '1.2.0',
      ota_supported: true,
      ota_transport: 'both',
      rollback_supported: true,
      device_status: 'active',
      connection_status: 'online',
      relay_state: 'OFF',
      firmware_health_state: 'OK',
      detected_protocol: 'USB_PD_EPR',
      negotiated_voltage_v: 20,
      negotiated_current_a: 5,
      negotiated_power_w: 100,
      charger_max_power_w: 240,
      cable_max_power_w: 100,
      device_max_power_w: 100,
      max_verified_power_w: 100,
      deleted_at: null,
    },
  ];
  state.deviceCredentials = [
    {
      device_id: DEVICE_ID,
      device_identifier: DEVICE_IDENT,
      device_auth_hash: 'test-hash-p13',
      is_active: true,
    },
  ];
  state.chargingConfigs = [
    {
      id: 'cfg-1',
      device_id: DEVICE_ID,
      owner_id: OWNER_ID,
      charging_mode: 'MANUAL_OFF',
      desired_charging_state: 'OFF',
      safety_locked: false,
      safety_lock_reason: null,
      thermal_warning_c: 55,
      thermal_critical_c: 70,
      configuration_version: 1,
      applied_version: 1,
      sync_status: 'SYNCHRONIZED',
      enabled: true,
    },
  ];
  state.chargingSchedules = [];
  state.automationRules = [];
  state.automationRuleExecutions = [];
  state.chargingSessions = [];
  state.deviceTelemetry = [
    {
      id: 'tel-init',
      device_id: DEVICE_ID,
      source: 'hardware_sensor',
      voltage: 20,
      current: 0,
      temperature: 32,
      measurement_valid: true,
      calibration_status: 'calibrated',
      reported_at: new Date().toISOString(),
    },
  ];
  state.deviceFaults = [];
  state.deviceFaultEvents = [];
  state.safetyPolicies = [{ ...DEFAULT_SAFETY_POLICY, policy_version: 'v1.0.0', is_active: true, max_power_envelope_w: 240, thermal_warning_c: 55, thermal_critical_c: 70, voltage_warning_pct: 108, voltage_critical_pct: 115, undervoltage_critical_pct: 80, current_warning_pct: 90, current_critical_pct: 105, power_warning_pct: 92, power_critical_pct: 105, stale_sensor_timeout_seconds: 90, stale_sensor_action: 'BLOCK_AND_SHUTDOWN' }];
  state.safetyEvaluations = [];
  state.safetyRecoveryAttempts = [];
  state.deviceCommands = [];
  state.deviceEvents = [];
  state.firmwareJobs = [];
  state.firmwareReleases = [];
  state.securityAuditLogs = [];
  state.wsMessages = [];
  state.notifications = [];
  state.seq = 1;
}

describe('Prompt 13: Centralized Safety Engine, Fault Detection & Recovery Management', () => {
  const app = createApp();

  beforeEach(() => {
    resetAll();
    process.env.DEVICE_COMMAND_HMAC_SECRET = 'p13-test-command-signing-secret-1234567890';
  });

  it('1. detects critical OVER_VOLTAGE, locks safety state, and dispatches shutdown', async () => {
    const nowIso = new Date().toISOString();
    await deviceTelemetryService.ingestControllerTelemetry({
      deviceId: DEVICE_ID,
      ownerId: OWNER_ID,
      rawPayload: {
        device_identifier: DEVICE_IDENT,
        output_voltage_v: 24.5, // >115% of 20V negotiated rail (23V)
        output_current_a: 2.0,
        temperature_c: 35,
        actual_switch_state: 'ON',
        reported_at: nowIso,
      },
    });
    expect(state.deviceFaults.some((f) => f.fault_code === 'OVER_VOLTAGE' && f.severity === 'critical')).toBe(true);
    expect(state.chargingConfigs[0].safety_locked).toBe(true);
    expect(state.deviceCommands.some((c) => c.command_type === 'POWER_OFF')).toBe(true);
  });

  it('2. detects UNDER_VOLTAGE condition while charging output is active', async () => {
    await deviceTelemetryService.ingestControllerTelemetry({
      deviceId: DEVICE_ID,
      ownerId: OWNER_ID,
      rawPayload: {
        device_identifier: DEVICE_IDENT,
        output_voltage_v: 14.0, // < 80% of 20V rail (16V)
        output_current_a: 1.5,
        temperature_c: 34,
        actual_switch_state: 'ON',
        reported_at: new Date().toISOString(),
      },
    });
    expect(state.deviceFaults.some((f) => f.fault_code === 'UNDER_VOLTAGE')).toBe(true);
  });

  it('3. detects critical OVER_CURRENT against negotiated contract ceiling', async () => {
    state.chargingConfigs[0].desired_charging_state = 'ON';
    await deviceTelemetryService.ingestControllerTelemetry({
      deviceId: DEVICE_ID,
      ownerId: OWNER_ID,
      rawPayload: {
        device_identifier: DEVICE_IDENT,
        output_voltage_v: 20.0,
        output_current_a: 5.4, // >105% of 5A (5.25A)
        temperature_c: 36,
        actual_switch_state: 'ON',
        reported_at: new Date().toISOString(),
      },
    });
    expect(state.deviceFaults.some((f) => f.fault_code === 'OVER_CURRENT' && f.safety_lock_activated)).toBe(true);
  });

  it('4. detects OVER_POWER relative to component-verified cap (cable 100W even though charger=240W)', async () => {
    state.chargingConfigs[0].desired_charging_state = 'ON';
    await deviceTelemetryService.ingestControllerTelemetry({
      deviceId: DEVICE_ID,
      ownerId: OWNER_ID,
      rawPayload: {
        device_identifier: DEVICE_IDENT,
        output_voltage_v: 20.0,
        output_current_a: 5.3, // 106W > 105W (105% of verified 100W cable limit)
        temperature_c: 38,
        actual_switch_state: 'ON',
        reported_at: new Date().toISOString(),
      },
    });
    expect(state.deviceFaults.some((f) => f.fault_code === 'OVER_POWER' && f.severity === 'critical')).toBe(true);
  });

  it('5. triggers CRITICAL_OVERTEMPERATURE shutdown and locks safety state at thermal critical threshold', async () => {
    await deviceTelemetryService.ingestControllerTelemetry({
      deviceId: DEVICE_ID,
      ownerId: OWNER_ID,
      rawPayload: {
        device_identifier: DEVICE_IDENT,
        output_voltage_v: 20,
        output_current_a: 2,
        temperature_c: 72.5,
        actual_switch_state: 'ON',
        reported_at: new Date().toISOString(),
      },
    });
    expect(state.deviceFaults.some((f) => f.fault_code === 'CRITICAL_OVERTEMPERATURE' && f.safety_lock_activated)).toBe(true);
    expect(state.chargingConfigs[0].safety_locked).toBe(true);
    expect(state.deviceCommands.some((c) => c.command_type === 'POWER_OFF')).toBe(true);
  });

  it('6. separates warning vs shutdown thresholds and validates admin threshold ordering', () => {
    const warnOnly = evaluateTelemetrySafetyRules({
      voltageV: 20,
      currentA: 4.6, // 92% -> OVER_CURRENT warning (no shutdown)
      measuredPowerW: 92, // 92% -> POWER_LIMIT_EXCEEDED warning
      chargerTempC: 58, // warning >= 55, < 70
      connectorTempC: null,
      actualSwitchState: 'ON',
      desiredChargingState: 'ON',
      negotiatedVoltageV: 20,
      negotiatedCurrentA: 5,
      maxVerifiedPowerW: 100,
    });
    expect(warnOnly.every((w) => w.severity === 'warning' && !w.requiresShutdown)).toBe(true);
    expect(() =>
      validateSafetyPolicyInput({ ...DEFAULT_SAFETY_POLICY, thermalWarningC: 75, thermalCriticalC: 70 })
    ).toThrow(/thermalWarningC/);
  });

  it('7. treats stale sensor readings as UNAVAILABLE and blocks POWER_ON safely', async () => {
    state.deviceTelemetry[0].reported_at = new Date(Date.now() - 180_000).toISOString();
    const gate = await safetyPolicyService.evaluateDeviceSafetyGate({
      deviceId: DEVICE_ID,
      deviceRow: state.devices[0],
      triggerSource: 'manual_command',
      commandType: 'POWER_ON',
    });
    expect(gate.sensorsFresh).toBe(false);
    expect(gate.chargingAllowed).toBe(false);
    expect(gate.overallState).not.toBe('SAFE');
  });

  it('8. treats missing sensor telemetry conservatively as UNAVAILABLE and blocks recovery', async () => {
    state.deviceTelemetry = [];
    state.currentUserId = OWNER_ID;
    const res = await request(app)
      .get(`/api/devices/${DEVICE_ID}/safety`)
      .set('Authorization', 'Bearer mock-owner');
    expect(res.status).toBe(200);
    expect(res.body.data.overallState).toBe('UNAVAILABLE');
    expect(res.body.data.sensorsAvailable).toBe(false);
    expect(res.body.data.recoveryEligibility.eligible).toBe(false);
  });

  it('9. rejects invalid, negative, or non-finite sensor measurements cleanly', async () => {
    await expect(
      deviceTelemetryService.ingestControllerTelemetry({
        deviceId: DEVICE_ID,
        ownerId: OWNER_ID,
        rawPayload: {
          device_identifier: DEVICE_IDENT,
          output_voltage_v: -5,
          output_current_a: 2,
          temperature_c: 30,
          actual_switch_state: 'ON',
          reported_at: new Date().toISOString(),
        },
      })
    ).rejects.toThrow();

    const invalidResult = await deviceTelemetryService.ingestControllerTelemetry({
      deviceId: DEVICE_ID,
      ownerId: OWNER_ID,
      rawPayload: {
        device_identifier: DEVICE_IDENT,
        output_voltage_v: 95, // accepted by schema (<=100), caught by range validator (>50? Wait >100)
        output_current_a: 2,
        temperature_c: 30,
        measurement_valid: false,
        actual_switch_state: 'ON',
        reported_at: new Date().toISOString(),
      },
    });
    expect(invalidResult.accepted).toBe(false);
    expect(invalidResult.rejectCode).toBe('INVALID_MEASUREMENT');
  });

  it('10. rejects out-of-order telemetry sequences and timestamps without advancing watermark', async () => {
    const t1 = new Date().toISOString();
    const t0 = new Date(Date.now() - 5000).toISOString();
    await deviceTelemetryService.ingestControllerTelemetry({
      deviceId: DEVICE_ID,
      ownerId: OWNER_ID,
      rawPayload: {
        device_identifier: DEVICE_IDENT,
        output_voltage_v: 20,
        output_current_a: 1,
        temperature_c: 30,
        telemetry_seq: 10,
        actual_switch_state: 'ON',
        reported_at: t1,
      },
    });
    const outOfOrder = await deviceTelemetryService.ingestControllerTelemetry({
      deviceId: DEVICE_ID,
      ownerId: OWNER_ID,
      rawPayload: {
        device_identifier: DEVICE_IDENT,
        output_voltage_v: 20,
        output_current_a: 1,
        temperature_c: 30,
        telemetry_seq: 9,
        actual_switch_state: 'ON',
        reported_at: t0,
      },
    });
    expect(outOfOrder.accepted).toBe(false);
    expect(outOfOrder.rejectCode).toBe('OUT_OF_ORDER_SEQUENCE');
  });

  it('11. deduplicates repeated active faults, increments occurrence_count, and records REPEATED event', async () => {
    const first = await faultMonitorService.reportFault({
      deviceId: DEVICE_ID,
      ownerId: OWNER_ID,
      faultCode: 'OVER_CURRENT',
      category: 'overcurrent',
      severity: 'critical',
      source: 'safety_engine',
      description: 'Over-current 5.4A',
      chargingDisabled: true,
      safetyLockActivated: true,
      sourceEventId: 'oc-1',
    });
    const second = await faultMonitorService.reportFault({
      deviceId: DEVICE_ID,
      ownerId: OWNER_ID,
      faultCode: 'OVER_CURRENT',
      category: 'overcurrent',
      severity: 'critical',
      source: 'safety_engine',
      description: 'Over-current 5.5A',
      chargingDisabled: true,
      safetyLockActivated: true,
      sourceEventId: 'oc-2',
    });
    expect(first.deduplicated).toBe(false);
    expect(second.deduplicated).toBe(true);
    expect(state.deviceFaults).toHaveLength(1);
    expect(state.deviceFaults[0].occurrence_count).toBe(2);
    expect(state.deviceFaultEvents.some((e) => e.event_type === 'REPEATED')).toBe(true);
  });

  it('12. generates idempotent shutdown POWER_OFF commands across repeated fault telemetry', async () => {
    state.chargingConfigs[0].desired_charging_state = 'ON';
    const baseMs = Math.floor(Date.now() / 60_000) * 60_000 + 10_000;
    await deviceTelemetryService.ingestControllerTelemetry({
      deviceId: DEVICE_ID,
      ownerId: OWNER_ID,
      nowMs: baseMs,
      rawPayload: {
        device_identifier: DEVICE_IDENT,
        output_voltage_v: 24.5,
        output_current_a: 2,
        temperature_c: 35,
        telemetry_seq: 1,
        actual_switch_state: 'ON',
        reported_at: new Date(baseMs).toISOString(),
      },
    });
    await deviceTelemetryService.ingestControllerTelemetry({
      deviceId: DEVICE_ID,
      ownerId: OWNER_ID,
      nowMs: baseMs + 2000,
      rawPayload: {
        device_identifier: DEVICE_IDENT,
        output_voltage_v: 24.6,
        output_current_a: 2,
        temperature_c: 35,
        telemetry_seq: 2,
        actual_switch_state: 'ON',
        reported_at: new Date(baseMs + 2000).toISOString(),
      },
    });
    // Both share the minute-bucketed commandIdentifier so duplicate POWER_OFF returns existing row
    expect(state.deviceCommands.filter((c) => c.command_type === 'POWER_OFF')).toHaveLength(1);
  });

  it('13. blocks POWER_ON commands whenever hardware safety lock is active (423 SAFETY_LOCKED)', async () => {
    state.chargingConfigs[0].safety_locked = true;
    state.chargingConfigs[0].safety_lock_reason = 'Test lock';
    await expect(
      deviceCommandDeliveryService.dispatchRemoteCommand({
        deviceId: DEVICE_ID,
        ownerId: OWNER_ID,
        commandType: 'POWER_ON',
        payload: {},
      })
    ).rejects.toMatchObject({ statusCode: 423, code: 'SAFETY_LOCKED' });
  });

  it('14. blocks custom automation rules during an active critical fault even if safety_locked flag lags', async () => {
    state.deviceFaults.push({
      id: 'flt-auto-1',
      device_id: DEVICE_ID,
      owner_id: OWNER_ID,
      fault_code: 'OVER_VOLTAGE',
      severity: 'critical',
      charging_disabled: true,
      safety_lock_activated: true,
      description: 'Active over-voltage',
      status: 'ACTIVE',
    });
    state.automationRules.push({
      id: 'rule-1',
      owner_id: OWNER_ID,
      device_id: DEVICE_ID,
      rule_name: 'Force ON',
      rule_type: 'manual_trigger',
      trigger_condition: { always: true },
      action: { command: 'POWER_ON' },
      priority: 10,
      enabled: true,
      timezone: 'UTC',
      execution_limits: {},
      retry_count: 0,
    });
    const out = await processAutomationRules({ nowMs: Date.now() });
    expect(out.executed).toBe(0);
    expect(state.deviceCommands).toHaveLength(0);
  });

  it('15. blocks scheduled charging activation during active critical fault or safety lock', async () => {
    state.chargingConfigs[0].charging_mode = 'SCHEDULE';
    state.deviceFaults.push({
      id: 'flt-sched-1',
      device_id: DEVICE_ID,
      owner_id: OWNER_ID,
      fault_code: 'CRITICAL_TEMPERATURE',
      severity: 'critical',
      charging_disabled: true,
      safety_lock_activated: true,
      description: 'Thermal lock active',
      status: 'ACTIVE',
    });
    state.chargingSchedules.push({
      id: 'sched-1',
      device_id: DEVICE_ID,
      owner_id: OWNER_ID,
      schedule_name: 'Morning Charge',
      start_time: '00:00',
      end_time: '23:59',
      timezone: 'UTC',
      repeat_days: [0, 1, 2, 3, 4, 5, 6],
      repeat_weekly: true,
      is_one_time: false,
      schedule_action: 'CHARGE_WINDOW',
      priority: 10,
      enabled: true,
    });
    const summary = await processScheduledCharging({ nowMs: Date.now() });
    expect(summary.skippedSafetyOrOverride).toBeGreaterThanOrEqual(1);
    expect(summary.activated).toBe(0);
    expect(state.chargingConfigs[0].desired_charging_state).toBe('OFF');
  });

  it('16. prevents reconnect reconciliation from replaying expired or unsafe POWER_ON requests', async () => {
    const pastIso = new Date(Date.now() - 60_000).toISOString();
    state.chargingConfigs[0].desired_charging_state = 'ON';
    state.chargingConfigs[0].safety_locked = true;
    state.deviceCommands.push({
      id: 'cmd-old-on',
      device_id: DEVICE_ID,
      owner_id: OWNER_ID,
      command_identifier: 'old_on_1',
      command_type: 'POWER_ON',
      command_status: 'PENDING',
      command_payload: {},
      expires_at: pastIso,
    });
    const res = await deviceReconciliationService.reconcileOnReconnect({
      deviceId: DEVICE_ID,
      deviceIdentifier: DEVICE_IDENT,
      reportedRelayState: 'OFF',
    });
    expect(res.expiredCommandIds).toContain('cmd-old-on');
    expect(res.deliveredPendingCommandIds).toHaveLength(0);
    expect(state.chargingConfigs[0].desired_charging_state).toBe('OFF');
  });

  it('17. escalates unacknowledged POWER_OFF timeout to critical COMMAND_ACK_TIMEOUT fault and safety lock', async () => {
    state.deviceCommands.push({
      id: 'cmd-off-timeout',
      device_id: DEVICE_ID,
      owner_id: OWNER_ID,
      command_identifier: 'therm_off_timeout_1',
      command_type: 'POWER_OFF',
      command_status: 'SENT',
      command_payload: { reason: 'critical_overtemperature_safety' },
      expires_at: new Date(Date.now() - 10_000).toISOString(),
    });
    const sweep = await deviceCommandDeliveryService.sweepExpiredCommands(Date.now(), 25);
    expect(sweep.safetyTimeoutCount).toBe(1);
    const fault = state.deviceFaults.find((f) => f.fault_code === 'COMMAND_ACK_TIMEOUT');
    expect(fault).toBeDefined();
    expect(fault?.shutdown_ack_status).toBe('TIMED_OUT');
    expect(fault?.safety_lock_activated).toBe(true);
    expect(state.chargingConfigs[0].safety_locked).toBe(true);
  });

  it('18. acknowledges fault without clearing active fault status or safety lock', async () => {
    const fid = '99999999-9999-4999-8999-999999999918';
    state.deviceFaults.push({
      id: fid,
      device_id: DEVICE_ID,
      owner_id: OWNER_ID,
      fault_code: 'OVER_VOLTAGE',
      severity: 'critical',
      charging_disabled: true,
      safety_lock_activated: true,
      description: 'Over voltage latched',
      status: 'ACTIVE',
      investigation_status: 'OPEN',
    });
    state.chargingConfigs[0].safety_locked = true;

    const ackRes = await request(app)
      .post(`/api/devices/${DEVICE_ID}/safety/faults/${fid}/acknowledge`)
      .set('Authorization', 'Bearer mock-owner')
      .send({ investigationStatus: 'INVESTIGATING', note: 'Checking cable' });

    expect(ackRes.status).toBe(200);
    expect(state.deviceFaults[0].status).toBe('ACTIVE');
    expect(state.deviceFaults[0].investigation_status).toBe('INVESTIGATING');
    expect(state.chargingConfigs[0].safety_locked).toBe(true);
  });

  it('19. blocks safety recovery while hazardous over-voltage or over-temperature telemetry persists', async () => {
    state.deviceTelemetry[0].temperature = 75;
    state.chargingConfigs[0].safety_locked = true;
    const res = await request(app)
      .post(`/api/devices/${DEVICE_ID}/safety/recover`)
      .set('Authorization', 'Bearer mock-owner')
      .send({ physicalInspectionConfirmed: true });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('RECOVERY_PRECONDITION_FAILED');
    expect(state.chargingConfigs[0].safety_locked).toBe(true);
  });

  it('20. blocks safety recovery when sensors are stale or invalid', async () => {
    state.deviceTelemetry[0].reported_at = new Date(Date.now() - 300_000).toISOString();
    state.chargingConfigs[0].safety_locked = true;
    const res = await request(app)
      .post(`/api/devices/${DEVICE_ID}/safety/recover`)
      .set('Authorization', 'Bearer mock-owner')
      .send({ physicalInspectionConfirmed: true });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('RECOVERY_PRECONDITION_FAILED');
  });

  it('21. executes verified safety recovery when conditions are healthy and keeps relay desire OFF', async () => {
    state.deviceFaults.push({
      id: '99999999-9999-4999-8999-999999999921',
      device_id: DEVICE_ID,
      owner_id: OWNER_ID,
      fault_code: 'UNDER_VOLTAGE',
      severity: 'warning',
      charging_disabled: true,
      safety_lock_activated: true,
      requires_physical_inspection: false,
      recovery_eligibility: 'OWNER_VERIFIED',
      description: 'Transient under-voltage',
      status: 'ACTIVE',
    });
    state.chargingConfigs[0].safety_locked = true;

    const res = await request(app)
      .post(`/api/devices/${DEVICE_ID}/safety/recover`)
      .set('Authorization', 'Bearer mock-owner')
      .send({ notes: 'Supply stabilized' });

    expect(res.status).toBe(200);
    expect(res.body.data.recovered).toBe(true);
    expect(state.deviceFaults[0].status).toBe('RECOVERED');
    expect(state.chargingConfigs[0].safety_locked).toBe(false);
    expect(state.chargingConfigs[0].desired_charging_state).toBe('OFF');
  });

  it('22. rejects unauthorized recovery request from non-owner user', async () => {
    state.currentUserId = OTHER_USER_ID;
    const res = await request(app)
      .post(`/api/devices/${DEVICE_ID}/safety/recover`)
      .set('Authorization', 'Bearer mock-other')
      .send({ physicalInspectionConfirmed: true });
    expect(res.status).toBe(403);
  });

  it('23. enforces owner isolation across /safety overview, /faults, and /lock endpoints', async () => {
    state.currentUserId = OTHER_USER_ID;
    const [ovRes, fltRes, lckRes] = await Promise.all([
      request(app).get(`/api/devices/${DEVICE_ID}/safety`).set('Authorization', 'Bearer mock-other'),
      request(app).get(`/api/devices/${DEVICE_ID}/safety/faults`).set('Authorization', 'Bearer mock-other'),
      request(app).post(`/api/devices/${DEVICE_ID}/safety/lock`).set('Authorization', 'Bearer mock-other').send({ reason: 'Tamper' }),
    ]);
    expect([403, 404]).toContain(ovRes.status);
    expect([403, 404]).toContain(fltRes.status);
    expect([403, 404]).toContain(lckRes.status);
  });

  it('24. suppresses duplicate notifications for repeated active faults', async () => {
    await faultMonitorService.reportFault({
      deviceId: DEVICE_ID,
      ownerId: OWNER_ID,
      faultCode: 'OVER_TEMPERATURE',
      category: 'overtemperature',
      severity: 'warning',
      source: 'backend_monitor',
      description: 'Temp 58C',
      chargingDisabled: false,
      safetyLockActivated: false,
      sourceEventId: 'temp-dup-1',
    });
    await faultMonitorService.reportFault({
      deviceId: DEVICE_ID,
      ownerId: OWNER_ID,
      faultCode: 'OVER_TEMPERATURE',
      category: 'overtemperature',
      severity: 'warning',
      source: 'backend_monitor',
      description: 'Temp 59C',
      chargingDisabled: false,
      safetyLockActivated: false,
      sourceEventId: 'temp-dup-2',
    });
    expect(state.notifications.filter((n) => n.eventType === 'overtemperature_detected')).toHaveLength(1);
  });

  it('25. blocks OTA firmware updates while safety lock or active critical fault is enforced', async () => {
    state.chargingConfigs[0].safety_locked = true;
    state.deviceFaults.push({
      id: 'flt-ota-blk',
      device_id: DEVICE_ID,
      owner_id: OWNER_ID,
      fault_code: 'CRITICAL_TEMPERATURE',
      status: 'ACTIVE',
    });
    const chk = await firmwareService.checkDeviceUpdate(
      { userId: OWNER_ID, email: 'owner@smartswitch.test', accessToken: 'mock-owner', supabase: createMockSupabase(state) as never },
      DEVICE_ID
    );
    expect(chk.safetyReady).toBe(false);
    expect(chk.safetyBlockReasons.length).toBeGreaterThan(0);
  });

  it('26. paginates and filters fault history cleanly by status and fault domain', async () => {
    state.deviceFaults.push(
      { id: 'f1', device_id: DEVICE_ID, owner_id: OWNER_ID, fault_code: 'OVER_VOLTAGE', fault_domain: 'ELECTRICAL', severity: 'critical', status: 'ACTIVE', detected_at: '2026-12-05T10:00:00Z' },
      { id: 'f2', device_id: DEVICE_ID, owner_id: OWNER_ID, fault_code: 'CRITICAL_TEMPERATURE', fault_domain: 'THERMAL', severity: 'critical', status: 'RECOVERED', detected_at: '2026-12-05T11:00:00Z' },
      { id: 'f3', device_id: DEVICE_ID, owner_id: OWNER_ID, fault_code: 'OVER_TEMPERATURE', fault_domain: 'THERMAL', severity: 'warning', status: 'RECOVERED', detected_at: '2026-12-05T12:00:00Z' }
    );
    const res = await request(app)
      .get(`/api/devices/${DEVICE_ID}/safety/faults?status=RECOVERED&domain=THERMAL&page=1&limit=1`)
      .set('Authorization', 'Bearer mock-owner');
    expect(res.status).toBe(200);
    expect(res.body.data.items).toHaveLength(1);
    expect(res.body.data.total).toBe(2);
  });

  it('27. handles concurrent recovery requests and concurrent fault updates atomically without duplicate corruption', async () => {
    state.deviceFaults.push({
      id: '99999999-9999-4999-8999-999999999927',
      device_id: DEVICE_ID,
      owner_id: OWNER_ID,
      fault_code: 'UNDER_VOLTAGE',
      severity: 'warning',
      charging_disabled: true,
      safety_lock_activated: true,
      requires_physical_inspection: false,
      recovery_eligibility: 'OWNER_VERIFIED',
      description: 'Grid sag',
      status: 'ACTIVE',
    });
    state.chargingConfigs[0].safety_locked = true;
    const authCtx = {
      userId: OWNER_ID,
      email: 'owner@smartswitch.test',
      accessToken: 'mock-owner',
      supabase: createMockSupabase(state) as never,
    };
    const [r1, r2] = await Promise.all([
      safetyPolicyService.requestSafetyRecovery(authCtx, DEVICE_ID, { notes: 'Concurrent 1' }),
      safetyPolicyService.requestSafetyRecovery(authCtx, DEVICE_ID, { notes: 'Concurrent 2' }),
    ]);
    const totalResolved = r1.resolvedFaultIds.length + r2.resolvedFaultIds.length;
    expect(totalResolved).toBe(1);
    expect(state.deviceFaults[0].status).toBe('RECOVERED');
  });

  it('28. requires both fresh valid sensor telemetry AND physical inspection confirmation for sensor failures', async () => {
    state.deviceFaults.push({
      id: '99999999-9999-4999-8999-999999999928',
      device_id: DEVICE_ID,
      owner_id: OWNER_ID,
      fault_code: 'TEMPERATURE_SENSOR_FAILURE',
      severity: 'critical',
      charging_disabled: true,
      safety_lock_activated: true,
      requires_physical_inspection: true,
      recovery_eligibility: 'PHYSICAL_INSPECTION_REQUIRED',
      description: 'NTC thermistor shorted',
      status: 'ACTIVE',
    });
    state.chargingConfigs[0].safety_locked = true;

    // Missing physicalInspectionConfirmed -> blocked
    const deniedNoCheck = await request(app)
      .post(`/api/devices/${DEVICE_ID}/safety/recover`)
      .set('Authorization', 'Bearer mock-owner')
      .send({ physicalInspectionConfirmed: false });
    expect(deniedNoCheck.status).toBe(409);

    // Invalid sensor reading even with physical check -> blocked
    state.deviceTelemetry[0].measurement_valid = false;
    const deniedBadSensor = await request(app)
      .post(`/api/devices/${DEVICE_ID}/safety/recover`)
      .set('Authorization', 'Bearer mock-owner')
      .send({ physicalInspectionConfirmed: true });
    expect(deniedBadSensor.status).toBe(409);

    // Fresh valid sensor + physical check -> allowed
    state.deviceTelemetry[0].measurement_valid = true;
    state.deviceTelemetry[0].reported_at = new Date().toISOString();
    const ok = await request(app)
      .post(`/api/devices/${DEVICE_ID}/safety/recover`)
      .set('Authorization', 'Bearer mock-owner')
      .send({ physicalInspectionConfirmed: true, notes: 'Replaced thermistor probe' });
    expect(ok.status).toBe(200);
    expect(ok.body.data.recovered).toBe(true);
  });
});
