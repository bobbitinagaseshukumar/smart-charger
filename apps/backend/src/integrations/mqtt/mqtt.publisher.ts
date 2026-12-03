import { mqttClientManager, MQTT_TOPICS } from './mqtt.client.js';

export interface MqttCommandEnvelope {
  version: 1;
  message_id: string;
  command_identifier: string;
  command_type: string;
  payload: Record<string, unknown>;
  issued_at: string;
  expires_at: string;
  signature: string;
}

export async function publishDeviceCommand(
  deviceIdentifier: string,
  envelope: MqttCommandEnvelope
): Promise<boolean> {
  const client = mqttClientManager.getClient();
  if (!client || !mqttClientManager.isConnected()) {
    return false;
  }

  const topic = MQTT_TOPICS.commands(deviceIdentifier);
  return new Promise<boolean>((resolve) => {
    client.publish(
      topic,
      JSON.stringify(envelope),
      // QoS 1 for at-least-once delivery (paired with hardware command_identifier dedup);
      // retain: false so expired switching commands never replay after device reboot.
      { qos: 1, retain: false },
      (err) => {
        resolve(!err);
      }
    );
  });
}
