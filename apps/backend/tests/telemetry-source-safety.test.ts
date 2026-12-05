import request from 'supertest';
import { WebSocket } from 'ws';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  userFrom: vi.fn(),
  adminFrom: vi.fn(),
}));

vi.mock('../src/config/supabase.js', () => ({
  isSupabaseConfigured: () => true,
  checkDatabaseConnectivity: vi.fn(async () => 'connected'),
  createUserScopedSupabaseClient: () => ({
    auth: { getUser: mocks.getUser },
    from: mocks.userFrom,
  }),
  createSupabaseAdminClient: () => ({
    from: mocks.adminFrom,
  }),
}));

import {
  formatBatterySourceLabel,
  normalizeBatterySourceCategory,
} from '@smart-switch/shared-types';
import { createApp } from '../src/app.js';
import { websocketGateway } from '../src/integrations/websocket/websocket.server.js';
import {
  isSourceAllowedForTargetKind,
  resolveBatterySourceCategory,
} from '../src/services/telemetry.service.js';
import {
  AutomationMode,
  DurationStatus,
  SyncStatus,
  TelemetryFreshness,
} from '../src/modules/automation/domain/automation.enums.js';
import { evaluateDeviceAutomation } from '../src/modules/automation/engine/automation.engine.js';
import { evaluateBatteryThreshold } from '../src/modules/automation/engine/threshold.evaluator.js';
import { evaluateStaleTelemetrySafety } from '../src/modules/automation/jobs/stale-telemetry.monitor.js';
import { SupabaseBatteryTelemetryService } from '../src/modules/automation/services/battery-telemetry.service.js';

const DEVICE_UUID = '11111111-1111-4111-8111-111111111111';

describe('Prompt 04 — Source-Aware Battery Telemetry, Security & Safety', () => {
  const app = createApp();

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getUser.mockResolvedValue({
      data: { user: { id: 'user-1', email: 'alice@example.com' } },
      error: null,
    });
  });

  function mockOwnershipLookup(ownerId: string | null) {
    mocks.userFrom.mockImplementation((table: string) => {
      if (table === 'devices') {
        return {
          select: () => ({
            eq: () => ({
              is: () => ({
                maybeSingle: async () => ({
                  data: ownerId
                    ? {
                        id: DEVICE_UUID,
                        owner_id: ownerId,
                        device_identifier: 'sw_unit_01',
                        device_status: 'active',
                      }
                    : null,
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      return {
        select: () => ({
          eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }),
        }),
      };
    });
  }

  it('rejects unauthenticated mobile telemetry submissions (401) and rejects user JWT on device-HMAC endpoint', async () => {
    const missingAuth = await request(app)
      .post(`/api/devices/${DEVICE_UUID}/mobile-telemetry`)
      .send({
        battery_percentage: 80,
        charging_state: 'charging',
        source: 'phone_os_android',
        client_device_id: 'phone-12345678',
        reported_at: new Date().toISOString(),
      });
    expect(missingAuth.status).toBe(401);

    // Existing hardware HMAC endpoint must NOT accept an ordinary user Bearer token
    const hmacBypassAttempt = await request(app)
      .post(`/api/devices/${DEVICE_UUID}/telemetry`)
      .set('Authorization', 'Bearer user-jwt')
      .send({
        battery_percentage: 80,
        charging_state: 'charging',
        power_state: 'ON',
        source: 'phone_os_android',
        reported_at: new Date().toISOString(),
      });
    expect(hmacBypassAttempt.status).toBe(401);
  });

  it('enforces device ownership on mobile telemetry endpoint (403 FORBIDDEN)', async () => {
    mockOwnershipLookup('other-user-99');

    const res = await request(app)
      .post(`/api/devices/${DEVICE_UUID}/mobile-telemetry`)
      .set('Authorization', 'Bearer user-jwt')
      .send({
        battery_percentage: 75,
        charging_state: 'charging',
        source: 'phone_os_android',
        client_device_id: 'phone-12345678',
        reported_at: new Date().toISOString(),
      });

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('FORBIDDEN');
  });

  it('rejects invalid percentage bounds and future timestamps cleanly (400)', async () => {
    mockOwnershipLookup('user-1');

    const overPct = await request(app)
      .post(`/api/devices/${DEVICE_UUID}/mobile-telemetry`)
      .set('Authorization', 'Bearer user-jwt')
      .send({
        battery_percentage: 105,
        charging_state: 'charging',
        source: 'phone_os_android',
        client_device_id: 'phone-12345678',
        reported_at: new Date().toISOString(),
      });
    expect(overPct.status).toBe(400);

    const negativePct = await request(app)
      .post(`/api/devices/${DEVICE_UUID}/mobile-telemetry`)
      .set('Authorization', 'Bearer user-jwt')
      .send({
        battery_percentage: -5,
        charging_state: 'charging',
        source: 'phone_os_android',
        client_device_id: 'phone-12345678',
        reported_at: new Date().toISOString(),
      });
    expect(negativePct.status).toBe(400);

    const futureTs = await request(app)
      .post(`/api/devices/${DEVICE_UUID}/mobile-telemetry`)
      .set('Authorization', 'Bearer user-jwt')
      .send({
        battery_percentage: 60,
        charging_state: 'charging',
        source: 'phone_os_android',
        client_device_id: 'phone-12345678',
        reported_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
      });
    expect(futureTs.status).toBe(400);
    expect(futureTs.body.code).toBe('INVALID_TELEMETRY_TIMESTAMP');
  });

  it('rejects mobile phone telemetry when charger target is a laptop or unbound client (422 DEVICE_ASSOCIATION_MISMATCH)', async () => {
    mockOwnershipLookup('user-1');
    mocks.adminFrom.mockImplementation((table: string) => {
      if (table === 'devices') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                is: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: DEVICE_UUID,
                      owner_id: 'user-1',
                      relay_state: 'ON',
                      target_device_kind: 'laptop',
                      paired_phone_client_id: null,
                    },
                    error: null,
                  }),
                }),
              }),
            }),
          }),
        };
      }
      return {};
    });

    const res = await request(app)
      .post(`/api/devices/${DEVICE_UUID}/mobile-telemetry`)
      .set('Authorization', 'Bearer user-jwt')
      .send({
        battery_percentage: 82,
        charging_state: 'charging',
        source: 'phone_os_android',
        client_device_id: 'phone-12345678',
        reported_at: new Date().toISOString(),
      });

    expect(res.status).toBe(422);
    expect(res.body.code).toBe('DEVICE_ASSOCIATION_MISMATCH');
  });

  it('accepts verified bound phone telemetry, deduplicates identical frames, rejects out-of-order replays, and emits WS to owner only', async () => {
    mockOwnershipLookup('user-1');
    const reportedAt = new Date().toISOString();
    const olderAt = new Date(Date.now() - 120_000).toISOString();
    let latestStored: Record<string, unknown> | null = null;

    const ownerWs = { readyState: WebSocket.OPEN, send: vi.fn() } as unknown as WebSocket;
    const otherUserWs = { readyState: WebSocket.OPEN, send: vi.fn() } as unknown as WebSocket;
    const userSocketsMap = (websocketGateway as unknown as { userSockets: Map<string, Set<WebSocket>> }).userSockets;
    userSocketsMap.set('user-1', new Set([ownerWs]));
    userSocketsMap.set('user-2', new Set([otherUserWs]));

    try {
      mocks.adminFrom.mockImplementation((table: string) => {
        if (table === 'devices') {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  is: () => ({
                    maybeSingle: async () => ({
                      data: {
                        id: DEVICE_UUID,
                        owner_id: 'user-1',
                        relay_state: 'ON',
                        target_device_kind: 'controller_phone',
                        paired_phone_client_id: 'phone-12345678',
                      },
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
                eq: () => ({
                  order: () => ({
                    limit: () => ({
                      maybeSingle: async () => ({
                        data: latestStored,
                        error: null,
                      }),
                    }),
                  }),
                }),
              }),
            }),
            insert: (row: Record<string, unknown>) => ({
              select: () => ({
                single: async () => {
                  latestStored = { id: 'tel-1', ...row };
                  return { data: latestStored, error: null };
                },
              }),
            }),
          };
        }
        return {};
      });

      // 1. Accepted verified submission
      const acceptedRes = await request(app)
        .post(`/api/devices/${DEVICE_UUID}/mobile-telemetry`)
        .set('Authorization', 'Bearer user-jwt')
        .send({
          battery_percentage: 82,
          charging_state: 'charging',
          source: 'phone_os_android',
          client_device_id: 'phone-12345678',
          reported_at: reportedAt,
        });

      expect(acceptedRes.status).toBe(201);
      expect(acceptedRes.body.data.accepted).toBe(true);
      expect(acceptedRes.body.data.sourceCategory).toBe('MOBILE_LOCAL');
      expect(acceptedRes.body.data.targetAssociated).toBe(true);

      // WebSocket received by owner ONLY, never other user
      expect((ownerWs.send as unknown as ReturnType<typeof vi.fn>)).toHaveBeenCalledTimes(1);
      const sentPayload = JSON.parse(
        String((ownerWs.send as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0])
      );
      expect(sentPayload.type).toBe('telemetry.received');
      expect(sentPayload.deviceId).toBe(DEVICE_UUID);
      expect(sentPayload.payload.telemetry.battery_source_category).toBe('MOBILE_LOCAL');
      expect((otherUserWs.send as unknown as ReturnType<typeof vi.fn>)).not.toHaveBeenCalled();

      // 2. Duplicate submission returns deduplicated: true without re-inserting
      const dupRes = await request(app)
        .post(`/api/devices/${DEVICE_UUID}/mobile-telemetry`)
        .set('Authorization', 'Bearer user-jwt')
        .send({
          battery_percentage: 82,
          charging_state: 'charging',
          source: 'phone_os_android',
          client_device_id: 'phone-12345678',
          reported_at: reportedAt,
        });
      expect(dupRes.status).toBe(200);
      expect(dupRes.body.data.deduplicated).toBe(true);

      // 3. Out-of-order replay rejected with 409
      const replayRes = await request(app)
        .post(`/api/devices/${DEVICE_UUID}/mobile-telemetry`)
        .set('Authorization', 'Bearer user-jwt')
        .send({
          battery_percentage: 79,
          charging_state: 'charging',
          source: 'phone_os_android',
          client_device_id: 'phone-12345678',
          reported_at: olderAt,
        });
      expect(replayRes.status).toBe(409);
      expect(replayRes.body.code).toBe('OUT_OF_ORDER_TELEMETRY');
    } finally {
      userSocketsMap.delete('user-1');
      userSocketsMap.delete('user-2');
    }
  });

  it('classifies telemetry sources distinctly and blocks phone battery on non-phone targets', () => {
    expect(resolveBatterySourceCategory('hardware_sensor')).toBe('DEVICE_HARDWARE');
    expect(resolveBatterySourceCategory('os_integration')).toBe('OS_INTEGRATION');
    expect(resolveBatterySourceCategory('phone_os_ios')).toBe('MOBILE_LOCAL');
    expect(resolveBatterySourceCategory('unknown_source')).toBe('UNAVAILABLE');

    expect(normalizeBatterySourceCategory('hardware_sensor')).toBe('DEVICE_HARDWARE');
    expect(normalizeBatterySourceCategory('os_integration')).toBe('OS_INTEGRATION');
    expect(normalizeBatterySourceCategory('phone_os_android')).toBe('MOBILE_LOCAL');
    expect(normalizeBatterySourceCategory(null)).toBe('UNAVAILABLE');

    expect(formatBatterySourceLabel('DEVICE_HARDWARE')).toBe('Hardware');
    expect(formatBatterySourceLabel('OS_INTEGRATION')).toBe('OS Integration');
    expect(formatBatterySourceLabel('MOBILE_LOCAL')).toBe('Mobile Phone (Local)');
    expect(formatBatterySourceLabel('UNAVAILABLE')).toBe('Unavailable');

    // Non-phone targets never accept controller phone local telemetry
    for (const target of ['laptop', 'tablet', 'earbuds', 'smartwatch', 'other']) {
      expect(isSourceAllowedForTargetKind('phone_os_android', target)).toBe(false);
      expect(isSourceAllowedForTargetKind('hardware_sensor', target)).toBe(true);
      expect(isSourceAllowedForTargetKind('os_integration', target)).toBe(true);
    }
  });

  it('filters phone-local rows out of target telemetry provider when target device is a laptop', async () => {
    const orderChain = {
      order: () => ({
        limit: () => ({
          maybeSingle: async () => ({
            data: {
              battery_percentage: 91,
              source: 'phone_os_android',
              reported_at: new Date().toISOString(),
              battery_source_category: 'MOBILE_LOCAL',
              device_association_verified: true,
            },
            error: null,
          }),
        }),
      }),
    };
    const fakeSupabase = {
      from: () => ({
        select: () => ({
          eq: () => ({
            in: () => ({
              not: () => orderChain,
              ...orderChain,
            }),
          }),
        }),
      }),
    } as never;

    const svc = new SupabaseBatteryTelemetryService(fakeSupabase);
    const readingForLaptop = await svc.getLatestReading(DEVICE_UUID, 'laptop');
    expect(readingForLaptop.percentage).toBeNull();
    expect(readingForLaptop.reportedAt).toBeNull();

    const readingForPhone = await svc.getLatestReading(DEVICE_UUID, 'controller_phone');
    expect(readingForPhone.percentage).toBe(91);
  });

  it('rejects unavailable & stale telemetry in threshold automation while keeping DURATION timer working without battery telemetry', () => {
    const unavailable = evaluateBatteryThreshold({
      thresholds: { startPercentage: 20, stopPercentage: 85 },
      previousDecision: 'ON',
      telemetry: { percentage: null, reportedAt: null, source: null },
    });
    expect(unavailable.canDecide).toBe(false);
    expect(unavailable.desiredState).toBe('OFF');
    expect(unavailable.telemetry.freshness).toBe(TelemetryFreshness.UNAVAILABLE);

    const stale = evaluateBatteryThreshold({
      thresholds: { startPercentage: 20, stopPercentage: 85 },
      previousDecision: 'ON',
      telemetry: {
        percentage: 50,
        reportedAt: new Date(Date.now() - 25 * 60 * 1000).toISOString(),
        source: 'hardware_sensor',
      },
    });
    expect(stale.canDecide).toBe(false);
    expect(stale.desiredState).toBe('OFF');
    expect(stale.telemetry.freshness).toBe(TelemetryFreshness.STALE);

    const staleMonitor = evaluateStaleTelemetrySafety(
      {
        percentage: 50,
        reportedAt: new Date(Date.now() - 25 * 60 * 1000).toISOString(),
        source: 'hardware_sensor',
      },
      'ON'
    );
    expect(staleMonitor.requiresSafetyCutoff).toBe(true);
    expect(staleMonitor.freshness).toBe(TelemetryFreshness.STALE);

    // DURATION mode continues charging independently with no battery telemetry
    const durationOutcome = evaluateDeviceAutomation({
      deviceId: DEVICE_UUID,
      deviceIdentifier: 'sw_unit_01',
      isOnline: true,
      confirmedRelayState: 'OFF',
      lastConfirmedCommandId: null,
      mode: AutomationMode.DURATION,
      thresholds: { startPercentage: 20, stopPercentage: 85 },
      previousDecision: 'OFF',
      telemetry: { percentage: null, reportedAt: null, source: null },
      schedules: [],
      manualOverride: null,
      duration: {
        status: DurationStatus.ACTIVE,
        durationMinutes: 30,
        startedAt: new Date(Date.now() - 60_000).toISOString(),
        expiresAt: new Date(Date.now() + 29 * 60_000).toISOString(),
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
    expect(durationOutcome.desiredState).toBe('ON');
    expect(durationOutcome.winningRule).toBe('ACTIVE_DURATION');
  });
});
