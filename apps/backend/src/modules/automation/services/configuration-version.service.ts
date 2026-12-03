import type { SupabaseClient } from '@supabase/supabase-js';
import { ConfigurationVersionConflictError } from '../domain/automation.errors.js';
import { automationRepository, type ConfigurationRow } from '../repositories/automation.repository.js';

export const configurationVersionService = {
  async saveVersionedConfiguration(
    client: SupabaseClient,
    input: {
      deviceId: string;
      ownerId: string;
      startPercentage: number;
      stopPercentage: number;
      chargingMode: string;
      durationMinutes: number;
      autoRevertToAuto: boolean;
      staleTelemetryPolicy?: string;
      expectedVersion?: number;
      idempotencyKey?: string;
    }
  ): Promise<{ configuration: ConfigurationRow; deduplicated: boolean }> {
    if (input.idempotencyKey) {
      const existingByKey = await automationRepository.findConfigurationByIdempotency(
        client,
        input.deviceId,
        input.idempotencyKey
      );
      if (existingByKey) {
        return { configuration: existingByKey, deduplicated: true };
      }
    }

    const current = await automationRepository.getActiveConfiguration(client, input.deviceId);
    const currentVersion = current?.configuration_version ?? 0;

    if (
      input.expectedVersion !== undefined &&
      input.expectedVersion !== currentVersion
    ) {
      throw new ConfigurationVersionConflictError(input.expectedVersion, currentVersion);
    }

    if (current) {
      await client
        .from('charging_configurations')
        .update({ enabled: false })
        .eq('id', current.id)
        .eq('owner_id', input.ownerId);
    }

    const { data, error } = await client
      .from('charging_configurations')
      .insert({
        device_id: input.deviceId,
        owner_id: input.ownerId,
        start_percentage: input.startPercentage,
        stop_percentage: input.stopPercentage,
        charging_mode: input.chargingMode,
        duration_minutes: input.durationMinutes,
        auto_revert_to_auto: input.autoRevertToAuto,
        stale_telemetry_policy:
          input.staleTelemetryPolicy ?? current?.stale_telemetry_policy ?? 'PAUSE_AUTOMATION',
        enabled: true,
        sync_status: 'PENDING_SYNC',
        applied_version: current?.applied_version ?? 0,
        idempotency_key: input.idempotencyKey ?? null,
        override_state: current?.override_state ?? null,
        override_policy: current?.override_policy ?? null,
        override_started_at: current?.override_started_at ?? null,
        override_expires_at: current?.override_expires_at ?? null,
        override_reason: current?.override_reason ?? null,
        safety_locked: current?.safety_locked ?? false,
        safety_lock_reason: current?.safety_lock_reason ?? null,
      })
      .select('*')
      .single();

    if (error || !data) {
      throw new Error(error?.message ?? 'Failed to persist versioned configuration.');
    }

    return { configuration: data as ConfigurationRow, deduplicated: false };
  },
};
