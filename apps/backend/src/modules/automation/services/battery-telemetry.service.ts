import type { SupabaseClient } from '@supabase/supabase-js';
import { isSourceAllowedForTargetKind } from '../../../services/telemetry.service.js';
import type { BatteryTelemetryProvider } from '../interfaces/battery-provider.interface.js';
import type { BatteryTelemetryInput, TelemetryClassification } from '../domain/automation.types.js';
import { classifyBatteryTelemetry } from '../engine/threshold.evaluator.js';
import { automationRepository } from '../repositories/automation.repository.js';

export class SupabaseBatteryTelemetryService implements BatteryTelemetryProvider {
  public readonly providerName = 'supabase-phone-telemetry';
  private readonly client: SupabaseClient;

  constructor(client: SupabaseClient) {
    this.client = client;
  }

  public async getLatestReading(
    deviceId: string,
    targetDeviceKind?: string | null
  ): Promise<BatteryTelemetryInput> {
    const row = await automationRepository.getLatestPhoneTelemetry(this.client, deviceId);
    if (!row || !isSourceAllowedForTargetKind(row.source, targetDeviceKind)) {
      return {
        percentage: null,
        reportedAt: null,
        source: null,
      };
    }

    return {
      percentage: row.battery_percentage,
      reportedAt: row.reported_at,
      source: row.source,
    };
  }

  public classifyReading(
    reading: BatteryTelemetryInput,
    nowMs: number = Date.now()
  ): TelemetryClassification {
    return classifyBatteryTelemetry(reading, nowMs);
  }
}
