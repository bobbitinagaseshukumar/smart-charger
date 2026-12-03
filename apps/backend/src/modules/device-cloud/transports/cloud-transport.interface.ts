export interface CloudTransportAdapter {
  readonly transportName: 'websocket' | 'mqtt';
  isDeviceConnected(deviceId: string, deviceIdentifier: string): boolean;
  sendToDevice(
    deviceId: string,
    deviceIdentifier: string,
    envelope: Record<string, unknown>
  ): Promise<boolean>;
}
