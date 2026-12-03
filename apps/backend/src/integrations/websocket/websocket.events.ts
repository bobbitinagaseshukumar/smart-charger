export type SmartSwitchRealtimeEventType =
  | 'device.status.updated'
  | 'device.connected'
  | 'device.disconnected'
  | 'charging.started'
  | 'charging.stopped'
  | 'charging.configuration.updated'
  | 'command.acknowledged'
  | 'command.executed'
  | 'command.failed'
  | 'telemetry.received'
  | 'notification.created';

export interface RealtimeOutboundEvent {
  type: SmartSwitchRealtimeEventType;
  deviceId?: string;
  payload: Record<string, unknown>;
  timestamp: string;
}
