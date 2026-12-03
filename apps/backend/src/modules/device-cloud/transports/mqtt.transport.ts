import { mqttClientManager } from '../../../integrations/mqtt/mqtt.client.js';
import { publishDeviceCommand, type MqttCommandEnvelope } from '../../../integrations/mqtt/mqtt.publisher.js';
import type { CloudTransportAdapter } from './cloud-transport.interface.js';

/**
 * Optional MQTTS transport adapter used only when an external TLS MQTT broker
 * (MQTT_BROKER_URL) is explicitly provisioned and configured.
 */
export const mqttCloudTransport: CloudTransportAdapter = {
  transportName: 'mqtt',

  isDeviceConnected(): boolean {
    return mqttClientManager.isConnected();
  },

  async sendToDevice(
    _deviceId: string,
    deviceIdentifier: string,
    envelope: Record<string, unknown>
  ): Promise<boolean> {
    if (!mqttClientManager.isConnected()) return false;
    return publishDeviceCommand(deviceIdentifier, envelope as unknown as MqttCommandEnvelope);
  },
};
