import mqtt, { type MqttClient } from 'mqtt';
import { getEnv } from '../../config/env.js';
import { logger } from '../../config/logger.js';

export const MQTT_TOPICS = {
  commands: (deviceIdentifier: string) => `smart-switch/devices/${deviceIdentifier}/commands`,
  telemetry: (deviceIdentifier: string) => `smart-switch/devices/${deviceIdentifier}/telemetry`,
  events: (deviceIdentifier: string) => `smart-switch/devices/${deviceIdentifier}/events`,
  status: (deviceIdentifier: string) => `smart-switch/devices/${deviceIdentifier}/status`,
  wildcardTelemetry: 'smart-switch/devices/+/telemetry',
  wildcardEvents: 'smart-switch/devices/+/events',
  wildcardStatus: 'smart-switch/devices/+/status',
};

class MqttClientManager {
  private client: MqttClient | null = null;
  private connected = false;

  public isConfigured(): boolean {
    return Boolean(getEnv().MQTT_BROKER_URL);
  }

  public isConnected(): boolean {
    return this.connected && Boolean(this.client?.connected);
  }

  public connect(onReady?: (client: MqttClient) => void): MqttClient | null {
    const env = getEnv();
    if (!env.MQTT_BROKER_URL) {
      logger.info('MQTT_BROKER_URL not set; MQTT transport standing by in unconfigured state.');
      return null;
    }

    if (this.client) return this.client;

    this.client = mqtt.connect(env.MQTT_BROKER_URL, {
      clientId: `${env.MQTT_CLIENT_ID_PREFIX}_${process.pid}`,
      username: env.MQTT_USERNAME || undefined,
      password: env.MQTT_PASSWORD || undefined,
      protocolVersion: 5,
      reconnectPeriod: 5000,
      clean: true,
      rejectUnauthorized: true,
    });

    this.client.on('connect', () => {
      this.connected = true;
      logger.info('Connected to TLS MQTT broker.');
      if (this.client && onReady) onReady(this.client);
    });

    this.client.on('reconnect', () => {
      logger.warn('Reconnecting to MQTT broker...');
    });

    this.client.on('close', () => {
      this.connected = false;
    });

    this.client.on('error', (err) => {
      logger.error({ err: err.message }, 'MQTT client error');
    });

    return this.client;
  }

  public getClient(): MqttClient | null {
    return this.client;
  }

  public async disconnect(): Promise<void> {
    if (!this.client) return;
    await new Promise<void>((resolve) => {
      this.client?.end(false, {}, () => resolve());
    });
    this.client = null;
    this.connected = false;
  }
}

export const mqttClientManager = new MqttClientManager();
