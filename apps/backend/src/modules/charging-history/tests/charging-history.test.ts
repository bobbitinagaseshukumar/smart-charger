import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  existingStartSession: null as { id: string } | null,
  activeSession: null as { id: string; started_at: string; owner_id?: string } | null,
  openSessionsForReconcile: [] as Array<{ id: string; started_at: string }>,
  insertedSession: null as Record<string, unknown> | null,
  updatedSession: null as Record<string, unknown> | null,
  dispatchedNotifications: [] as Array<Record<string, unknown>>,
}));

vi.mock('../../notifications/services/notification-dispatcher.service.js', () => ({
  notificationDispatcherService: {
    dispatch: async (input: Record<string, unknown>) => {
      state.dispatchedNotifications.push(input);
      return { deduplicated: false, notificationId: 'n-1', deliveries: [] };
    },
  },
}));

vi.mock('../../../config/supabase.js', () => ({
  createSupabaseAdminClient: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: (_col: string, val: string) => ({
            maybeSingle: async () => ({
              data: val === 'active' ? state.activeSession : state.existingStartSession,
            }),
            order: () => ({
              limit: () => ({
                maybeSingle: async () => ({ data: state.activeSession }),
              }),
            }),
            then: undefined,
            // Used directly by reconcileOpenSessions when awaited
            [Symbol.toStringTag]: 'Query',
          }),
        }),
      }),
      insert: (row: Record<string, unknown>) => {
        state.insertedSession = { id: 'sess-new-1', ...row };
        return {
          select: () => ({
            single: async () => ({ data: state.insertedSession }),
          }),
        };
      },
      update: (patch: Record<string, unknown>) => ({
        eq: async () => {
          state.updatedSession = patch;
          return { error: null };
        },
      }),
    }),
  }),
}));

import { chargingSessionService } from '../services/charging-session.service.js';
import { chargingHistoryService } from '../services/charging-history.service.js';
import type { AuthenticatedUserContext } from '../../../types/express.js';

describe('Charging History & Session Lifecycle (Simulated Fixtures)', () => {
  beforeEach(() => {
    state.existingStartSession = null;
    state.activeSession = null;
    state.insertedSession = null;
    state.updatedSession = null;
    state.dispatchedNotifications = [];
  });

  it('starts session on confirmed ON transition without inventing missing battery percentage, and deduplicates repeat start events', async () => {
    const started = await chargingSessionService.handleConfirmedRelayTransition({
      deviceId: 'dev-1',
      ownerId: 'user-1',
      previousState: 'OFF',
      newState: 'ON',
      triggerMode: 'automatic',
      batteryPercentage: null,
      sourceEventId: 'evt_on_1',
      occurredAt: '2026-12-03T10:00:00.000Z',
    });

    expect(started.action).toBe('started');
    expect(state.insertedSession?.starting_battery_percentage).toBeNull();
    expect(state.dispatchedNotifications[0].eventType).toBe('charging_started');

    state.existingStartSession = { id: 'sess-new-1' };
    const dup = await chargingSessionService.handleConfirmedRelayTransition({
      deviceId: 'dev-1',
      ownerId: 'user-1',
      previousState: 'OFF',
      newState: 'ON',
      sourceEventId: 'evt_on_1',
    });
    expect(dup.action).toBe('deduplicated');
  });

  it('completes active session on confirmed OFF and marks FAULT transitions as interrupted', async () => {
    state.activeSession = { id: 'sess-1', started_at: '2026-12-03T10:00:00.000Z', owner_id: 'user-1' };

    const faultOut = await chargingSessionService.handleConfirmedRelayTransition({
      deviceId: 'dev-1',
      ownerId: 'user-1',
      previousState: 'ON',
      newState: 'FAULT',
      stopReason: 'safety_cutoff',
      sourceEventId: 'evt_fault_off',
      occurredAt: '2026-12-03T10:15:00.000Z',
    });

    expect(faultOut).toEqual({
      action: 'closed',
      sessionId: 'sess-1',
      status: 'interrupted',
      durationSeconds: 900,
    });
    expect(state.updatedSession?.ending_battery_percentage).toBeNull();
    expect(state.dispatchedNotifications[0].eventType).toBe('charging_interrupted');
  });

  it('applies date range and mode filters in listDeviceSessions', async () => {
    const calls: string[] = [];
    const chain = {
      select: () => chain,
      eq: (col: string, val: string) => {
        calls.push(`${col}=${val}`);
        return chain;
      },
      order: () => chain,
      range: () => chain,
      gte: (col: string, val: string) => {
        calls.push(`gte:${col}=${val}`);
        return chain;
      },
      lte: (col: string, val: string) => {
        calls.push(`lte:${col}=${val}`);
        return chain;
      },
      then: (resolve: (val: unknown) => void) => resolve({ data: [{ id: 'sess-filtered' }], count: 1, error: null }),
    };

    const auth = {
      userId: 'user-1',
      supabase: { from: () => chain },
    } as unknown as AuthenticatedUserContext;

    const res = await chargingHistoryService.listDeviceSessions(auth, 'dev-1', {
      from: '2026-12-01T00:00:00.000Z',
      to: '2026-12-03T23:59:59.000Z',
      mode: 'automatic',
      status: 'completed',
    });

    expect(res.items).toHaveLength(1);
    expect(calls).toContain('trigger_mode=automatic');
    expect(calls).toContain('session_status=completed');
    expect(calls).toContain('gte:started_at=2026-12-01T00:00:00.000Z');
  });
});
