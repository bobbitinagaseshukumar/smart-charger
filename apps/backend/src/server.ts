import http from 'node:http';
import { createApp } from './app.js';
import { getEnv, validateProductionEnvironment } from './config/env.js';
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
import { processScheduledCharging } from './modules/automation/jobs/schedule.processor.js';
import { processAutomationRules } from './modules/automation/jobs/automation-rule.processor.js';
import { monitorStaleTelemetrySafety } from './modules/automation/jobs/stale-telemetry.monitor.js';
import { firmwareService } from './modules/firmware/services/firmware.service.js';
import { UnifiedWorkerScheduler } from './utils/workerScheduler.js';

const env = getEnv();
const envCheck = validateProductionEnvironment(env);
for (const warning of envCheck.warnings) {
  logger.warn(warning);
}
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
    status: 'reconnecting',
    connectionState: 'CONNECTING',
    reason: 'WebSocket connection dropped; awaiting heartbeat or reconnect before marking offline',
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

const tickIntervalMs =
  Math.min(
    env.WORKER_SWEEP_INTERVAL_SECONDS,
    env.SCHEDULE_WORKER_INTERVAL_SECONDS,
    env.STALE_TELEMETRY_SWEEP_INTERVAL_SECONDS,
    10
  ) * 1000;

const workerScheduler = new UnifiedWorkerScheduler({
  shouldExecute: () => isSupabaseConfigured(),
  tickMs: Math.max(5_000, tickIntervalMs),
  jobs: [
    {
      key: 'heartbeat_sweep',
      intervalSeconds: env.WORKER_SWEEP_INTERVAL_SECONDS,
      run: async (nowMs) => {
        await deviceHeartbeatService.markMissedHeartbeatsOffline(nowMs);
      },
    },
    {
      key: 'duration_expiry_sweep',
      intervalSeconds: env.WORKER_SWEEP_INTERVAL_SECONDS,
      run: async (nowMs) => {
        await processExpiredDurationSessions(async ({ deviceId, ownerId, commandIdentifier }) => {
          await deviceCommandDeliveryService.dispatchRemoteCommand(
            {
              deviceId,
              ownerId,
              commandType: 'POWER_OFF',
              payload: { mode: 'DURATION', reason: 'duration_elapsed' },
              commandIdentifier,
            },
            nowMs
          );
        }, nowMs);
      },
    },
    {
      key: 'command_expiry_sweep',
      intervalSeconds: env.WORKER_SWEEP_INTERVAL_SECONDS,
      run: async (nowMs) => {
        await deviceCommandDeliveryService.sweepExpiredCommands(nowMs, env.WORKER_BATCH_SIZE);
      },
    },
    {
      key: 'schedule_sweep',
      intervalSeconds: env.SCHEDULE_WORKER_INTERVAL_SECONDS,
      run: async (nowMs) => {
        await processScheduledCharging({ nowMs, batchSize: env.WORKER_BATCH_SIZE });
      },
    },
    {
      key: 'stale_telemetry_sweep',
      intervalSeconds: env.STALE_TELEMETRY_SWEEP_INTERVAL_SECONDS,
      run: async (nowMs) => {
        await monitorStaleTelemetrySafety({ nowMs, batchSize: env.WORKER_BATCH_SIZE });
      },
    },
    {
      key: 'automation_rule_sweep',
      intervalSeconds: env.SCHEDULE_WORKER_INTERVAL_SECONDS,
      run: async (nowMs) => {
        await processAutomationRules({ nowMs, batchSize: env.WORKER_BATCH_SIZE });
      },
    },
    {
      key: 'ota_stall_sweep',
      intervalSeconds: Math.max(30, env.STALE_TELEMETRY_SWEEP_INTERVAL_SECONDS),
      run: async (nowMs) => {
        await firmwareService.sweepStaleOtaJobs(nowMs);
      },
    },
  ],
});

workerScheduler.start();

server.listen(env.PORT, () => {
  logger.info({ port: env.PORT, env: env.NODE_ENV }, 'SMART SWITCH backend server listening.');
});

let shuttingDown = false;
async function gracefulShutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  workerScheduler.stop();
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
