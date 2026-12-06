import { describe, expect, it } from 'vitest';
import { analyticsService } from '../src/modules/analytics/services/analytics.service.js';
import type { AuthenticatedUserContext } from '../src/types/express.js';

describe('analyticsService schema fallback resilience', () => {
  it('falls back to base charging_sessions and devices columns when later migration columns are missing', async () => {
    const queries: Array<{ table: string; cols: string }> = [];

    const createTableMock = (table: string, cols: string) => {
      const chain: Record<string, unknown> = {
        eq: () => chain,
        is: () => chain,
        in: () => chain,
        gte: () => chain,
        lte: () => chain,
        order: () => chain,
        limit: () => chain,
        maybeSingle: () =>
          Promise.resolve({
            data: null,
            error: null,
          }),
        then: (resolve: (val: { data: unknown; error: unknown }) => void) => {
          if (table === 'devices' && cols.includes('room_id')) {
            resolve({
              data: null,
              error: { code: '42703', message: 'column devices.room_id does not exist' },
            });
            return;
          }
          if (table === 'charging_sessions' && cols.includes('measured_energy_wh')) {
            resolve({
              data: null,
              error: { code: '42703', message: 'column charging_sessions.measured_energy_wh does not exist' },
            });
            return;
          }
          resolve({ data: [], error: null });
        },
      };
      return chain;
    };

    const fakeAuth = {
      userId: 'user-analytics-1',
      email: 'owner@example.com',
      accessToken: 'jwt-1',
      supabase: {
        from: (table: string) => ({
          select: (cols: string) => {
            queries.push({ table, cols });
            return createTableMock(table, cols);
          },
        }),
      },
    } as unknown as AuthenticatedUserContext;

    const overview = await analyticsService.getOverview(fakeAuth, {});
    expect(overview.overview.totalChargingSessions).toBe(0);
    expect(queries.some((q) => q.table === 'charging_sessions' && !q.cols.includes('measured_energy_wh'))).toBe(true);
    expect(queries.some((q) => q.table === 'devices' && !q.cols.includes('room_id'))).toBe(true);
  });
});
