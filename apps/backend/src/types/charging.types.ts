export type CommandState =
  | 'PENDING'
  | 'SENT'
  | 'ACKNOWLEDGED'
  | 'EXECUTED'
  | 'FAILED'
  | 'EXPIRED'
  | 'REJECTED';

export interface DeviceCommandDispatchResult {
  commandId: string;
  commandIdentifier: string;
  deviceId: string;
  commandType: string;
  status: CommandState;
  expiresAt: string;
  acknowledgedAt: string | null;
  executedAt: string | null;
  message: string;
}
