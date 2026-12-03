import type { BatteryTelemetryInput, TelemetryClassification } from '../domain/automation.types.js';

export interface PhoneBatteryProviderReading {
  deviceIdentifier: string;
  percentage: number | null;
  reportedAtIso: string | null;
  platform: 'ANDROID' | 'IOS' | 'UNKNOWN';
  source: 'phone_os_android' | 'phone_os_ios' | 'phone_shortcut_ios';
}

export interface BatteryTelemetryProvider {
  readonly providerName: string;
  getLatestReading(deviceId: string): Promise<BatteryTelemetryInput>;
  classifyReading(reading: BatteryTelemetryInput, nowMs?: number): TelemetryClassification;
}
