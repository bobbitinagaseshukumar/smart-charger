import request from 'supertest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  deviceDiagnosticsService,
  pickHighestSeverityStatus,
} from '../src/modules/monitoring/services/device-diagnostics.service.js';
import { deviceTroubleshootingService } from '../src/modules/monitoring/services/device-troubleshooting.service.js';
import { deviceDiagnosticReportService } from '../src/modules/monitoring/services/device-diagnostic-report.service.js';
import { safetyPolicyService } from '../src/modules/monitoring/services/safety-policy.service.js';

const OWNER_ID = '22222222-2222-4222-8222-222222222222';
const OTHER_USER_ID = '33333333-3333-4333-8333-333333333333';
const DEVICE_ID = '44444444-4444-4444-8444-444444444444';
const NOW_MS = new Date('2026-12-06T12:00:00.000Z').getTime();

const state = vi.hoisted(() => ({
  currentUserId: '22222222-2222-4222-8222-222222222222',
  currentEmail: 'owner@smartswitch.test',
  throwTable: null as string | null,
  hasWsSocket: true,
  profiles: [] as Array<Record<string, unknown>>,
  devices: [] as Array<Record<string, unknown>>,
  deviceInternalCredentials: [] as Array<Record<string, unknown>>,
  pairingSessions: [] as Array<Record<string, unknown>>,
  chargingConfigs: [] as Array<Record<string, unknown>>,
  chargingSchedules: [] as Array<Record<string, unknown>>,
  chargingSessions: [] as Array<Record<string, unknown>>,
  deviceTelemetry: [] as Array<Record<string, unknown>>,
  deviceCommands: [] as Array<Record<string, unknown>>,
  deviceFaults: [] as Array<Record<string, unknown>>,
  deviceEvents: [] as Array<Record<string, unknown>>,
  usbPdContracts: [] as Array<Record<string, unknown>>,
  devicePowerCapabilities: [] as Array<Record<string, unknown>>,
  cableObservations: [] as Array<Record<string, unknown>>,
  protocolSelectionEvents: [] as Array<Record<string, unknown>>,
  firmwareUpdateJobs: [] as Array<Record<string, unknown>>,
  targetDeviceProfiles: [] as Array<Record<string, unknown>>,
  diagnosticRuns: [] as Array<Record<string, unknown>>,
  diagnosticFindings: [] as Array<Record<string, unknown>>,
  troubleshootingEvents: [] as Array<Record<string, unknown>>,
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
        return true;
      })
    );

  const makeChain = (
    table: string,
    rowsSource: () => Array<Record<string, unknown>>,
    onInsert?: (item: Record<string, unknown>) => Record<string, unknown>
  ) => {
    const filters: Array<{ op: string; col: string; val: unknown }> = [];
    let limitN: number | null = null;
    let rangeBounds: [number, number] | null = null;
    let orderCol: string | null = null;
    let orderAsc = true;

    const resolveRows = () => {
      if (state.throwTable === table) {
        return { data: null, count: null, error: { message: `Injected query failure on ${table}` } };
      }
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
      if (rangeBounds) out = out.slice(rangeBounds[0], rangeBounds[1] + 1);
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
      order: (col?: string, opts?: { ascending?: boolean }) => {
        if (col) orderCol = col;
        orderAsc = opts?.ascending !== false;
        return chain;
      },
      limit: (n: number) => {
        limitN = n;
        return chain;
      },
      range: (from: number, to: number) => {
        rangeBounds = [from, to];
        return chain;
      },
      maybeSingle: async () => {
        const r = resolveRows();
        if (r.error) return { data: null, error: r.error };
        return { data: r.data?.[0] ?? null, error: null };
      },
      single: async () => {
        const r = resolveRows();
        if (r.error) return { data: null, error: r.error };
        return { data: r.data?.[0] ?? null, error: null };
      },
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
      then: (resolve: (v: unknown) => void) => Promise.resolve(resolveRows()).then(resolve),
    };
    return chain;
  };

  return (s: typeof state) => ({
    auth: {
      getUser: async () => ({
        data: { user: { id: s.currentUserId, email: s.currentEmail } },
        error: null,
      }),
    },
    from: (table: string) => {
      const nextId = (prefix: string) => {
        s.seq += 1;
        return `00000000-0000-4000-8000-${String(s.seq).padStart(12, '0')}`;
      };
      if (table === 'profiles') return makeChain(table, () => s.profiles);
      if (table === 'devices') return makeChain(table, () => s.devices);
      if (table === 'device_internal_credentials')
        return makeChain(table, () => s.deviceInternalCredentials);
      if (table === 'device_pairing_sessions') return makeChain(table, () => s.pairingSessions);
      if (table === 'charging_configurations') return makeChain(table, () => s.chargingConfigs);
      if (table === 'charging_schedules') return makeChain(table, () => s.chargingSchedules);
      if (table === 'charging_sessions') return makeChain(table, () => s.chargingSessions);
      if (table === 'device_telemetry') return makeChain(table, () => s.deviceTelemetry);
      if (table === 'device_commands') return makeChain(table, () => s.deviceCommands);
      if (table === 'device_faults') return makeChain(table, () => s.deviceFaults);
      if (table === 'device_events') return makeChain(table, () => s.deviceEvents);
      if (table === 'usb_pd_negotiated_contracts') return makeChain(table, () => s.usbPdContracts);
      if (table === 'device_power_capabilities')
        return makeChain(table, () => s.devicePowerCapabilities);
      if (table === 'cable_capability_observations') return makeChain(table, () => s.cableObservations);
      if (table === 'protocol_selection_events')
        return makeChain(table, () => s.protocolSelectionEvents);
      if (table === 'firmware_update_jobs') return makeChain(table, () => s.firmwareUpdateJobs);
      if (table === 'target_device_profiles') return makeChain(table, () => s.targetDeviceProfiles);
      if (table === 'security_audit_logs')
        return makeChain(table, () => s.securityAuditLogs, (item) => {
          const full = { id: nextId('aud'), ...item };
          s.securityAuditLogs.push(full);
          return full;
        });
      if (table === 'device_diagnostic_runs')
        return makeChain(table, () => s.diagnosticRuns, (item) => {
          const full = {
            id: nextId('run'),
            created_at: new Date(NOW_MS).toISOString(),
            ...item,
          };
          s.diagnosticRuns.push(full);
          return full;
        });
      if (table === 'device_diagnostic_findings')
        return makeChain(table, () => s.diagnosticFindings, (item) => {
          const full = { id: nextId('fnd'), ...item };
          s.diagnosticFindings.push(full);
          return full;
        });
      if (table === 'device_troubleshooting_events')
        return makeChain(table, () => s.troubleshootingEvents, (item) => {
          const full = {
            id: nextId('trb'),
            created_at: new Date(NOW_MS).toISOString(),
            ...item,
          };
          s.troubleshootingEvents.push(full);
          return full;
        });
      return makeChain(table, () => []);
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
    hasDeviceSocket: () => state.hasWsSocket,
    emitToUser: () => undefined,
    getMetrics: () => ({ connectedClients: 1, connectedDevices: state.hasWsSocket ? 1 : 0 }),
  },
}));

vi.mock('../src/modules/notifications/services/notification-dispatcher.service.js', () => ({
  notificationDispatcherService: {
    dispatch: async (opts: Record<string, unknown>) => {
      const key = `${opts.userId}:${opts.eventType}:${opts.sourceEventId ?? ''}`;
      if (!state.notifications.some((n) => n._dedupKey === key)) {
        state.notifications.push({ ...opts, _dedupKey: key });
      }
      return { notificationId: `notif-${state.notifications.length}` };
    },
  },
}));

import { createApp } from '../src/app.js';

const ownerAuth = () => ({
  userId: OWNER_ID,
  email: 'owner@smartswitch.test',
  accessToken: 'synthetic-owner-token',
  supabase: createMockSupabase(state) as never,
});

function resetHealthyBaseline() {
  state.currentUserId = OWNER_ID;
  state.currentEmail = 'owner@smartswitch.test';
  state.throwTable = null;
  state.hasWsSocket = true;
  state.seq = 1;
  state.profiles = [
    { id: OWNER_ID, email: 'owner@smartswitch.test', full_name: 'Owner', account_status: 'active' },
    { id: OTHER_USER_ID, email: 'other@smartswitch.test', full_name: 'Other', account_status: 'active' },
  ];
  state.devices = [
    {
      id: DEVICE_ID,
      owner_id: OWNER_ID,
      device_identifier: 'sw_p19_charger_01',
      device_name: 'Smart Charger Diagnostics Unit',
      device_status: 'active',
      device_category: 'universal_usb_c',
      connection_status: 'online',
      connection_state: 'ONLINE',
      connection_type: 'wifi',
      last_seen_at: new Date(NOW_MS - 15_000).toISOString(),
      last_heartbeat_at: new Date(NOW_MS - 15_000).toISOString(),
      missed_heartbeat_count: 0,
      last_disconnect_reason: null,
      relay_state: 'ON',
      safety_lock_active: false,
      firmware_version: '1.4.2',
      firmware_health_state: 'HEALTHY',
      max_power_w: 100,
      cable_emarker_verified: true,
      deleted_at: null,
    },
  ];
  state.deviceInternalCredentials = [
    {
      device_id: DEVICE_ID,
      device_auth_hash: 'synthetic_hashed_credential_never_exposed',
      revoked_at: null,
      credential_version: 2,
    },
  ];
  state.pairingSessions = [
    {
      id: 'pair-1',
      device_id: DEVICE_ID,
      pairing_method: 'wifi',
      pairing_status: 'completed',
      created_at: new Date(NOW_MS - 86_400_000).toISOString(),
    },
  ];
  state.chargingConfigs = [
    {
      id: 'cfg-1',
      device_id: DEVICE_ID,
      owner_id: OWNER_ID,
      enabled: true,
      safety_locked: false,
      desired_charging_state: 'ON',
      charging_mode: 'MANUAL',
      automation_state: 'IDLE',
      override_state: null,
    },
  ];
  state.chargingSchedules = [];
  state.chargingSessions = [
    {
      id: 'sess-1',
      device_id: DEVICE_ID,
      owner_id: OWNER_ID,
      session_state: 'CHARGING_ACTIVE',
      started_at: new Date(NOW_MS - 1_800_000).toISOString(),
    },
  ];
  state.deviceTelemetry = [
    {
      id: 'tel-1',
      device_id: DEVICE_ID,
      source: 'hardware_sensor',
      measurement_source: 'MEASURED_HARDWARE',
      voltage: 20.0,
      current: 3.0,
      power_watts: 60.0,
      temperature: 38.5,
      charger_temp_c: 38.5,
      connector_temp_c: 34.0,
      energy_wh_cumulative: 42.5,
      reported_at: new Date(NOW_MS - 10_000).toISOString(),
    },
  ];
  state.deviceCommands = [
    {
      id: 'cmd-1',
      device_id: DEVICE_ID,
      owner_id: OWNER_ID,
      command_identifier: 'cmd_on_01',
      command_type: 'POWER_ON',
      command_status: 'EXECUTED',
      created_at: new Date(NOW_MS - 1_800_000).toISOString(),
      acknowledged_at: new Date(NOW_MS - 1_799_000).toISOString(),
      executed_at: new Date(NOW_MS - 1_798_000).toISOString(),
    },
  ];
  state.deviceFaults = [];
  state.deviceEvents = [
    {
      id: 'evt-1',
      device_id: DEVICE_ID,
      event_type: 'device_connected',
      event_source: 'cloud_gateway',
      occurred_at: new Date(NOW_MS - 3_600_000).toISOString(),
    },
  ];
  state.usbPdContracts = [
    {
      id: 'pd-1',
      device_id: DEVICE_ID,
      protocol_mode: 'USB_PD_3_1',
      verification_status: 'VERIFIED',
      negotiated_voltage_v: 20,
      negotiated_current_a: 5,
      negotiated_power_w: 100,
      negotiated_at: new Date(NOW_MS - 1_800_000).toISOString(),
    },
  ];
  state.devicePowerCapabilities = [
    {
      id: 'cap-1',
      device_id: DEVICE_ID,
      verified_max_power_w: 100,
      epr_eligible: false,
      updated_at: new Date(NOW_MS - 1_800_000).toISOString(),
    },
  ];
  state.cableObservations = [
    {
      id: 'cbl-1',
      device_id: DEVICE_ID,
      emarker_verified: true,
      observed_at: new Date(NOW_MS - 1_800_000).toISOString(),
    },
  ];
  state.protocolSelectionEvents = [];
  state.firmwareUpdateJobs = [];
  state.targetDeviceProfiles = [
    {
      id: 'prof-1',
      owner_id: OWNER_ID,
      charger_device_id: DEVICE_ID,
      display_name: 'Laptop USB-C PD',
      is_active: true,
    },
  ];
  state.diagnosticRuns = [];
  state.diagnosticFindings = [];
  state.troubleshootingEvents = [];
  state.securityAuditLogs = [];
  state.notifications = [];
}

beforeEach(() => {
  resetHealthyBaseline();
});

describe('Prompt 19 — Advanced Device Diagnostics, Connectivity Health & Troubleshooting', () => {
  it('1-7. evaluates healthy heartbeat, stale/missing heartbeat, WebSocket disconnect, auth failure, revoked credentials, and unknown state', async () => {
    // 1. Healthy baseline
    const healthy = await deviceDiagnosticsService.evaluateDeviceDiagnostics(ownerAuth(), DEVICE_ID, {
      nowMs: NOW_MS,
    });
    expect(healthy.overallStatus).toBe('HEALTHY');
    expect(healthy.connectivity.credentialStatus).toBe('ACTIVE');

    // 2. Stale heartbeat
    state.devices[0].last_heartbeat_at = new Date(NOW_MS - 5 * 60_000).toISOString();
    state.devices[0].last_seen_at = state.devices[0].last_heartbeat_at;
    const staleHb = await deviceDiagnosticsService.evaluateDeviceDiagnostics(ownerAuth(), DEVICE_ID, {
      nowMs: NOW_MS,
    });
    expect(staleHb.findings.some((f) => f.findingCode === 'HEARTBEAT_STALE')).toBe(true);

    // 3. Missing heartbeat (while non-offline)
    state.devices[0].last_heartbeat_at = null;
    state.devices[0].last_seen_at = null;
    const missingHb = await deviceDiagnosticsService.evaluateDeviceDiagnostics(ownerAuth(), DEVICE_ID, {
      nowMs: NOW_MS,
    });
    expect(missingHb.findings.some((f) => f.findingCode === 'HEARTBEAT_MISSING')).toBe(true);

    // 4. WebSocket disconnected when heartbeat is recent
    state.devices[0].last_heartbeat_at = new Date(NOW_MS - 10_000).toISOString();
    state.hasWsSocket = false;
    const wsDisc = await deviceDiagnosticsService.evaluateDeviceDiagnostics(ownerAuth(), DEVICE_ID, {
      nowMs: NOW_MS,
    });
    expect(wsDisc.findings.some((f) => f.findingCode === 'WEBSOCKET_DISCONNECTED')).toBe(true);
    state.hasWsSocket = true;

    // 5. Device authentication failure
    state.deviceFaults.push({
      id: 'flt-auth',
      device_id: DEVICE_ID,
      owner_id: OWNER_ID,
      fault_code: 'DEVICE_AUTHENTICATION_FAILURE',
      severity: 'critical',
      status: 'ACTIVE',
      requires_physical_inspection: true,
      detected_at: new Date(NOW_MS - 5_000).toISOString(),
    });
    const authFail = await deviceDiagnosticsService.evaluateDeviceDiagnostics(ownerAuth(), DEVICE_ID, {
      nowMs: NOW_MS,
    });
    expect(authFail.findings.some((f) => f.findingCode === 'DEVICE_AUTH_FAILED')).toBe(true);
    state.deviceFaults = [];

    // 6. Revoked credentials
    state.deviceInternalCredentials[0].revoked_at = new Date(NOW_MS - 1_000).toISOString();
    const revoked = await deviceDiagnosticsService.evaluateDeviceDiagnostics(ownerAuth(), DEVICE_ID, {
      nowMs: NOW_MS,
    });
    expect(revoked.connectivity.credentialStatus).toBe('REVOKED');
    expect(revoked.overallStatus).toBe('CRITICAL');
    state.deviceInternalCredentials[0].revoked_at = null;

    // 7. Unknown connection state
    state.devices[0].connection_status = 'unknown';
    state.devices[0].connection_state = 'UNKNOWN';
    state.devices[0].last_heartbeat_at = null;
    state.devices[0].last_seen_at = null;
    const unknown = await deviceDiagnosticsService.evaluateDeviceDiagnostics(ownerAuth(), DEVICE_ID, {
      nowMs: NOW_MS,
    });
    expect(unknown.findings.some((f) => f.findingCode === 'CONNECTION_UNKNOWN')).toBe(true);
  });

  it('8-14. evaluates fresh/stale telemetry, missing temp, invalid range, out-of-order frames, missing energy counter, and partial telemetry', async () => {
    // 8. Fresh telemetry
    const fresh = await deviceDiagnosticsService.evaluateDeviceDiagnostics(ownerAuth(), DEVICE_ID, {
      nowMs: NOW_MS,
    });
    expect(fresh.telemetry.freshness).toBe('FRESH');
    expect(fresh.telemetry.voltageAvailable).toBe(true);

    // 9. Stale telemetry
    state.deviceTelemetry[0].reported_at = new Date(NOW_MS - 5 * 60_000).toISOString();
    const stale = await deviceDiagnosticsService.evaluateDeviceDiagnostics(ownerAuth(), DEVICE_ID, {
      nowMs: NOW_MS,
    });
    expect(stale.telemetry.freshness).toBe('STALE');
    expect(stale.findings.some((f) => f.findingCode === 'TELEMETRY_STALE')).toBe(true);

    // 10. Missing temperature sensor
    state.deviceTelemetry[0].reported_at = new Date(NOW_MS - 10_000).toISOString();
    state.deviceTelemetry[0].temperature = null;
    state.deviceTelemetry[0].charger_temp_c = null;
    state.deviceTelemetry[0].connector_temp_c = null;
    const noTemp = await deviceDiagnosticsService.evaluateDeviceDiagnostics(ownerAuth(), DEVICE_ID, {
      nowMs: NOW_MS,
    });
    expect(noTemp.telemetry.chargerTempAvailable).toBe(false);
    expect(noTemp.findings.some((f) => f.findingCode === 'TEMPERATURE_SENSOR_MISSING')).toBe(true);
    state.deviceTelemetry[0].charger_temp_c = 36;

    // 11. Invalid electrical measurement (150V outside 0..100V)
    state.deviceTelemetry[0].voltage = 150;
    const invalid = await deviceDiagnosticsService.evaluateDeviceDiagnostics(ownerAuth(), DEVICE_ID, {
      nowMs: NOW_MS,
    });
    expect(invalid.telemetry.invalidMeasurementCount).toBeGreaterThan(0);
    expect(invalid.findings.some((f) => f.findingCode === 'TELEMETRY_INVALID')).toBe(true);
    state.deviceTelemetry[0].voltage = 20;

    // 12. Out-of-order telemetry frames (newer reported_at arrived first; older reported_at arrived second)
    state.deviceTelemetry = [
      {
        ...state.deviceTelemetry[0],
        id: 'tel-older-arrived-latest',
        reported_at: new Date(NOW_MS - 40_000).toISOString(),
        created_at: new Date(NOW_MS - 1_000).toISOString(),
      },
      {
        ...state.deviceTelemetry[0],
        id: 'tel-newer',
        reported_at: new Date(NOW_MS - 5_000).toISOString(),
        created_at: new Date(NOW_MS - 5_000).toISOString(),
      },
    ];
    const ooo = await deviceDiagnosticsService.evaluateDeviceDiagnostics(ownerAuth(), DEVICE_ID, {
      nowMs: NOW_MS,
    });
    expect(ooo.telemetry.outOfOrderFrameCount).toBeGreaterThan(0);
    expect(ooo.findings.some((f) => f.findingCode === 'TELEMETRY_OUT_OF_ORDER')).toBe(true);
    state.deviceTelemetry = [state.deviceTelemetry[1]];

    // 13. Hardware energy counter unavailable
    state.deviceTelemetry[0].energy_wh_cumulative = null;
    const noEnergy = await deviceDiagnosticsService.evaluateDeviceDiagnostics(ownerAuth(), DEVICE_ID, {
      nowMs: NOW_MS,
    });
    expect(noEnergy.telemetry.hardwareEnergyCounterAvailable).toBe(false);
    expect(noEnergy.findings.some((f) => f.findingCode === 'ENERGY_COUNTER_UNAVAILABLE')).toBe(true);

    // 14. Partial electrical coverage (missing current)
    state.deviceTelemetry[0].current = null;
    const partial = await deviceDiagnosticsService.evaluateDeviceDiagnostics(ownerAuth(), DEVICE_ID, {
      nowMs: NOW_MS,
    });
    expect(partial.telemetry.missingFields).toContain('current');
    expect(partial.findings.some((f) => f.findingCode === 'PARTIAL_TELEMETRY')).toBe(true);
  });

  it('15-24. evaluates POWER_ON/OFF ACKs & timeouts, safety locks never hidden by green telemetry, physical inspection, overrides, and PD restrictions', async () => {
    // 15 & 18. Verified POWER_ON and POWER_OFF ACKs
    state.deviceCommands.push({
      id: 'cmd-off-ok',
      device_id: DEVICE_ID,
      owner_id: OWNER_ID,
      command_identifier: 'cmd_off_ok',
      command_type: 'POWER_OFF',
      command_status: 'EXECUTED',
      created_at: new Date(NOW_MS - 3_600_000).toISOString(),
      executed_at: new Date(NOW_MS - 3_599_000).toISOString(),
    });
    const base = await deviceDiagnosticsService.evaluateDeviceDiagnostics(ownerAuth(), DEVICE_ID, {
      nowMs: NOW_MS,
    });
    expect(base.chargingOperation.lastPowerOnAckAt).toBeTruthy();
    expect(base.safetyAndFaults.lastConfirmedShutdownAt).toBeTruthy();

    // 16. Failed POWER_ON ACK
    state.deviceCommands.unshift({
      id: 'cmd-on-fail',
      device_id: DEVICE_ID,
      owner_id: OWNER_ID,
      command_identifier: 'cmd_on_fail',
      command_type: 'POWER_ON',
      command_status: 'FAILED',
      error_message: 'Relay interlock rejected command.',
      created_at: new Date(NOW_MS - 10_000).toISOString(),
    });
    const failedOn = await deviceDiagnosticsService.evaluateDeviceDiagnostics(ownerAuth(), DEVICE_ID, {
      nowMs: NOW_MS,
    });
    expect(failedOn.findings.some((f) => f.findingCode === 'COMMAND_FAILED')).toBe(true);

    // 17. POWER_ON timeout
    state.deviceCommands[0].command_status = 'TIMED_OUT';
    const timedOutOn = await deviceDiagnosticsService.evaluateDeviceDiagnostics(ownerAuth(), DEVICE_ID, {
      nowMs: NOW_MS,
    });
    expect(timedOutOn.findings.some((f) => f.findingCode === 'COMMAND_TIMEOUT')).toBe(true);

    // 19. Unconfirmed POWER_OFF
    state.deviceCommands[0].command_type = 'POWER_OFF';
    state.deviceCommands[0].command_status = 'TIMED_OUT';
    const unconfOff = await deviceDiagnosticsService.evaluateDeviceDiagnostics(ownerAuth(), DEVICE_ID, {
      nowMs: NOW_MS,
    });
    expect(unconfOff.findings.some((f) => f.findingCode === 'POWER_OFF_UNCONFIRMED')).toBe(true);
    expect(unconfOff.overallStatus).toBe('CRITICAL');
    state.deviceCommands.shift();

    // 20-22. Active critical fault + safety lock + physical inspection NEVER averaged down by healthy connectivity/telemetry
    vi.spyOn(safetyPolicyService, 'evaluateRecoveryEligibility').mockResolvedValueOnce({
      eligible: false,
      requiresPhysicalInspection: true,
      blockingReasons: ['Critical over-current fault requires physical inspection.'],
      activeFaultsCount: 1,
      lastFaultAt: new Date(NOW_MS - 30_000).toISOString(),
      telemetryFresh: true,
    } as never);
    state.chargingConfigs[0].safety_locked = true;
    state.chargingConfigs[0].safety_lock_reason = 'Critical over-current event locked output.';
    state.deviceFaults.push({
      id: 'flt-crit-1',
      device_id: DEVICE_ID,
      owner_id: OWNER_ID,
      fault_code: 'OVER_CURRENT',
      severity: 'critical',
      status: 'ACTIVE',
      requires_physical_inspection: true,
      description: 'Output current exceeded critical limit.',
      detected_at: new Date(NOW_MS - 30_000).toISOString(),
    });
    const crit = await deviceDiagnosticsService.evaluateDeviceDiagnostics(ownerAuth(), DEVICE_ID, {
      nowMs: NOW_MS,
    });
    expect(crit.overallStatus).toBe('CRITICAL');
    expect(crit.safetyAndFaults.safetyLocked).toBe(true);
    expect(crit.safetyAndFaults.requiresPhysicalInspection).toBe(true);
    expect(crit.findings.some((f) => f.findingCode === 'PHYSICAL_INSPECTION_REQUIRED')).toBe(true);

    // 23 & 24. Manual override + unsupported high-power protocol restriction
    state.chargingConfigs[0].override_state = 'OFF';
    state.cableObservations[0].emarker_verified = false;
    state.protocolSelectionEvents.push({
      id: 'pevt-1',
      device_id: DEVICE_ID,
      reported_protocol: 'USB_PD_3_1_EPR',
      verified_protocol: 'USB_PD_3_0',
      fallback_reason: '5A EPR cable e-marker unverified; capped at 60W.',
      created_at: new Date(NOW_MS - 20_000).toISOString(),
    });
    const restricted = await deviceDiagnosticsService.evaluateDeviceDiagnostics(ownerAuth(), DEVICE_ID, {
      nowMs: NOW_MS,
    });
    expect(restricted.chargingOperation.manualOverrideActive).toBe(true);
    expect(restricted.findings.some((f) => f.findingCode === 'MANUAL_OVERRIDE_ACTIVE')).toBe(true);
    expect(restricted.findings.some((f) => f.findingCode === 'PROTOCOL_UNSUPPORTED')).toBe(true);
    expect(pickHighestSeverityStatus(['HEALTHY', 'WARNING', 'CRITICAL'])).toBe('CRITICAL');
  });

  it('25-30. generates honest rule-based troubleshooting recommendations and blocks safety-bypass actions', async () => {
    state.devices[0].connection_status = 'offline';
    state.devices[0].connection_state = 'OFFLINE';
    state.devices[0].last_disconnect_reason = 'Wi-Fi association lost';
    state.chargingConfigs[0].safety_locked = true;
    state.chargingConfigs[0].safety_lock_reason = 'Thermal cutoff lock active.';
    state.deviceCommands.unshift({
      id: 'cmd-fail-rec',
      device_id: DEVICE_ID,
      owner_id: OWNER_ID,
      command_identifier: 'cmd_fail_rec',
      command_type: 'POWER_ON',
      command_status: 'FAILED',
      error_message: 'Device offline',
      created_at: new Date(NOW_MS - 5_000).toISOString(),
    });
    state.protocolSelectionEvents.push({
      id: 'pevt-prop',
      device_id: DEVICE_ID,
      reported_protocol: 'PROPRIETARY_VOOC',
      verified_protocol: 'USB_PD_3_0',
      fallback_reason: 'Proprietary protocol unavailable on controller hardware.',
      created_at: new Date(NOW_MS - 15_000).toISOString(),
    });

    const diag = await deviceDiagnosticsService.evaluateDeviceDiagnostics(ownerAuth(), DEVICE_ID, {
      nowMs: NOW_MS,
    });
    const codes = diag.recommendations.map((r) => r.findingCode);
    expect(codes).toContain('DEVICE_OFFLINE');
    expect(codes).toContain('COMMAND_FAILED');
    expect(codes).toContain('SAFETY_LOCK_ACTIVE');
    expect(codes).toContain('PROTOCOL_UNSUPPORTED');

    const cmdRec = diag.recommendations.find((r) => r.findingCode === 'COMMAND_FAILED');
    expect(cmdRec?.commandContext?.relayConfirmed).toBe(false);
    const protoRec = diag.recommendations.find((r) => r.findingCode === 'PROTOCOL_UNSUPPORTED');
    expect(protoRec?.compatibilityContext?.verifiedProtocol).toBe('USB_PD_3_0');

    // Attempt forbidden safety-lock bypass -> rejected
    const forbidden = deviceTroubleshootingService.validateSafeActionRequest({
      actionKey: 'BYPASS_SAFETY_LOCK',
      userConfirmed: true,
    });
    expect(forbidden.permitted).toBe(false);
    expect(forbidden.actionResult).toBe('NOT_PERMITTED');
  });

  it('31-40. exports redacted JSON/CSV/PDF, blocks cross-owner access, deduplicates timeline & runs, handles partial failures, and exposes APIs cleanly', async () => {
    // 31-34. Inject synthetic sensitive strings into disconnect/command reasons -> must redact cleanly
    state.devices[0].last_disconnect_reason = 'WIFI:S:HomeNet;P:password=topsecret123';
    const jsonExp = await deviceDiagnosticReportService.exportReport(ownerAuth(), DEVICE_ID, 'json', NOW_MS);
    expect(jsonExp.format).toBe('json');
    if (jsonExp.format === 'json') {
      const text = JSON.stringify(jsonExp.report);
      expect(text).toContain('cannot certify physical electrical safety');
      expect(text).not.toContain('topsecret123');
      expect(text).not.toContain('synthetic_hashed_credential_never_exposed');
      expect(text).not.toContain('owner@smartswitch.test');
    }

    const csvExp = await deviceDiagnosticReportService.exportReport(ownerAuth(), DEVICE_ID, 'csv', NOW_MS);
    expect(csvExp.format).toBe('csv');
    if (csvExp.format === 'csv') {
      expect(csvExp.body).toContain('Section,Category,Status');
      expect(csvExp.body).not.toContain('topsecret123');
    }

    const pdfExp = await deviceDiagnosticReportService.exportReport(ownerAuth(), DEVICE_ID, 'pdf', NOW_MS);
    expect(pdfExp.format).toBe('pdf');
    if (pdfExp.format === 'pdf') {
      expect(pdfExp.body.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    }
    expect(state.securityAuditLogs.some((l) => l.action === 'DIAGNOSTIC_REPORT_EXPORTED')).toBe(true);

    // 35-36. Cross-owner access & export blocked via API
    const app = createApp();
    state.currentUserId = OTHER_USER_ID;
    const crossGet = await request(app)
      .get(`/api/devices/${DEVICE_ID}/diagnostics`)
      .set('Authorization', 'Bearer other-token');
    expect([403, 404]).toContain(crossGet.status);

    const crossExport = await request(app)
      .get(`/api/devices/${DEVICE_ID}/diagnostics/export?format=json`)
      .set('Authorization', 'Bearer other-token');
    expect([403, 404]).toContain(crossExport.status);

    // Owner API: run diagnostics (37-39: pagination + idempotent dedup + rate limit headers)
    state.currentUserId = OWNER_ID;
    const run1 = await request(app)
      .post(`/api/devices/${DEVICE_ID}/diagnostics/run`)
      .set('Authorization', 'Bearer owner-token')
      .send({ runType: 'MANUAL', idempotencyKey: 'idem-key-0001' });
    expect(run1.status).toBe(201);
    expect(run1.headers['ratelimit-limit']).toBeTruthy();

    const run2 = await request(app)
      .post(`/api/devices/${DEVICE_ID}/diagnostics/run`)
      .set('Authorization', 'Bearer owner-token')
      .send({ runType: 'MANUAL', idempotencyKey: 'idem-key-0001' });
    expect(run2.status).toBe(201);
    expect(state.diagnosticRuns.length).toBe(1); // Idempotent deduped!

    // Pagination across 2 runs
    await request(app)
      .post(`/api/devices/${DEVICE_ID}/diagnostics/run`)
      .set('Authorization', 'Bearer owner-token')
      .send({ runType: 'AUTOMATED', idempotencyKey: 'idem-key-0002' });
    const histPage = await request(app)
      .get(`/api/devices/${DEVICE_ID}/diagnostics/history?page=1&limit=1`)
      .set('Authorization', 'Bearer owner-token');
    expect(histPage.status).toBe(200);
    expect(histPage.body.data.items).toHaveLength(1);
    expect(histPage.body.data.total).toBe(2);

    // Read-only screen refresh GET never creates diagnostic run rows
    const beforeRefreshCount = state.diagnosticRuns.length;
    await request(app)
      .get(`/api/devices/${DEVICE_ID}/diagnostics`)
      .set('Authorization', 'Bearer owner-token');
    expect(state.diagnosticRuns.length).toBe(beforeRefreshCount);

    // 38. Timeline deduplication by sourceEventId
    state.deviceEvents.push(
      {
        id: 'dup-1',
        device_id: DEVICE_ID,
        source_event_id: 'same-source-id',
        event_type: 'telemetry_stale',
        occurred_at: new Date(NOW_MS - 12_000).toISOString(),
      },
      {
        id: 'dup-2',
        device_id: DEVICE_ID,
        source_event_id: 'same-source-id',
        event_type: 'telemetry_stale',
        occurred_at: new Date(NOW_MS - 12_000).toISOString(),
      }
    );
    const tl = await request(app)
      .get(`/api/devices/${DEVICE_ID}/diagnostics/timeline`)
      .set('Authorization', 'Bearer owner-token');
    expect(tl.status).toBe(200);
    const dupMatches = (tl.body.data.items as Array<{ sourceEventId: string }>).filter(
      (i) => i.sourceEventId === 'same-source-id'
    );
    expect(dupMatches).toHaveLength(1);

    // 40. Partial optional check failure degrades gracefully without crashing diagnostics
    state.throwTable = 'firmware_update_jobs';
    const partialRes = await deviceDiagnosticsService.evaluateDeviceDiagnostics(ownerAuth(), DEVICE_ID, {
      nowMs: NOW_MS,
    });
    expect(partialRes.partialChecksFailed).toContain('firmware_ota');
    state.throwTable = null;

    // Migration 059 RLS sanity check
    const sql = readFileSync(
      join(process.cwd(), '../../supabase/migrations/059_device_diagnostics_and_support.sql'),
      'utf8'
    );
    expect(sql).toContain('ENABLE ROW LEVEL SECURITY');
    expect(sql).toContain('device_diagnostic_runs');
    expect(sql).toContain('device_diagnostic_findings');
    expect(sql).toContain('device_troubleshooting_events');
  });
});
