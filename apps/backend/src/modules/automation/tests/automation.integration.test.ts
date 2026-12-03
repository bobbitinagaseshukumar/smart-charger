import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SyncStatus } from '../domain/automation.enums.js';
import {
  ConfigurationVersionConflictError,
  StaleConfigurationError,
} from '../domain/automation.errors.js';
import { CONTROLLER_CONTRACT_VERSION } from '../interfaces/controller-automation.interface.js';

const simMocks = vi.hoisted(() => ({
  activeConfig: null as Record<string, unknown> | null,
  configUpdates: [] as Array<Record<string, unknown>>,
  deviceUpdates: [] as Array<Record<string, unknown>>,
  idempotentRow: null as Record<string, unknown> | null,
}));

vi.mock('../../../config/supabase.js', () => ({
  isSupabaseConfigured: () => true,
  createSupabaseAdminClient: () => ({
    from: (table: string) => {
      if (table === 'devices') {
        return {
          select: () => ({
            eq: () => ({
              is: () => ({
                maybeSingle: async () => ({
                  data: { id: 'dev-1', owner_id: 'user-1' },
                  error: null,
                }),
              }),
            }),
          }),
          update: (payload: Record<string, unknown>) => {
            simMocks.deviceUpdates.push(payload);
            return { eq: async () => ({ error: null }) };
          },
        };
      }
      if (table === 'charging_configurations') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: simMocks.activeConfig, error: null }),
              }),
            }),
          }),
          update: (payload: Record<string, unknown>) => {
            simMocks.configUpdates.push(payload);
            return { eq: async () => ({ error: null }) };
          },
        };
      }
      return {};
    },
  }),
}));

import { configurationVersionService } from '../services/configuration-version.service.js';
import { automationSyncService } from '../services/automation-sync.service.js';

describe('Configuration Versioning & Simulated Controller Synchronization', () => {
  beforeEach(() => {
    simMocks.configUpdates = [];
    simMocks.deviceUpdates = [];
    simMocks.idempotentRow = null;
    simMocks.activeConfig = {
      id: 'cfg-v3',
      device_id: 'dev-1',
      owner_id: 'user-1',
      configuration_version: 3,
      applied_version: 2,
      sync_status: SyncStatus.PENDING_SYNC,
    };
  });

  it('rejects concurrent updates with stale expected_version (409 conflict)', async () => {
    const mockClient = {
      from: () => ({
        select: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { configuration_version: 3, applied_version: 2 },
                error: null,
              }),
            }),
          }),
        }),
      }),
    } as unknown as Parameters<typeof configurationVersionService.saveVersionedConfiguration>[0];

    await expect(
      configurationVersionService.saveVersionedConfiguration(mockClient, {
        deviceId: 'dev-1',
        ownerId: 'user-1',
        startPercentage: 20,
        stopPercentage: 85,
        chargingMode: 'AUTO_SOC',
        durationMinutes: 60,
        autoRevertToAuto: true,
        expectedVersion: 2,
      })
    ).rejects.toBeInstanceOf(ConfigurationVersionConflictError);
  });

  it('deduplicates repeated updates carrying the same idempotencyKey', async () => {
    const mockClient = {
      from: () => ({
        select: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: 'cfg-idem', configuration_version: 4, idempotency_key: 'idem-1' },
                error: null,
              }),
            }),
          }),
        }),
      }),
    } as unknown as Parameters<typeof configurationVersionService.saveVersionedConfiguration>[0];

    const res = await configurationVersionService.saveVersionedConfiguration(mockClient, {
      deviceId: 'dev-1',
      ownerId: 'user-1',
      startPercentage: 20,
      stopPercentage: 85,
      chargingMode: 'AUTO_SOC',
      durationMinutes: 60,
      autoRevertToAuto: true,
      idempotencyKey: 'idem-1',
    });
    expect(res.deduplicated).toBe(true);
    expect(res.configuration.configuration_version).toBe(4);
  });

  it('reconciles simulated controller ACK and rejects stale applied_version reports', async () => {
    // Simulated controller ACK fixture (NOT physical hardware)
    await automationSyncService.handleControllerSyncAck({
      contract_version: CONTROLLER_CONTRACT_VERSION,
      device_identifier: 'sw_sim_01',
      applied_configuration_version: 3,
      actual_relay_state: 'ON',
      command_id: 'cmd-sim-1',
      execution_status: 'EXECUTED',
      timestamp_iso: new Date().toISOString(),
      safety_lock: { locked: false, fault_code: null, reason: null },
    });

    expect(simMocks.configUpdates[0]).toEqual(
      expect.objectContaining({
        applied_version: 3,
        sync_status: SyncStatus.SYNCHRONIZED,
      })
    );
    expect(simMocks.deviceUpdates[0]).toEqual(
      expect.objectContaining({
        relay_state: 'ON',
        connection_status: 'online',
      })
    );

    // Reject stale configuration ACK older than currently applied version (2)
    await expect(
      automationSyncService.handleControllerSyncAck({
        contract_version: CONTROLLER_CONTRACT_VERSION,
        device_identifier: 'sw_sim_01',
        applied_configuration_version: 1,
        actual_relay_state: 'OFF',
        command_id: null,
        execution_status: 'EXECUTED',
        timestamp_iso: new Date().toISOString(),
        safety_lock: { locked: false, fault_code: null, reason: null },
      })
    ).rejects.toBeInstanceOf(StaleConfigurationError);
  });
});
