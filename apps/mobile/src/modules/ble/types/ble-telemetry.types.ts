export interface BleControllerTelemetry {
  deviceIdentifier: string;
  relayState: 'ON' | 'OFF' | 'FAULT' | 'UNKNOWN';
  activeMode: string;
  appliedConfigVersion: number;
  uptimeSeconds: number | null;
  outputVoltageV: number | null;
  outputCurrentA: number | null;
  temperatureC: number | null;
  safetyLocked: boolean;
  faultCode: string | null;
  faultReason: string | null;
  batteryPercentage: number | null;
  batterySource: 'UNAVAILABLE' | 'PAIRED_PHONE_ECHO';
  reportedAtMs: number;
}
