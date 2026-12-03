import { describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  adminUpdate: vi.fn(),
  adminFrom: vi.fn(),
}));

vi.mock('../src/config/supabase.js', () => ({
  isSupabaseConfigured: () => true,
  checkDatabaseConnectivity: vi.fn(async () => 'connected'),
  createUserScopedSupabaseClient: () => ({}),
  createSupabaseAdminClient: () => ({
    from: mocks.adminFrom,
  }),
}));

import { chargingService } from '../src/services/charging.service.js';

describe('Command Lifecycle & Hardware Acknowledgement Integration', () => {
  it('transitions command to EXECUTED only upon explicit hardware confirmation', async () => {
    mocks.adminUpdate.mockImplementation(() => ({
      eq: async () => ({ error: null }),
    }));

    mocks.adminFrom.mockImplementation((table: string) => {
      if (table === 'device_commands') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  id: 'cmd-1',
                  device_id: 'dev-1',
                  owner_id: 'user-1',
                  command_identifier: 'cmd_hw_ack_01',
                  acknowledged_at: null,
                  expires_at: new Date(Date.now() + 60_000).toISOString(),
                },
                error: null,
              }),
            }),
          }),
          update: mocks.adminUpdate,
        };
      }
      if (table === 'devices') {
        return {
          update: mocks.adminUpdate,
        };
      }
      return {};
    });

    await chargingService.handleHardwareCommandAck({
      commandIdentifier: 'cmd_hw_ack_01',
      status: 'EXECUTED',
      relayState: 'OFF',
    });

    expect(mocks.adminUpdate).toHaveBeenCalledTimes(2);
    expect(mocks.adminUpdate).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ command_status: 'EXECUTED' })
    );
    expect(mocks.adminUpdate).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ relay_state: 'OFF' })
    );
  });
});
