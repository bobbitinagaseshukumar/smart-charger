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
  | 'notification.created'
  | 'notification.read'
  | 'notification.updated'
  | 'notification.deleted'
  | 'critical_alert.created'
  | 'critical_alert.updated';

export interface RealtimeOutboundEvent {
  type: SmartSwitchRealtimeEventType;
  deviceId?: string;
  payload: Record<string, unknown>;
  timestamp: string;
}
