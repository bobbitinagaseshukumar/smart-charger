import { z } from 'zod';

export const wifiStatusReportSchema = z.object({
  status: z.enum(['wifi_provisioning', 'connected', 'invalid_credentials', 'network_timeout', 'failed']),
  wifi_provisioning_ref: z.string().trim().max(120).optional(),
  connection_type: z.enum(['wifi', 'both']).default('wifi'),
  error_reason: z.string().trim().max(160).optional(),
});

export type WifiStatusReport = z.infer<typeof wifiStatusReportSchema>;

export function mapWifiStatusToPairingState(
  report: WifiStatusReport
): {
  pairingStatus: 'wifi_provisioning' | 'completed' | 'failed';
  connectionStatus: 'online' | 'offline';
  userMessage: string;
} {
  switch (report.status) {
    case 'connected':
      return {
        pairingStatus: 'completed',
        connectionStatus: 'online',
        userMessage: 'SMART SWITCH connected to Wi-Fi and cloud gateway.',
      };
    case 'invalid_credentials':
      return {
        pairingStatus: 'failed',
        connectionStatus: 'offline',
        userMessage: 'Wi-Fi password was rejected by the router. Verify credentials and retry.',
      };
    case 'network_timeout':
    case 'failed':
      return {
        pairingStatus: 'failed',
        connectionStatus: 'offline',
        userMessage: report.error_reason || 'Unable to join Wi-Fi network within provisioning timeout.',
      };
    default:
      return {
        pairingStatus: 'wifi_provisioning',
        connectionStatus: 'offline',
        userMessage: 'Device is attempting to join the configured Wi-Fi network.',
      };
  }
}
