import http from 'node:http';
import { createApp } from './app.js';
import { getEnv } from './config/env.js';
import { logger } from './config/logger.js';
import { isSupabaseConfigured } from './config/supabase.js';
import { closePostgresPool } from './config/postgres.js';
import { websocketGateway } from './integrations/websocket/websocket.server.js';
import { mqttClientManager } from './integrations/mqtt/mqtt.client.js';
import { initializeMqttSubscriber } from './integrations/mqtt/mqtt.subscriber.js';
import { deviceInboundService } from './modules/device-cloud/services/device-inbound.service.js';
import { deviceConnectionService } from './modules/device-cloud/services/device-connection.service.js';
import { deviceReconciliationService } from './modules/device-cloud/services/device-reconciliation.service.js';
import { deviceHeartbeatService } from './modules/device-cloud/services/device-heartbeat.service.js';
import { deviceCommandDeliveryService } from './modules/device-cloud/services/device-command-delivery.service.js';
import { processExpiredDurationSessions } from './modules/automation/jobs/duration.processor.js';
import { recordBackgroundJobOutcome } from './utils/jobHealthTracker.js';

const env = getEnv();
const app = createApp();
const server = http.createServer(app);

websocketGateway.attach(server);
websocketGateway.onDeviceConnected(async (deviceId, ownerId, deviceIdentifier) => {
  await deviceConnectionService.markConnected({ deviceId, ownerId, connectionType: 'wifi' });
  await deviceReconciliationService.reconcileOnReconnect({ deviceId, deviceIdentifier });
});
websocketGateway.onDeviceDisconnected(async (deviceId, ownerId) => {
  await deviceConnectionService.transitionStatus({
    deviceId,
    ownerId,
    status: 'offline',
    reason: 'WebSocket connection closed',
  });
});
websocketGateway.onDeviceMessage(async (deviceId, raw) => {
  try {
    await deviceInboundService.handleWebSocketMessage(deviceId, raw);
  } catch {
    logger.warn({ deviceId }, 'Ignored malformed inbound device WebSocket frame.');
  }
});

initializeMqttSubscriber(async (deviceIdentifier, channel, msg) => {
  await deviceInboundService.handleMqttMessage(deviceIdentifier, channel, msg);
});

const heartbeatSweepTimer = setInterval(() => {
  if (!isSupabaseConfigured()) return;
  void deviceHeartbeatService
    .markMissedHeartbeatsOffline()
    .then(() => recordBackgroundJobOutcome('heartbeat_sweep', 'ok'))
    .catch((err) => {
      const msg = err instanceof Error ? err.message : 'heartbeat_sweep_err';
      recordBackgroundJobOutcome('heartbeat_sweep', 'error', msg);
      logger.warn({ err: msg }, 'Heartbeat sweep skipped.');
    });
  void processExpiredDurationSessions(async ({ deviceId, ownerId, commandIdentifier }) => {
    await deviceCommandDeliveryService.dispatchRemoteCommand({
      deviceId,
      ownerId,
      commandType: 'POWER_OFF',
      payload: { reason: 'duration_elapsed' },
      commandIdentifier,
    });
  })
    .then(() => recordBackgroundJobOutcome('duration_expiry_sweep', 'ok'))
    .catch((err) => {
      const msg = err instanceof Error ? err.message : 'duration_sweep_err';
      recordBackgroundJobOutcome('duration_expiry_sweep', 'error', msg);
      logger.warn({ err: msg }, 'Duration expiry sweep skipped.');
    });
}, 30_000);
heartbeatSweepTimer.unref();

server.listen(env.PORT, () => {
  logger.info({ port: env.PORT, env: env.NODE_ENV }, 'SMART SWITCH backend server listening.');
});

let shuttingDown = false;
async function gracefulShutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  clearInterval(heartbeatSweepTimer);
  logger.info({ signal }, 'Graceful shutdown initiated.');

  await websocketGateway.close();
  await mqttClientManager.disconnect();
  await closePostgresPool();

  server.close(() => {
    logger.info('HTTP server closed cleanly.');
    process.exit(0);
  });

  setTimeout(() => {
    logger.error('Forced exit after shutdown timeout.');
    process.exit(1);
  }, 10000).unref();
}

process.on('SIGTERM', () => void gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => void gracefulShutdown('SIGINT'));
