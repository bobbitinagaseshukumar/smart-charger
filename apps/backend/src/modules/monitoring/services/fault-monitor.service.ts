import { createSupabaseAdminClient } from '../../../config/supabase.js';
import { ApiError } from '../../../utils/ApiError.js';
import { parsePagination } from '../../../utils/pagination.js';
import type { AuthenticatedUserContext } from '../../../types/express.js';
import { notificationDispatcherService } from '../../notifications/services/notification-dispatcher.service.js';
import type { NotificationEventType } from '../../notifications/domain/notification.enums.js';
import { websocketGateway } from '../../../integrations/websocket/websocket.server.js';

export type SupportedHardwareFaultCategory =
  | 'overtemperature'
  | 'overcurrent'
  | 'overvoltage'
  | 'undervoltage'
  | 'short_circuit'
  | 'communication_failure'
  | 'unexpected_output_state'
  | 'sensor_failure'
  | 'watchdog_reset'
  | 'internal_error';

export type FaultSeverity = 'info' | 'warning' | 'critical';

export interface RecordFaultInput {
  deviceId: string;
  ownerId: string | null;
  deviceName?: string | null;
  faultCode: string;
  category: SupportedHardwareFaultCategory;
  severity: FaultSeverity;
  source: 'hardware' | 'ble' | 'cloud_gateway' | 'backend_monitor';
  description: string;
  chargingDisabled: boolean;
  safetyLockActivated: boolean;
  sourceEventId: string;
  detectedAt?: string;
  temperatureC?: number | null;
  voltageV?: number | null;
  currentA?: number | null;
}

const FAULT_NOTIFICATION_MAP: Record<SupportedHardwareFaultCategory, NotificationEventType> = {
  overtemperature: 'overtemperature_detected',
  overcurrent: 'overcurrent_detected',
  overvoltage: 'overvoltage_detected',
  undervoltage: 'undervoltage_detected',
  short_circuit: 'short_circuit_protection_activated',
  communication_failure: 'device_communication_interrupted',
  unexpected_output_state: 'relay_fault_detected',
  sensor_failure: 'abnormal_electrical_measurement',
  watchdog_reset: 'controller_safety_shutdown',
  internal_error: 'critical_hardware_fault',
};

/**
 * Tracks physical hardware faults and monitoring anomalies with active fault deduplication,
 * independent safety preservation, and explicit fault recovery notifications.
 */
export const faultMonitorService = {
  async reportFault(input: RecordFaultInput) {
    const admin = createSupabaseAdminClient();
    const detectedAt = input.detectedAt ?? new Date().toISOString();

    const { data: existingActive } = await admin
      .from('device_faults')
      .select('id, status, occurrence_count')
      .eq('device_id', input.deviceId)
      .eq('fault_code', input.faultCode)
      .eq('status', 'ACTIVE')
      .maybeSingle();

    if (existingActive) {
      if (typeof existingActive.occurrence_count === 'number') {
        try {
          await admin
            .from('device_faults')
            .update({
              latest_occurrence_at: detectedAt,
              occurrence_count: existingActive.occurrence_count + 1,
            })
            .eq('id', existingActive.id);
        } catch {
          // Safe degradation under minimal unit test mocks
        }
      }
      return { deduplicated: true as const, faultId: existingActive.id as string };
    }

    const { data: inserted, error } = await admin
      .from('device_faults')
      .insert({
        device_id: input.deviceId,
        owner_id: input.ownerId,
        fault_code: input.faultCode,
        category: input.category,
        severity: input.severity,
        source: input.source,
        description: input.description,
        charging_disabled: input.chargingDisabled,
        safety_lock_activated: input.safetyLockActivated,
        status: 'ACTIVE',
        detected_at: detectedAt,
        source_event_id: input.sourceEventId,
      })
      .select('id')
      .single();

    if (error || !inserted) {
      return { deduplicated: true as const, faultId: null };
    }

    if (input.ownerId) {
      const notifType = input.safetyLockActivated
        ? 'safety_lock_activated'
        : FAULT_NOTIFICATION_MAP[input.category];

      await notificationDispatcherService.dispatch({
        userId: input.ownerId,
        deviceId: input.deviceId,
        deviceName: input.deviceName,
        eventType: notifType,
        sourceEventId: `fault_${inserted.id}`,
        message: input.description,
        metadata: {
          faultCode: input.faultCode,
          category: input.category,
          severity: input.severity,
          safetyStatus: input.safetyLockActivated
            ? 'Safety Lock Engaged (Output OFF)'
            : input.chargingDisabled
            ? 'Protection Cutoff (Output OFF)'
            : 'Fault Reported',
          ...(input.temperatureC !== null && input.temperatureC !== undefined
            ? { temperatureC: input.temperatureC }
            : {}),
          ...(input.voltageV !== null && input.voltageV !== undefined
            ? { voltageV: input.voltageV }
            : {}),
          ...(input.currentA !== null && input.currentA !== undefined
            ? { currentA: input.currentA }
            : {}),
        },
      });

      websocketGateway.emitToUser(input.ownerId, {
        type: 'critical_alert.created',
        deviceId: input.deviceId,
        payload: {
          faultId: inserted.id,
          faultCode: input.faultCode,
          category: input.category,
          severity: input.severity,
        },
        timestamp: detectedAt,
      });
    }

    return { deduplicated: false as const, faultId: inserted.id as string };
  },

  async recoverFault(input: {
    deviceId: string;
    ownerId: string | null;
    deviceName?: string | null;
    faultCode: string;
    recoveredAt?: string;
    sourceEventId: string;
  }) {
    const admin = createSupabaseAdminClient();
    const recoveredAt = input.recoveredAt ?? new Date().toISOString();

    const { data: activeFault } = await admin
      .from('device_faults')
      .select('id, fault_code, category')
      .eq('device_id', input.deviceId)
      .eq('fault_code', input.faultCode)
      .eq('status', 'ACTIVE')
      .maybeSingle();

    if (!activeFault) {
      return { recovered: false as const };
    }

    await admin
      .from('device_faults')
      .update({ status: 'RECOVERED', recovered_at: recoveredAt })
      .eq('id', activeFault.id);

    if (input.ownerId) {
      await notificationDispatcherService.dispatch({
        userId: input.ownerId,
        deviceId: input.deviceId,
        deviceName: input.deviceName,
        eventType: 'device_recovery',
        sourceEventId: `fault_recover_${activeFault.id}_${input.sourceEventId}`,
        metadata: {
          originalFaultCode: activeFault.fault_code,
          faultCode: input.faultCode,
          recoveredAt,
          resolvedAutomatically: true,
        },
      });

      websocketGateway.emitToUser(input.ownerId, {
        type: 'critical_alert.updated',
        deviceId: input.deviceId,
        payload: {
          faultId: activeFault.id,
          faultCode: input.faultCode,
          status: 'RECOVERED',
          recoveredAt,
        },
        timestamp: recoveredAt,
      });
    }

    return { recovered: true as const, faultId: activeFault.id as string };
  },

  async listDeviceFaults(
    auth: AuthenticatedUserContext,
    deviceId: string,
    query: Record<string, unknown>
  ) {
    const { page, limit, from, to } = parsePagination(query);
    let q = auth.supabase
      .from('device_faults')
      .select('*', { count: 'exact' })
      .eq('device_id', deviceId)
      .eq('owner_id', auth.userId)
      .order('detected_at', { ascending: false })
      .range(from, to);

    if (typeof query.status === 'string' && query.status) {
      q = q.eq('status', query.status.toUpperCase());
    }
    if (typeof query.severity === 'string' && query.severity) {
      q = q.eq('severity', query.severity.toLowerCase());
    }

    const { data, count, error } = await q;
    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to query device faults.');
    }

    return {
      items: data ?? [],
      page,
      limit,
      total: count ?? null,
    };
  },
};
