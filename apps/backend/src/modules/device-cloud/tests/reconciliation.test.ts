import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  pendingCmds: [] as Array<{
    id: string;
    command_identifier: string;
    command_type: string;
    command_payload: Record<string, unknown>;
    expires_at: string;
  }>,
  activeConfig: null as Record<string, unknown> | null,
  commandUpdates: [] as Array<{ id: string; patch: Record<string, unknown> }>,
  pushedConfigs: [] as Array<Record<string, unknown>>,
}));

vi.mock('../../../config/env.js', () => ({
  getEnv: () => ({ DEVICE_COMMAND_HMAC_SECRET: 'test-hmac-secret-key' }),
}));

vi.mock('../../../config/supabase.js', () => ({
  createSupabaseAdminClient: () => ({
    from: (table: string) => {
      if (table === 'device_commands') {
        return {
          select: () => ({
            eq: () => ({
              in: () => ({
                order: async () => ({ data: state.pendingCmds }),
              }),
            }),
          }),
          update: (patch: Record<string, unknown>) => ({
            eq: async (col: string, val: string) => {
              if (col === 'id') state.commandUpdates.push({ id: val, patch });
              return { error: null };
            },
          }),
        };
      }
      if (table === 'charging_configurations') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: state.activeConfig }),
              }),
            }),
          }),
        };
      }
      return {};
    },
  }),
}));

vi.mock('../transports/websocket.transport.js', () => ({
  websocketCloudTransport: {
    transportName: 'websocket',
    isDeviceConnected: () => true,
    sendToDevice: async () => true,
  },
}));

vi.mock('../transports/mqtt.transport.js', () => ({
  mqttCloudTransport: {
    transportName: 'mqtt',
    isDeviceConnected: () => false,
    sendToDevice: async () => false,
  },
}));

vi.mock('../../automation/repositories/automation.repository.js', () => ({
  automationRepository: {
    listSchedules: async () => [],
  },
}));

vi.mock('../../automation/services/automation-sync.service.js', () => ({
  automationSyncService: {
    pushConfigurationToController: async (input: Record<string, unknown>) => {
      state.pushedConfigs.push(input);
      return { dispatched: true, syncStatus: 'PENDING_SYNC' };
    },
  },
}));

import { deviceReconciliationService } from '../services/device-reconciliation.service.js';

describe('Cloud Reconnect State Reconciliation (Simulated Fixtures)', () => {
  const nowMs = new Date('2026-12-03T12:00:00.000Z').getTime();

  beforeEach(() => {
    state.commandUpdates = [];
    state.pushedConfigs = [];
  });

  it('expires stale POWER_ON and expired TTL commands, delivers valid POWER_OFF, and pushes outdated automation config', async () => {
    state.pendingCmds = [
      {
        id: 'cmd-power-on',
        command_identifier: 'c_on',
        command_type: 'POWER_ON',
        command_payload: {},
        expires_at: new Date(nowMs + 30_000).toISOString(),
      },
      {
        id: 'cmd-expired-off',
        command_identifier: 'c_off_old',
        command_type: 'POWER_OFF',
        command_payload: {},
        expires_at: new Date(nowMs - 5_000).toISOString(),
      },
      {
        id: 'cmd-valid-off',
        command_identifier: 'c_off_valid',
        command_type: 'POWER_OFF',
        command_payload: {},
        expires_at: new Date(nowMs + 60_000).toISOString(),
      },
    ];
    state.activeConfig = {
      id: 'cfg-1',
      configuration_version: 5,
      applied_version: 2,
      sync_status: 'PENDING_SYNC',
    };

    const summary = await deviceReconciliationService.reconcileOnReconnect({
      deviceId: 'dev-recon-1',
      deviceIdentifier: 'sw_recon_001',
      controllerAppliedVersion: 2,
      nowMs,
    });

    expect(summary.expiredCommandIds).toEqual(['cmd-power-on', 'cmd-expired-off']);
    expect(summary.deliveredPendingCommandIds).toEqual(['cmd-valid-off']);
    expect(summary.pushedConfigVersion).toBe(5);
    expect(state.pushedConfigs).toHaveLength(1);
  });
});
