import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  calculateAuthoritativePowerLimit,
  canTransitionPdState,
  usbPdNegotiationService,
  validateCableCapability,
  validatePdoDescriptor,
  validatePpsAdjustmentRequest,
} from '../src/modules/device-cloud/services/usb-pd-negotiation.service.js';
import { enforceChargingSafetyAndPowerGate } from '../src/modules/device-cloud/services/power-validation.service.js';
import { chargingSessionService } from '../src/modules/charging-history/services/charging-session.service.js';

const OWNER_ID = '22222222-2222-4222-8222-222222222222';
const OTHER_USER_ID = '33333333-3333-4333-8333-333333333333';
const DEVICE_ID = '44444444-4444-4444-8444-444444444444';
const DEVICE_IDENT = 'sw_p14_usbpd_001';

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
      if (table === 'devices') {
        return makeChain(() => s.devices, defaultUpdate(() => s.devices));
      }
      if (table === 'device_power_capabilities') {
        return makeChain(
          () => s.devicePowerCapabilities,
          defaultUpdate(() => s.devicePowerCapabilities),
          (item) => {
            s.seq += 1;
            const full = { id: `cap-${s.seq}`, ...item };
            s.devicePowerCapabilities.push(full);
            return full;
          }
        );
      }
      if (table === 'cable_capability_observations') {
        return makeChain(() => s.cableObservations);
      }
      if (table === 'target_device_profiles') {
        return makeChain(() => s.targetDeviceProfiles);
      }
      if (table === 'usb_pd_negotiated_contracts') {
        return makeChain(
          () => s.usbPdContracts,
          defaultUpdate(() => s.usbPdContracts),
          (item) => {
            s.seq += 1;
            const full = { id: `88888888-8888-4888-8888-8888888888${String(s.seq).padStart(2, '0')}`, established_at: new Date().toISOString(), ...item };
            s.usbPdContracts.push(full);
            return full;
          }
        );
      }
      if (table === 'usb_pd_negotiation_events') {
        return makeChain(
          () => s.usbPdEvents,
          undefined,
          (item) => {
            s.seq += 1;
            const full = { id: `pdevt-${s.seq}`, created_at: new Date().toISOString(), ...item };
            s.usbPdEvents.push(full);
            return full;
          }
        );
      }
      if (table === 'device_telemetry') return makeChain(() => s.deviceTelemetry);
      if (table === 'charging_configurations') {
        return makeChain(() => s.chargingConfigs, defaultUpdate(() => s.chargingConfigs));
      }
      if (table === 'charging_sessions') {
        return makeChain(
          () => s.chargingSessions,
          defaultUpdate(() => s.chargingSessions),
          (item) => {
            s.seq += 1;
            const full = { id: `sess-${s.seq}`, ...item };
            s.chargingSessions.push(full);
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
            const full = { id: `flt-${s.seq}`, ...item };
            s.deviceFaults.push(full);
            return full;
          }
        );
      }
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
      state.notifications.push(opts);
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
      device_name: 'PD 3.1 Lab Charger',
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
      device_max_power_w: 240,
      cable_emarker_verified: true,
      cable_max_voltage_v: 48,
      cable_max_current_a: 5,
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
      target_max_power_w: 240,
      trust_source: 'controller_reported',
      verification_status: 'VERIFIED',
      source_pdos: [
        { index: 1, kind: 'FIXED_PDO', voltageV: 20, maxCurrentA: 5, maxPowerW: 100 },
        { index: 2, kind: 'PPS_APDO', minVoltageV: 3.3, maxVoltageV: 21, maxCurrentA: 5, stepMv: 20, stepMa: 50, maxPowerW: 105 },
        { index: 3, kind: 'EPR_FIXED_PDO', voltageV: 48, maxCurrentA: 5, maxPowerW: 240, isEpr: true },
      ],
      sink_pdos: [{ index: 1, kind: 'FIXED_PDO', voltageV: 20, maxCurrentA: 5, maxPowerW: 100 }],
    },
  ];
  state.cableObservations = [
    {
      id: 'cab-1',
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
  state.targetDeviceProfiles = [];
  state.usbPdContracts = [];
  state.usbPdEvents = [];
  state.deviceTelemetry = [
    {
      id: 'tel-1',
      device_id: DEVICE_ID,
      source: 'hardware_sensor',
      voltage: 20,
      current: 3.15,
      calculated_power_w: 63.0,
      temperature: 36,
      measurement_valid: true,
      reported_at: new Date().toISOString(),
    },
  ];
  state.chargingConfigs = [
    {
      id: 'cfg-1',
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
  state.notifications = [];
  state.seq = 1;
}

describe('Prompt 14: USB-C PD Capability, Negotiation & Power Limit Management', () => {
  const app = createApp();

  beforeEach(() => {
    resetState();
    process.env.DEVICE_COMMAND_HMAC_SECRET = 'p14-test-secret-key-9876543210';
  });

  it('1. validates valid Fixed PDO descriptors cleanly', () => {
    expect(validatePdoDescriptor({ index: 1, kind: 'FIXED_PDO', voltageV: 20, maxCurrentA: 5 })).toEqual({ valid: true });
  });

  it('2. validates valid PPS/APDO descriptors cleanly', () => {
    expect(
      validatePdoDescriptor({
        index: 2,
        kind: 'PPS_APDO',
        minVoltageV: 3.3,
        maxVoltageV: 21,
        maxCurrentA: 5,
      })
    ).toEqual({ valid: true });
  });

  it('3. validates valid USB-PD 3.1 EPR PDO descriptors up to 48V x 5A (240W)', () => {
    expect(
      validatePdoDescriptor({
        index: 3,
        kind: 'EPR_FIXED_PDO',
        voltageV: 48,
        maxCurrentA: 5,
        isEpr: true,
      })
    ).toEqual({ valid: true });
  });

  it('4. rejects malformed Fixed PDOs (>20V without EPR or >240W)', () => {
    expect(validatePdoDescriptor({ index: 1, kind: 'FIXED_PDO', voltageV: 28, maxCurrentA: 3 }).valid).toBe(false);
    expect(validatePdoDescriptor({ index: 2, kind: 'EPR_FIXED_PDO', voltageV: 48, maxCurrentA: 6, isEpr: true }).valid).toBe(false);
  });

  it('5. rejects malformed PPS/APDO ranges (min >= max or negative current)', () => {
    expect(validatePdoDescriptor({ index: 1, kind: 'PPS_APDO', minVoltageV: 12, maxVoltageV: 9, maxCurrentA: 3 }).valid).toBe(false);
    expect(validatePdoDescriptor({ index: 1, kind: 'PPS_APDO', minVoltageV: 5, maxVoltageV: 11, maxCurrentA: 0 }).valid).toBe(false);
  });

  it('6. falls back to 15W conservative baseline when component capabilities are unknown/unverified', () => {
    const res = calculateAuthoritativePowerLimit({
      components: [
        { component: 'supply', reportedPowerW: null, verifiedPowerW: null, trustSource: 'unknown', verificationStatus: 'UNVERIFIED' },
        { component: 'target', reportedPowerW: 240, verifiedPowerW: null, trustSource: 'database_configured', verificationStatus: 'UNVERIFIED' },
      ],
      requestedPowerW: 100,
    });
    expect(res.allowedPowerW).toBe(15);
    expect(res.approvedPowerW).toBe(15);
    expect(res.decision).toBe('REDUCED');
  });

  it('7. caps cables without verified e-marker evidence strictly at 3A / 60W and disables EPR', () => {
    const cable = validateCableCapability({
      emarkerPresent: false,
      emarkerVerified: false,
      maxVoltageV: 48,
      maxCurrentA: 5,
      maxPowerW: 240,
      trustSource: 'controller_reported',
    });
    expect(cable.emarkerVerified).toBe(false);
    expect(cable.verifiedMaxCurrentA).toBe(3);
    expect(cable.verifiedMaxPowerW).toBe(60);
    expect(cable.eprAllowed).toBe(false);
  });

  it('8. permits 5A / 240W EPR for cables with verified e-marker evidence from hardware/controller', () => {
    const cable = validateCableCapability({
      emarkerPresent: true,
      emarkerVerified: true,
      eprCapable: true,
      maxVoltageV: 48,
      maxCurrentA: 5,
      maxPowerW: 240,
      trustSource: 'controller_reported',
    });
    expect(cable.emarkerVerified).toBe(true);
    expect(cable.eprAllowed).toBe(true);
    expect(cable.verifiedMaxPowerW).toBe(240);
  });

  it('9. restricts power ceiling by connected target device capability', async () => {
    state.devicePowerCapabilities[0].target_max_power_w = 45;
    state.devices[0].device_max_power_w = 45;
    const out = await usbPdNegotiationService.evaluateDeviceCapabilities(DEVICE_ID);
    expect(out.limitExplanation.allowedPowerW).toBe(45);
    expect(out.limitExplanation.limitingComponent).toBe('target');
  });

  it('10. restricts power ceiling by power supply capability', async () => {
    state.devicePowerCapabilities[0].supply_max_power_w = 140;
    const out = await usbPdNegotiationService.evaluateDeviceCapabilities(DEVICE_ID);
    expect(out.limitExplanation.allowedPowerW).toBe(140);
    expect(out.limitExplanation.limitingComponent).toBe('supply');
  });

  it('11. restricts power ceiling by USB-PD controller capability', async () => {
    state.devicePowerCapabilities[0].controller_max_power_w = 100;
    const out = await usbPdNegotiationService.evaluateDeviceCapabilities(DEVICE_ID);
    expect(out.limitExplanation.allowedPowerW).toBe(100);
    expect(out.limitExplanation.limitingComponent).toBe('controller');
  });

  it('12. restricts power ceiling by USB-C connector rating', async () => {
    state.devicePowerCapabilities[0].connector_max_power_w = 180;
    const out = await usbPdNegotiationService.evaluateDeviceCapabilities(DEVICE_ID);
    expect(out.limitExplanation.allowedPowerW).toBe(180);
    expect(out.limitExplanation.limitingComponent).toBe('connector');
  });

  it('13. restricts power ceiling by verified firmware power cap', async () => {
    state.devicePowerCapabilities[0].firmware_max_power_w = 65;
    const out = await usbPdNegotiationService.evaluateDeviceCapabilities(DEVICE_ID);
    expect(out.limitExplanation.allowedPowerW).toBe(65);
    expect(out.limitExplanation.limitingComponent).toBe('firmware');
  });

  it('14. computes minimum-capability intersection across all 7 verified components', () => {
    const res = calculateAuthoritativePowerLimit({
      components: [
        { component: 'supply', reportedPowerW: 240, verifiedPowerW: 240, trustSource: 'controller_reported', verificationStatus: 'VERIFIED' },
        { component: 'controller', reportedPowerW: 200, verifiedPowerW: 200, trustSource: 'controller_reported', verificationStatus: 'VERIFIED' },
        { component: 'power_stage', reportedPowerW: 180, verifiedPowerW: 180, trustSource: 'controller_reported', verificationStatus: 'VERIFIED' },
        { component: 'connector', reportedPowerW: 240, verifiedPowerW: 240, trustSource: 'controller_reported', verificationStatus: 'VERIFIED' },
        { component: 'cable', reportedPowerW: 100, verifiedPowerW: 100, trustSource: 'controller_reported', verificationStatus: 'VERIFIED' },
        { component: 'target', reportedPowerW: 65, verifiedPowerW: 65, trustSource: 'controller_reported', verificationStatus: 'VERIFIED' },
        { component: 'firmware', reportedPowerW: 140, verifiedPowerW: 140, trustSource: 'controller_reported', verificationStatus: 'VERIFIED' },
      ],
    });
    expect(res.allowedPowerW).toBe(65);
    expect(res.limitingComponent).toBe('target');
  });

  it('15. automatically reduces excessive owner power request down to verified cap with explanation', async () => {
    state.devicePowerCapabilities[0].target_max_power_w = 65;
    state.devices[0].device_max_power_w = 65;
    const res = await request(app)
      .post(`/api/devices/${DEVICE_ID}/usb-pd/power-target`)
      .set('Authorization', 'Bearer mock-owner')
      .send({ requestedPowerW: 140 });
    expect(res.status).toBe(200);
    expect(res.body.data.decision).toBe('REDUCED');
    expect(res.body.data.approvedPowerW).toBe(65);
    expect(res.body.data.explanation.limitingComponent).toBe('target');
  });

  it('16. executes valid deterministic USB-PD negotiation state transitions through contract & EPR', async () => {
    state.devices[0].negotiation_state = 'DISCONNECTED';
    for (const next of [
      'DISCOVERING_CAPABILITIES',
      'CAPABILITIES_VALIDATED',
      'NEGOTIATING',
      'CONTRACT_ESTABLISHED',
      'EPR_ENTERING',
      'EPR_ACTIVE',
    ] as const) {
      const r = await usbPdNegotiationService.processControllerPdEvent({
        deviceId: DEVICE_ID,
        ownerId: OWNER_ID,
        rawPayload: {
          negotiation_state: next,
          negotiation_seq: state.seq + 10,
          pd_generation: 'PD_3_1_EPR',
          power_mode: next === 'EPR_ACTIVE' ? 'EPR_FIXED_PDO' : 'FIXED_PDO',
          negotiated_voltage_v: next === 'EPR_ACTIVE' ? 48 : 20,
          negotiated_current_a: 5,
          negotiated_power_w: next === 'EPR_ACTIVE' ? 240 : 100,
        },
      });
      expect(r.accepted).toBe(true);
    }
    expect(state.devices[0].epr_active).toBe(true);
    expect(state.devices[0].negotiated_power_w).toBe(240);
  });

  it('17. rejects invalid USB-PD state transitions (e.g. DISCONNECTED -> EPR_ACTIVE)', async () => {
    state.devices[0].negotiation_state = 'DISCONNECTED';
    expect(canTransitionPdState('DISCONNECTED', 'EPR_ACTIVE')).toBe(false);
    await expect(
      usbPdNegotiationService.processControllerPdEvent({
        deviceId: DEVICE_ID,
        ownerId: OWNER_ID,
        rawPayload: { negotiation_state: 'EPR_ACTIVE', negotiation_seq: 1 },
      })
    ).rejects.toMatchObject({ statusCode: 409, code: 'INVALID_PD_TRANSITION' });
  });

  it('18. handles NEGOTIATION_FAILED timeout cleanly and expires prior active contract', async () => {
    state.devices[0].negotiation_state = 'NEGOTIATING';
    state.usbPdContracts.push({
      id: 'contract-prev',
      device_id: DEVICE_ID,
      owner_id: OWNER_ID,
      pd_generation: 'PD_3_0',
      power_mode: 'FIXED_PDO',
      voltage_v: 20,
      current_a: 5,
      power_w: 100,
      is_active: true,
      contract_state: 'CONTRACT_ESTABLISHED',
      negotiation_seq: 5,
      limit_explanation: 'Prior',
      established_at: new Date().toISOString(),
    });
    await usbPdNegotiationService.processControllerPdEvent({
      deviceId: DEVICE_ID,
      ownerId: OWNER_ID,
      rawPayload: {
        negotiation_state: 'NEGOTIATION_FAILED',
        negotiation_seq: 6,
        error_code: 'PD_TIMEOUT',
        error_message: 'Sink failed to respond to Source_Capabilities',
      },
    });
    expect(state.usbPdContracts[0].is_active).toBe(false);
    expect(state.usbPdContracts[0].expired_at).toBeTruthy();
    expect(state.usbPdEvents[0].error_code).toBe('PD_TIMEOUT');
  });

  it('19. rejects stale negotiation events with sequence <= active contract sequence', async () => {
    state.usbPdContracts.push({
      id: 'contract-curr',
      device_id: DEVICE_ID,
      owner_id: OWNER_ID,
      pd_generation: 'PD_3_0',
      power_mode: 'FIXED_PDO',
      voltage_v: 20,
      current_a: 5,
      power_w: 100,
      is_active: true,
      contract_state: 'CONTRACT_ESTABLISHED',
      negotiation_seq: 10,
      limit_explanation: 'Current',
      established_at: new Date().toISOString(),
    });
    const r = await usbPdNegotiationService.processControllerPdEvent({
      deviceId: DEVICE_ID,
      ownerId: OWNER_ID,
      rawPayload: { negotiation_state: 'CONTRACT_LOST', negotiation_seq: 9 },
    });
    expect(r.accepted).toBe(false);
    expect(r.reason).toBe('STALE_NEGOTIATION_EVENT');
    expect(state.usbPdContracts[0].is_active).toBe(true);
  });

  it('20. rejects PPS adjustments outside APDO voltage/current range or unsupported contract', () => {
    const badRange = validatePpsAdjustmentRequest({
      contract: {
        powerMode: 'PPS_APDO',
        ppsActive: true,
        selectedPdo: { minVoltageV: 5, maxVoltageV: 11, maxCurrentA: 3, stepMv: 20, stepMa: 50 },
        allowedMaxPowerW: 33,
      },
      requestedVoltageV: 15,
      requestedCurrentA: 2,
    });
    expect(badRange.valid).toBe(false);

    const noPps = validatePpsAdjustmentRequest({
      contract: { powerMode: 'FIXED_PDO', ppsActive: false },
      requestedVoltageV: 9,
      requestedCurrentA: 2,
    });
    expect(noPps.valid).toBe(false);
  });

  it('21. rejects unsupported EPR entry without verified 5A e-marked cable', async () => {
    state.devices[0].negotiation_state = 'EPR_ENTERING';
    state.devices[0].cable_emarker_verified = false;
    state.cableObservations[0].emarker_verified = false;
    await expect(
      usbPdNegotiationService.processControllerPdEvent({
        deviceId: DEVICE_ID,
        ownerId: OWNER_ID,
        rawPayload: {
          negotiation_state: 'EPR_ACTIVE',
          negotiation_seq: 20,
          negotiated_voltage_v: 48,
          negotiated_current_a: 5,
          negotiated_power_w: 240,
        },
      })
    ).rejects.toMatchObject({ statusCode: 409, code: 'EPR_NOT_AUTHORIZED' });
  });

  it('22. confirms EPR_ACTIVE cleanly when cable e-marker and component caps > 100W verify', async () => {
    state.devices[0].negotiation_state = 'EPR_ENTERING';
    const r = await usbPdNegotiationService.processControllerPdEvent({
      deviceId: DEVICE_ID,
      ownerId: OWNER_ID,
      rawPayload: {
        negotiation_state: 'EPR_ACTIVE',
        negotiation_seq: 21,
        pd_generation: 'PD_3_1_EPR',
        power_mode: 'EPR_FIXED_PDO',
        negotiated_voltage_v: 48,
        negotiated_current_a: 5,
        negotiated_power_w: 240,
      },
    });
    expect(r.accepted).toBe(true);
    expect(state.devices[0].epr_active).toBe(true);
  });

  it('23. blocks subsequent high-power POWER_ON when contract becomes CONTRACT_LOST', async () => {
    state.devices[0].negotiation_state = 'CONTRACT_LOST';
    await expect(
      enforceChargingSafetyAndPowerGate({
        deviceId: DEVICE_ID,
        deviceRow: state.devices[0],
        commandType: 'POWER_ON',
        payload: { requestedPowerW: 100 },
      })
    ).rejects.toMatchObject({ statusCode: 409, code: 'USB_PD_CONTRACT_INVALID' });
  });

  it('24. triggers POWER_LIMIT_EXCEEDED safety fault if newly verified cable lowers limit below negotiated contract', async () => {
    state.devices[0].negotiation_state = 'NEGOTIATING';
    state.cableObservations[0].max_power_w = 60;
    state.cableObservations[0].emarker_verified = false;
    await usbPdNegotiationService.processControllerPdEvent({
      deviceId: DEVICE_ID,
      ownerId: OWNER_ID,
      rawPayload: {
        negotiation_state: 'CONTRACT_ESTABLISHED',
        negotiation_seq: 30,
        negotiated_voltage_v: 20,
        negotiated_current_a: 5,
        negotiated_power_w: 100, // Exceeds 60W cable cap!
      },
    });
    expect(state.deviceFaults.some((f) => f.fault_code === 'POWER_LIMIT_EXCEEDED' && f.safety_lock_activated)).toBe(true);
  });

  it('25. blocks high-power requests whenever safety lock is active (423 SAFETY_LOCKED)', async () => {
    state.chargingConfigs[0].safety_locked = true;
    const res = await request(app)
      .post(`/api/devices/${DEVICE_ID}/usb-pd/power-target`)
      .set('Authorization', 'Bearer mock-owner')
      .send({ requestedPowerW: 65 });
    expect(res.status).toBe(423);
  });

  it('26. preserves immutable USB-PD capability and contract snapshots on charging session start', async () => {
    state.usbPdContracts.push({
      id: 'contract-snap-1',
      device_id: DEVICE_ID,
      owner_id: OWNER_ID,
      pd_generation: 'PD_3_1_EPR',
      power_mode: 'EPR_FIXED_PDO',
      selected_pdo: { index: 3, kind: 'EPR_FIXED_PDO', voltageV: 48, maxCurrentA: 5 },
      voltage_v: 48,
      current_a: 5,
      power_w: 240,
      allowed_max_power_w: 240,
      epr_active: true,
      pps_active: false,
      is_active: true,
      limit_explanation: 'Authorized maximum 240W',
      established_at: new Date().toISOString(),
    });

    await chargingSessionService.handleConfirmedRelayTransition({
      deviceId: DEVICE_ID,
      ownerId: OWNER_ID,
      previousState: 'OFF',
      newState: 'ON',
      triggerMode: 'manual',
      sourceEventId: 'sess-pd-snap-1',
    });

    expect(state.chargingSessions).toHaveLength(1);
    expect(state.chargingSessions[0].epr_state_snapshot).toBe('EPR_ACTIVE');
    expect(state.chargingSessions[0].max_allowed_power_w).toBe(240);
    expect(state.chargingSessions[0].negotiated_pdo_snapshot).toEqual({
      index: 3,
      kind: 'EPR_FIXED_PDO',
      voltageV: 48,
      maxCurrentA: 5,
    });
  });

  it('27. enforces owner isolation across /usb-pd/* endpoints', async () => {
    state.currentUserId = OTHER_USER_ID;
    const [capRes, conRes, reqRes] = await Promise.all([
      request(app).get(`/api/devices/${DEVICE_ID}/usb-pd/capabilities`).set('Authorization', 'Bearer mock-other'),
      request(app).get(`/api/devices/${DEVICE_ID}/usb-pd/contract`).set('Authorization', 'Bearer mock-other'),
      request(app).post(`/api/devices/${DEVICE_ID}/usb-pd/power-target`).set('Authorization', 'Bearer mock-other').send({ requestedPowerW: 45 }),
    ]);
    expect([403, 404]).toContain(capRes.status);
    expect([403, 404]).toContain(conRes.status);
    expect([403, 404]).toContain(reqRes.status);
  });

  it('28. keeps requested, max verified, negotiated contract, and hardware-measured output power strictly separate', async () => {
    state.usbPdContracts.push({
      id: 'contract-sep-1',
      device_id: DEVICE_ID,
      owner_id: OWNER_ID,
      pd_generation: 'PD_3_0',
      power_mode: 'FIXED_PDO',
      selected_pdo: { index: 1, voltageV: 20, maxCurrentA: 5 },
      voltage_v: 20,
      current_a: 5,
      power_w: 100,
      requested_power_w: 65,
      allowed_max_power_w: 240,
      epr_active: false,
      pps_active: false,
      is_active: true,
      limit_explanation: 'Authorized 240W',
      established_at: new Date().toISOString(),
    });
    const res = await request(app)
      .get(`/api/devices/${DEVICE_ID}/usb-pd/capabilities`)
      .set('Authorization', 'Bearer mock-owner');
    expect(res.status).toBe(200);
    const { powers } = res.body.data;
    expect(powers.userRequestedW).toBe(65);
    expect(powers.maxVerifiedW).toBe(240);
    expect(powers.negotiatedContractW).toBe(100);
    expect(powers.hardwareMeasuredW).toBe(63);
  });
});
