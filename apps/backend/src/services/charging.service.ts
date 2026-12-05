import { ApiError } from '../utils/ApiError.js';
import { websocketGateway } from '../integrations/websocket/websocket.server.js';
import { deviceCommandDeliveryService } from '../modules/device-cloud/services/device-command-delivery.service.js';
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
    const outcome = await deviceCommandDeliveryService.dispatchRemoteCommand({
      deviceId,
      ownerId: auth.userId,
      commandType: input.commandType,
      payload: input.commandPayload ?? {},
      commandIdentifier: input.commandIdentifier,
      ttlSeconds: input.expiresInSeconds ?? 30,
      onDuplicate: 'reject_conflict',
    });

    return {
      commandId: outcome.commandId,
      commandIdentifier: outcome.commandIdentifier,
      deviceId: outcome.deviceId,
      commandType: outcome.commandType,
      status: outcome.status,
      expiresAt: outcome.expiresAt,
      acknowledgedAt: outcome.acknowledgedAt,
      executedAt: outcome.executedAt,
      message: outcome.message,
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
    return deviceCommandDeliveryService.handleCommandAcknowledgement(input);
  },
};
