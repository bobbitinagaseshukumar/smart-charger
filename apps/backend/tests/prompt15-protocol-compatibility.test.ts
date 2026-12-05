import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  CHARGING_PROTOCOL_REGISTRY,
  chargingProtocolCompatibilityService,
  controllerProtocolEventSchema,
} from '../src/modules/device-cloud/services/charging-protocol-compatibility.service.js';
import { deviceInboundService } from '../src/modules/device-cloud/services/device-inbound.service.js';

const OWNER_ID = '22222222-2222-4222-8222-222222222222';
const OTHER_USER_ID = '33333333-3333-4333-8333-333333333333';
const DEVICE_ID = '44444444-4444-4444-8444-444444444444';
const DEVICE_IDENT = 'sw_p15_proto_001';

const ownerAuth = () => ({
  userId: OWNER_ID,
  email: 'owner@smartswitch.test',
  accessToken: 'owner-token',
  supabase: createMockSupabase(state) as never,
});

const state = vi.hoisted(() => ({
  currentUserId: '22222222-2222-4222-8222-222222222222',
  currentEmail: 'owner@smartswitch.test',
  profiles: [] as Array<Record<string, unknown>>,
  devices: [] as Array<Record<string, unknown>>,
  devicePowerCapabilities: [] as Array<Record<string, unknown>>,
  cableObservations: [] as Array<Record<string, unknown>>,
  targetDeviceProfiles: [] as Array<Record<string, unknown>>,
  usbPdContracts: [] as Array<Record<string, unknown>>,
  usbPdEvents: [] as Array<Record<string, unknown>>,
  deviceTelemetry: [] as Array<Record<string, unknown>>,
  chargingConfigs: [] as Array<Record<string, unknown>>,
  chargingSessions: [] as Array<Record<string, unknown>>,
  deviceFaults: [] as Array<Record<string, unknown>>,
  deviceFaultEvents: [] as Array<Record<string, unknown>>,
  deviceCommands: [] as Array<Record<string, unknown>>,
  deviceEvents: [] as Array<Record<string, unknown>>,
  safetyEvaluations: [] as Array<Record<string, unknown>>,
  deviceProtocolCapabilities: [] as Array<Record<string, unknown>>,
  deviceProtocolObservations: [] as Array<Record<string, unknown>>,
  deviceProtocolAssessments: [] as Array<Record<string, unknown>>,
  deviceProtocolSelectionEvents: [] as Array<Record<string, unknown>>,
  deviceProtocolFallbackEvents: [] as Array<Record<string, unknown>>,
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
      upsert: (payload: Record<string, unknown> | Array<Record<string, unknown>>) => {
        const items = Array.isArray(payload) ? payload : [payload];
        const inserted = items.map((item) => (onInsert ? onInsert(item) : item));
        return {
          select: () => ({
            single: async () => ({ data: inserted[0], error: null }),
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
      if (table === 'devices') return makeChain(() => s.devices, defaultUpdate(() => s.devices));
      if (table === 'device_power_capabilities') {
        return makeChain(() => s.devicePowerCapabilities, defaultUpdate(() => s.devicePowerCapabilities));
      }
      if (table === 'cable_capability_observations') return makeChain(() => s.cableObservations);
      if (table === 'target_device_profiles') return makeChain(() => s.targetDeviceProfiles);
      if (table === 'usb_pd_negotiated_contracts') return makeChain(() => s.usbPdContracts);
      if (table === 'usb_pd_negotiation_events') return makeChain(() => s.usbPdEvents);
      if (table === 'device_telemetry') return makeChain(() => s.deviceTelemetry);
      if (table === 'charging_configurations') return makeChain(() => s.chargingConfigs);
      if (table === 'charging_sessions') return makeChain(() => s.chargingSessions);
      if (table === 'device_faults') return makeChain(() => s.deviceFaults);
      if (table === 'device_fault_events') return makeChain(() => s.deviceFaultEvents);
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
      if (table === 'device_events') return makeChain(() => s.deviceEvents);
      if (table === 'safety_evaluations') return makeChain(() => s.safetyEvaluations);
      if (table === 'device_protocol_capabilities') {
        return makeChain(
          () => s.deviceProtocolCapabilities,
          defaultUpdate(() => s.deviceProtocolCapabilities),
          (item) => {
            s.seq += 1;
            const full = { id: `pcap-${s.seq}`, updated_at: new Date().toISOString(), ...item };
            s.deviceProtocolCapabilities.push(full);
            return full;
          }
        );
      }
      if (table === 'device_protocol_observations') {
        return makeChain(
          () => s.deviceProtocolObservations,
          undefined,
          (item) => {
            s.seq += 1;
            const full = { id: `pobs-${s.seq}`, created_at: new Date().toISOString(), ...item };
            s.deviceProtocolObservations.push(full);
            return full;
          }
        );
      }
      if (table === 'device_protocol_compatibility_assessments') {
        return makeChain(
          () => s.deviceProtocolAssessments,
          undefined,
          (item) => {
            s.seq += 1;
            const full = { id: `pass-${s.seq}`, assessed_at: new Date().toISOString(), ...item };
            s.deviceProtocolAssessments.push(full);
            return full;
          }
        );
      }
      if (table === 'device_protocol_selection_events') {
        return makeChain(
          () => s.deviceProtocolSelectionEvents,
          undefined,
          (item) => {
            s.seq += 1;
            const full = { id: `psel-${s.seq}`, created_at: new Date().toISOString(), ...item };
            s.deviceProtocolSelectionEvents.push(full);
            return full;
          }
        );
      }
      if (table === 'device_protocol_fallback_events') {
        return makeChain(
          () => s.deviceProtocolFallbackEvents,
          undefined,
          (item) => {
            s.seq += 1;
            const full = { id: `pfb-${s.seq}`, created_at: new Date().toISOString(), ...item };
            s.deviceProtocolFallbackEvents.push(full);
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
      const key = `${opts.userId}:${opts.eventType}:${opts.sourceEventId ?? ''}`;
      if (!state.notifications.some((n) => n._dedupKey === key)) {
        state.notifications.push({ ...opts, _dedupKey: key });
      }
      return { notificationId: `n-${state.notifications.length}` };
    },
  },
}));

import { createApp } from '../src/app.js';

function resetState() {
  state.currentUserId = OWNER_ID;
  state.currentEmail = 'owner@smartswitch.test';
  state.profiles = [
    { id: OWNER_ID, email: 'owner@smartswitch.test', full_name: 'Owner', account_status: 'active' },
    { id: OTHER_USER_ID, email: 'other@smartswitch.test', full_name: 'Other', account_status: 'active' },
  ];
  state.devices = [
    {
      id: DEVICE_ID,
      owner_id: OWNER_ID,
      device_identifier: DEVICE_IDENT,
      device_name: 'Universal Charger 240W',
      connection_status: 'online',
      device_status: 'active',
      relay_state: 'OFF',
      connector_type: 'USB_C',
      detected_protocol: 'USB_PD_3_1_EPR',
      usb_pd_generation: 'PD_3_1_EPR',
      negotiation_state: 'CONTRACT_ESTABLISHED',
      supply_max_power_w: 240,
      controller_max_power_w: 240,
      power_stage_max_power_w: 240,
      connector_max_power_w: 240,
      firmware_max_power_w: 240,
      cable_max_power_w: 240,
      device_max_power_w: 140,
      cable_emarker_verified: true,
      cable_max_voltage_v: 48,
      cable_max_current_a: 5,
      selected_protocol_id: 'USB_PD_3_1_EPR',
      active_protocol_id: 'USB_PD_3_1_EPR',
      last_protocol_event_seq: null,
      target_detected_identity: 'MacBook Pro 16',
      deleted_at: null,
    },
  ];
  state.devicePowerCapabilities = [
    {
      id: 'cap-init',
      device_id: DEVICE_ID,
      owner_id: OWNER_ID,
      usb_pd_generation: 'PD_3_1_EPR',
      supported_modes: ['FIXED_PDO', 'PPS_APDO', 'EPR_FIXED_PDO'],
      supply_max_power_w: 240,
      controller_max_power_w: 240,
      power_stage_max_power_w: 240,
      connector_max_power_w: 240,
      firmware_max_power_w: 240,
      target_max_power_w: 140,
      trust_source: 'controller_reported',
      verification_status: 'VERIFIED',
      source_pdos: [
        { index: 1, kind: 'FIXED_PDO', voltageV: 20, maxCurrentA: 5, maxPowerW: 100 },
        { index: 2, kind: 'PPS_APDO', minVoltageV: 3.3, maxVoltageV: 21, maxCurrentA: 5, stepMv: 20, stepMa: 50, maxPowerW: 105 },
        { index: 3, kind: 'EPR_FIXED_PDO', voltageV: 48, maxCurrentA: 5, maxPowerW: 240, isEpr: true },
      ],
      negotiated_voltage_v: 28,
      negotiated_current_a: 5,
      negotiated_power_w: 140,
    },
  ];
  state.cableObservations = [
    {
      id: 'cbl-init',
      device_id: DEVICE_ID,
      owner_id: OWNER_ID,
      cable_identity: 'EPR-240W-5A',
      emarker_present: true,
      emarker_verified: true,
      epr_capable: true,
      max_voltage_v: 48,
      max_current_a: 5,
      max_power_w: 240,
      trust_source: 'controller_reported',
      verification_status: 'VERIFIED',
      observed_at: new Date().toISOString(),
    },
  ];
  state.targetDeviceProfiles = [
    {
      id: 'tgt-init',
      owner_id: OWNER_ID,
      charger_device_id: DEVICE_ID,
      display_name: 'MacBook Pro 16',
      category: 'laptop',
      device_max_power_w: 140,
      max_supported_power_w: 140,
      max_supported_voltage_v: 28,
      max_supported_current_a: 5,
      is_active: true,
    },
  ];
  state.usbPdContracts = [
    {
      id: 'con-init',
      device_id: DEVICE_ID,
      negotiated_voltage_v: 28,
      negotiated_current_a: 5,
      negotiated_power_w: 140,
      power_mode: 'EPR_FIXED_PDO',
      pps_active: false,
      epr_active: true,
      contract_status: 'ACTIVE',
      is_active: true,
      trust_source: 'controller_reported',
    },
  ];
  state.usbPdEvents = [];
  state.deviceTelemetry = [
    {
      id: 'tel-init',
      device_id: DEVICE_ID,
      source: 'hardware_sensor',
      calculated_power_w: 132.4,
      voltage: 28,
      current: 4.73,
      temperature: 36,
      measurement_valid: true,
      reported_at: new Date().toISOString(),
    },
  ];
  state.chargingConfigs = [
    {
      id: 'cfg-init',
      device_id: DEVICE_ID,
      owner_id: OWNER_ID,
      safety_locked: false,
      enabled: true,
    },
  ];
  state.chargingSessions = [];
  state.deviceFaults = [];
  state.deviceFaultEvents = [];
  state.deviceCommands = [];
  state.deviceEvents = [];
  state.safetyEvaluations = [];
  state.deviceProtocolCapabilities = [];
  state.deviceProtocolObservations = [];
  state.deviceProtocolAssessments = [];
  state.deviceProtocolSelectionEvents = [];
  state.deviceProtocolFallbackEvents = [];
  state.notifications = [];
  state.seq = 1;
}

describe('Prompt 15 — Universal Charging Protocol Compatibility & Safe Fallback Engine', () => {
  beforeEach(() => {
    resetState();
  });

  // 1. Registry & USB-PD / PPS / EPR classification
  it('1. exposes complete typed protocol registry covering PD, Legacy USB, and Proprietary protocols', () => {
    const reg = chargingProtocolCompatibilityService.getProtocolRegistry();
    expect(reg.length).toBeGreaterThanOrEqual(12);
    const ids = reg.map((r) => r.protocolId);
    expect(ids).toContain('USB_PD_3_1_EPR');
    expect(ids).toContain('USB_PD_PPS');
    expect(ids).toContain('USB_BC_1_2_DCP');
    expect(ids).toContain('OPPO_SUPERVOOC');
    expect(ids).toContain('QUALCOMM_QC_3_0');
  });

  // 2. USB-PD & EPR detection + verified separation
  it('2. marks USB-PD 3.0, PPS, and EPR 3.1 VERIFIED only when hardware capability & e-marker confirm', async () => {
    const ov = await chargingProtocolCompatibilityService.evaluateCompatibility({
      deviceId: DEVICE_ID,
    });
    expect(ov.verifiedProtocols).toContain('USB_PD_3_1_EPR');
    expect(ov.verifiedProtocols).toContain('USB_PD_PPS');
    expect(ov.selectedProtocolId).toBe('USB_PD_3_1_EPR');
    expect(ov.maxVerifiedPowerW).toBe(140);
    expect(ov.hardwareMeasuredPowerW).toBeCloseTo(132.4, 1);
  });

  // 3. BC 1.2 & USB Type-C Current classification
  it('3. classifies USB BC 1.2 DCP and Type-C Default/1.5A/3A baseline fallback availability accurately', async () => {
    const ov = await chargingProtocolCompatibilityService.evaluateCompatibility({
      deviceId: DEVICE_ID,
    });
    const dcp = ov.capabilities.find((c) => c.protocolId === 'USB_BC_1_2_DCP');
    const tc3 = ov.capabilities.find((c) => c.protocolId === 'USB_TYPE_C_3A');
    expect(dcp?.protocolFamily).toBe('USB_LEGACY');
    expect(tc3?.maxPowerW).toBe(15);
    expect(tc3?.verificationStatus).toBe('VERIFIED');
  });

  // 4. Proprietary protocol unavailable by default without hardware IC & firmware evidence
  it('4. refuses to fabricate proprietary fast-charging support (SuperVOOC / QC / AFC / Turbo) even if claimed in DB', async () => {
    state.deviceProtocolCapabilities.push({
      device_id: DEVICE_ID,
      protocol_id: 'OPPO_SUPERVOOC',
      status: 'VERIFIED',
      verification_status: 'VERIFIED',
      detection_source: 'database_configured', // NOT authentic hardware/controller
    });
    const ov = await chargingProtocolCompatibilityService.evaluateCompatibility({
      deviceId: DEVICE_ID,
    });
    const supervooc = ov.capabilities.find((c) => c.protocolId === 'OPPO_SUPERVOOC');
    expect(supervooc?.status).not.toBe('VERIFIED');
    expect(supervooc?.verificationStatus).toBe('UNVERIFIED');
    expect(ov.verifiedProtocols).not.toContain('OPPO_SUPERVOOC');
  });

  // 5. Scenario A: Proprietary requested -> safe fallback to USB-PD / Type-C
  it('5. Scenario A: activates deterministic safe fallback when unsupported OPPO_SUPERVOOC is requested', async () => {
    const ov = await chargingProtocolCompatibilityService.evaluateCompatibility({
      deviceId: DEVICE_ID,
      requestedProtocolId: 'OPPO_SUPERVOOC',
    });
    expect(ov.fallbackActive).toBe(true);
    expect(ov.selectedProtocolId).toBe('USB_PD_3_1_EPR');
    expect(ov.fallbackReason).toMatch(/OPPO_SUPERVOOC/);
  });

  // 6. Scenario B: PD target failed/unsupported -> falls back to Type-C 3A / BC1.2
  it('6. Scenario B: falls back to USB_TYPE_C_3A when PD negotiation fails or drops', async () => {
    state.devices[0].negotiation_state = 'NEGOTIATION_FAILED';
    state.devices[0].active_protocol_id = null;
    const ov = await chargingProtocolCompatibilityService.evaluateCompatibility({
      deviceId: DEVICE_ID,
      requestedProtocolId: 'USB_PD_3_0',
    });
    expect(ov.fallbackActive).toBe(true);
    expect(ov.selectedProtocolId).toBe('USB_TYPE_C_3A');
  });

  // 7. Scenario C: EPR requested with non-5A / unverified cable -> falls back cleanly to <= 100W PD / 60W 3A cap
  it('7. Scenario C: downgrades USB_PD_3_1_EPR cleanly when cable e-marker is unverified', async () => {
    state.cableObservations = [
      {
        id: 'cbl-noem',
        device_id: DEVICE_ID,
        emarker_present: false,
        emarker_verified: false,
        max_voltage_v: 20,
        max_current_a: 3,
        max_power_w: 60,
        observed_at: new Date().toISOString(),
      },
    ];
    state.devices[0].cable_emarker_verified = false;
    state.devices[0].cable_max_current_a = 3;
    state.devices[0].cable_max_power_w = 60;
    const ov = await chargingProtocolCompatibilityService.evaluateCompatibility({
      deviceId: DEVICE_ID,
      requestedProtocolId: 'USB_PD_3_1_EPR',
    });
    expect(ov.fallbackActive).toBe(true);
    expect(ov.selectedProtocolId).not.toBe('USB_PD_3_1_EPR');
    expect(ov.conservativeAllowedPowerW).toBeLessThanOrEqual(60);
    const eprRow = ov.compatibilityMatrix.find((r) => r.protocolId === 'USB_PD_3_1_EPR');
    expect(eprRow?.verified).toBe(false);
  });

  // 8. Scenario D: Unknown target device -> conservative verified limit & UNKNOWN_DEVICE identity
  it('8. Scenario D: classifies unknown target as UNKNOWN_DEVICE and caps conservative allowance to 15W', async () => {
    state.targetDeviceProfiles = [];
    state.devices[0].target_detected_identity = null;
    state.devices[0].device_max_power_w = null;
    state.devicePowerCapabilities[0].target_max_power_w = null;
    const ov = await chargingProtocolCompatibilityService.evaluateCompatibility({
      deviceId: DEVICE_ID,
    });
    expect(ov.connectedTargetIdentity).toBe('UNKNOWN_DEVICE');
    expect(ov.fallbackActive).toBe(true);
    expect(ov.conservativeAllowedPowerW).toBeLessThanOrEqual(15);
  });

  // 9. Scenario E: Unknown cable capability -> unverified status & safe cap
  it('9. Scenario E: treats missing cable observation cleanly with conservative non-EPR limit', async () => {
    state.cableObservations = [];
    state.devices[0].cable_emarker_verified = false;
    state.devices[0].cable_max_power_w = null;
    state.devices[0].cable_max_current_a = null;
    const ov = await chargingProtocolCompatibilityService.evaluateCompatibility({
      deviceId: DEVICE_ID,
    });
    expect(ov.cableSummary).toMatch(/Unknown cable/i);
    expect(ov.conservativeAllowedPowerW).toBeLessThanOrEqual(60);
  });

  // 10. Scenario F: Safety lock / fault active -> blocks selection cleanly with SAFETY_LOCKED
  it('10. Scenario F: blocks protocol selection with SAFETY_LOCKED when critical fault / safety lock is active', async () => {
    state.devices[0].relay_state = 'FAULT';
    state.deviceFaults.push({
      id: 'flt-ovt',
      device_id: DEVICE_ID,
      owner_id: OWNER_ID,
      fault_type: 'OVERTEMP_CRITICAL',
      severity: 'CRITICAL',
      is_resolved: false,
      latched: true,
    });
    const ov = await chargingProtocolCompatibilityService.evaluateCompatibility({
      deviceId: DEVICE_ID,
    });
    expect(ov.safetyRestricted).toBe(true);
    expect(ov.selectedProtocolId).toBe('SAFETY_BLOCKED');
    expect(ov.conservativeAllowedPowerW).toBe(0);

    await expect(
      chargingProtocolCompatibilityService.requestProtocolSelection(
        ownerAuth(),
        DEVICE_ID,
        { protocolId: 'USB_PD_3_0' }
      )
    ).rejects.toMatchObject({ statusCode: 423, code: 'SAFETY_LOCKED' });
  });

  // 11. Scenario G: Disconnected output / target -> DISCONNECTED state
  it('11. Scenario G: transitions cleanly to DISCONNECTED without leaving stale active protocol', async () => {
    state.devices[0].negotiation_state = 'DISCONNECTED';
    state.devices[0].active_protocol_id = null;
    const ov = await chargingProtocolCompatibilityService.evaluateCompatibility({
      deviceId: DEVICE_ID,
    });
    expect(ov.selectedProtocolId).toBe('DISCONNECTED');
    expect(ov.activeProtocolId).toBeNull();
  });

  // 12. Power cap override enforcement against verified ceiling
  it('12. enforces conservative power cap even if owner requests higher wattage override', async () => {
    const res = await chargingProtocolCompatibilityService.requestProtocolSelection(
      ownerAuth(),
      DEVICE_ID,
      { protocolId: 'USB_PD_3_1_EPR', requestedPowerW: 240 }
    );
    expect(res.approvedPowerW).toBe(140); // Limited by target MacBook Pro 140W profile!
    expect(res.commandDispatched).toBe(true);
  });

  // 13. Controller protocol event validation (rejects malformed payloads)
  it('13. rejects invalid controller protocol report schema strictly', () => {
    expect(() =>
      controllerProtocolEventSchema.parse({
        protocol_id: '',
        event_id: 'short',
        sequence_no: -1,
        event_type: 'BAD_EVENT',
        status: 'VERIFIED',
      })
    ).toThrow();
  });

  // 14. Authenticated controller protocol event ingestion (verifies status & updates device)
  it('14. ingests authenticated controller protocol event and updates capability & active protocol', async () => {
    const res = await chargingProtocolCompatibilityService.processControllerProtocolEvent({
      deviceId: DEVICE_ID,
      ownerId: OWNER_ID,
      authProvenance: 'hmac_device_gateway',
      rawPayload: {
        protocol_id: 'USB_PD_PPS',
        event_id: 'evt_proto_pps_001',
        sequence_no: 10,
        timestamp: new Date().toISOString(),
        event_type: 'NEGOTIATION_COMPLETED',
        status: 'ACTIVE',
        detection_source: 'hardware_measured',
        voltage_v: 16.5,
        current_a: 3.0,
        power_w: 49.5,
        target_device_identity: 'Pixel 9 Pro',
      },
    });
    expect(res.accepted).toBe(true);
    expect(state.devices[0].last_protocol_event_seq).toBe(10);
    expect(state.devices[0].active_protocol_id).toBe('USB_PD_PPS');
    expect(state.deviceProtocolObservations).toHaveLength(1);
    expect(state.deviceProtocolCapabilities[0].verification_status).toBe('VERIFIED');
  });

  // 15. Stale sequence guard
  it('15. rejects stale out-of-order controller protocol event sequences', async () => {
    state.devices[0].last_protocol_event_seq = 25;
    const res = await chargingProtocolCompatibilityService.processControllerProtocolEvent({
      deviceId: DEVICE_ID,
      ownerId: OWNER_ID,
      rawPayload: {
        protocol_id: 'USB_PD_3_0',
        event_id: 'evt_proto_stale_001',
        sequence_no: 24,
        timestamp: new Date().toISOString(),
        event_type: 'CAPABILITY_REPORT',
        status: 'VERIFIED',
      },
    });
    expect(res).toEqual({ accepted: false, reason: 'STALE_PROTOCOL_EVENT' });
    expect(state.deviceProtocolObservations).toHaveLength(0);
  });

  // 16. Duplicate event_id idempotency guard
  it('16. deduplicates controller protocol events sharing an existing event_id', async () => {
    state.devices[0].last_protocol_event_seq = 5;
    state.deviceProtocolObservations.push({
      id: 'obs-existing',
      device_id: DEVICE_ID,
      event_id: 'evt_dup_100',
    });
    const res = await chargingProtocolCompatibilityService.processControllerProtocolEvent({
      deviceId: DEVICE_ID,
      ownerId: OWNER_ID,
      rawPayload: {
        protocol_id: 'USB_PD_3_0',
        event_id: 'evt_dup_100',
        sequence_no: 99,
        timestamp: new Date().toISOString(),
        event_type: 'CAPABILITY_REPORT',
        status: 'VERIFIED',
      },
    });
    expect(res).toEqual({ accepted: false, reason: 'DUPLICATE_PROTOCOL_EVENT' });
  });

  // 17. Unrecognized protocol ID error
  it('17. rejects unknown protocol_id in controller event stream', async () => {
    await expect(
      chargingProtocolCompatibilityService.processControllerProtocolEvent({
        deviceId: DEVICE_ID,
        ownerId: OWNER_ID,
        rawPayload: {
          protocol_id: 'IMAGINARY_999W',
          event_id: 'evt_unknown_proto',
          sequence_no: 2,
          timestamp: new Date().toISOString(),
          event_type: 'DETECTION_RESULT',
          status: 'DETECTED',
        },
      })
    ).rejects.toMatchObject({ statusCode: 400, code: 'UNKNOWN_PROTOCOL_ID' });
  });

  // 18. Inbound device gateway routes PROTOCOL_EVENT cleanly
  it('18. routes PROTOCOL_CAPABILITY_REPORT through deviceInboundService to compatibility engine', async () => {
    await deviceInboundService.handleWebSocketMessage(
      DEVICE_ID,
      JSON.stringify({
        type: 'PROTOCOL_CAPABILITY_REPORT',
        protocol_id: 'USB_BC_1_2_DCP',
        event_id: 'evt_inbound_bc12',
        sequence_no: 11,
        timestamp: new Date().toISOString(),
        event_type: 'CAPABILITY_REPORT',
        status: 'VERIFIED',
        power_w: 7.5,
      })
    );
    expect(state.deviceProtocolObservations).toHaveLength(1);
    expect(state.devices[0].last_protocol_event_seq).toBe(11);
  });

  // 19. Alert notification deduplication for fallback & negotiation failure
  it('19. dispatches deduplicated alerts on fallback completion and negotiation failure', async () => {
    await chargingProtocolCompatibilityService.processControllerProtocolEvent({
      deviceId: DEVICE_ID,
      ownerId: OWNER_ID,
      rawPayload: {
        protocol_id: 'USB_TYPE_C_3A',
        event_id: 'evt_fb_1',
        sequence_no: 12,
        timestamp: new Date().toISOString(),
        event_type: 'FALLBACK_COMPLETED',
        status: 'ACTIVE',
        power_w: 15,
        error_reason: 'Partner rejected PD 20V profile.',
      },
    });
    await chargingProtocolCompatibilityService.processControllerProtocolEvent({
      deviceId: DEVICE_ID,
      ownerId: OWNER_ID,
      rawPayload: {
        protocol_id: 'USB_TYPE_C_3A',
        event_id: 'evt_fb_2',
        sequence_no: 13,
        timestamp: new Date().toISOString(),
        event_type: 'FALLBACK_COMPLETED',
        status: 'ACTIVE',
        power_w: 15,
        error_reason: 'Partner rejected PD 20V profile.',
      },
    });
    expect(state.notifications).toHaveLength(1);
    expect(state.notifications[0].eventType).toBe('safe_fallback_activated');
    expect(state.deviceProtocolFallbackEvents).toHaveLength(2);
  });

  // 20. Selection records fallback event & dispatches proprietary_protocol_unavailable alert
  it('20. records proprietary_protocol_unavailable alert and fallback history when SuperVOOC selected', async () => {
    const res = await chargingProtocolCompatibilityService.requestProtocolSelection(
      ownerAuth(),
      DEVICE_ID,
      { protocolId: 'OPPO_SUPERVOOC' }
    );
    expect(res.fallbackActivated).toBe(true);
    expect(state.deviceProtocolFallbackEvents).toHaveLength(1);
    expect(state.deviceProtocolSelectionEvents).toHaveLength(1);
    expect(state.notifications.some((n) => n.eventType === 'proprietary_protocol_unavailable')).toBe(true);
  });

  // 21. REST API: GET /api/protocols/registry & GET /api/devices/:deviceId/protocols/compatibility
  it('21. serves /api/protocols/registry and /api/devices/:deviceId/protocols/compatibility via Express', async () => {
    const app = createApp();
    const regRes = await request(app).get('/api/protocols/registry').set('Authorization', 'Bearer token');
    expect(regRes.status).toBe(200);
    expect(regRes.body.data.length).toBe(CHARGING_PROTOCOL_REGISTRY.length);

    const ovRes = await request(app)
      .get(`/api/devices/${DEVICE_ID}/protocols/compatibility`)
      .set('Authorization', 'Bearer token');
    expect(ovRes.status).toBe(200);
    expect(ovRes.body.data.compatibilityMatrix.length).toBeGreaterThanOrEqual(12);
  });

  // 22. REST API: POST /protocols/assess, POST /protocols/select & GET /protocols/fallback-history
  it('22. serves /protocols/assess, /protocols/select and /protocols/fallback-history routes cleanly', async () => {
    const app = createApp();
    const assessRes = await request(app)
      .post(`/api/devices/${DEVICE_ID}/protocols/assess`)
      .set('Authorization', 'Bearer token')
      .send({ requestedProtocolId: 'USB_PD_PPS', requestedPowerW: 80 });
    expect(assessRes.status).toBe(200);
    expect(state.deviceProtocolAssessments).toHaveLength(1);

    const selRes = await request(app)
      .post(`/api/devices/${DEVICE_ID}/protocols/select`)
      .set('Authorization', 'Bearer token')
      .send({ protocolId: 'QUALCOMM_QC_3_0' });
    expect(selRes.status).toBe(200);
    expect(selRes.body.data.fallbackActivated).toBe(true);

    const histRes = await request(app)
      .get(`/api/devices/${DEVICE_ID}/protocols/fallback-history`)
      .set('Authorization', 'Bearer token');
    expect(histRes.status).toBe(200);
    expect(histRes.body.data.items.length).toBeGreaterThanOrEqual(1);
    expect(histRes.body.data.selectionEvents.length).toBeGreaterThanOrEqual(1);
  });

  // 23. Owner authorization: non-owner denied access to device protocol compatibility & selection
  it('23. blocks non-owner user from accessing or changing another owners protocol compatibility', async () => {
    state.currentUserId = OTHER_USER_ID;
    state.currentEmail = 'other@smartswitch.test';
    const app = createApp();

    const getRes = await request(app)
      .get(`/api/devices/${DEVICE_ID}/protocols/compatibility`)
      .set('Authorization', 'Bearer other-token');
    expect([403, 404]).toContain(getRes.status);

    const postRes = await request(app)
      .post(`/api/devices/${DEVICE_ID}/protocols/select`)
      .set('Authorization', 'Bearer other-token')
      .send({ protocolId: 'USB_PD_3_0' });
    expect([403, 404]).toContain(postRes.status);
  });

  // 24. Migration 055 defines RLS owner-scoped policies on all new protocol tables
  it('24. defines owner-scoped RLS and protocol check constraints in migration 055', () => {
    const sqlPath = join(
      process.cwd(),
      '../../supabase/migrations/055_universal_charging_protocol_compatibility.sql'
    );
    const sql = readFileSync(sqlPath, 'utf8');
    expect(sql).toMatch(/ENABLE ROW LEVEL SECURITY/i);
    expect(sql).toMatch(/device_protocol_capabilities/i);
    expect(sql).toMatch(/device_protocol_observations/i);
    expect(sql).toMatch(/device_protocol_fallback_events/i);
    expect(sql).toMatch(/protocol_negotiation_failed/i);
    expect(sql).toMatch(/proprietary_protocol_unavailable/i);
    expect(sql).toMatch(/auth\.uid\(\)/i);
  });

  // 25. Compatibility matrix verificationLabel never labels unverified/unsupported proprietary protocols as Verified
  it('25. maps matrix verificationLabel accurately across Verified, Unsupported, and Safety blocked states', async () => {
    const normalOv = await chargingProtocolCompatibilityService.evaluateCompatibility({
      deviceId: DEVICE_ID,
    });
    const pdRow = normalOv.compatibilityMatrix.find((r) => r.protocolId === 'USB_PD_3_1_EPR');
    const qcRow = normalOv.compatibilityMatrix.find((r) => r.protocolId === 'QUALCOMM_QC_3_0');
    expect(pdRow?.verificationLabel).toBe('Verified');
    expect(qcRow?.verificationLabel).toBe('Unsupported');

    state.devices[0].relay_state = 'FAULT';
    const lockedOv = await chargingProtocolCompatibilityService.evaluateCompatibility({
      deviceId: DEVICE_ID,
    });
    const lockedRow = lockedOv.compatibilityMatrix.find((r) => r.protocolId === 'USB_PD_3_1_EPR');
    expect(lockedRow?.verificationLabel).toBe('Safety blocked');
  });
});
