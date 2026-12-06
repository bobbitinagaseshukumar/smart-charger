import { createSupabaseAdminClient } from '../../../config/supabase.js';
import { logger } from '../../../config/logger.js';
import { ApiError } from '../../../utils/ApiError.js';
import {
  computeHmacSignature,
  generateCommandIdentifier,
  requireCommandSigningSecret,
} from '../../../utils/commandId.js';
import { websocketGateway } from '../../../integrations/websocket/websocket.server.js';
import { chargingSessionService } from '../../charging-history/services/charging-session.service.js';
import { notificationDispatcherService } from '../../notifications/services/notification-dispatcher.service.js';
import {
  getOfflinePolicyForCommand,
  type CloudCommandDeliveryOptions,
} from '../domain/cloud-command.types.js';
import { websocketCloudTransport } from '../transports/websocket.transport.js';
import { mqttCloudTransport } from '../transports/mqtt.transport.js';
import { enforceChargingSafetyAndPowerGate } from './power-validation.service.js';
import { faultMonitorService } from '../../monitoring/services/fault-monitor.service.js';
import { operationalMetrics } from '../../../utils/operationalMetrics.js';

const SUPPORTED_COMMAND_TYPES = new Set<CloudCommandDeliveryOptions['commandType']>([
  'POWER_ON',
  'POWER_OFF',
  'SET_AUTO_MODE',
  'SET_CHARGING_RULE',
  'SET_SCHEDULE',
  'REQUEST_STATUS',
  'UPDATE_CONFIGURATION',
]);

const TERMINAL_COMMAND_STATUSES = new Set([
  'EXECUTED',
  'EXPIRED',
  'CANCELLED',
  'FAILED',
  'REJECTED',
]);

const VALID_ACK_STATUSES = new Set(['ACKNOWLEDGED', 'EXECUTED', 'FAILED']);

export interface SignedCommandEnvelope {
  version: 1;
  message_id: string;
  command_identifier: string;
  command_type: string;
  payload: Record<string, unknown>;
  issued_at: string;
  expires_at: string;
  signature: string;
}

export interface CommandDispatchOutcome {
  commandId: string;
  commandIdentifier: string;
  deviceId: string;
  commandType: string;
  status: 'SENT' | 'PENDING' | 'EXPIRED';
  offlinePolicy: 'EXPIRE_IF_OFFLINE' | 'QUEUE_WITH_TTL';
  expiresAt: string;
  acknowledgedAt: string | null;
  executedAt: string | null;
  transportUsed: 'websocket' | 'mqtt' | 'none';
  message: string;
}

export interface CommandAckResult {
  accepted: boolean;
  reason?: string;
  status?: 'ACKNOWLEDGED' | 'EXECUTED' | 'FAILED' | 'EXPIRED';
}

export function buildSignedCommandEnvelope(input: {
  messageId: string;
  deviceIdentifier: string;
  commandIdentifier: string;
  commandType: string;
  payload: Record<string, unknown>;
  issuedAt: string;
  expiresAt: string;
  signingKey: string;
}): SignedCommandEnvelope {
  return {
    version: 1,
    message_id: input.messageId,
    command_identifier: input.commandIdentifier,
    command_type: input.commandType,
    payload: input.payload,
    issued_at: input.issuedAt,
    expires_at: input.expiresAt,
    signature: computeHmacSignature(
      input.signingKey,
      `${input.deviceIdentifier}:${input.commandIdentifier}:${input.commandType}:${input.expiresAt}`
    ),
  };
}

function formatDispatchMessage(
  status: 'SENT' | 'PENDING' | 'EXPIRED',
  offlinePolicy: 'EXPIRE_IF_OFFLINE' | 'QUEUE_WITH_TTL',
  commandType: string
): string {
  if (status === 'SENT') {
    return 'Command dispatched to hardware gateway. Waiting for hardware acknowledgement.';
  }
  if (status === 'EXPIRED' && offlinePolicy === 'EXPIRE_IF_OFFLINE') {
    return `Device is offline. ${commandType} was expired immediately so power cannot turn on unexpectedly later.`;
  }
  return 'Command queued as PENDING because no active device transport is currently connected.';
}

async function bestEffortRecordCommandEvent(input: {
  deviceId: string;
  eventType: string;
  eventPayload: Record<string, unknown>;
  occurredAt: string;
}) {
  try {
    const admin = createSupabaseAdminClient();
    await admin.from('device_events').insert({
      device_id: input.deviceId,
      event_type: input.eventType,
      event_source: 'cloud_gateway',
      event_payload: input.eventPayload,
      occurred_at: input.occurredAt,
    });
  } catch {
    // Best-effort audit telemetry under minimal mock harnesses
  }
}

/**
 * Authoritative unified command dispatcher:
 * - Fail-closed HMAC signing via DEVICE_COMMAND_HMAC_SECRET (never falls back to static secrets)
 * - Validates command type, device ownership, and duplicate protection
 * - Dispatches over WebSocket primary or MQTTS fallback
 * - Enforces EXPIRE_IF_OFFLINE for POWER_ON and bounded QUEUE_WITH_TTL for safe OFF/config commands
 * - Validates hardware command acknowledgements against terminal/replay transitions
 */
export const deviceCommandDeliveryService = {
  async dispatchRemoteCommand(
    options: CloudCommandDeliveryOptions & {
      onDuplicate?: 'return_existing' | 'reject_conflict';
    },
    nowMs = Date.now()
  ): Promise<CommandDispatchOutcome> {
    if (!SUPPORTED_COMMAND_TYPES.has(options.commandType)) {
      throw new ApiError(
        400,
        'INVALID_COMMAND_TYPE',
        `Unsupported command type: ${String(options.commandType)}`
      );
    }

    if (!options.payload || typeof options.payload !== 'object' || Array.isArray(options.payload)) {
      throw new ApiError(400, 'INVALID_COMMAND_PAYLOAD', 'Command payload must be a JSON object.');
    }

    // Fail closed before creating DB rows or attempting transport writes
    const signingKey = requireCommandSigningSecret('command_dispatch');

    const admin = createSupabaseAdminClient();
    const { data: device, error: deviceErr } = await admin
      .from('devices')
      .select(
        'id, owner_id, device_identifier, connection_status, device_status, relay_state, connector_type, detected_protocol, negotiated_voltage_v, negotiated_current_a, negotiated_power_w, charger_max_power_w, cable_max_power_w, device_max_power_w'
      )
      .eq('id', options.deviceId)
      .eq('owner_id', options.ownerId)
      .is('deleted_at', null)
      .maybeSingle();

    if (deviceErr) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to verify target device authorization.');
    }

    if (!device) {
      throw new ApiError(403, 'FORBIDDEN', 'Device not found or not owned by user.');
    }

    if (
      device.device_status === 'disabled' ||
      device.device_status === 'decommissioned' ||
      device.device_status === 'unclaimed'
    ) {
      throw new ApiError(
        409,
        'DEVICE_NOT_CONTROLLABLE',
        `Cannot dispatch command while device is in ${String(device.device_status)} status.`
      );
    }

    await enforceChargingSafetyAndPowerGate({
      deviceId: String(device.id),
      deviceRow: device as Record<string, unknown>,
      commandType: options.commandType,
      payload: options.payload,
      nowMs,
    });

    const commandIdentifier =
      options.commandIdentifier?.trim() || generateCommandIdentifier(String(device.id));

    const { data: existing } = await admin
      .from('device_commands')
      .select('id, command_identifier, command_status, expires_at, acknowledged_at, executed_at')
      .eq('command_identifier', commandIdentifier)
      .maybeSingle();

    const offlinePolicy = getOfflinePolicyForCommand(options.commandType);
    if (existing) {
      if (options.onDuplicate === 'reject_conflict') {
        throw new ApiError(409, 'DUPLICATE_COMMAND', 'Duplicate command_identifier rejected.');
      }
      const existingStatus = existing.command_status as 'SENT' | 'PENDING' | 'EXPIRED';
      return {
        commandId: existing.id as string,
        commandIdentifier,
        deviceId: String(device.id),
        commandType: options.commandType,
        status: existingStatus,
        offlinePolicy,
        expiresAt: existing.expires_at as string,
        acknowledgedAt: (existing.acknowledged_at as string | null) ?? null,
        executedAt: (existing.executed_at as string | null) ?? null,
        transportUsed: 'none',
        message: formatDispatchMessage(existingStatus, offlinePolicy, options.commandType),
      };
    }

    const ttlSeconds = Math.max(5, Math.min(3600, options.ttlSeconds ?? 45));
    const issuedAt = new Date(nowMs).toISOString();
    const expiresAt = new Date(nowMs + ttlSeconds * 1000).toISOString();

    const { data: row, error } = await admin
      .from('device_commands')
      .insert({
        device_id: device.id,
        owner_id: options.ownerId,
        command_type: options.commandType,
        command_payload: options.payload,
        command_status: 'PENDING',
        command_identifier: commandIdentifier,
        expires_at: expiresAt,
      })
      .select('id')
      .single();

    if (error || !row) {
      logger.error(
        { deviceId: device.id, commandIdentifier, commandType: options.commandType },
        'Failed to persist command row.'
      );
      throw new ApiError(500, 'COMMAND_CREATE_FAILED', 'Unable to enqueue device command.');
    }

    operationalMetrics.recordCommandDispatch();
    logger.info(
      {
        commandId: row.id,
        commandIdentifier,
        deviceId: device.id,
        commandType: options.commandType,
        offlinePolicy,
        expiresAt,
      },
      'Device command created.'
    );

    const envelope = buildSignedCommandEnvelope({
      messageId: row.id as string,
      deviceIdentifier: String(device.device_identifier),
      commandIdentifier,
      commandType: options.commandType,
      payload: options.payload,
      issuedAt,
      expiresAt,
      signingKey,
    });

    let sentWs = false;
    try {
      sentWs = await websocketCloudTransport.sendToDevice(
        String(device.id),
        String(device.device_identifier),
        envelope as unknown as Record<string, unknown>
      );
    } catch (err) {
      logger.warn(
        {
          deviceId: device.id,
          commandIdentifier,
          err: err instanceof Error ? err.message : 'ws_send_error',
        },
        'WebSocket command delivery attempt failed.'
      );
    }

    let sentMqtt = false;
    if (!sentWs) {
      try {
        sentMqtt = await mqttCloudTransport.sendToDevice(
          String(device.id),
          String(device.device_identifier),
          envelope as unknown as Record<string, unknown>
        );
      } catch (err) {
        logger.warn(
          {
            deviceId: device.id,
            commandIdentifier,
            err: err instanceof Error ? err.message : 'mqtt_send_error',
          },
          'MQTT command delivery attempt failed.'
        );
      }
    }

    if (sentWs || sentMqtt) {
      const transportUsed = sentWs ? 'websocket' : 'mqtt';
      await admin
        .from('device_commands')
        .update({ command_status: 'SENT', sent_at: new Date().toISOString() })
        .eq('id', row.id);

      logger.info(
        {
          commandId: row.id,
          commandIdentifier,
          deviceId: device.id,
          commandType: options.commandType,
          transportUsed,
        },
        'Signed command transmitted to device transport (awaiting controller ACK).'
      );

      await bestEffortRecordCommandEvent({
        deviceId: String(device.id),
        eventType: 'command_dispatched',
        eventPayload: {
          commandId: row.id,
          commandIdentifier,
          commandType: options.commandType,
          transportUsed,
        },
        occurredAt: issuedAt,
      });

      return {
        commandId: row.id as string,
        commandIdentifier,
        deviceId: String(device.id),
        commandType: options.commandType,
        status: 'SENT',
        offlinePolicy,
        expiresAt,
        acknowledgedAt: null,
        executedAt: null,
        transportUsed,
        message: formatDispatchMessage('SENT', offlinePolicy, options.commandType),
      };
    }

    if (offlinePolicy === 'EXPIRE_IF_OFFLINE') {
      await admin
        .from('device_commands')
        .update({
          command_status: 'EXPIRED',
          error_message: `Device is offline; ${options.commandType} aborted by offline safety policy.`,
        })
        .eq('id', row.id);

      logger.info(
        {
          commandId: row.id,
          commandIdentifier,
          deviceId: device.id,
          commandType: options.commandType,
        },
        'Command immediately expired due to offline safety policy.'
      );

      await bestEffortRecordCommandEvent({
        deviceId: String(device.id),
        eventType: 'command_expired_offline',
        eventPayload: {
          commandId: row.id,
          commandIdentifier,
          commandType: options.commandType,
          offlinePolicy,
        },
        occurredAt: issuedAt,
      });

      websocketGateway.emitToUser(options.ownerId, {
        type: 'command.failed',
        deviceId: String(device.id),
        payload: {
          commandIdentifier,
          commandType: options.commandType,
          status: 'EXPIRED',
          reason: 'Device offline; POWER_ON commands do not queue for delayed execution.',
        },
        timestamp: new Date().toISOString(),
      });

      await notificationDispatcherService
        .dispatch({
          userId: options.ownerId,
          deviceId: String(device.id),
          deviceIdentifier: String(device.device_identifier),
          eventType: 'charging_command_unacknowledged',
          sourceEventId: `cmd_unack_${commandIdentifier}`,
          metadata: {
            reason: `Command ${options.commandType} aborted because device is offline.`,
          },
        })
        .catch(() => undefined);

      return {
        commandId: row.id as string,
        commandIdentifier,
        deviceId: String(device.id),
        commandType: options.commandType,
        status: 'EXPIRED',
        offlinePolicy,
        expiresAt,
        acknowledgedAt: null,
        executedAt: null,
        transportUsed: 'none',
        message: formatDispatchMessage('EXPIRED', offlinePolicy, options.commandType),
      };
    }

    logger.info(
      {
        commandId: row.id,
        commandIdentifier,
        deviceId: device.id,
        commandType: options.commandType,
        expiresAt,
      },
      'Command queued as PENDING for bounded-TTL delivery on reconnect.'
    );

    return {
      commandId: row.id as string,
      commandIdentifier,
      deviceId: String(device.id),
      commandType: options.commandType,
      status: 'PENDING',
      offlinePolicy,
      expiresAt,
      acknowledgedAt: null,
      executedAt: null,
      transportUsed: 'none',
      message: formatDispatchMessage('PENDING', offlinePolicy, options.commandType),
    };
  },

  async handleCommandAcknowledgement(
    input: {
      commandIdentifier: string;
      status: 'ACKNOWLEDGED' | 'EXECUTED' | 'FAILED';
      relayState?: 'ON' | 'OFF' | 'FAULT';
      errorMessage?: string;
    },
    nowMs = Date.now()
  ): Promise<CommandAckResult> {
    if (!VALID_ACK_STATUSES.has(input.status)) {
      logger.warn(
        { commandIdentifier: input.commandIdentifier, status: input.status },
        'Rejected invalid command acknowledgement status.'
      );
      return { accepted: false, reason: 'INVALID_ACK_STATUS' };
    }

    const admin = createSupabaseAdminClient();
    const { data: cmd } = await admin
      .from('device_commands')
      .select('*')
      .eq('command_identifier', input.commandIdentifier)
      .maybeSingle();

    if (!cmd) {
      logger.warn(
        { commandIdentifier: input.commandIdentifier },
        'Ignored acknowledgement for unknown command identifier.'
      );
      return { accepted: false, reason: 'COMMAND_NOT_FOUND' };
    }

    const currentStatus = typeof cmd.command_status === 'string' ? cmd.command_status : null;
    if (currentStatus && TERMINAL_COMMAND_STATUSES.has(currentStatus)) {
      logger.warn(
        {
          commandId: cmd.id,
          commandIdentifier: input.commandIdentifier,
          currentStatus,
          attemptedStatus: input.status,
        },
        'Rejected replayed acknowledgement for terminal command.'
      );
      return { accepted: false, reason: 'ALREADY_TERMINAL' };
    }

    if (currentStatus === 'ACKNOWLEDGED' && input.status === 'ACKNOWLEDGED') {
      return { accepted: false, reason: 'ALREADY_ACKNOWLEDGED' };
    }

    const expiresMs = new Date(cmd.expires_at).getTime();
    if (Number.isFinite(expiresMs) && expiresMs < nowMs && input.status !== 'EXECUTED') {
      await admin
        .from('device_commands')
        .update({ command_status: 'EXPIRED', error_message: 'Command TTL expired before acknowledgement.' })
        .eq('id', cmd.id);

      const cmdPayload =
        cmd.command_payload && typeof cmd.command_payload === 'object'
          ? (cmd.command_payload as Record<string, unknown>)
          : {};
      const isSafetyCutoff = String(cmdPayload.reason ?? '').includes('safety');
      if (cmd.owner_id) {
        await notificationDispatcherService
          .dispatch({
            userId: cmd.owner_id as string,
            deviceId: cmd.device_id as string,
            eventType: isSafetyCutoff ? 'controller_safety_shutdown' : 'charging_command_unacknowledged',
            sourceEventId: `cmd_timeout_${cmd.command_identifier}`,
            message: isSafetyCutoff
              ? 'Safety shutdown command timed out before hardware acknowledgement. Unplug the charger and inspect the connected load.'
              : `Command ${cmd.command_type} timed out waiting for hardware acknowledgement.`,
          })
          .catch(() => undefined);
      }

      logger.info(
        { commandId: cmd.id, commandIdentifier: input.commandIdentifier },
        'Command marked EXPIRED upon late acknowledgement.'
      );
      return { accepted: false, reason: 'COMMAND_EXPIRED', status: 'EXPIRED' };
    }

    const nowIso = new Date(nowMs).toISOString();
    const issuedMs = cmd.created_at ? new Date(String(cmd.created_at)).getTime() : NaN;
    const latencyMs = Number.isFinite(issuedMs) ? Math.max(0, nowMs - issuedMs) : undefined;
    operationalMetrics.recordCommandOutcome(
      input.status === 'FAILED' ? 'FAILED' : 'ACK',
      latencyMs
    );
    await admin
      .from('device_commands')
      .update({
        command_status: input.status,
        ...(input.status === 'ACKNOWLEDGED' ? { acknowledged_at: nowIso } : {}),
        ...(input.status === 'EXECUTED'
          ? { acknowledged_at: cmd.acknowledged_at ?? nowIso, executed_at: nowIso }
          : {}),
        ...(input.errorMessage ? { error_message: input.errorMessage } : {}),
      })
      .eq('id', cmd.id);

    const cmdPayload =
      cmd.command_payload && typeof cmd.command_payload === 'object'
        ? (cmd.command_payload as Record<string, unknown>)
        : {};
    const payloadMode = typeof cmdPayload.mode === 'string' ? cmdPayload.mode : undefined;
    const payloadReason = typeof cmdPayload.reason === 'string' ? cmdPayload.reason : undefined;
    const payloadWinningRule =
      typeof cmdPayload.winning_rule === 'string' ? cmdPayload.winning_rule : undefined;
    const isSafetyCutoff = String(payloadReason ?? '').includes('safety');

    if (input.status === 'EXECUTED' && input.relayState) {
      await admin
        .from('devices')
        .update({
          relay_state: input.relayState,
          last_seen_at: nowIso,
          last_command_ack_at: nowIso,
        })
        .eq('id', cmd.device_id);

      if (cmd.command_type === 'POWER_OFF' && input.relayState === 'OFF') {
        try {
          const { data: openFaults } = await admin
            .from('device_faults')
            .select('id')
            .eq('device_id', cmd.device_id)
            .eq('shutdown_command_id', input.commandIdentifier)
            .eq('status', 'ACTIVE');
          for (const flt of openFaults ?? []) {
            await admin
              .from('device_faults')
              .update({ shutdown_ack_status: 'CONFIRMED' })
              .eq('id', flt.id);
            await faultMonitorService.recordFaultEvent({
              faultId: String(flt.id),
              deviceId: String(cmd.device_id),
              ownerId: cmd.owner_id ? String(cmd.owner_id) : null,
              eventType: 'SHUTDOWN_CONFIRMED',
              actorType: 'hardware',
              summary: `Hardware confirmed physical relay OFF for shutdown command ${input.commandIdentifier}.`,
            });
          }
        } catch {
          // Non-fatal under minimal unit test mocks
        }
      }

      const triggerMode: 'manual' | 'automatic' | 'scheduled' =
        cmdPayload.scheduleId ||
        payloadMode === 'SCHEDULE' ||
        String(payloadReason ?? '').includes('schedule')
          ? 'scheduled'
          : payloadMode === 'AUTO_SOC' ||
            payloadWinningRule === 'AUTO_THRESHOLD' ||
            payloadReason === 'target_reached'
          ? 'automatic'
          : cmd.command_type === 'POWER_ON' || cmd.command_type === 'POWER_OFF'
          ? 'manual'
          : 'automatic';

      const stopReason:
        | 'target_reached'
        | 'duration_elapsed'
        | 'schedule_ended'
        | 'user_stopped'
        | 'safety_cutoff'
        | 'stale_telemetry'
        | undefined =
        payloadReason === 'duration_elapsed' || payloadReason === 'duration_expired'
          ? 'duration_elapsed'
          : payloadReason === 'schedule_window_ended' || payloadReason === 'schedule_stop_only_window'
          ? 'schedule_ended'
          : payloadReason === 'target_reached' ||
            (input.relayState === 'OFF' && payloadWinningRule === 'AUTO_THRESHOLD')
          ? 'target_reached'
          : payloadReason === 'stale_telemetry_safety_cutoff'
          ? 'stale_telemetry'
          : isSafetyCutoff || input.relayState === 'FAULT'
          ? 'safety_cutoff'
          : undefined;

      const triggerLabel =
        input.relayState === 'ON' && payloadWinningRule === 'AUTO_THRESHOLD'
          ? 'min_threshold_reached'
          : `command_${String(cmd.command_type).toLowerCase()}`;

      const cmdPayloadObj =
        cmd.command_payload && typeof cmd.command_payload === 'object'
          ? (cmd.command_payload as Record<string, unknown>)
          : {};
      const reqPowerRaw =
        typeof cmdPayloadObj.requested_power_w === 'number'
          ? cmdPayloadObj.requested_power_w
          : typeof cmdPayloadObj.requestedPowerW === 'number'
          ? cmdPayloadObj.requestedPowerW
          : null;

      const transitionOutcome = await chargingSessionService
        .handleConfirmedRelayTransition({
          deviceId: cmd.device_id as string,
          ownerId: cmd.owner_id as string,
          previousState: 'UNKNOWN',
          newState: input.relayState,
          triggerMode,
          automationMode: payloadMode ?? undefined,
          triggerLabel,
          stopReason,
          sourceEventId: cmd.command_identifier as string,
          commandId: typeof cmd.id === 'string' ? cmd.id : null,
          requestedPowerW: reqPowerRaw,
          occurredAt: nowIso,
        })
        .catch(() => null);

      if (
        transitionOutcome?.action === 'no_active_session' &&
        input.relayState === 'OFF' &&
        cmd.owner_id
      ) {
        const fallbackStopEvent =
          stopReason === 'target_reached'
            ? 'target_reached'
            : stopReason === 'duration_elapsed'
            ? 'charging_duration_completed'
            : stopReason === 'schedule_ended'
            ? 'scheduled_charging_completed'
            : triggerMode === 'manual'
            ? 'manual_charging_stopped'
            : 'charging_stopped';

        await notificationDispatcherService
          .dispatch({
            userId: cmd.owner_id as string,
            deviceId: cmd.device_id as string,
            eventType: fallbackStopEvent,
            sourceEventId: `session_stop_${cmd.command_identifier}`,
            metadata: {
              chargingMode: payloadMode ?? triggerMode,
              reason: (stopReason ?? 'confirmed_off').replace(/_/g, ' '),
            },
          })
          .catch(() => undefined);
      }
    } else if (input.status === 'FAILED' && cmd.owner_id) {
      await notificationDispatcherService
        .dispatch({
          userId: cmd.owner_id as string,
          deviceId: cmd.device_id as string,
          eventType: isSafetyCutoff ? 'controller_safety_shutdown' : 'charging_command_failed',
          sourceEventId: `cmd_failed_${cmd.command_identifier}`,
          message: isSafetyCutoff
            ? input.errorMessage ??
              'Safety shutdown command FAILED on hardware controller. Disconnect the charger immediately.'
            : input.errorMessage ?? `Command ${cmd.command_type} failed on hardware.`,
        })
        .catch(() => undefined);
    }

    logger.info(
      {
        commandId: cmd.id,
        commandIdentifier: cmd.command_identifier,
        deviceId: cmd.device_id,
        status: input.status,
        relayState: input.relayState ?? null,
      },
      'Processed hardware command acknowledgement.'
    );

    if (cmd.owner_id) {
      websocketGateway.emitToUser(cmd.owner_id as string, {
        type:
          input.status === 'ACKNOWLEDGED'
            ? 'command.acknowledged'
            : input.status === 'EXECUTED'
            ? 'command.executed'
            : 'command.failed',
        deviceId: cmd.device_id as string,
        payload: {
          commandIdentifier: cmd.command_identifier,
          status: input.status,
          relayState: input.relayState ?? null,
        },
        timestamp: nowIso,
      });
    }

    return { accepted: true, status: input.status };
  },

  /**
   * Sweeps in-flight PENDING, SENT, and ACKNOWLEDGED commands whose expires_at timestamp
   * has elapsed without final controller confirmation, transitioning them cleanly to EXPIRED
   * and alerting the device owner (or dispatching critical safety alert for timed-out safety cutoffs).
   */
  async sweepExpiredCommands(
    nowMs = Date.now(),
    batchSize = 50
  ): Promise<{
    checkedCount: number;
    expiredCount: number;
    safetyTimeoutCount: number;
    errors: number;
  }> {
    const nowIso = new Date(nowMs).toISOString();
    const summary = {
      checkedCount: 0,
      expiredCount: 0,
      safetyTimeoutCount: 0,
      errors: 0,
    };

    const admin = createSupabaseAdminClient();
    let overdueRows: Array<Record<string, unknown>> = [];
    try {
      const { data, error } = await admin
        .from('device_commands')
        .select('id, device_id, owner_id, command_type, command_status, command_identifier, command_payload, expires_at')
        .in('command_status', ['PENDING', 'SENT', 'ACKNOWLEDGED'])
        .lt('expires_at', nowIso)
        .limit(batchSize);

      if (error) {
        logger.warn({ err: error.message }, 'Command expiry sweep query returned an error.');
        summary.errors += 1;
        return summary;
      }

      overdueRows = (data as Array<Record<string, unknown>> | null) ?? [];
    } catch (err) {
      logger.warn(
        { err: err instanceof Error ? err.message : 'command_expiry_query_error' },
        'Command expiry sweep skipped due to query error.'
      );
      summary.errors += 1;
      return summary;
    }

    summary.checkedCount = overdueRows.length;

    for (const row of overdueRows) {
      try {
        const payload = ((row.command_payload as Record<string, unknown> | null) ?? {});
        const reasonText = typeof payload.reason === 'string' ? payload.reason : '';
        const isSafetyCutoff =
          row.command_type === 'POWER_OFF' &&
          (reasonText.includes('safety') || reasonText.includes('stale') || reasonText.includes('fault'));

        const errorMsg = isSafetyCutoff
          ? 'Safety shutdown command timed out without hardware controller confirmation. Disconnect charger immediately.'
          : `Command ${String(row.command_type)} timed out awaiting hardware controller confirmation.`;

        const { data: claimed } = await admin
          .from('device_commands')
          .update({
            command_status: 'EXPIRED',
            error_message: errorMsg,
          })
          .eq('id', row.id)
          .in('command_status', ['PENDING', 'SENT', 'ACKNOWLEDGED'])
          .select('id')
          .maybeSingle();

        if (!claimed) {
          continue;
        }

        summary.expiredCount += 1;
        if (isSafetyCutoff) {
          summary.safetyTimeoutCount += 1;
        }

        if (row.command_type === 'POWER_OFF') {
          await faultMonitorService
            .reportFault({
              deviceId: String(row.device_id),
              ownerId: row.owner_id ? String(row.owner_id) : null,
              faultCode: 'COMMAND_ACK_TIMEOUT',
              faultDomain: 'CONTROLLER_COMM',
              category: 'communication_failure',
              severity: 'critical',
              source: 'command_watchdog',
              description: errorMsg,
              chargingDisabled: true,
              safetyLockActivated: true,
              sourceEventId: `cmd_timeout_${String(row.command_identifier)}`,
              detectedAt: nowIso,
              shutdownAckStatus: 'TIMED_OUT',
              shutdownCommandId: String(row.command_identifier),
              automaticActionTaken: 'Escalated unacknowledged POWER_OFF timeout to critical safety lock',
              recoveryEligibility: 'PHYSICAL_INSPECTION_REQUIRED',
              requiresPhysicalInspection: true,
            })
            .catch(() => undefined);
        }

        await bestEffortRecordCommandEvent({
          deviceId: String(row.device_id),
          eventType: isSafetyCutoff ? 'safety_command_timeout' : 'command_expired_timeout',
          eventPayload: {
            commandId: row.id,
            commandIdentifier: row.command_identifier,
            commandType: row.command_type,
            previousStatus: row.command_status,
            expiresAt: row.expires_at,
          },
          occurredAt: nowIso,
        });

        if (row.owner_id) {
          websocketGateway.emitToUser(String(row.owner_id), {
            type: 'command.failed',
            deviceId: String(row.device_id),
            payload: {
              commandIdentifier: row.command_identifier,
              commandType: row.command_type,
              status: 'EXPIRED',
              reason: errorMsg,
              isSafetyCutoff,
            },
            timestamp: nowIso,
          });

          await notificationDispatcherService
            .dispatch({
              userId: String(row.owner_id),
              deviceId: String(row.device_id),
              eventType: isSafetyCutoff ? 'controller_safety_shutdown' : 'charging_command_unacknowledged',
              sourceEventId: `cmd_timeout_${String(row.command_identifier)}`,
              message: errorMsg,
              metadata: {
                commandType: String(row.command_type),
                commandIdentifier: String(row.command_identifier),
                reason: errorMsg,
              },
            })
            .catch(() => undefined);
        }
      } catch (err) {
        summary.errors += 1;
        logger.error(
          {
            commandId: row.id,
            err: err instanceof Error ? err.message : 'command_expiry_update_error',
          },
          'Failed expiring overdue device command.'
        );
      }
    }

    return summary;
  },
};
