import { createSupabaseAdminClient } from '../config/supabase.js';
import { getEnv } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';
import { computeHmacSignature, generateCommandIdentifier } from '../utils/commandId.js';
import { websocketGateway } from '../integrations/websocket/websocket.server.js';
import { publishDeviceCommand } from '../integrations/mqtt/mqtt.publisher.js';
import { getOfflinePolicyForCommand } from '../modules/device-cloud/domain/cloud-command.types.js';
import { chargingSessionService } from '../modules/charging-history/services/charging-session.service.js';
import { notificationDispatcherService } from '../modules/notifications/services/notification-dispatcher.service.js';
import type { AuthenticatedUserContext } from '../types/express.js';
import type { DeviceCommandDispatchResult } from '../types/charging.types.js';

export const chargingService = {
  async getChargingSummary(auth: AuthenticatedUserContext, deviceId: string) {
    const { data: device, error: devErr } = await auth.supabase
      .from('devices')
      .select('id, device_identifier, device_name, relay_state, connection_status, connection_type, last_seen_at')
      .eq('id', deviceId)
      .eq('owner_id', auth.userId)
      .maybeSingle();

    if (devErr || !device) {
      throw new ApiError(404, 'DEVICE_NOT_FOUND', 'Device not found.');
    }

    const { data: config } = await auth.supabase
      .from('charging_configurations')
      .select('*')
      .eq('device_id', deviceId)
      .eq('enabled', true)
      .maybeSingle();

    const { data: latestCommands } = await auth.supabase
      .from('device_commands')
      .select('id, command_type, command_status, command_identifier, created_at, acknowledged_at, executed_at, expires_at')
      .eq('device_id', deviceId)
      .order('created_at', { ascending: false })
      .limit(5);

    return {
      device,
      activeConfiguration: config ?? null,
      recentCommands: latestCommands ?? [],
    };
  },

  async dispatchCommand(
    auth: AuthenticatedUserContext,
    deviceId: string,
    input: {
      commandType: 'POWER_ON' | 'POWER_OFF' | 'SET_AUTO_MODE' | 'UPDATE_CONFIGURATION' | 'REQUEST_STATUS';
      commandPayload?: Record<string, unknown>;
      commandIdentifier?: string;
      expiresInSeconds?: number;
    }
  ): Promise<DeviceCommandDispatchResult> {
    const admin = createSupabaseAdminClient();
    const { data: device } = await admin
      .from('devices')
      .select('id, owner_id, device_identifier, connection_status')
      .eq('id', deviceId)
      .eq('owner_id', auth.userId)
      .is('deleted_at', null)
      .maybeSingle();

    if (!device) {
      throw new ApiError(403, 'FORBIDDEN', 'Device not found or not owned by user.');
    }

    const cmdIdentifier = input.commandIdentifier ?? generateCommandIdentifier(device.id);

    // Duplicate command protection
    const { data: existingCmd } = await admin
      .from('device_commands')
      .select('id')
      .eq('command_identifier', cmdIdentifier)
      .maybeSingle();

    if (existingCmd) {
      throw new ApiError(409, 'DUPLICATE_COMMAND', 'Duplicate command_identifier rejected.');
    }

    const now = new Date();
    const expiresAt = new Date(now.getTime() + (input.expiresInSeconds ?? 30) * 1000).toISOString();

    const { data: commandRow, error: insertErr } = await admin
      .from('device_commands')
      .insert({
        device_id: device.id,
        owner_id: auth.userId,
        command_type: input.commandType,
        command_payload: input.commandPayload ?? {},
        command_status: 'PENDING',
        command_identifier: cmdIdentifier,
        expires_at: expiresAt,
      })
      .select('*')
      .single();

    if (insertErr || !commandRow) {
      throw new ApiError(500, 'COMMAND_CREATE_FAILED', 'Unable to enqueue device command.');
    }

    const signingKey = getEnv().DEVICE_COMMAND_HMAC_SECRET || 'unprovisioned-signing-key';
    const envelope = {
      version: 1 as const,
      message_id: commandRow.id as string,
      command_identifier: cmdIdentifier,
      command_type: input.commandType,
      payload: input.commandPayload ?? {},
      issued_at: now.toISOString(),
      expires_at: expiresAt,
      signature: computeHmacSignature(
        signingKey,
        `${device.device_identifier}:${cmdIdentifier}:${input.commandType}:${expiresAt}`
      ),
    };

    const sentViaWs = websocketGateway.sendToDevice(device.id, envelope);
    const sentViaMqtt = sentViaWs
      ? false
      : await publishDeviceCommand(device.device_identifier, envelope);

    const dispatched = sentViaWs || sentViaMqtt;
    const offlinePolicy = getOfflinePolicyForCommand(input.commandType);
    const nextStatus = dispatched
      ? 'SENT'
      : offlinePolicy === 'EXPIRE_IF_OFFLINE'
      ? 'EXPIRED'
      : 'PENDING';

    if (dispatched) {
      await admin
        .from('device_commands')
        .update({ command_status: 'SENT', sent_at: new Date().toISOString() })
        .eq('id', commandRow.id);
    } else if (nextStatus === 'EXPIRED') {
      await admin
        .from('device_commands')
        .update({
          command_status: 'EXPIRED',
          error_message: 'Device is offline; POWER_ON aborted by offline safety policy.',
        })
        .eq('id', commandRow.id);
      await notificationDispatcherService
        .dispatch({
          userId: auth.userId,
          deviceId: device.id as string,
          deviceIdentifier: device.device_identifier as string,
          eventType: 'charging_command_unacknowledged',
          sourceEventId: `cmd_unack_${cmdIdentifier}`,
          metadata: { reason: `Command ${input.commandType} aborted because device is offline.` },
        })
        .catch(() => undefined);
    }

    return {
      commandId: commandRow.id,
      commandIdentifier: cmdIdentifier,
      deviceId: device.id,
      commandType: input.commandType,
      status: nextStatus,
      expiresAt,
      acknowledgedAt: null,
      executedAt: null,
      message: dispatched
        ? 'Command dispatched to hardware gateway. Waiting for hardware acknowledgement.'
        : nextStatus === 'EXPIRED'
        ? 'Device is offline. POWER_ON was expired immediately so power cannot turn on unexpectedly later.'
        : 'Command queued as PENDING because no active device transport is currently connected.',
    };
  },

  async updateConfiguration(
    auth: AuthenticatedUserContext,
    deviceId: string,
    input: {
      start_percentage: number;
      stop_percentage: number;
      charging_mode: 'MANUAL_ON' | 'MANUAL_OFF' | 'AUTO_SOC' | 'SCHEDULE' | 'DURATION';
      duration_minutes: number;
      auto_revert_to_auto: boolean;
      enabled: boolean;
    }
  ) {
    // Disable existing active configuration first, then insert new versioned row via RLS-enforced client
    await auth.supabase
      .from('charging_configurations')
      .update({ enabled: false })
      .eq('device_id', deviceId)
      .eq('owner_id', auth.userId)
      .eq('enabled', true);

    const { data, error } = await auth.supabase
      .from('charging_configurations')
      .insert({
        device_id: deviceId,
        owner_id: auth.userId,
        start_percentage: input.start_percentage,
        stop_percentage: input.stop_percentage,
        charging_mode: input.charging_mode,
        duration_minutes: input.duration_minutes,
        auto_revert_to_auto: input.auto_revert_to_auto,
        enabled: input.enabled,
      })
      .select('*')
      .single();

    if (error || !data) {
      throw new ApiError(400, 'CONFIGURATION_FAILED', error?.message ?? 'Invalid charging configuration.');
    }

    websocketGateway.emitToUser(auth.userId, {
      type: 'charging.configuration.updated',
      deviceId,
      payload: { configuration: data },
      timestamp: new Date().toISOString(),
    });

    await notificationDispatcherService
      .dispatch({
        userId: auth.userId,
        deviceId,
        eventType: 'device_configuration_changed',
        sourceEventId: `cfg_upd_${deviceId}_${Date.now()}`,
        metadata: {
          chargingMode: input.charging_mode,
          reason: `Thresholds ${input.start_percentage}%-${input.stop_percentage}%, mode ${input.charging_mode}`,
        },
      })
      .catch(() => undefined);

    return data;
  },

  async handleHardwareCommandAck(input: {
    commandIdentifier: string;
    status: 'ACKNOWLEDGED' | 'EXECUTED' | 'FAILED';
    relayState?: 'ON' | 'OFF' | 'FAULT';
    errorMessage?: string;
  }) {
    const admin = createSupabaseAdminClient();
    const { data: cmd } = await admin
      .from('device_commands')
      .select('*')
      .eq('command_identifier', input.commandIdentifier)
      .maybeSingle();

    if (!cmd) return;

    if (new Date(cmd.expires_at).getTime() < Date.now() && input.status !== 'EXECUTED') {
      await admin
        .from('device_commands')
        .update({ command_status: 'EXPIRED' })
        .eq('id', cmd.id);
      return;
    }

    const nowIso = new Date().toISOString();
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

    if (input.status === 'EXECUTED' && input.relayState) {
      await admin
        .from('devices')
        .update({ relay_state: input.relayState, last_seen_at: nowIso })
        .eq('id', cmd.device_id);

      await chargingSessionService
        .handleConfirmedRelayTransition({
          deviceId: cmd.device_id as string,
          ownerId: cmd.owner_id as string,
          previousState: 'UNKNOWN',
          newState: input.relayState,
          triggerMode:
            cmd.command_type === 'POWER_ON' || cmd.command_type === 'POWER_OFF'
              ? 'manual'
              : 'automatic',
          triggerLabel: `command_${String(cmd.command_type).toLowerCase()}`,
          sourceEventId: cmd.command_identifier as string,
          occurredAt: nowIso,
        })
        .catch(() => undefined);
    } else if (input.status === 'FAILED' && cmd.owner_id) {
      await notificationDispatcherService
        .dispatch({
          userId: cmd.owner_id as string,
          deviceId: cmd.device_id as string,
          eventType: 'charging_command_failed',
          sourceEventId: `cmd_failed_${cmd.command_identifier}`,
          message: input.errorMessage ?? `Command ${cmd.command_type} failed on hardware.`,
        })
        .catch(() => undefined);
    }

    websocketGateway.emitToUser(cmd.owner_id, {
      type:
        input.status === 'ACKNOWLEDGED'
          ? 'command.acknowledged'
          : input.status === 'EXECUTED'
          ? 'command.executed'
          : 'command.failed',
      deviceId: cmd.device_id,
      payload: {
        commandIdentifier: cmd.command_identifier,
        status: input.status,
        relayState: input.relayState ?? null,
      },
      timestamp: nowIso,
    });
  },
};
