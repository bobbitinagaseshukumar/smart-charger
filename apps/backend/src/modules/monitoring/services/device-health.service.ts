import { ApiError } from '../../../utils/ApiError.js';
import type { AuthenticatedUserContext } from '../../../types/express.js';
import { connectivityMonitorService } from './connectivity-monitor.service.js';
import { buildLiveElectricalSnapshot } from './electrical-telemetry.service.js';
import type { LiveElectricalSnapshot } from '@smart-switch/shared-types';
import { TELEMETRY_BOUNDS } from './telemetry-monitor.service.js';

export interface DeviceHealthMeasurement<T> {
  value: T | null;
  unit: string;
  available: boolean;
  source: string | null;
  timestamp: string | null;
  isStale: boolean;
}

export interface DeviceHealthSnapshot {
  deviceId: string;
  deviceIdentifier: string;
  deviceName: string;
  relayState: string;
  firmwareVersion: string | null;
  lastHeartbeatAt: string | null;
  lastSynchronizedAt: string | null;
  connectivity: {
    status: 'online' | 'offline' | 'reconnecting';
    wifiConnected: boolean;
    cloudConnected: boolean;
    isStale: boolean;
  };
  safetyLocked: boolean;
  safetyLockReason: string | null;
  activeFaultCount: number;
  liveElectrical?: LiveElectricalSnapshot | null;
  metrics: {
    outputVoltage: DeviceHealthMeasurement<number>;
    outputCurrent: DeviceHealthMeasurement<number>;
    computedOutputPower: DeviceHealthMeasurement<number>;
    controllerTemperature: DeviceHealthMeasurement<number>;
  };
}

/**
 * Builds an accurate device health snapshot from latest verified hardware telemetry,
 * connectivity status, synchronization metadata, and active faults — never fabricating zeros for missing sensors.
 */
export const deviceHealthService = {
  async getDeviceHealth(
    auth: AuthenticatedUserContext,
    deviceId: string,
    nowMs = Date.now()
  ): Promise<DeviceHealthSnapshot> {
    const { data: device, error } = await auth.supabase
      .from('devices')
      .select(
        'id, device_identifier, device_name, relay_state, firmware_version, connection_status, connection_type, last_seen_at'
      )
      .eq('id', deviceId)
      .eq('owner_id', auth.userId)
      .is('deleted_at', null)
      .maybeSingle();

    if (error || !device) {
      throw new ApiError(404, 'DEVICE_NOT_FOUND', 'Device not found.');
    }

    const [{ data: latestHwTelemetry }, { data: activeConfig }, { count: activeFaultCount }, connectivity] =
      await Promise.all([
        auth.supabase
          .from('device_telemetry')
          .select('*')
          .eq('device_id', deviceId)
          .eq('source', 'hardware_sensor')
          .order('reported_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
        auth.supabase
          .from('charging_configurations')
          .select('last_synced_at, safety_locked, safety_lock_reason, thermal_warning_c, thermal_critical_c')
          .eq('device_id', deviceId)
          .eq('enabled', true)
          .maybeSingle(),
        auth.supabase
          .from('device_faults')
          .select('id', { count: 'exact', head: true })
          .eq('device_id', deviceId)
          .eq('owner_id', auth.userId)
          .eq('status', 'ACTIVE'),
        connectivityMonitorService.getDeviceConnectivitySnapshot(auth, device, nowMs),
      ]);

    const ts = latestHwTelemetry?.reported_at ? String(latestHwTelemetry.reported_at) : null;
    const sampleMs = ts ? new Date(ts).getTime() : 0;
    const sampleStale =
      !ts || !Number.isFinite(sampleMs) || nowMs - sampleMs > TELEMETRY_BOUNDS.staleThresholdMs;
    const source = latestHwTelemetry?.source ? String(latestHwTelemetry.source) : null;

    const voltageVal =
      latestHwTelemetry?.voltage !== null && latestHwTelemetry?.voltage !== undefined
        ? Number(latestHwTelemetry.voltage)
        : null;
    const currentVal =
      latestHwTelemetry?.current !== null && latestHwTelemetry?.current !== undefined
        ? Number(latestHwTelemetry.current)
        : null;
    const tempVal =
      latestHwTelemetry?.temperature !== null && latestHwTelemetry?.temperature !== undefined
        ? Number(latestHwTelemetry.temperature)
        : null;

    const powerVal =
      voltageVal !== null && currentVal !== null
        ? Number((voltageVal * currentVal).toFixed(2))
        : null;

    const liveElectrical = buildLiveElectricalSnapshot({
      telemetryRow: latestHwTelemetry as Record<string, unknown> | null,
      isOnline: connectivity.connectionStatus !== 'offline',
      warningThresholdC:
        typeof (activeConfig as Record<string, unknown> | null)?.thermal_warning_c === 'number'
          ? Number((activeConfig as Record<string, unknown>).thermal_warning_c)
          : null,
      criticalThresholdC:
        typeof (activeConfig as Record<string, unknown> | null)?.thermal_critical_c === 'number'
          ? Number((activeConfig as Record<string, unknown>).thermal_critical_c)
          : null,
      nowMs,
    });

    return {
      deviceId: device.id,
      deviceIdentifier: device.device_identifier,
      deviceName: device.device_name,
      relayState: device.relay_state,
      firmwareVersion: device.firmware_version,
      lastHeartbeatAt: device.last_seen_at,
      lastSynchronizedAt: activeConfig?.last_synced_at ?? null,
      connectivity: {
        status: connectivity.connectionStatus,
        wifiConnected: connectivity.wifiConnected,
        cloudConnected: connectivity.cloudConnected,
        isStale: connectivity.isStale,
      },
      safetyLocked: Boolean(activeConfig?.safety_locked),
      safetyLockReason: activeConfig?.safety_lock_reason ?? null,
      activeFaultCount: activeFaultCount ?? 0,
      liveElectrical,
      metrics: {
        outputVoltage: {
          value: voltageVal,
          unit: 'V',
          available: voltageVal !== null,
          source,
          timestamp: ts,
          isStale: sampleStale,
        },
        outputCurrent: {
          value: currentVal,
          unit: 'A',
          available: currentVal !== null,
          source,
          timestamp: ts,
          isStale: sampleStale,
        },
        computedOutputPower: {
          value: powerVal,
          unit: 'W',
          available: powerVal !== null,
          source: powerVal !== null ? 'computed_from_hardware_v_i' : null,
          timestamp: ts,
          isStale: sampleStale,
        },
        controllerTemperature: {
          value: tempVal,
          unit: '°C',
          available: tempVal !== null,
          source,
          timestamp: ts,
          isStale: sampleStale,
        },
      },
    };
  },
};
