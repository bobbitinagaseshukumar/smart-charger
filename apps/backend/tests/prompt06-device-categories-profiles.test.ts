import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  authUserId: 'user-1',
  devices: [] as Array<Record<string, unknown>>,
  profiles: [] as Array<Record<string, unknown>>,
  sessions: [] as Array<Record<string, unknown>>,
  events: [] as Array<Record<string, unknown>>,
  telemetry: [] as Array<Record<string, unknown>>,
  dispatchedStopCommands: [] as Array<Record<string, unknown>>,
}));

vi.mock('../src/config/supabase.js', () => {
  const fromHandler = (table: string) => {
    if (table === 'devices') {
      return {
        select: () => {
          const filters: Array<[string, unknown]> = [];
          const chain: Record<string, unknown> = {
            eq: (c: string, v: unknown) => {
              filters.push([c, v]);
              return chain;
            },
            is: () => chain,
            maybeSingle: async () => {
              const hit = state.devices.find((d) =>
                filters.every(([c, v]) => d[c] === v)
              );
              return { data: hit ?? null, error: null };
            },
          };
          return chain;
        },
        update: (patch: Record<string, unknown>) => {
          const filters: Array<[string, unknown]> = [];
          const apply = async () => {
            for (let i = 0; i < state.devices.length; i++) {
              if (filters.every(([c, v]) => state.devices[i][c] === v)) {
                state.devices[i] = { ...state.devices[i], ...patch };
              }
            }
            return { error: null };
          };
          const chain: Record<string, unknown> = {
            eq: (c: string, v: unknown) => {
              filters.push([c, v]);
              return chain;
            },
            then: (resolve: (v: unknown) => void) => apply().then(resolve),
          };
          return chain;
        },
      };
    }

    if (table === 'target_device_profiles') {
      return {
        select: () => {
          const filters: Array<[string, unknown]> = [];
          const chain: Record<string, unknown> = {
            eq: (c: string, v: unknown) => {
              filters.push([c, v]);
              return chain;
            },
            order: async () => ({
              data: state.profiles.filter((p) => filters.every(([c, v]) => p[c] === v)),
              error: null,
            }),
            maybeSingle: async () => {
              const hit = state.profiles.find((p) => filters.every(([c, v]) => p[c] === v));
              return { data: hit ?? null, error: null };
            },
            then: (resolve: (v: unknown) => void) =>
              Promise.resolve({
                data: state.profiles.filter((p) => filters.every(([c, v]) => p[c] === v)),
                error: null,
              }).then(resolve),
          };
          return chain;
        },
        insert: (row: Record<string, unknown>) => ({
          select: () => ({
            single: async () => {
              // Simulate DB partial unique index uq_one_active_target_per_charger
              if (
                row.is_active === true &&
                state.profiles.some(
                  (p) =>
                    p.charger_device_id === row.charger_device_id &&
                    p.is_active === true &&
                    !p.archived_at
                )
              ) {
                return {
                  data: null,
                  error: { message: 'duplicate key violates uq_one_active_target_per_charger' },
                };
              }
              const created = {
                id: `10000000-0000-4000-8000-${String(state.profiles.length + 1).padStart(12, '0')}`,
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
                archived_at: null,
                ...row,
              };
              state.profiles.push(created);
              return { data: created, error: null };
            },
          }),
        }),
        update: (patch: Record<string, unknown>) => {
          const filters: Array<[string, unknown]> = [];
          const apply = () => {
            const matched: Array<Record<string, unknown>> = [];
            for (let i = 0; i < state.profiles.length; i++) {
              if (filters.every(([c, v]) => state.profiles[i][c] === v)) {
                state.profiles[i] = { ...state.profiles[i], ...patch };
                matched.push(state.profiles[i]);
              }
            }
            return matched;
          };
          const chain: Record<string, unknown> = {
            eq: (c: string, v: unknown) => {
              filters.push([c, v]);
              return chain;
            },
            select: () => ({
              single: async () => {
                const updated = apply();
                return updated[0]
                  ? { data: updated[0], error: null }
                  : { data: null, error: { message: 'Not found' } };
              },
            }),
            then: (resolve: (v: unknown) => void) => {
              apply();
              return Promise.resolve({ error: null }).then(resolve);
            },
          };
          return chain;
        },
      };
    }

    if (table === 'charging_sessions') {
      return {
        select: () => {
          const filters: Array<[string, unknown]> = [];
          const chain: Record<string, unknown> = {
            eq: (c: string, v: unknown) => {
              filters.push([c, v]);
              return chain;
            },
            limit: () => ({
              maybeSingle: async () => {
                const hit = state.sessions.find((s) => filters.every(([c, v]) => s[c] === v));
                return { data: hit ?? null, error: null };
              },
            }),
          };
          return chain;
        },
      };
    }

    if (table === 'device_telemetry') {
      return {
        select: () => ({
          eq: () => ({
            order: () => ({
              limit: () => ({
                maybeSingle: async () => ({
                  data: state.telemetry[0] ?? null,
                  error: null,
                }),
              }),
            }),
          }),
        }),
        insert: async () => ({ error: null }),
      };
    }

    if (table === 'device_events') {
      return {
        insert: async (ev: Record<string, unknown>) => {
          state.events.push(ev);
          return { error: null };
        },
        select: () => ({
          eq: () => ({
            order: () => ({
              limit: async () => ({ data: [], error: null }),
            }),
          }),
        }),
      };
    }

    return {
      select: () => ({
        eq: () => ({
          order: () => ({ limit: async () => ({ data: [], error: null }) }),
          eq: () => ({
            maybeSingle: async () => ({ data: null, error: null }),
            order: () => ({ limit: async () => ({ data: [], error: null }) }),
          }),
          maybeSingle: async () => ({ data: null, error: null }),
        }),
      }),
    };
  };

  return {
    isSupabaseConfigured: () => true,
    checkDatabaseConnectivity: vi.fn(async () => 'connected'),
    createUserScopedSupabaseClient: () => ({
      auth: {
        getUser: async () => ({
          data: { user: { id: state.authUserId, email: `${state.authUserId}@example.com` } },
          error: null,
        }),
      },
      from: fromHandler,
    }),
    createSupabaseAdminClient: () => ({
      from: fromHandler,
    }),
  };
});

vi.mock('../src/services/charging.service.js', () => ({
  chargingService: {
    dispatchCommand: vi.fn(async (_auth: unknown, deviceId: string, input: Record<string, unknown>) => {
      const cmd = { deviceId, ...input };
      state.dispatchedStopCommands.push(cmd);
      return {
        commandId: 'cmd-stop-1',
        commandIdentifier: 'cmd_stop_switch_1',
        deviceId,
        commandType: input.commandType,
        status: 'SENT',
        expiresAt: new Date(Date.now() + 30_000).toISOString(),
        acknowledgedAt: null,
        executedAt: null,
        message: 'POWER_OFF requested.',
      };
    }),
  },
}));

import {
  computeVerifiedMaxPowerW,
  formatChargingProtocolLabel,
  formatTargetDeviceCategoryLabel,
  isValidTargetDeviceCategory,
  TARGET_DEVICE_CATEGORY_OPTIONS,
} from '@smart-switch/shared-types';
import { createApp } from '../src/app.js';
import { deviceTelemetryService } from '../src/modules/device-cloud/services/device-telemetry.service.js';

const CHARGER_ID = '11111111-1111-4111-8111-111111111111';

describe('Prompt 06 — Device Categories, Capabilities, One-Active-Target & Independent Profiles', () => {
  const app = createApp();

  beforeEach(() => {
    state.authUserId = 'user-1';
    state.dispatchedStopCommands = [];
    state.profiles = [];
    state.sessions = [];
    state.events = [];
    state.telemetry = [];
    state.devices = [
      {
        id: CHARGER_ID,
        owner_id: 'user-1',
        device_identifier: 'sw_uni_01',
        device_name: 'Desk USB-C Smart Switch',
        device_model: 'SMART-SWITCH-PD',
        device_status: 'active',
        connection_type: 'wifi',
        connection_status: 'online',
        relay_state: 'OFF',
        connector_type: 'USB_C',
        detected_protocol: 'UNKNOWN',
        negotiated_voltage_v: null,
        negotiated_current_a: null,
        negotiated_power_w: null,
        charger_max_power_w: null,
        cable_max_power_w: null,
        device_max_power_w: null,
        max_verified_power_w: null,
        target_device_kind: 'unverified',
        paired_phone_client_id: null,
        deleted_at: null,
      },
    ];
  });

  it('supports all 6 device categories, rejects invalid categories, and accepts unknown manufacturer/model safely', async () => {
    expect(TARGET_DEVICE_CATEGORY_OPTIONS.map((c) => c.value)).toEqual([
      'smartphone',
      'laptop',
      'tablet',
      'earbuds',
      'smartwatch',
      'other',
    ]);
    expect(isValidTargetDeviceCategory('laptop')).toBe(true);
    expect(isValidTargetDeviceCategory('toaster')).toBe(false);
    expect(formatTargetDeviceCategoryLabel('smartwatch')).toBe('Smartwatch');
    expect(formatChargingProtocolLabel('UNKNOWN')).toBe('Unknown Protocol');
    expect(formatChargingProtocolLabel('USB_PD_3_1_EPR')).toBe('USB PD 3.1 EPR');

    for (const cat of ['smartphone', 'laptop', 'tablet', 'earbuds', 'smartwatch', 'other'] as const) {
      const res = await request(app)
        .post(`/api/devices/${CHARGER_ID}/profiles`)
        .set('Authorization', 'Bearer tok-1')
        .send({
          category: cat,
          // intentionally omit displayName, manufacturer & model to verify unknown/unidentified tolerance
        });
      expect(res.status).toBe(201);
      expect(res.body.data.category).toBe(cat);
      expect(res.body.data.manufacturer).toBeNull();
      expect(res.body.data.model).toBeNull();
      expect(res.body.data.isActive).toBe(false);
    }

    // Creating profiles never sends charging power commands
    expect(state.dispatchedStopCommands).toHaveLength(0);

    // Invalid category rejected with 400
    const badCat = await request(app)
      .post(`/api/devices/${CHARGER_ID}/profiles`)
      .set('Authorization', 'Bearer tok-1')
      .send({ category: 'hairdryer' });
    expect(badCat.status).toBe(400);
  });

  it('computes verified max power conservatively from hardware/cable/device limits without assuming 240W', async () => {
    expect(computeVerifiedMaxPowerW({})).toBeNull();
    expect(
      computeVerifiedMaxPowerW({
        chargerMaxPowerW: 100,
        cableMaxPowerW: 60,
        deviceMaxPowerW: 65,
      })
    ).toBe(60);

    // Controller telemetry updates negotiated values separately from component capability limits
    await deviceTelemetryService.ingestControllerTelemetry({
      deviceId: CHARGER_ID,
      ownerId: 'user-1',
      rawPayload: {
        output_voltage_v: 20,
        output_current_a: 2.25,
        temperature_c: 34,
        actual_switch_state: 'ON',
        safety_locked: false,
        connector_type: 'USB_C',
        charging_protocol: 'USB_PD_3_0',
        negotiated_voltage_v: 20,
        negotiated_current_a: 2.25,
        charger_max_power_w: 100,
        cable_max_power_w: 60,
        device_max_power_w: 65,
        reported_at: new Date().toISOString(),
      },
    });

    const dev = state.devices[0];
    expect(dev.detected_protocol).toBe('USB_PD_3_0');
    expect(dev.negotiated_power_w).toBe(45);
    expect(dev.max_verified_power_w).toBe(60);
    // Proprietary OPPO SUPERVOOC is rejected by schema
    const detailRes = await request(app)
      .get(`/api/devices/${CHARGER_ID}/detail`)
      .set('Authorization', 'Bearer tok-1');
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.data.device.chargingCapability.negotiatedPowerW).toBe(45);
    expect(detailRes.body.data.device.chargingCapability.maxVerifiedPowerW).toBe(60);
  });

  it('enforces one-active-target per charger, safe charging stop before switching, and preserves history when archiving', async () => {
    const laptopRes = await request(app)
      .post(`/api/devices/${CHARGER_ID}/profiles`)
      .set('Authorization', 'Bearer tok-1')
      .send({ category: 'laptop', displayName: 'Work Laptop', durationMinutes: 90, preferredMode: 'DURATION' });
    const phoneRes = await request(app)
      .post(`/api/devices/${CHARGER_ID}/profiles`)
      .set('Authorization', 'Bearer tok-1')
      .send({
        category: 'smartphone',
        displayName: 'Pixel Phone',
        isControllerPhone: true,
        pairedPhoneClientId: 'mob_client_12345',
        preferredMode: 'AUTO_SOC',
        startPercent: 25,
        stopPercent: 80,
      });

    const laptopId = laptopRes.body.data.id;
    const phoneId = phoneRes.body.data.id;

    // Activate laptop first while relay is OFF
    const act1 = await request(app)
      .post(`/api/devices/${CHARGER_ID}/profiles/${laptopId}/activate`)
      .set('Authorization', 'Bearer tok-1')
      .send({});
    expect(act1.status).toBe(200);
    expect(act1.body.data.activated).toBe(true);
    expect(state.devices[0].target_device_kind).toBe('laptop');

    // Simulate active charging session (relay ON)
    state.devices[0].relay_state = 'ON';
    state.sessions.push({
      id: 'sess-hist-1',
      device_id: CHARGER_ID,
      owner_id: 'user-1',
      target_profile_id: laptopId,
      session_status: 'active',
    });

    // Attempting to switch without stop fails cleanly (409)
    const blockedSwitch = await request(app)
      .post(`/api/devices/${CHARGER_ID}/profiles/${phoneId}/activate`)
      .set('Authorization', 'Bearer tok-1')
      .send({ stopActiveCharging: false });
    expect(blockedSwitch.status).toBe(409);
    expect(state.profiles.find((p) => p.id === laptopId)?.is_active).toBe(true);
    expect(state.profiles.find((p) => p.id === phoneId)?.is_active).toBe(false);

    // Switching with stopActiveCharging dispatches POWER_OFF and waits for hardware OFF confirmation
    const pendingSwitch = await request(app)
      .post(`/api/devices/${CHARGER_ID}/profiles/${phoneId}/activate`)
      .set('Authorization', 'Bearer tok-1')
      .send({ stopActiveCharging: true });
    expect(pendingSwitch.status).toBe(202);
    expect(pendingSwitch.body.data.status).toBe('AWAITING_STOP_CONFIRMATION');
    expect(state.dispatchedStopCommands).toHaveLength(1);
    expect(state.dispatchedStopCommands[0].commandType).toBe('POWER_OFF');
    expect(state.profiles.find((p) => p.id === laptopId)?.is_active).toBe(true);

    // Once hardware confirms OFF and session closes, switch succeeds and enforces single active target
    state.devices[0].relay_state = 'OFF';
    state.sessions[0].session_status = 'completed';

    const act2 = await request(app)
      .post(`/api/devices/${CHARGER_ID}/profiles/${phoneId}/activate`)
      .set('Authorization', 'Bearer tok-1')
      .send({});
    expect(act2.status).toBe(200);
    expect(act2.body.data.activated).toBe(true);
    expect(state.profiles.filter((p) => p.is_active === true)).toHaveLength(1);
    expect(state.profiles.find((p) => p.id === phoneId)?.is_active).toBe(true);
    expect(state.devices[0].target_device_kind).toBe('controller_phone');
    expect(state.devices[0].paired_phone_client_id).toBe('mob_client_12345');

    // Archiving laptop preserves historical charging session record
    const arch = await request(app)
      .delete(`/api/devices/${CHARGER_ID}/profiles/${laptopId}`)
      .set('Authorization', 'Bearer tok-1');
    expect(arch.status).toBe(200);
    expect(state.profiles.find((p) => p.id === laptopId)?.archived_at).toBeTruthy();
    expect(state.sessions).toHaveLength(1);
  });

  it('rejects AUTO_SOC when battery telemetry is unavailable, keeps profiles independent, and enforces ownership/auth', async () => {
    // Reject unauthenticated access
    const noAuth = await request(app).get(`/api/devices/${CHARGER_ID}/profiles`);
    expect(noAuth.status).toBe(401);

    // Reject AUTO_SOC creation for earbuds without verified battery telemetry
    const earbudsBad = await request(app)
      .post(`/api/devices/${CHARGER_ID}/profiles`)
      .set('Authorization', 'Bearer tok-1')
      .send({ category: 'earbuds', preferredMode: 'AUTO_SOC' });
    expect(earbudsBad.status).toBe(422);
    expect(earbudsBad.body.code).toBe('BATTERY_TELEMETRY_UNAVAILABLE');

    // Succeeds with DURATION timer & independent settings
    const earbudsOk = await request(app)
      .post(`/api/devices/${CHARGER_ID}/profiles`)
      .set('Authorization', 'Bearer tok-1')
      .send({ category: 'earbuds', displayName: 'Earbuds Case', preferredMode: 'DURATION', durationMinutes: 35 });
    expect(earbudsOk.status).toBe(201);
    expect(earbudsOk.body.data.batteryTelemetryAvailable).toBe(false);

    const laptopOk = await request(app)
      .post(`/api/devices/${CHARGER_ID}/profiles`)
      .set('Authorization', 'Bearer tok-1')
      .send({ category: 'laptop', displayName: 'MacBook', preferredMode: 'MANUAL_OFF', durationMinutes: 120 });
    expect(laptopOk.status).toBe(201);

    // Updating laptop duration leaves earbuds independent at 35 minutes
    const patchLaptop = await request(app)
      .patch(`/api/devices/${CHARGER_ID}/profiles/${laptopOk.body.data.id}`)
      .set('Authorization', 'Bearer tok-1')
      .send({ durationMinutes: 180 });
    expect(patchLaptop.status).toBe(200);
    expect(
      state.profiles.find((p) => p.id === earbudsOk.body.data.id)?.duration_minutes
    ).toBe(35);

    // Rejects unauthorized another user (403)
    state.authUserId = 'user-attacker';
    const unauthUser = await request(app)
      .patch(`/api/devices/${CHARGER_ID}/profiles/${laptopOk.body.data.id}`)
      .set('Authorization', 'Bearer tok-attacker')
      .send({ displayName: 'Hijacked' });
    expect(unauthUser.status).toBe(403);
  });
});
