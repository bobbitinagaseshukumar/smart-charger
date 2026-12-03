import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  activeFaultRow: null as { id: string; status: string } | null,
  insertedFaults: [] as Array<Record<string, unknown>>,
  recoveredFaultUpdates: [] as Array<Record<string, unknown>>,
  dispatchedNotifications: [] as Array<Record<string, unknown>>,
}));

vi.mock('../../notifications/services/notification-dispatcher.service.js', () => ({
  notificationDispatcherService: {
    dispatch: async (input: Record<string, unknown>) => {
      state.dispatchedNotifications.push(input);
      return { deduplicated: false, notificationId: 'n-fault-1', deliveries: [] };
    },
  },
}));

vi.mock('../../../config/supabase.js', () => ({
  createSupabaseAdminClient: () => ({
    from: (table: string) => {
      if (table === 'device_faults') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: state.activeFaultRow }),
                }),
              }),
            }),
          }),
          insert: (row: Record<string, unknown>) => {
            const inserted = { id: `fault-${state.insertedFaults.length + 1}`, ...row };
            state.insertedFaults.push(inserted);
            return {
              select: () => ({
                single: async () => ({ data: inserted, error: null }),
              }),
            };
          },
          update: (patch: Record<string, unknown>) => ({
            eq: async () => {
              state.recoveredFaultUpdates.push(patch);
              return { error: null };
            },
          }),
        };
      }
      return {};
    },
  }),
}));

import { validateTelemetrySample } from '../services/telemetry-monitor.service.js';
import { connectivityMonitorService } from '../services/connectivity-monitor.service.js';
import { faultMonitorService } from '../services/fault-monitor.service.js';
import type { AuthenticatedUserContext } from '../../../types/express.js';

describe('Device Health Telemetry, Connectivity & Fault Monitoring (Simulated Fixtures)', () => {
  beforeEach(() => {
    state.activeFaultRow = null;
    state.insertedFaults = [];
    state.recoveredFaultUpdates = [];
    state.dispatchedNotifications = [];
  });

  it('validates electrical ranges, preserves zero vs missing null readings, and rejects out-of-order samples', () => {
    const validZero = validateTelemetrySample(
      { voltage: 5.05, current: 0, temperature: 31.2, reportedAt: '2026-12-03T12:00:00.000Z' },
      '2026-12-03T11:59:30.000Z',
      new Date('2026-12-03T12:00:10.000Z').getTime()
    );
    expect(validZero.valid).toBe(true);
    expect(validZero.powerW).toBe(0);

    const missingCurrent = validateTelemetrySample(
      { voltage: 5.05, current: null, temperature: 31.2, reportedAt: '2026-12-03T12:00:00.000Z' },
      null,
      new Date('2026-12-03T12:00:10.000Z').getTime()
    );
    expect(missingCurrent.valid).toBe(true);
    expect(missingCurrent.powerW).toBeNull();

    const invalid = validateTelemetrySample(
      { voltage: 999, current: -2, temperature: 220, reportedAt: '2026-12-03T11:50:00.000Z' },
      '2026-12-03T11:59:30.000Z',
      new Date('2026-12-03T12:00:10.000Z').getTime()
    );
    expect(invalid.valid).toBe(false);
    expect(invalid.reasons.length).toBeGreaterThanOrEqual(4);
  });

  it('marks connectivity stale when heartbeat exceeds 90s even if stored status was online', async () => {
    const auth = {
      supabase: {
        from: () => ({
          select: () => ({
            eq: () => ({
              in: async () => ({ count: 2 }),
            }),
          }),
        }),
      },
    } as unknown as AuthenticatedUserContext;

    const nowMs = new Date('2026-12-03T12:05:00.000Z').getTime();
    const snap = await connectivityMonitorService.getDeviceConnectivitySnapshot(
      auth,
      {
        id: 'dev-1',
        connection_status: 'online',
        connection_type: 'wifi',
        last_seen_at: new Date(nowMs - 120_000).toISOString(),
      },
      nowMs
    );

    expect(snap.isStale).toBe(true);
    expect(snap.cloudConnected).toBe(false);
  });

  it('deduplicates active faults cleanly and sends device_recovery once fault clears', async () => {
    const created = await faultMonitorService.reportFault({
      deviceId: 'dev-1',
      ownerId: 'user-1',
      faultCode: 'E_OVERTEMP',
      category: 'overtemperature',
      severity: 'critical',
      source: 'hardware',
      description: 'Controller temperature exceeded 85°C',
      chargingDisabled: true,
      safetyLockActivated: true,
      sourceEventId: 'hw_evt_1',
    });

    expect(created.deduplicated).toBe(false);
    expect(state.dispatchedNotifications[0].eventType).toBe('safety_lock_activated');

    // Persistent fault should suppress duplicate fault notifications
    state.activeFaultRow = { id: 'fault-1', status: 'ACTIVE' };
    const dupFault = await faultMonitorService.reportFault({
      deviceId: 'dev-1',
      ownerId: 'user-1',
      faultCode: 'E_OVERTEMP',
      category: 'overtemperature',
      severity: 'critical',
      source: 'hardware',
      description: 'Controller temperature exceeded 85°C',
      chargingDisabled: true,
      safetyLockActivated: true,
      sourceEventId: 'hw_evt_2',
    });
    expect(dupFault.deduplicated).toBe(true);
    expect(state.dispatchedNotifications).toHaveLength(1);

    // Fault recovery emits device_recovery
    const recovered = await faultMonitorService.recoverFault({
      deviceId: 'dev-1',
      ownerId: 'user-1',
      faultCode: 'E_OVERTEMP',
      sourceEventId: 'hw_evt_clear',
    });
    expect(recovered.recovered).toBe(true);
    expect(state.recoveredFaultUpdates[0].status).toBe('RECOVERED');
    expect(state.dispatchedNotifications[1].eventType).toBe('device_recovery');
  });
});
