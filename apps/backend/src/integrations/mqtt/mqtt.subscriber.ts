import { z } from 'zod';
import { logger } from '../../config/logger.js';
import { mqttClientManager, MQTT_TOPICS } from './mqtt.client.js';

const inboundMqttMessageSchema = z.object({
  message_id: z.string().min(4).max(128),
  device_identifier: z.string().regex(/^sw_[a-zA-Z0-9_-]{4,64}$/),
  timestamp: z.string().datetime({ offset: true }),
  signature: z.string().min(32),
  payload: z.record(z.unknown()),
});

export type InboundMqttMessage = z.infer<typeof inboundMqttMessageSchema>;

const RECENT_MESSAGE_IDS = new Map<string, number>();
const DEDUP_WINDOW_MS = 5 * 60 * 1000;

export function validateAndDeduplicateMqttMessage(
  topic: string,
  rawBuffer: Buffer
): { ok: true; deviceIdentifier: string; channel: 'telemetry' | 'events' | 'status'; data: InboundMqttMessage } | { ok: false; reason: string } {
  const match = /^smart-switch\/devices\/(sw_[a-zA-Z0-9_-]{4,64})\/(telemetry|events|status)$/.exec(
    topic
  );
  if (!match) {
    return { ok: false, reason: 'Unrecognized MQTT topic.' };
  }

  const [, topicDeviceId, channel] = match;
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawBuffer.toString('utf8'));
  } catch {
    return { ok: false, reason: 'Malformed JSON payload.' };
  }

  const parsed = inboundMqttMessageSchema.safeParse(parsedJson);
  if (!parsed.success) {
    return { ok: false, reason: 'Payload failed schema validation.' };
  }

  if (parsed.data.device_identifier !== topicDeviceId) {
    return { ok: false, reason: 'Topic device identifier does not match payload device_identifier.' };
  }

  const now = Date.now();
  for (const [key, exp] of RECENT_MESSAGE_IDS.entries()) {
    if (exp < now) RECENT_MESSAGE_IDS.delete(key);
  }

  const dedupKey = `${topicDeviceId}:${parsed.data.message_id}`;
  if (RECENT_MESSAGE_IDS.has(dedupKey)) {
    return { ok: false, reason: 'Duplicate MQTT message_id rejected.' };
  }
  RECENT_MESSAGE_IDS.set(dedupKey, now + DEDUP_WINDOW_MS);

  return {
    ok: true,
    deviceIdentifier: topicDeviceId,
    channel: channel as 'telemetry' | 'events' | 'status',
    data: parsed.data,
  };
}

export function initializeMqttSubscriber(
  onMessage: (
    deviceIdentifier: string,
    channel: 'telemetry' | 'events' | 'status',
    data: InboundMqttMessage
  ) => Promise<void>
): void {
  const client = mqttClientManager.connect((connectedClient) => {
    connectedClient.subscribe(
      [
        MQTT_TOPICS.wildcardTelemetry,
        MQTT_TOPICS.wildcardEvents,
        MQTT_TOPICS.wildcardStatus,
      ],
      { qos: 1 },
      (err) => {
        if (err) {
          logger.error({ err: err.message }, 'Failed to subscribe to SMART SWITCH MQTT topics.');
        }
      }
    );
  });

  if (!client) return;

  client.on('message', (topic, payload) => {
    const validated = validateAndDeduplicateMqttMessage(topic, payload);
    if (!validated.ok) {
      logger.warn({ topic, reason: validated.reason }, 'Rejected inbound MQTT message.');
      return;
    }
    void onMessage(validated.deviceIdentifier, validated.channel, validated.data);
  });
}
