import { createSupabaseAdminClient } from '../config/supabase.js';
import { logger } from '../config/logger.js';
import { ApiError } from '../utils/ApiError.js';
import { parsePagination } from '../utils/pagination.js';
import { websocketGateway } from '../integrations/websocket/websocket.server.js';
import { computeMeasuredOutputPowerW } from '../modules/monitoring/services/electrical-telemetry.service.js';
import type { AuthenticatedDeviceContext, AuthenticatedUserContext } from '../types/express.js';

export type BatterySourceCategory =
  | 'DEVICE_HARDWARE'
  | 'MOBILE_LOCAL'
  | 'OS_INTEGRATION'
  | 'UNAVAILABLE';

export type TargetDeviceKind =
  | 'unverified'
  | 'controller_phone'
  | 'laptop'
  | 'tablet'
  | 'earbuds'
  | 'smartwatch'
  | 'other';

const PHONE_LOCAL_SOURCES = new Set([
  'phone_os_android',
  'phone_os_ios',
  'phone_shortcut_ios',
  'mobile_local',
]);

const NON_PHONE_TARGETS = new Set<string>([
  'laptop',
  'tablet',
  'earbuds',
  'smartwatch',
  'other',
]);

const MAX_FUTURE_SKEW_MS = 5 * 60 * 1000;

export function resolveBatterySourceCategory(source: string | null | undefined): BatterySourceCategory {
  if (!source) return 'UNAVAILABLE';
  if (source === 'hardware_sensor' || source === 'DEVICE_HARDWARE') return 'DEVICE_HARDWARE';
  if (source === 'os_integration' || source === 'cloud_sync' || source === 'OS_INTEGRATION') {
    return 'OS_INTEGRATION';
  }
  if (PHONE_LOCAL_SOURCES.has(source) || source === 'MOBILE_LOCAL') return 'MOBILE_LOCAL';
  return 'UNAVAILABLE';
}

export function isSourceAllowedForTargetKind(
  source: string | null | undefined,
  targetDeviceKind: string | null | undefined
): boolean {
  const category = resolveBatterySourceCategory(source);
  if (category === 'UNAVAILABLE') return false;
  if (category === 'MOBILE_LOCAL' && targetDeviceKind && NON_PHONE_TARGETS.has(targetDeviceKind)) {
    return false;
  }
  return true;
}

export const telemetryService = {
  async listTelemetry(
    auth: AuthenticatedUserContext,
    deviceId: string,
    query: Record<string, unknown>
  ) {
    const { page, limit, from, to } = parsePagination(query);
    const { data, count, error } = await auth.supabase
      .from('device_telemetry')
      .select('*', { count: 'exact' })
      .eq('device_id', deviceId)
      .order('reported_at', { ascending: false })
      .range(from, to);

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to retrieve device telemetry.');
    }

    return {
      items: (data ?? []).map((row) => ({
        ...row,
        battery_source_category:
          (row as { battery_source_category?: string }).battery_source_category ??
          resolveBatterySourceCategory((row as { source?: string }).source),
      })),
      page,
      limit,
      total: count ?? null,
    };
  },

  async ingestTelemetry(
    deviceCtx: AuthenticatedDeviceContext,
    payload: {
      battery_percentage: number | null;
      charging_state: 'charging' | 'not_charging' | 'idle' | 'fault' | 'unknown';
      power_state: 'ON' | 'OFF' | 'FAULT' | 'UNKNOWN';
      voltage?: number | null;
      current?: number | null;
      reported_power_w?: number | null;
      energy_wh?: number | null;
      temperature?: number | null;
      connector_temperature_c?: number | null;
      sensor_id?: string | null;
      calibration_status?: string;
      measurement_valid?: boolean;
      connection_type: 'wifi' | 'ble' | 'cloud' | 'unknown';
      source:
        | 'phone_os_android'
        | 'phone_os_ios'
        | 'phone_shortcut_ios'
        | 'mobile_local'
        | 'hardware_sensor'
        | 'os_integration'
        | 'cloud_sync';
      reported_at: string;
      state_seq?: number;
      telemetry_seq?: number;
    }
  ) {
    const reportedMs = new Date(payload.reported_at).getTime();
    if (!Number.isFinite(reportedMs) || reportedMs > Date.now() + MAX_FUTURE_SKEW_MS) {
      throw new ApiError(
        400,
        'INVALID_TELEMETRY_TIMESTAMP',
        'Telemetry timestamp is invalid or too far in the future.'
      );
    }

    const admin = createSupabaseAdminClient();
    let targetKind: string | undefined;
    try {
      const { data: deviceRow } = await admin
        .from('devices')
        .select('id, target_device_kind')
        .eq('id', deviceCtx.deviceId)
        .is('deleted_at', null)
        .maybeSingle();
      targetKind = (deviceRow as { target_device_kind?: string } | null)?.target_device_kind;
    } catch {
      targetKind = undefined;
    }

    const sourceCategory = resolveBatterySourceCategory(payload.source);
    const associationVerified = isSourceAllowedForTargetKind(payload.source, targetKind);
    const calculatedPowerW = computeMeasuredOutputPowerW(
      payload.voltage ?? null,
      payload.current ?? null
    );

    const baseRow = {
      device_id: deviceCtx.deviceId,
      battery_percentage: payload.battery_percentage,
      charging_state: payload.charging_state,
      power_state: payload.power_state,
      voltage: payload.voltage ?? null,
      current: payload.current ?? null,
      temperature: payload.temperature ?? null,
      connection_type: payload.connection_type,
      source: payload.source,
      battery_source_category: sourceCategory,
      device_association_verified: associationVerified,
      reported_at: payload.reported_at,
    };

    const hasExtendedFields =
      calculatedPowerW !== null ||
      payload.reported_power_w !== undefined ||
      payload.energy_wh !== undefined ||
      payload.connector_temperature_c !== undefined ||
      payload.telemetry_seq !== undefined ||
      payload.sensor_id !== undefined ||
      payload.calibration_status !== undefined ||
      payload.measurement_valid !== undefined;

    let inserted = await admin
      .from('device_telemetry')
      .insert(
        (hasExtendedFields
          ? {
              ...baseRow,
              calculated_power_w: calculatedPowerW,
              ...(payload.reported_power_w !== undefined
                ? { measured_power_w: payload.reported_power_w }
                : {}),
              ...(payload.energy_wh !== undefined ? { energy_wh: payload.energy_wh } : {}),
              ...(payload.connector_temperature_c !== undefined
                ? { connector_temperature_c: payload.connector_temperature_c }
                : {}),
              ...(payload.sensor_id !== undefined ? { sensor_id: payload.sensor_id } : {}),
              ...(payload.calibration_status !== undefined
                ? { calibration_status: payload.calibration_status }
                : {}),
              ...(payload.measurement_valid !== undefined
                ? { measurement_valid: payload.measurement_valid }
                : {}),
              ...(payload.telemetry_seq !== undefined
                ? { telemetry_seq: payload.telemetry_seq }
                : {}),
            }
          : baseRow) as typeof baseRow
      )
      .select('*')
      .single();

    if (inserted.error && hasExtendedFields) {
      inserted = await admin.from('device_telemetry').insert(baseRow).select('*').single();
    }

    const { data, error } = inserted;

    if (error || !data) {
      throw new ApiError(500, 'TELEMETRY_INGEST_FAILED', 'Unable to store telemetry.');
    }

    await admin
      .from('devices')
      .update({
        relay_state: payload.power_state,
        connection_status: 'online',
        last_seen_at: new Date().toISOString(),
        ...(payload.state_seq !== undefined ? { last_state_seq: payload.state_seq } : {}),
      })
      .eq('id', deviceCtx.deviceId);

    if (deviceCtx.ownerId) {
      websocketGateway.emitToUser(deviceCtx.ownerId, {
        type: 'telemetry.received',
        deviceId: deviceCtx.deviceId,
        payload: {
          telemetry: {
            ...data,
            battery_source_category: sourceCategory,
            device_association_verified: associationVerified,
          },
        },
        timestamp: new Date().toISOString(),
      });
    }

    return data;
  },

  /**
   * Owner-authenticated endpoint for mobile OS phone battery submissions.
   * Rejects submissions if the target charger is not explicitly bound to this controller phone
   * (prevents phone battery readings from ever masquerading as laptop/earbuds/watch/tablet telemetry).
   */
  async ingestMobileBatteryTelemetry(
    auth: AuthenticatedUserContext,
    deviceId: string,
    payload: {
      battery_percentage: number | null;
      charging_state: 'charging' | 'not_charging' | 'idle' | 'unknown';
      source: 'phone_os_android' | 'phone_os_ios' | 'phone_shortcut_ios' | 'mobile_local';
      client_device_id: string;
      reported_at: string;
    },
    nowMs = Date.now()
  ) {
    const reportedMs = new Date(payload.reported_at).getTime();
    if (!Number.isFinite(reportedMs) || reportedMs > nowMs + MAX_FUTURE_SKEW_MS) {
      throw new ApiError(
        400,
        'INVALID_TELEMETRY_TIMESTAMP',
        'Telemetry timestamp is invalid or too far in the future.'
      );
    }

    if (
      payload.battery_percentage !== null &&
      (!Number.isInteger(payload.battery_percentage) ||
        payload.battery_percentage < 0 ||
        payload.battery_percentage > 100)
    ) {
      throw new ApiError(
        400,
        'INVALID_BATTERY_PERCENTAGE',
        'Battery percentage must be an integer between 0 and 100.'
      );
    }

    const admin = createSupabaseAdminClient();
    const { data: device, error: devErr } = await admin
      .from('devices')
      .select('id, owner_id, relay_state, target_device_kind, paired_phone_client_id')
      .eq('id', deviceId)
      .eq('owner_id', auth.userId)
      .is('deleted_at', null)
      .maybeSingle();

    if (devErr) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to verify target device.');
    }
    if (!device) {
      throw new ApiError(403, 'FORBIDDEN', 'Device not found or not authorized for this account.');
    }

    const targetKind = String(
      (device as { target_device_kind?: string | null }).target_device_kind ?? 'unverified'
    );
    const boundClientId = (device as { paired_phone_client_id?: string | null })
      .paired_phone_client_id;

    if (targetKind !== 'controller_phone' || !boundClientId || boundClientId !== payload.client_device_id) {
      logger.warn(
        {
          deviceId,
          userId: auth.userId,
          targetKind,
          hasBoundPhone: Boolean(boundClientId),
        },
        'Rejected mobile battery telemetry because charger is not associated with this phone.'
      );
      throw new ApiError(
        422,
        'DEVICE_ASSOCIATION_MISMATCH',
        'Mobile phone battery telemetry can only sync to a charger explicitly bound to this phone.'
      );
    }

    const { data: latest } = await admin
      .from('device_telemetry')
      .select('id, battery_percentage, source, reported_at')
      .eq('device_id', deviceId)
      .eq('source', payload.source)
      .order('reported_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (latest?.reported_at) {
      const latestMs = new Date(String(latest.reported_at)).getTime();
      if (Number.isFinite(latestMs)) {
        if (reportedMs < latestMs) {
          throw new ApiError(
            409,
            'OUT_OF_ORDER_TELEMETRY',
            'Ignored out-of-order phone battery reading older than latest recorded reading.'
          );
        }
        if (
          reportedMs === latestMs &&
          latest.battery_percentage === payload.battery_percentage
        ) {
          return {
            accepted: true,
            deduplicated: true,
            sourceCategory: 'MOBILE_LOCAL' as const,
            targetAssociated: true,
            telemetry: latest,
          };
        }
      }
    }

    const relayState = (device as { relay_state?: string }).relay_state;
    const safePowerState: 'ON' | 'OFF' | 'FAULT' | 'UNKNOWN' =
      relayState === 'ON' || relayState === 'OFF' || relayState === 'FAULT'
        ? relayState
        : 'UNKNOWN';

    const { data: inserted, error: insErr } = await admin
      .from('device_telemetry')
      .insert({
        device_id: deviceId,
        battery_percentage: payload.battery_percentage,
        charging_state: payload.charging_state,
        power_state: safePowerState,
        voltage: null,
        current: null,
        temperature: null,
        connection_type: 'cloud',
        source: payload.source,
        battery_source_category: 'MOBILE_LOCAL',
        device_association_verified: true,
        telemetry_client_id: payload.client_device_id,
        reported_at: payload.reported_at,
      })
      .select('*')
      .single();

    if (insErr || !inserted) {
      throw new ApiError(500, 'TELEMETRY_INGEST_FAILED', 'Unable to store mobile battery telemetry.');
    }

    websocketGateway.emitToUser(auth.userId, {
      type: 'telemetry.received',
      deviceId,
      payload: {
        telemetry: {
          ...inserted,
          battery_source_category: 'MOBILE_LOCAL',
          device_association_verified: true,
        },
      },
      timestamp: new Date(nowMs).toISOString(),
    });

    return {
      accepted: true,
      deduplicated: false,
      sourceCategory: 'MOBILE_LOCAL' as const,
      targetAssociated: true,
      telemetry: inserted,
    };
  },
};
