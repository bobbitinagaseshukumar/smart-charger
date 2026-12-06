import { describe, expect, it, vi } from 'vitest';
import { deviceService } from '../src/services/device.service.js';
import type { AuthenticatedUserContext } from '../src/types/express.js';

describe('deviceService schema fallback resilience', () => {
  it('falls back to core device columns when later migration columns are missing in Supabase', async () => {
    const selectedColumns: string[] = [];

    const mockQuery = (cols: string) => {
      const chain: Record<string, unknown> = {
        eq: () => chain,
        is: () => chain,
        in: () => chain,
        or: () => chain,
        order: () => chain,
        range: () => chain,
        then: (resolve: (val: { data: unknown; error: unknown }) => void) => {
          if (cols.includes('last_telemetry_at')) {
            resolve({
              data: null,
              error: { code: '42703', message: 'column devices.last_telemetry_at does not exist' },
            });
            return;
          }
          resolve({
            data: [],
            error: null,
          });
        },
      };
      return chain;
    };

    const fakeAuth = {
      userId: 'user-1',
      email: 'owner@example.com',
      accessToken: 'jwt-1',
      supabase: {
        from: () => ({
          select: (cols: string) => {
            selectedColumns.push(cols);
            return mockQuery(cols);
          },
        }),
      },
    } as unknown as AuthenticatedUserContext;

    const devices = await deviceService.listDevices(fakeAuth);
    expect(devices).toEqual([]);
    expect(selectedColumns.length).toBe(2);
    expect(selectedColumns[0]).toContain('last_telemetry_at');
    expect(selectedColumns[1]).not.toContain('last_telemetry_at');
  });
});
