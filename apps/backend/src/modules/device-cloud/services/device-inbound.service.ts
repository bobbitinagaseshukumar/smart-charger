import { createSupabaseAdminClient } from '../../../config/supabase.js';
import { logger } from '../../../config/logger.js';
import { chargingService } from '../../../services/charging.service.js';
import { automationSyncService } from '../../automation/services/automation-sync.service.js';
import type { ControllerAutomationAckPayload } from '../../automation/interfaces/controller-automation.interface.js';
import { deviceHeartbeatService } from './device-heartbeat.service.js';
import { deviceTelemetryService } from './device-telemetry.service.js';
import { deviceCloudRepository } from '../repositories/device-cloud.repository.js';
import {
  faultMonitorService,
  type FaultSeverity,
  type SupportedHardwareFaultCategory,
} from '../../monitoring/services/fault-monitor.service.js';
import { notificationDispatcherService } from '../../notifications/services/notification-dispatcher.service.js';
import type { NotificationEventType } from '../../notifications/domain/notification.enums.js';
import { firmwareService } from '../../firmware/services/firmware.service.js';
import { usbPdNegotiationService } from './usb-pd-negotiation.service.js';
import { chargingProtocolCompatibilityService } from './charging-protocol-compatibility.service.js';

const DEVICE_EVENT_NOTIFICATION_MAP: Record<string, NotificationEventType> = {
  bluetooth_disconnected: 'bluetooth_disconnected',
  wifi_disconnected: 'wifi_disconnected',
  internet_unavailable: 'internet_unavailable',
  cloud_sync_failed: 'cloud_sync_failed',
  device_time_sync_failed: 'device_time_sync_failed',
  device_config_sync_failed: 'device_config_sync_failed',
  device_resource_warning: 'device_resource_warning',
  firmware_update_available: 'firmware_update_available',
  firmware_update_completed: 'firmware_update_completed',
  firmware_update_failed: 'firmware_update_failed',
  communication_restored: 'communication_restored',
  warning_resolved: 'warning_resolved',
  device_disconnected: 'device_disconnected',
  device_reconnected: 'device_reconnected',
};

/**
 * Routes authenticated inbound device messages from either WebSocket (/ws/device)
 * or optional MQTTS broker to the corresponding domain service.
 */
export const deviceInboundService = {
  async handleWebSocketMessage(deviceId: string, raw: string): Promise<void> {
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      logger.warn({ deviceId }, 'Ignored malformed inbound device WebSocket JSON.');
      return;
    }

    const msgType = String(parsed.channel ?? parsed.type ?? '').toUpperCase();
    const payload =
      parsed.payload && typeof parsed.payload === 'object'
        ? (parsed.payload as Record<string, unknown>)
        : parsed;

    const admin = createSupabaseAdminClient();
    const { data: device } = await admin
      .from('devices')
      .select('id, owner_id, device_identifier')
      .eq('id', deviceId)
      .is('deleted_at', null)
      .maybeSingle();

    if (!device) return;

    if (msgType === 'COMMAND_ACK' || msgType === 'DEVICE_COMMAND_ACKNOWLEDGEMENTS') {
      if (payload.command_identifier && payload.status) {
        await chargingService.handleHardwareCommandAck({
          commandIdentifier: String(payload.command_identifier),
          status: payload.status as 'ACKNOWLEDGED' | 'EXECUTED' | 'FAILED',
          relayState: payload.relay_state as 'ON' | 'OFF' | 'FAULT' | undefined,
          errorMessage: payload.error_message ? String(payload.error_message) : undefined,
        });
      }
      return;
    }

    if (msgType === 'AUTOMATION_ACK' || msgType === 'AUTOMATION_ACKNOWLEDGEMENTS') {
      await automationSyncService.handleControllerSyncAck(
        payload as unknown as ControllerAutomationAckPayload
      );
      return;
    }

    if (msgType === 'USB_PD_NEGOTIATION' || msgType === 'PD_CONTRACT_EVENT') {
      await usbPdNegotiationService
        .processControllerPdEvent({
          deviceId: device.id,
          ownerId: device.owner_id,
          rawPayload: payload,
        })
        .catch(() => undefined);
      return;
    }

    if (
      msgType === 'PROTOCOL_EVENT' ||
      msgType === 'PROTOCOL_CAPABILITY_REPORT' ||
      msgType === 'PROTOCOL_FALLBACK'
    ) {
      await chargingProtocolCompatibilityService
        .processControllerProtocolEvent({
          deviceId: device.id,
          ownerId: device.owner_id,
          rawPayload: payload,
          authProvenance: 'hmac_device_gateway',
        })
        .catch(() => undefined);
      return;
    }

    if (msgType === 'OTA_PROGRESS' || msgType === 'OTA_ACK' || msgType === 'FIRMWARE_OTA_STATUS') {
      if (payload.job_id && payload.status) {
        await firmwareService
          .recordControllerProgress(device.id, String(payload.job_id), {
            status: payload.status as
              | 'downloading'
              | 'verifying'
              | 'transferring'
              | 'installing'
              | 'rebooting'
              | 'verifying_installation'
              | 'completed'
              | 'failed'
              | 'recovery_required',
            progressPercent:
              typeof payload.progress_percent === 'number' ? payload.progress_percent : undefined,
            bytesTransferred:
              typeof payload.bytes_transferred === 'number' ? payload.bytes_transferred : undefined,
            reportedVersion:
              typeof payload.reported_version === 'string' ? payload.reported_version : undefined,
            checksumVerified: Boolean(payload.checksum_verified),
            signatureVerified: Boolean(payload.signature_verified),
            activePartition:
              typeof payload.active_partition === 'string' ? payload.active_partition : undefined,
            rollbackResult: payload.rollback_result as
              | 'none'
              | 'rolled_back'
              | 'recovery_mode'
              | 'failed'
              | undefined,
            failureReason:
              typeof payload.failure_reason === 'string' ? payload.failure_reason : undefined,
          })
          .catch(() => undefined);
      }
      return;
    }

    if (msgType === 'HEARTBEAT' || msgType === 'DEVICE_HEARTBEAT') {
      await deviceHeartbeatService.processHeartbeat({
        ...payload,
        device_identifier: payload.device_identifier ?? device.device_identifier,
      });
      return;
    }

    if (msgType === 'TELEMETRY' || msgType === 'DEVICE_TELEMETRY') {
      await deviceTelemetryService.ingestControllerTelemetry({
        deviceId: device.id,
        ownerId: device.owner_id,
        rawPayload: payload,
      });
      return;
    }

    if (msgType === 'DEVICE_EVENTS' || msgType === 'DEVICE_FAULTS') {
      const occurredAt = String(payload.occurred_at ?? new Date().toISOString());
      await deviceCloudRepository.recordDeviceEvent({
        deviceId: device.id,
        eventType: String(payload.event_type ?? (msgType === 'DEVICE_FAULTS' ? 'hardware_fault' : 'hardware_event')),
        eventSource: 'hardware',
        eventPayload: payload,
        occurredAt,
      });

      if (msgType === 'DEVICE_EVENTS' && device.owner_id && payload.event_type) {
        const mappedEvent = DEVICE_EVENT_NOTIFICATION_MAP[String(payload.event_type).toLowerCase()];
        if (mappedEvent) {
          await notificationDispatcherService
            .dispatch({
              userId: device.owner_id,
              deviceId: device.id,
              deviceIdentifier: device.device_identifier,
              eventType: mappedEvent,
              sourceEventId: String(parsed.message_id ?? `${device.id}_${mappedEvent}_${occurredAt}`),
              message: typeof payload.description === 'string' ? payload.description : undefined,
              metadata: payload,
            })
            .catch(() => undefined);
        }
      }

      if (msgType === 'DEVICE_FAULTS' && payload.fault_code) {
        const faultCode = String(payload.fault_code);
        const sourceEventId = String(parsed.message_id ?? `${device.id}_${occurredAt}`);
        if (payload.recovered === true) {
          await faultMonitorService.recoverFault({
            deviceId: device.id,
            ownerId: device.owner_id,
            faultCode,
            recoveredAt: occurredAt,
            sourceEventId,
          });
        } else {
          await faultMonitorService.reportFault({
            deviceId: device.id,
            ownerId: device.owner_id,
            faultCode,
            category: (payload.category as SupportedHardwareFaultCategory) ?? 'internal_error',
            severity: (payload.severity as FaultSeverity) ?? 'critical',
            source: 'hardware',
            description: String(payload.description ?? `Hardware fault ${faultCode} reported.`),
            chargingDisabled: Boolean(payload.charging_disabled ?? true),
            safetyLockActivated: Boolean(payload.safety_lock_activated ?? false),
            sourceEventId,
            detectedAt: occurredAt,
          });
        }
      }
    }
  },

  async handleMqttMessage(
    deviceIdentifier: string,
    channel: 'telemetry' | 'events' | 'status',
    msg: { payload: Record<string, unknown> }
  ): Promise<void> {
    const record = await deviceCloudRepository.findDeviceWithCredentials(deviceIdentifier);
    if (!record) return;

    const { device } = record;
    const payload = msg.payload;

    if (channel === 'status') {
      if (payload.command_identifier && payload.status) {
        await chargingService.handleHardwareCommandAck({
          commandIdentifier: String(payload.command_identifier),
          status: payload.status as 'ACKNOWLEDGED' | 'EXECUTED' | 'FAILED',
          relayState: payload.relay_state as 'ON' | 'OFF' | 'FAULT' | undefined,
          errorMessage: payload.error_message ? String(payload.error_message) : undefined,
        });
        return;
      }
      if (payload.applied_configuration_version !== undefined) {
        await automationSyncService.handleControllerSyncAck(
          payload as unknown as ControllerAutomationAckPayload
        );
        return;
      }
      if (payload.controller_health !== undefined) {
        await deviceHeartbeatService.processHeartbeat({
          ...payload,
          device_identifier: device.device_identifier,
        });
      }
      return;
    }

    if (channel === 'telemetry') {
      await deviceTelemetryService.ingestControllerTelemetry({
        deviceId: device.id,
        ownerId: device.owner_id,
        rawPayload: payload,
      });
      return;
    }

    if (channel === 'events') {
      await deviceCloudRepository.recordDeviceEvent({
        deviceId: device.id,
        eventType: String(payload.event_type ?? 'hardware_event'),
        eventSource: 'hardware',
        eventPayload: payload,
        occurredAt: String(payload.occurred_at ?? new Date().toISOString()),
      });
    }
  },
};
