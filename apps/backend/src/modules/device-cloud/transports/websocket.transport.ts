import { websocketGateway } from '../../../integrations/websocket/websocket.server.js';
import type { CloudTransportAdapter } from './cloud-transport.interface.js';

/**
 * Primary Render cloud transport: WebSocket Secure (/ws/device) over TLS 443.
 */
export const websocketCloudTransport: CloudTransportAdapter = {
  transportName: 'websocket',

  isDeviceConnected(deviceId: string): boolean {
    return websocketGateway.hasDeviceSocket(deviceId);
  },

  async sendToDevice(
    deviceId: string,
    _deviceIdentifier: string,
    envelope: Record<string, unknown>
  ): Promise<boolean> {
    return websocketGateway.sendToDevice(deviceId, envelope);
  },
};
