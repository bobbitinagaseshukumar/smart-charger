import { createSupabaseAdminClient } from '../../../config/supabase.js';
import { getEnv } from '../../../config/env.js';
import { computeHmacSignature, generateCommandIdentifier } from '../../../utils/commandId.js';
import { websocketGateway } from '../../../integrations/websocket/websocket.server.js';
import {
  getOfflinePolicyForCommand,
  type CloudCommandDeliveryOptions,
} from '../domain/cloud-command.types.js';
import { websocketCloudTransport } from '../transports/websocket.transport.js';
import { mqttCloudTransport } from '../transports/mqtt.transport.js';

export interface CommandDispatchOutcome {
  commandId: string;
  commandIdentifier: string;
  status: 'SENT' | 'PENDING' | 'EXPIRED';
  offlinePolicy: 'EXPIRE_IF_OFFLINE' | 'QUEUE_WITH_TTL';
  expiresAt: string;
  transportUsed: 'websocket' | 'mqtt' | 'none';
}

/**
 * Dispatches signed remote commands with explicit offline safety policies:
 * - POWER_ON expires immediately instead of queuing for surprise delayed turn-on.
 * - POWER_OFF and config commands queue with bounded TTL for delivery on reconnect.
 */
export const deviceCommandDeliveryService = {
  async dispatchRemoteCommand(
    options: CloudCommandDeliveryOptions,
    nowMs = Date.now()
  ): Promise<CommandDispatchOutcome> {
    const admin = createSupabaseAdminClient();
    const { data: device } = await admin
      .from('devices')
      .select('id, owner_id, device_identifier, connection_status')
      .eq('id', options.deviceId)
      .eq('owner_id', options.ownerId)
      .is('deleted_at', null)
      .maybeSingle();

    if (!device) {
      throw new Error('DEVICE_NOT_FOUND_OR_FORBIDDEN');
    }

    const commandIdentifier =
      options.commandIdentifier ?? generateCommandIdentifier(device.id);

    const { data: existing } = await admin
      .from('device_commands')
      .select('id, command_identifier, command_status, expires_at')
      .eq('command_identifier', commandIdentifier)
      .maybeSingle();

    if (existing) {
      return {
        commandId: existing.id as string,
        commandIdentifier,
        status: existing.command_status as 'SENT' | 'PENDING' | 'EXPIRED',
        offlinePolicy: getOfflinePolicyForCommand(options.commandType),
        expiresAt: existing.expires_at as string,
        transportUsed: 'none',
      };
    }

    const ttlSeconds = Math.max(5, Math.min(3600, options.ttlSeconds ?? 45));
    const issuedAt = new Date(nowMs).toISOString();
    const expiresAt = new Date(nowMs + ttlSeconds * 1000).toISOString();
    const offlinePolicy = getOfflinePolicyForCommand(options.commandType);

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
      throw new Error('COMMAND_CREATE_FAILED');
    }

    const env = getEnv();
    const signingKey = env.DEVICE_COMMAND_HMAC_SECRET?.trim();
    if (!signingKey && env.NODE_ENV === 'production') {
      throw new Error('COMMAND_SIGNING_SECRET_UNCONFIGURED');
    }
    const effectiveSigningKey = signingKey || 'unprovisioned-signing-key';
    const envelope = {
      version: 1,
      message_id: row.id as string,
      command_identifier: commandIdentifier,
      command_type: options.commandType,
      payload: options.payload,
      issued_at: issuedAt,
      expires_at: expiresAt,
      signature: computeHmacSignature(
        effectiveSigningKey,
        `${device.device_identifier}:${commandIdentifier}:${options.commandType}:${expiresAt}`
      ),
    };

    const sentWs = await websocketCloudTransport.sendToDevice(
      device.id,
      device.device_identifier,
      envelope
    );
    const sentMqtt = sentWs
      ? false
      : await mqttCloudTransport.sendToDevice(device.id, device.device_identifier, envelope);

    if (sentWs || sentMqtt) {
      await admin
        .from('device_commands')
        .update({ command_status: 'SENT', sent_at: new Date().toISOString() })
        .eq('id', row.id);

      return {
        commandId: row.id as string,
        commandIdentifier,
        status: 'SENT',
        offlinePolicy,
        expiresAt,
        transportUsed: sentWs ? 'websocket' : 'mqtt',
      };
    }

    if (offlinePolicy === 'EXPIRE_IF_OFFLINE') {
      await admin
        .from('device_commands')
        .update({
          command_status: 'EXPIRED',
          error_message: 'Device is offline; POWER_ON aborted by offline safety policy.',
        })
        .eq('id', row.id);

      websocketGateway.emitToUser(options.ownerId, {
        type: 'command.failed',
        deviceId: device.id,
        payload: {
          commandIdentifier,
          commandType: options.commandType,
          status: 'EXPIRED',
          reason: 'Device offline; POWER_ON commands do not queue for delayed execution.',
        },
        timestamp: new Date().toISOString(),
      });

      return {
        commandId: row.id as string,
        commandIdentifier,
        status: 'EXPIRED',
        offlinePolicy,
        expiresAt,
        transportUsed: 'none',
      };
    }

    return {
      commandId: row.id as string,
      commandIdentifier,
      status: 'PENDING',
      offlinePolicy,
      expiresAt,
      transportUsed: 'none',
    };
  },
};
