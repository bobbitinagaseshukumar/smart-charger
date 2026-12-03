import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DurationStatus } from '../domain/automation.enums.js';
import { createDurationDeadline, evaluateDurationSession } from '../engine/duration.evaluator.js';

const mockState = vi.hoisted(() => ({
  activeRows: [] as Array<Record<string, unknown>>,
  claimedOnce: false,
}));

vi.mock('../../../config/supabase.js', () => ({
  isSupabaseConfigured: () => true,
  createSupabaseAdminClient: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: async () => ({ data: mockState.activeRows, error: null }),
        }),
      }),
      update: () => ({
        eq: () => ({
          is: () => ({
            select: () => ({
              maybeSingle: async () => {
                if (mockState.claimedOnce) return { data: null, error: null };
                mockState.claimedOnce = true;
                return { data: { id: 'cfg-1' }, error: null };
              },
            }),
          }),
        }),
      }),
    }),
  }),
}));

import { processExpiredDurationSessions } from '../jobs/duration.processor.js';

describe('Duration Evaluator & Restart-Safe Expiry Processor', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-03T12:00:00.000Z'));
    mockState.activeRows = [];
    mockState.claimedOnce = false;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('validates duration range and tracks remaining seconds until expiry', () => {
    expect(() => createDurationDeadline(0)).toThrow();
    expect(() => createDurationDeadline(721)).toThrow();

    const session = createDurationDeadline(30);
    expect(evaluateDurationSession(session).isActive).toBe(true);
    expect(evaluateDurationSession(session).remainingSeconds).toBe(1800);

    vi.advanceTimersByTime(30 * 60 * 1000);
    const expired = evaluateDurationSession(session);
    expect(expired.isActive).toBe(false);
    expect(expired.expiredNow).toBe(true);
  });

  it('recovers persisted duration expiry after restart and prevents duplicate OFF dispatch', async () => {
    mockState.activeRows = [
      {
        id: 'cfg-1',
        device_id: 'dev-1',
        owner_id: 'user-1',
        duration_status: DurationStatus.ACTIVE,
        duration_minutes: 15,
        duration_started_at: '2026-12-03T11:30:00.000Z',
        duration_expires_at: '2026-12-03T11:45:00.000Z',
        duration_off_dispatched_at: null,
      },
    ];

    const dispatchOff = vi.fn(async () => undefined);
    const first = await processExpiredDurationSessions(dispatchOff);
    const second = await processExpiredDurationSessions(dispatchOff);

    expect(first.processed).toBe(1);
    expect(second.processed).toBe(0);
    expect(dispatchOff).toHaveBeenCalledTimes(1);
  });
});
