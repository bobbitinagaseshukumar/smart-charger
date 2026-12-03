export type CloudChannelName =
  | 'DEVICE_STATUS'
  | 'DEVICE_HEARTBEAT'
  | 'DEVICE_TELEMETRY'
  | 'DEVICE_COMMANDS'
  | 'DEVICE_COMMAND_ACKNOWLEDGEMENTS'
  | 'AUTOMATION_CONFIGURATION'
  | 'AUTOMATION_ACKNOWLEDGEMENTS'
  | 'DEVICE_EVENTS'
  | 'DEVICE_FAULTS';

export const CLOUD_TOPICS_V1 = {
  status: (deviceId: string) => `smart-switch/v1/devices/${deviceId}/status`,
  heartbeat: (deviceId: string) => `smart-switch/v1/devices/${deviceId}/heartbeat`,
  telemetry: (deviceId: string) => `smart-switch/v1/devices/${deviceId}/telemetry`,
  commands: (deviceId: string) => `smart-switch/v1/devices/${deviceId}/commands`,
  commandAck: (deviceId: string) => `smart-switch/v1/devices/${deviceId}/command-ack`,
  automation: (deviceId: string) => `smart-switch/v1/devices/${deviceId}/automation`,
  automationAck: (deviceId: string) => `smart-switch/v1/devices/${deviceId}/automation-ack`,
  events: (deviceId: string) => `smart-switch/v1/devices/${deviceId}/events`,
  faults: (deviceId: string) => `smart-switch/v1/devices/${deviceId}/faults`,
} as const;

export interface CloudDeviceMessageEnvelope<TPayload = Record<string, unknown>> {
  protocol_version: 1;
  channel: CloudChannelName;
  message_id: string;
  device_identifier: string;
  timestamp: string;
  configuration_version?: number;
  payload: TPayload;
  signature: string;
}
