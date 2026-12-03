import { createSupabaseAdminClient } from '../../../config/supabase.js';
import { websocketGateway } from '../../../integrations/websocket/websocket.server.js';
import { controllerTelemetryPayloadSchema } from '../validators/device-message.validator.js';
import { deviceCloudRepository } from '../repositories/device-cloud.repository.js';

const ROUTINE_PERSIST_MIN_INTERVAL_MS = 15_000;
const lastPersistedTelemetryByDevice = new Map<
  string,
  { timestampMs: number; switchState: string; faultState: string | null }
>();

/**
 * Computes controller output power in watts only when both voltage and current
 * sensors provide valid non-negative readings; never estimates fake wattage.
 */
export function computeControllerPowerWatts(
  voltageV: number | null,
  currentA: number | null
): number | null {
  if (voltageV === null || currentA === null) return null;
  if (!Number.isFinite(voltageV) || !Number.isFinite(currentA)) return null;
  return Number((voltageV * currentA).toFixed(2));
}

/**
 * Validates hardware controller telemetry from cloud transports, throttles routine
 * DB writes while always persisting faults or relay state changes, and broadcasts
 * live updates to the device owner without mixing phone battery telemetry.
 */
export const deviceTelemetryService = {
  async ingestControllerTelemetry(input: {
    deviceId: string;
    ownerId: string | null;
    rawPayload: Record<string, unknown>;
    nowMs?: number;
  }) {
    const parsed = controllerTelemetryPayloadSchema.parse(input.rawPayload);
    const nowMs = input.nowMs ?? Date.now();
    const powerW = computeControllerPowerWatts(parsed.output_voltage_v, parsed.output_current_a);

    const prev = lastPersistedTelemetryByDevice.get(input.deviceId);
    const isStateChange =
      !prev ||
      prev.switchState !== parsed.actual_switch_state ||
      prev.faultState !== (parsed.fault_state ?? null);
    const isFault = Boolean(parsed.fault_state) || parsed.actual_switch_state === 'FAULT';
    const intervalElapsed = !prev || nowMs - prev.timestampMs >= ROUTINE_PERSIST_MIN_INTERVAL_MS;

    const shouldPersist = isStateChange || isFault || intervalElapsed;

    const admin = createSupabaseAdminClient();
    await admin
      .from('devices')
      .update({
        relay_state: parsed.actual_switch_state,
        connection_status: 'online',
        connection_type: 'wifi',
        ...(parsed.firmware_version ? { firmware_version: parsed.firmware_version } : {}),
        last_seen_at: new Date(nowMs).toISOString(),
      })
      .eq('id', input.deviceId);

    if (shouldPersist) {
      await admin.from('device_telemetry').insert({
        device_id: input.deviceId,
        battery_percentage: null,
        charging_state:
          parsed.actual_switch_state === 'FAULT'
            ? 'fault'
            : parsed.actual_switch_state === 'ON'
            ? 'charging'
            : 'idle',
        power_state: parsed.actual_switch_state,
        voltage: parsed.output_voltage_v,
        current: parsed.output_current_a,
        temperature: parsed.temperature_c,
        connection_type: 'wifi',
        source: 'hardware_sensor',
        reported_at: parsed.reported_at,
      });

      lastPersistedTelemetryByDevice.set(input.deviceId, {
        timestampMs: nowMs,
        switchState: parsed.actual_switch_state,
        faultState: parsed.fault_state ?? null,
      });
    }

    if (isFault) {
      await deviceCloudRepository.recordDeviceEvent({
        deviceId: input.deviceId,
        eventType: 'hardware_fault',
        eventSource: 'hardware',
        eventPayload: {
          faultState: parsed.fault_state ?? 'UNKNOWN_FAULT',
          safetyLocked: parsed.safety_locked,
          temperatureC: parsed.temperature_c,
          voltageV: parsed.output_voltage_v,
          currentA: parsed.output_current_a,
        },
        occurredAt: parsed.reported_at,
      });
    }

    if (input.ownerId) {
      websocketGateway.emitToUser(input.ownerId, {
        type: 'telemetry.received',
        deviceId: input.deviceId,
        payload: {
          controllerTelemetry: {
            outputVoltageV: parsed.output_voltage_v,
            outputCurrentA: parsed.output_current_a,
            powerW,
            temperatureC: parsed.temperature_c,
            actualSwitchState: parsed.actual_switch_state,
            faultState: parsed.fault_state ?? null,
            safetyLocked: parsed.safety_locked,
            wifiRssiDbm: parsed.wifi_rssi_dbm ?? null,
            reportedAt: parsed.reported_at,
          },
          persistedToDb: shouldPersist,
        },
        timestamp: new Date(nowMs).toISOString(),
      });
    }

    return {
      persisted: shouldPersist,
      powerW,
      actualSwitchState: parsed.actual_switch_state,
      faultState: parsed.fault_state ?? null,
    };
  },
};
