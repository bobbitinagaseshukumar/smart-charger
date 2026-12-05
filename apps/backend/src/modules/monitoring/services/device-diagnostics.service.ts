import type {
  DeviceFullDiagnosticsSnapshotDto,
  DeviceTroubleshootingEventDto,
  DiagnosticCategory,
  DiagnosticDataFreshness,
  DiagnosticFindingDto,
  DiagnosticRunSummaryDto,
  DiagnosticStatus,
  DiagnosticTimelineEventDto,
} from '@smart-switch/shared-types';
import { createSupabaseAdminClient } from '../../../config/supabase.js';
import { websocketGateway } from '../../../integrations/websocket/websocket.server.js';
import type { AuthenticatedUserContext } from '../../../types/express.js';
import { ApiError } from '../../../utils/ApiError.js';
import { parsePagination } from '../../../utils/pagination.js';
import { notificationDispatcherService } from '../../notifications/services/notification-dispatcher.service.js';
import {
  deviceTroubleshootingService,
  PHYSICAL_SAFETY_DISCLAIMER,
} from './device-troubleshooting.service.js';
import { safetyPolicyService } from './safety-policy.service.js';
import { TELEMETRY_BOUNDS, validateTelemetrySample } from './telemetry-monitor.service.js';

const DIAGNOSTIC_VERSION = '1.0.0';
const OFFLINE_EXTENDED_THRESHOLD_MS = 10 * 60 * 1000;

const SEVERITY_PRIORITY: Record<DiagnosticStatus, number> = {
  CRITICAL: 70,
  DEGRADED: 60,
  WARNING: 50,
  UNKNOWN: 40,
  INFORMATIONAL: 30,
  NOT_SUPPORTED: 20,
  HEALTHY: 10,
};

const inFlightDiagnosticRuns = new Map<string, Promise<DeviceFullDiagnosticsSnapshotDto>>();

export function pickHighestSeverityStatus(statuses: DiagnosticStatus[]): DiagnosticStatus {
  if (statuses.length === 0) return 'UNKNOWN';
  return statuses.reduce((highest, current) =>
    (SEVERITY_PRIORITY[current] ?? 0) > (SEVERITY_PRIORITY[highest] ?? 0) ? current : highest
  );
}

async function safeSettled<T>(
  checkName: string,
  partialChecksFailed: string[],
  fn: () => Promise<T>,
  fallback: T
): Promise<T> {
  try {
    return await fn();
  } catch {
    partialChecksFailed.push(checkName);
    return fallback;
  }
}

function asNumberOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function asStringArray(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((v) => String(v)).filter(Boolean);
  return [];
}

function extractControllerErrorFlags(telemetryRow: Record<string, unknown> | null): string[] {
  if (!telemetryRow) return [];
  const rawPayload =
    telemetryRow.raw_payload && typeof telemetryRow.raw_payload === 'object'
      ? (telemetryRow.raw_payload as Record<string, unknown>)
      : {};
  const candidate =
    telemetryRow.sensor_error_flags ??
    telemetryRow.error_flags ??
    rawPayload.error_flags ??
    rawPayload.sensor_error_flags ??
    rawPayload.fault_flags;
  if (Array.isArray(candidate)) {
    return candidate.map((v) => String(v)).filter(Boolean);
  }
  if (typeof candidate === 'string' && candidate.trim()) {
    return candidate
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}

function makeFinding(
  input: Omit<DiagnosticFindingDto, 'lastCheckedAt'>,
  nowIso: string
): DiagnosticFindingDto {
  return { ...input, lastCheckedAt: nowIso };
}

export const deviceDiagnosticsService = {
  /**
   * Read-only diagnostic inspection across controller connectivity, telemetry, charging operations,
   * safety faults, USB-C compatibility, and firmware OTA state. Never flips hardware relays or
   * inserts diagnostic_runs on mere screen views.
   */
  async evaluateDeviceDiagnostics(
    auth: AuthenticatedUserContext,
    deviceId: string,
    options?: { nowMs?: number }
  ): Promise<DeviceFullDiagnosticsSnapshotDto> {
    const nowMs = options?.nowMs ?? Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const partialChecksFailed: string[] = [];

    const { data: device, error: devErr } = await auth.supabase
      .from('devices')
      .select('*')
      .eq('id', deviceId)
      .eq('owner_id', auth.userId)
      .is('deleted_at', null)
      .maybeSingle();

    if (devErr) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to query device for diagnostics.');
    }
    if (!device) {
      throw new ApiError(404, 'DEVICE_NOT_FOUND', 'Device not found for your account.');
    }

    const admin = createSupabaseAdminClient();
    const d = device as Record<string, unknown>;

    const [
      credRow,
      pairingRows,
      telemetryRows,
      commandRows,
      configRow,
      sessionRows,
      scheduleRows,
      faultRows,
      pdContractRow,
      capRow,
      cableRow,
      otaRows,
      targetProfileRow,
      protocolCompatRows,
      authEventRows,
      latestRunRow,
      recoveryEligibility,
    ] = await Promise.all([
      safeSettled('credentials', partialChecksFailed, async () => {
        const { data, error } = await admin
          .from('device_internal_credentials')
          .select('device_id, revoked_at, credential_version, rotated_at, updated_at')
          .eq('device_id', deviceId)
          .maybeSingle();
        if (error) throw error;
        return (data as Record<string, unknown> | null) ?? null;
      }, null),
      safeSettled('provisioning', partialChecksFailed, async () => {
        const { data, error } = await admin
          .from('device_pairing_sessions')
          .select('id, pairing_method, pairing_status, created_at, updated_at')
          .eq('device_id', deviceId)
          .order('created_at', { ascending: false })
          .limit(5);
        if (error) throw error;
        return (data as Array<Record<string, unknown>> | null) ?? [];
      }, []),
      safeSettled('telemetry', partialChecksFailed, async () => {
        const { data, error } = await admin
          .from('device_telemetry')
          .select('*')
          .eq('device_id', deviceId)
          .order('reported_at', { ascending: false })
          .limit(12);
        if (error) throw error;
        return (data as Array<Record<string, unknown>> | null) ?? [];
      }, []),
      safeSettled('commands', partialChecksFailed, async () => {
        const { data, error } = await admin
          .from('device_commands')
          .select('*')
          .eq('device_id', deviceId)
          .eq('owner_id', auth.userId)
          .order('created_at', { ascending: false })
          .limit(15);
        if (error) throw error;
        return (data as Array<Record<string, unknown>> | null) ?? [];
      }, []),
      safeSettled('configuration', partialChecksFailed, async () => {
        const { data, error } = await admin
          .from('charging_configurations')
          .select('*')
          .eq('device_id', deviceId)
          .eq('enabled', true)
          .maybeSingle();
        if (error) throw error;
        return (data as Record<string, unknown> | null) ?? null;
      }, null),
      safeSettled('sessions', partialChecksFailed, async () => {
        const { data, error } = await admin
          .from('charging_sessions')
          .select('*')
          .eq('device_id', deviceId)
          .order('started_at', { ascending: false })
          .limit(5);
        if (error) throw error;
        return (data as Array<Record<string, unknown>> | null) ?? [];
      }, []),
      safeSettled('schedules', partialChecksFailed, async () => {
        const { data, error } = await admin
          .from('charging_schedules')
          .select('id, enabled, last_missed_at, archived_at')
          .eq('device_id', deviceId)
          .eq('owner_id', auth.userId)
          .eq('enabled', true);
        if (error) throw error;
        return (data as Array<Record<string, unknown>> | null) ?? [];
      }, []),
      safeSettled('faults', partialChecksFailed, async () => {
        const { data, error } = await admin
          .from('device_faults')
          .select('*')
          .eq('device_id', deviceId)
          .eq('owner_id', auth.userId)
          .order('detected_at', { ascending: false })
          .limit(20);
        if (error) throw error;
        return (data as Array<Record<string, unknown>> | null) ?? [];
      }, []),
      safeSettled('usb_pd_contract', partialChecksFailed, async () => {
        const { data, error } = await admin
          .from('usb_pd_negotiated_contracts')
          .select('*')
          .eq('device_id', deviceId)
          .order('negotiated_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (error) throw error;
        return (data as Record<string, unknown> | null) ?? null;
      }, null),
      safeSettled('power_capabilities', partialChecksFailed, async () => {
        const { data, error } = await admin
          .from('device_power_capabilities')
          .select('*')
          .eq('device_id', deviceId)
          .order('updated_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (error) throw error;
        return (data as Record<string, unknown> | null) ?? null;
      }, null),
      safeSettled('cable_capabilities', partialChecksFailed, async () => {
        const { data, error } = await admin
          .from('cable_capability_observations')
          .select('*')
          .eq('device_id', deviceId)
          .order('observed_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (error) throw error;
        return (data as Record<string, unknown> | null) ?? null;
      }, null),
      safeSettled('firmware_ota', partialChecksFailed, async () => {
        const { data, error } = await admin
          .from('firmware_update_jobs')
          .select('*')
          .eq('device_id', deviceId)
          .order('created_at', { ascending: false })
          .limit(5);
        if (error) throw error;
        return (data as Array<Record<string, unknown>> | null) ?? [];
      }, []),
      safeSettled('target_profile', partialChecksFailed, async () => {
        const { data, error } = await admin
          .from('target_device_profiles')
          .select('id, display_name, category, is_active')
          .eq('charger_device_id', deviceId)
          .eq('owner_id', auth.userId)
          .eq('is_active', true)
          .maybeSingle();
        if (error) throw error;
        return (data as Record<string, unknown> | null) ?? null;
      }, null),
      safeSettled('protocol_compatibility', partialChecksFailed, async () => {
        const { data, error } = await admin
          .from('protocol_selection_events')
          .select('*')
          .eq('device_id', deviceId)
          .order('created_at', { ascending: false })
          .limit(5);
        if (error) throw error;
        return (data as Array<Record<string, unknown>> | null) ?? [];
      }, []),
      safeSettled('auth_events', partialChecksFailed, async () => {
        const { data, error } = await admin
          .from('device_events')
          .select('*')
          .eq('device_id', deviceId)
          .order('occurred_at', { ascending: false })
          .limit(20);
        if (error) throw error;
        return (data as Array<Record<string, unknown>> | null) ?? [];
      }, []),
      safeSettled('latest_run', partialChecksFailed, async () => {
        const { data, error } = await admin
          .from('device_diagnostic_runs')
          .select('id, overall_status, completed_at')
          .eq('device_id', deviceId)
          .eq('owner_id', auth.userId)
          .order('completed_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (error) throw error;
        return (data as Record<string, unknown> | null) ?? null;
      }, null),
      safeSettled('safety_recovery', partialChecksFailed, async () => {
        return safetyPolicyService.evaluateRecoveryEligibility(deviceId, nowMs);
      }, null),
    ]);

    const findings: DiagnosticFindingDto[] = [];

    // ------------------------------------------------------------------
    // A. Registration, Ownership, Credentials & Connectivity (Checks 1-5)
    // ------------------------------------------------------------------
    const registrationStatus = String(d.device_status ?? 'unknown');
    const latestWifiPairing = pairingRows.find((p) => String(p.pairing_method ?? '').includes('wifi'));
    const latestBlePairing = pairingRows.find((p) => String(p.pairing_method ?? '').includes('ble'));
    const provisioningStatus =
      pairingRows.some((p) => p.pairing_status === 'completed' || p.pairing_status === 'claimed')
        ? 'provisioned'
        : pairingRows[0]
          ? String(pairingRows[0].pairing_status)
          : registrationStatus === 'active'
            ? 'active'
            : 'unknown';

    const revoked =
      Boolean(credRow?.revoked_at) || registrationStatus === 'OWNERSHIP_REVOKED';
    const credentialStatus: 'ACTIVE' | 'REVOKED' | 'MISSING' | 'UNKNOWN' = revoked
      ? 'REVOKED'
      : partialChecksFailed.includes('credentials')
        ? 'UNKNOWN'
        : credRow
          ? 'ACTIVE'
          : 'MISSING';

    const authFaults = faultRows.filter(
      (f) => String(f.fault_code ?? '') === 'DEVICE_AUTHENTICATION_FAILURE' && f.status === 'ACTIVE'
    );
    const authFailEvents = authEventRows.filter((e) =>
      String(e.event_type ?? '').includes('auth_fail')
    );
    const authFailureCount = Math.max(authFaults.length, authFailEvents.length);

    if (revoked) {
      findings.push(
        makeFinding(
          {
            category: 'AUTHENTICATION',
            status: 'CRITICAL',
            findingCode: 'CREDENTIALS_REVOKED',
            title: 'Device Credentials Revoked',
            explanation:
              'Controller credentials are revoked or ownership is suspended; authenticated control and telemetry are disabled.',
            sourceService: 'device-auth.service',
            sourceEventReference: credRow?.revoked_at ? String(credRow.revoked_at) : null,
            dataFreshness: 'FRESH',
            recommendedAction:
              'Verify device ownership and complete owner re-pairing before attempting charging operations.',
            userActionPermitted: false,
            professionalInspectionRequired: false,
          },
          nowIso
        )
      );
    } else if (authFailureCount > 0) {
      findings.push(
        makeFinding(
          {
            category: 'AUTHENTICATION',
            status: authFaults.length > 0 ? 'CRITICAL' : 'WARNING',
            findingCode: 'DEVICE_AUTH_FAILED',
            title: 'Device Authentication Failure Detected',
            explanation:
              'Recent controller handshake or envelope verification failed HMAC validation.',
            sourceService: 'device-auth.service',
            sourceEventReference: authFaults[0]?.id ? String(authFaults[0].id) : null,
            dataFreshness: 'FRESH',
            recommendedAction:
              'Verify controller provisioning credentials and clock synchronization; contact support if failures persist.',
            userActionPermitted: true,
            professionalInspectionRequired: authFaults.length > 0,
          },
          nowIso
        )
      );
    }

    const lastHeartbeatAt =
      (d.last_heartbeat_at as string | null) ?? (d.last_seen_at as string | null) ?? null;
    const heartbeatMs = lastHeartbeatAt ? new Date(lastHeartbeatAt).getTime() : 0;
    const heartbeatStale =
      !lastHeartbeatAt ||
      !Number.isFinite(heartbeatMs) ||
      nowMs - heartbeatMs > TELEMETRY_BOUNDS.staleThresholdMs;
    const missedHeartbeatCount = Number(d.missed_heartbeat_count ?? 0);
    const connStatus = String(d.connection_status ?? 'unknown').toLowerCase();
    const connState = String(d.connection_state ?? 'UNKNOWN').toUpperCase();
    const wsConnected = websocketGateway.hasDeviceSocket(deviceId);
    const lastWsConn =
      authEventRows.find((e) => e.event_type === 'device_connected')?.occurred_at ?? null;
    const lastDisconnectReason = (d.last_disconnect_reason as string | null) ?? null;

    if (connStatus === 'unknown' || connState === 'UNKNOWN') {
      if (!lastHeartbeatAt && !d.last_seen_at) {
        findings.push(
          makeFinding(
            {
              category: 'CONNECTIVITY',
              status: 'UNKNOWN',
              findingCode: 'CONNECTION_UNKNOWN',
              title: 'Controller Connection State Unknown',
              explanation:
                'No heartbeat or connection transition has been recorded for this controller yet.',
              sourceService: 'connectivity-monitor.service',
              sourceEventReference: null,
              dataFreshness: 'UNAVAILABLE',
              recommendedAction: 'Power the controller and complete Wi-Fi/cloud provisioning.',
              userActionPermitted: true,
              professionalInspectionRequired: false,
            },
            nowIso
          )
        );
      } else if (connStatus === 'offline' || connState === 'OFFLINE') {
        findings.push(
          makeFinding(
            {
              category: 'CONNECTIVITY',
              status: 'DEGRADED',
              findingCode: 'DEVICE_OFFLINE',
              title: 'Controller Is Offline',
              explanation:
                'The controller is offline; current physical charging or relay state cannot be confirmed.',
              sourceService: 'device-connection.service',
              sourceEventReference: lastDisconnectReason,
              dataFreshness: lastHeartbeatAt ? 'STALE' : 'UNAVAILABLE',
              recommendedAction:
                'Check mains power and Wi-Fi availability, or retry network provisioning.',
              userActionPermitted: true,
              professionalInspectionRequired: false,
            },
            nowIso
          )
        );
      }
    } else if (connStatus === 'offline' || connState === 'OFFLINE') {
      findings.push(
        makeFinding(
          {
            category: 'CONNECTIVITY',
            status: 'DEGRADED',
            findingCode: 'DEVICE_OFFLINE',
            title: 'Controller Is Offline',
            explanation: lastDisconnectReason
              ? `Controller disconnected (${lastDisconnectReason}). Cloud monitoring cannot confirm physical state while offline.`
              : 'Controller has no active authenticated session and cannot confirm physical state.',
            sourceService: 'device-connection.service',
            sourceEventReference: lastHeartbeatAt,
            dataFreshness: lastHeartbeatAt ? 'STALE' : 'UNAVAILABLE',
            recommendedAction:
              'Verify controller mains power, Wi-Fi range, and router connectivity.',
            userActionPermitted: true,
            professionalInspectionRequired: false,
          },
          nowIso
        )
      );
    } else if (!lastHeartbeatAt) {
      findings.push(
        makeFinding(
          {
            category: 'CONNECTIVITY',
            status: 'WARNING',
            findingCode: 'HEARTBEAT_MISSING',
            title: 'Authenticated Heartbeat Missing',
            explanation: 'Controller has not reported a valid authenticated heartbeat timestamp.',
            sourceService: 'device-heartbeat.service',
            sourceEventReference: null,
            dataFreshness: 'UNAVAILABLE',
            recommendedAction: 'Refresh connectivity and inspect provisioning status.',
            userActionPermitted: true,
            professionalInspectionRequired: false,
          },
          nowIso
        )
      );
    } else if (heartbeatStale || missedHeartbeatCount > 0) {
      findings.push(
        makeFinding(
          {
            category: 'CONNECTIVITY',
            status: 'WARNING',
            findingCode: 'HEARTBEAT_STALE',
            title: 'Controller Heartbeat Delayed / Stale',
            explanation: `Last authenticated heartbeat (${lastHeartbeatAt}) exceeded freshness expectations (${missedHeartbeatCount} missed).`,
            sourceService: 'device-heartbeat.service',
            sourceEventReference: lastHeartbeatAt,
            dataFreshness: 'STALE',
            recommendedAction: 'Check local Wi-Fi stability and signal quality.',
            userActionPermitted: true,
            professionalInspectionRequired: false,
          },
          nowIso
        )
      );
    } else if (!wsConnected && connStatus === 'online') {
      findings.push(
        makeFinding(
          {
            category: 'CONNECTIVITY',
            status: 'INFORMATIONAL',
            findingCode: 'WEBSOCKET_DISCONNECTED',
            title: 'Live WebSocket Channel Inactive',
            explanation:
              'Heartbeat is recent, but no active controller WebSocket socket is currently open on this cloud node.',
            sourceService: 'websocket.server',
            sourceEventReference: lastWsConn ? String(lastWsConn) : null,
            dataFreshness: 'FRESH',
            recommendedAction: 'Instant remote commands may take longer or fall back to alternate transport.',
            userActionPermitted: true,
            professionalInspectionRequired: false,
          },
          nowIso
        )
      );
    }

    // ------------------------------------------------------------------
    // B. Electrical & Thermal Telemetry (Checks 6-10, 20)
    // ------------------------------------------------------------------
    const hwTelemetryRows = telemetryRows.filter((t) => !t.source || t.source === 'hardware_sensor');
    const latestTel = hwTelemetryRows[0] ?? telemetryRows[0] ?? null;
    const lastValidTelemetryAt = latestTel?.reported_at ? String(latestTel.reported_at) : null;
    const telMs = lastValidTelemetryAt ? new Date(lastValidTelemetryAt).getTime() : 0;
    const telFreshness: DiagnosticDataFreshness = !lastValidTelemetryAt
      ? 'UNAVAILABLE'
      : nowMs - telMs <= TELEMETRY_BOUNDS.staleThresholdMs
        ? 'FRESH'
        : 'STALE';

    let invalidMeasurementCount = 0;
    let outOfOrderFrameCount = 0;
    const hasCreatedAt = hwTelemetryRows.every((r) => Boolean(r.created_at));
    const orderedAsc = hasCreatedAt
      ? [...hwTelemetryRows].sort((a, b) =>
          String(a.created_at ?? '').localeCompare(String(b.created_at ?? ''))
        )
      : [...hwTelemetryRows].reverse();
    let prevReported: string | null = null;
    for (const row of orderedAsc) {
      const rep = row.reported_at ? String(row.reported_at) : '';
      const flaggedOoo =
        Boolean(row.out_of_order) || String(row.validation_status ?? '') === 'OUT_OF_ORDER';
      const validation = validateTelemetrySample(
        {
          voltage: asNumberOrNull(row.voltage),
          current: asNumberOrNull(row.current),
          temperature: asNumberOrNull(row.temperature ?? row.charger_temp_c),
          reportedAt: rep,
        },
        prevReported,
        nowMs
      );
      if (!validation.valid || flaggedOoo) {
        invalidMeasurementCount += 1;
        if (flaggedOoo || validation.reasons.some((r) => r.includes('chronological'))) {
          outOfOrderFrameCount += 1;
        }
      }
      if (rep && (!prevReported || new Date(rep).getTime() > new Date(prevReported).getTime())) {
        prevReported = rep;
      }
    }

    const voltageV = asNumberOrNull(latestTel?.voltage);
    const currentA = asNumberOrNull(latestTel?.current);
    const powerW =
      asNumberOrNull(latestTel?.power_watts ?? latestTel?.measured_power_w) ??
      (voltageV !== null && currentA !== null ? Number((voltageV * currentA).toFixed(2)) : null);
    const chargerTempC = asNumberOrNull(latestTel?.charger_temp_c ?? latestTel?.temperature);
    const connectorTempC = asNumberOrNull(latestTel?.connector_temp_c);
    const hardwareEnergyWh = asNumberOrNull(latestTel?.energy_wh_cumulative);
    const measurementProvenance = latestTel?.measurement_source
      ? String(latestTel.measurement_source)
      : latestTel?.source
        ? String(latestTel.source)
        : 'UNAVAILABLE';
    const controllerErrorFlags = extractControllerErrorFlags(latestTel);

    const missingFields: string[] = [];
    if (voltageV === null) missingFields.push('voltage');
    if (currentA === null) missingFields.push('current');
    if (chargerTempC === null && connectorTempC === null) missingFields.push('temperature');
    if (hardwareEnergyWh === null) missingFields.push('energy_wh_cumulative');

    if (controllerErrorFlags.length > 0) {
      findings.push(
        makeFinding(
          {
            category: 'TELEMETRY',
            status: 'CRITICAL',
            findingCode: 'CONTROLLER_ERROR_FLAG',
            title: 'Controller Reported Error Flags',
            explanation: `Hardware telemetry includes controller error flags: ${controllerErrorFlags.join(', ')}.`,
            sourceService: 'electrical-telemetry.service',
            sourceEventReference: lastValidTelemetryAt,
            dataFreshness: telFreshness,
            recommendedAction:
              'Stop charging if active, inspect fault details, and verify hardware before resuming.',
            userActionPermitted: true,
            professionalInspectionRequired: true,
          },
          nowIso
        )
      );
    }

    if (telFreshness === 'UNAVAILABLE') {
      findings.push(
        makeFinding(
          {
            category: 'TELEMETRY',
            status: 'WARNING',
            findingCode: 'TELEMETRY_UNAVAILABLE',
            title: 'Electrical Telemetry Unavailable',
            explanation:
              'No verified hardware telemetry sample is recorded; voltage, current, and temperature cannot be confirmed.',
            sourceService: 'device-telemetry.service',
            sourceEventReference: null,
            dataFreshness: 'UNAVAILABLE',
            recommendedAction: 'Check controller connection and wait for an authenticated telemetry frame.',
            userActionPermitted: true,
            professionalInspectionRequired: false,
          },
          nowIso
        )
      );
    } else if (telFreshness === 'STALE') {
      findings.push(
        makeFinding(
          {
            category: 'TELEMETRY',
            status: 'WARNING',
            findingCode: 'TELEMETRY_STALE',
            title: 'Electrical Telemetry Is Stale',
            explanation: `Last hardware telemetry sample (${lastValidTelemetryAt}) exceeded ${Math.round(TELEMETRY_BOUNDS.staleThresholdMs / 1000)}s freshness limit.`,
            sourceService: 'telemetry-monitor.service',
            sourceEventReference: lastValidTelemetryAt,
            dataFreshness: 'STALE',
            recommendedAction: 'Do not rely on outdated readings; restore controller connectivity first.',
            userActionPermitted: true,
            professionalInspectionRequired: false,
          },
          nowIso
        )
      );
    }

    if (invalidMeasurementCount > 0) {
      findings.push(
        makeFinding(
          {
            category: 'TELEMETRY',
            status: outOfOrderFrameCount === invalidMeasurementCount ? 'WARNING' : 'DEGRADED',
            findingCode:
              outOfOrderFrameCount > 0 && invalidMeasurementCount === outOfOrderFrameCount
                ? 'TELEMETRY_OUT_OF_ORDER'
                : 'TELEMETRY_INVALID',
            title: 'Invalid or Out-of-Order Telemetry Frames',
            explanation: `${invalidMeasurementCount} invalid frame(s) and ${outOfOrderFrameCount} out-of-order frame(s) detected in recent telemetry.`,
            sourceService: 'telemetry-monitor.service',
            sourceEventReference: lastValidTelemetryAt,
            dataFreshness: telFreshness,
            recommendedAction: 'Inspect sensor readings and avoid unsupervised high-power charging.',
            userActionPermitted: true,
            professionalInspectionRequired: invalidMeasurementCount > outOfOrderFrameCount,
          },
          nowIso
        )
      );
    }

    if (latestTel && chargerTempC === null && connectorTempC === null) {
      findings.push(
        makeFinding(
          {
            category: 'TELEMETRY',
            status: 'WARNING',
            findingCode: 'TEMPERATURE_SENSOR_MISSING',
            title: 'Temperature Sensor Unavailable',
            explanation:
              'Temperature reading is missing from recent telemetry frames; software thermal checks are limited.',
            sourceService: 'device-health.service',
            sourceEventReference: lastValidTelemetryAt,
            dataFreshness: telFreshness,
            recommendedAction: 'Inspect controller thermal reporting and do not assume thermal headroom.',
            userActionPermitted: true,
            professionalInspectionRequired: false,
          },
          nowIso
        )
      );
    } else if (latestTel && (voltageV === null || currentA === null)) {
      findings.push(
        makeFinding(
          {
            category: 'TELEMETRY',
            status: 'WARNING',
            findingCode: 'PARTIAL_TELEMETRY',
            title: 'Partial Electrical Sensor Coverage',
            explanation: `Some electrical fields are unavailable (${missingFields.join(', ') || 'partial sensors'}).`,
            sourceService: 'electrical-telemetry.service',
            sourceEventReference: lastValidTelemetryAt,
            dataFreshness: telFreshness,
            recommendedAction: 'Check hardware measurement capabilities; power estimates remain constrained.',
            userActionPermitted: true,
            professionalInspectionRequired: false,
          },
          nowIso
        )
      );
    }

    if (latestTel && hardwareEnergyWh === null) {
      findings.push(
        makeFinding(
          {
            category: 'TELEMETRY',
            status: 'INFORMATIONAL',
            findingCode: 'ENERGY_COUNTER_UNAVAILABLE',
            title: 'Hardware Energy Counter Unavailable',
            explanation:
              'Controller does not report cumulative hardware Wh readings in recent frames.',
            sourceService: 'energy-consumption-analytics.service',
            sourceEventReference: lastValidTelemetryAt,
            dataFreshness: 'NOT_APPLICABLE',
            recommendedAction: 'Session totals fall back to estimated integration where telemetry intervals suffice.',
            userActionPermitted: true,
            professionalInspectionRequired: false,
          },
          nowIso
        )
      );
    }

    // ------------------------------------------------------------------
    // C. Charging Operation, Commands, Schedules, Overrides (Checks 11-14)
    // ------------------------------------------------------------------
    const lastCmd = commandRows[0] ?? null;
    const lastCmdStatus = lastCmd ? String(lastCmd.command_status ?? 'UNKNOWN') : null;
    const lastCmdType = lastCmd ? String(lastCmd.command_type ?? 'UNKNOWN') : null;
    const lastCmdReason = lastCmd
      ? ((lastCmd.error_message as string | null) ?? (lastCmd.failure_reason as string | null) ?? null)
      : null;
    const commandTimeoutCount = commandRows.filter((c) => {
      const st = String(c.command_status ?? '');
      return st === 'EXPIRED' || st === 'TIMED_OUT';
    }).length;
    const failedCommandCount = commandRows.filter((c) => {
      const st = String(c.command_status ?? '');
      return st === 'FAILED' || st === 'EXPIRED' || st === 'TIMED_OUT';
    }).length;
    const lastPowerOnAck = commandRows.find(
      (c) =>
        String(c.command_type ?? '') === 'POWER_ON' &&
        (c.command_status === 'EXECUTED' || c.command_status === 'ACKNOWLEDGED')
    );
    const lastPowerOffAck = commandRows.find(
      (c) =>
        String(c.command_type ?? '') === 'POWER_OFF' &&
        (c.command_status === 'EXECUTED' || c.command_status === 'ACKNOWLEDGED')
    );

    const activeSession =
      sessionRows.find((s) =>
        ['CHARGING_ACTIVE', 'STARTED', 'CHARGING'].includes(String(s.session_state ?? s.status ?? ''))
      ) ?? null;

    if (lastCmd && (lastCmdStatus === 'EXPIRED' || lastCmdStatus === 'TIMED_OUT')) {
      findings.push(
        makeFinding(
          {
            category: 'CHARGING_OPERATION',
            status: lastCmdType === 'POWER_OFF' ? 'CRITICAL' : 'DEGRADED',
            findingCode: lastCmdType === 'POWER_OFF' ? 'POWER_OFF_UNCONFIRMED' : 'COMMAND_TIMEOUT',
            title:
              lastCmdType === 'POWER_OFF'
                ? 'POWER_OFF Shutdown Unconfirmed (Timed Out)'
                : `Command ${lastCmdType ?? 'COMMAND'} Timed Out Without Acknowledgement`,
            explanation:
              lastCmdReason ??
              `Most recent ${lastCmdType ?? 'charging'} command (${String(lastCmd.id ?? '')}) expired without hardware confirmation.`,
            sourceService: 'device-command-delivery.service',
            sourceEventReference: String(lastCmd.id ?? ''),
            dataFreshness: 'FRESH',
            recommendedAction:
              lastCmdType === 'POWER_OFF'
                ? 'Unplug connected load and mains power manually; output OFF was not confirmed.'
                : 'Verify connectivity and check command history before retrying.',
            userActionPermitted: true,
            professionalInspectionRequired: lastCmdType === 'POWER_OFF',
          },
          nowIso
        )
      );
    } else if (lastCmd && lastCmdStatus === 'FAILED') {
      findings.push(
        makeFinding(
          {
            category: 'CHARGING_OPERATION',
            status: lastCmdType === 'POWER_OFF' ? 'CRITICAL' : 'WARNING',
            findingCode: lastCmdType === 'POWER_OFF' ? 'POWER_OFF_UNCONFIRMED' : 'COMMAND_FAILED',
            title: `Command ${lastCmdType ?? 'CHARGING'} Failed Hardware Execution`,
            explanation:
              lastCmdReason ??
              `Command ${String(lastCmd.id ?? '')} was rejected by the controller and never activated charging.`,
            sourceService: 'device-command-delivery.service',
            sourceEventReference: String(lastCmd.id ?? ''),
            dataFreshness: 'FRESH',
            recommendedAction: 'Inspect failure reason, active safety locks, and relay interlock conditions.',
            userActionPermitted: true,
            professionalInspectionRequired: lastCmdType === 'POWER_OFF',
          },
          nowIso
        )
      );
    }

    const manualOverrideActive = Boolean(configRow?.override_state);
    if (manualOverrideActive) {
      findings.push(
        makeFinding(
          {
            category: 'CHARGING_OPERATION',
            status: 'INFORMATIONAL',
            findingCode: 'MANUAL_OVERRIDE_ACTIVE',
            title: 'Manual Charging Override Active',
            explanation: `Manual override (${String(configRow?.override_state)}) is currently overriding scheduled/rule automation.`,
            sourceService: 'manual-override.manager',
            sourceEventReference: configRow?.override_started_at
              ? String(configRow.override_started_at)
              : null,
            dataFreshness: 'FRESH',
            recommendedAction: 'Cancel manual override in Automation settings when returning to automatic control.',
            userActionPermitted: true,
            professionalInspectionRequired: false,
          },
          nowIso
        )
      );
    }

    // ------------------------------------------------------------------
    // D. Safety & Fault State (Checks 15-16)
    // ------------------------------------------------------------------
    const activeFaults = faultRows.filter((f) => String(f.status ?? '') === 'ACTIVE');
    const criticalFaults = activeFaults.filter((f) => String(f.severity ?? '') === 'critical');
    const warningFaults = activeFaults.filter((f) => String(f.severity ?? '') !== 'critical');
    const safetyLocked = Boolean(configRow?.safety_locked || d.safety_lock_active);
    const safetyLockReason =
      (configRow?.safety_lock_reason as string | null) ??
      (criticalFaults[0]?.description ? String(criticalFaults[0].description) : null);
    const requiresPhysicalInspection =
      Boolean(recoveryEligibility?.requiresPhysicalInspection) ||
      activeFaults.some((f) => Boolean(f.requires_physical_inspection));

    if (criticalFaults.length > 0 || requiresPhysicalInspection) {
      findings.push(
        makeFinding(
          {
            category: 'SAFETY_FAULT',
            status: 'CRITICAL',
            findingCode: requiresPhysicalInspection
              ? 'PHYSICAL_INSPECTION_REQUIRED'
              : 'CRITICAL_ACTIVE_FAULT',
            title: requiresPhysicalInspection
              ? 'Critical Safety Fault — Physical Inspection Required'
              : 'Critical Active Safety Fault',
            explanation:
              safetyLockReason ??
              `${criticalFaults.length} critical fault(s) active; charging remains locked by safety policy.`,
            sourceService: 'safety-policy.service',
            sourceEventReference: criticalFaults[0]?.id ? String(criticalFaults[0].id) : null,
            dataFreshness: 'FRESH',
            recommendedAction: requiresPhysicalInspection
              ? 'Unplug mains & load and complete physical hardware inspection before requesting recovery.'
              : 'Review fault details and satisfy safety recovery conditions.',
            userActionPermitted: true,
            professionalInspectionRequired: requiresPhysicalInspection,
          },
          nowIso
        )
      );
    } else if (safetyLocked) {
      findings.push(
        makeFinding(
          {
            category: 'SAFETY_FAULT',
            status: 'CRITICAL',
            findingCode: 'SAFETY_LOCK_ACTIVE',
            title: 'Safety Lock Active',
            explanation:
              safetyLockReason ?? 'Charging activation is blocked by the safety protection policy.',
            sourceService: 'safety-policy.service',
            sourceEventReference: null,
            dataFreshness: 'FRESH',
            recommendedAction: 'Inspect safety overview and confirm recovery eligibility.',
            userActionPermitted: true,
            professionalInspectionRequired: Boolean(recoveryEligibility?.requiresPhysicalInspection),
          },
          nowIso
        )
      );
    } else if (warningFaults.length > 0) {
      findings.push(
        makeFinding(
          {
            category: 'SAFETY_FAULT',
            status: 'WARNING',
            findingCode: 'CRITICAL_ACTIVE_FAULT',
            title: 'Active Warning Fault Detected',
            explanation: String(warningFaults[0].description ?? 'A non-critical fault is currently active.'),
            sourceService: 'fault-monitor.service',
            sourceEventReference: warningFaults[0]?.id ? String(warningFaults[0].id) : null,
            dataFreshness: 'FRESH',
            recommendedAction: 'Acknowledge and monitor fault conditions in the Safety screen.',
            userActionPermitted: true,
            professionalInspectionRequired: false,
          },
          nowIso
        )
      );
    }

    // ------------------------------------------------------------------
    // E. USB-C PD & Protocol Compatibility (Checks 17-18)
    // ------------------------------------------------------------------
    const reportedProtocol =
      (protocolCompatRows[0]?.reported_protocol as string | null) ??
      (pdContractRow?.protocol_mode as string | null) ??
      (d.usb_pd_generation as string | null) ??
      null;
    const verifiedProtocol =
      (protocolCompatRows[0]?.verified_protocol as string | null) ??
      (pdContractRow?.verification_status === 'VERIFIED' ? String(pdContractRow.protocol_mode ?? '') : null) ??
      null;
    const negotiatedVoltageV = asNumberOrNull(pdContractRow?.negotiated_voltage_v);
    const negotiatedCurrentA = asNumberOrNull(pdContractRow?.negotiated_current_a);
    const verifiedMaxPowerW = asNumberOrNull(
      capRow?.verified_max_power_w ?? pdContractRow?.negotiated_power_w ?? d.max_power_w
    );
    const cableVerified =
      cableRow?.emarker_verified !== undefined && cableRow?.emarker_verified !== null
        ? Boolean(cableRow.emarker_verified)
        : d.cable_emarker_verified !== undefined && d.cable_emarker_verified !== null
          ? Boolean(d.cable_emarker_verified)
          : null;
    const eprEligible = Boolean(
      capRow?.epr_eligible ?? (verifiedMaxPowerW !== null && verifiedMaxPowerW > 100 && cableVerified === true)
    );
    const fallbackReason =
      (protocolCompatRows[0]?.fallback_reason as string | null) ??
      (pdContractRow?.fallback_reason as string | null) ??
      null;
    const unsupportedProtocolWarnings = asStringArray(protocolCompatRows[0]?.unsupported_warnings);

    if (fallbackReason || unsupportedProtocolWarnings.length > 0) {
      findings.push(
        makeFinding(
          {
            category: 'USB_PD_COMPATIBILITY',
            status: 'WARNING',
            findingCode: 'PROTOCOL_UNSUPPORTED',
            title: 'Charging Protocol Restricted / Safe Fallback Active',
            explanation:
              fallbackReason ??
              `Protocol restriction detected: ${unsupportedProtocolWarnings.join('; ')}.`,
            sourceService: 'charging-protocol-compatibility.service',
            sourceEventReference: protocolCompatRows[0]?.id ? String(protocolCompatRows[0].id) : null,
            dataFreshness: 'FRESH',
            recommendedAction:
              'Charging continues safely within verified limits. Check cable e-marker rating and device protocol matrix.',
            userActionPermitted: true,
            professionalInspectionRequired: false,
          },
          nowIso
        )
      );
    } else if (cableVerified === false && (reportedProtocol?.includes('EPR') || (verifiedMaxPowerW ?? 0) >= 100)) {
      findings.push(
        makeFinding(
          {
            category: 'USB_PD_COMPATIBILITY',
            status: 'WARNING',
            findingCode: 'CABLE_OR_POWER_RESTRICTED',
            title: 'High-Power Charging Restricted by Unverified Cable',
            explanation:
              'E-marker cable capability is unverified; sustained high-power / 240W EPR negotiation is restricted.',
            sourceService: 'power-validation.service',
            sourceEventReference: cableRow?.id ? String(cableRow.id) : null,
            dataFreshness: 'FRESH',
            recommendedAction: 'Use an authentic verified 5A EPR USB-C cable for >60W / 100W charging.',
            userActionPermitted: true,
            professionalInspectionRequired: false,
          },
          nowIso
        )
      );
    }

    // ------------------------------------------------------------------
    // F. Firmware & OTA State (Check 19)
    // ------------------------------------------------------------------
    const firmwareVersion = (d.firmware_version as string | null) ?? null;
    const firmwareHealthState = String(d.firmware_health_state ?? 'UNKNOWN');
    const activeOtaJob =
      otaRows.find((j) =>
        ['pending', 'downloading', 'verifying', 'transferring', 'installing', 'rebooting', 'verifying_installation'].includes(
          String(j.status ?? '')
        )
      ) ?? null;
    const failedOtaJob =
      otaRows.find((j) => ['failed', 'rollback_required', 'rolled_back'].includes(String(j.status ?? ''))) ??
      null;

    if (failedOtaJob || firmwareHealthState === 'RECOVERY_REQUIRED') {
      findings.push(
        makeFinding(
          {
            category: 'FIRMWARE_OTA',
            status: firmwareHealthState === 'RECOVERY_REQUIRED' ? 'CRITICAL' : 'WARNING',
            findingCode: 'OTA_FAILURE_OR_RECOVERY',
            title: 'Firmware Update Failure or Recovery State',
            explanation:
              (failedOtaJob?.failure_reason as string | null) ??
              `Firmware subsystem reported state ${firmwareHealthState}.`,
            sourceService: 'firmware.service',
            sourceEventReference: failedOtaJob?.id ? String(failedOtaJob.id) : null,
            dataFreshness: 'FRESH',
            recommendedAction: 'Review signed firmware status and recovery options.',
            userActionPermitted: true,
            professionalInspectionRequired: firmwareHealthState === 'RECOVERY_REQUIRED',
          },
          nowIso
        )
      );
    }

    // Add explicit HEALTHY check baseline when no abnormal finding occurred in a checked healthy domain
    if (findings.length === 0) {
      findings.push(
        makeFinding(
          {
            category: 'CONNECTIVITY',
            status: 'HEALTHY',
            findingCode: 'SYSTEM_NOMINAL_SOFTWARE_CHECKS',
            title: 'Software Diagnostic Checks Passed',
            explanation:
              'Authenticated heartbeat, fresh telemetry, command acknowledgements, and software safety monitors report normal conditions.',
            sourceService: 'device-diagnostics.service',
            sourceEventReference: lastHeartbeatAt,
            dataFreshness: 'FRESH',
            recommendedAction: 'No corrective action needed. Physical electrical safety always depends on hardware protections.',
            userActionPermitted: false,
            professionalInspectionRequired: false,
          },
          nowIso
        )
      );
    }

    const overallStatus = pickHighestSeverityStatus(findings.map((f) => f.status));

    const snapshotCore: DeviceFullDiagnosticsSnapshotDto = {
      deviceId,
      publicDeviceId: String(d.device_identifier),
      deviceName: String(d.device_name),
      deviceCategory: (d.device_category as string | null) ?? null,
      targetProfileName: targetProfileRow?.display_name ? String(targetProfileRow.display_name) : null,
      firmwareVersion,
      overallStatus,
      lastCheckedAt: nowIso,
      latestRunId: latestRunRow?.id ? String(latestRunRow.id) : null,
      partialChecksFailed,
      physicalSafetyDisclaimer: PHYSICAL_SAFETY_DISCLAIMER,
      connectivity: {
        registrationStatus,
        provisioningStatus,
        wifiProvisioningStatus: latestWifiPairing ? String(latestWifiPairing.pairing_status) : null,
        bleProvisioningStatus: latestBlePairing ? String(latestBlePairing.pairing_status) : null,
        connectionStatus: connStatus,
        connectionState: connState,
        connectionType: (d.connection_type as string | null) ?? null,
        websocketConnected: wsConnected,
        lastHeartbeatAt,
        lastWebsocketConnectedAt: lastWsConn ? String(lastWsConn) : null,
        missedHeartbeatCount,
        lastDisconnectReason,
        authFailureCount,
        credentialStatus,
        credentialVersion: credRow?.credential_version ? Number(credRow.credential_version) : null,
      },
      telemetry: {
        freshness: telFreshness,
        lastValidTelemetryAt,
        measurementProvenance,
        voltageAvailable: voltageV !== null,
        voltageV,
        currentAvailable: currentA !== null,
        currentA,
        powerAvailable: powerW !== null,
        powerW,
        chargerTempAvailable: chargerTempC !== null,
        chargerTempC,
        connectorTempAvailable: connectorTempC !== null,
        connectorTempC,
        hardwareEnergyCounterAvailable: hardwareEnergyWh !== null,
        hardwareEnergyWh,
        invalidMeasurementCount,
        outOfOrderFrameCount,
        missingFields,
        controllerErrorFlags,
      },
      chargingOperation: {
        relayState: String(d.relay_state ?? 'UNKNOWN'),
        desiredChargingState: (configRow?.desired_charging_state as string | null) ?? null,
        currentSessionId: activeSession?.id ? String(activeSession.id) : null,
        currentSessionState: activeSession
          ? String(activeSession.session_state ?? activeSession.status ?? 'ACTIVE')
          : null,
        lastCommandId: lastCmd?.id ? String(lastCmd.id) : null,
        lastCommandType: lastCmdType,
        lastCommandStatus: lastCmdStatus,
        lastCommandIssuedAt: lastCmd
          ? String(lastCmd.created_at ?? lastCmd.issued_at ?? '') || null
          : null,
        lastCommandAckAt: (lastCmd?.acknowledged_at as string | null) ?? (lastCmd?.executed_at as string | null) ?? null,
        lastCommandFailureReason: lastCmdReason,
        commandTimeoutCount,
        lastPowerOnAckAt: lastPowerOnAck?.acknowledged_at
          ? String(lastPowerOnAck.acknowledged_at)
          : lastPowerOnAck?.executed_at
            ? String(lastPowerOnAck.executed_at)
            : null,
        lastPowerOffAckAt: lastPowerOffAck?.acknowledged_at
          ? String(lastPowerOffAck.acknowledged_at)
          : lastPowerOffAck?.executed_at
            ? String(lastPowerOffAck.executed_at)
            : null,
        activeScheduleCount: scheduleRows.length,
        automationMode: (configRow?.charging_mode as string | null) ?? null,
        automationState: (configRow?.automation_state as string | null) ?? null,
        manualOverrideActive,
      },
      safetyAndFaults: {
        safetyLocked,
        safetyLockReason,
        activeCriticalFaultCount: criticalFaults.length,
        activeWarningFaultCount: warningFaults.length,
        unacknowledgedFaultCount: activeFaults.filter((f) => !f.acknowledged_at).length,
        lastConfirmedShutdownAt: lastPowerOffAck?.executed_at
          ? String(lastPowerOffAck.executed_at)
          : lastPowerOffAck?.acknowledged_at
            ? String(lastPowerOffAck.acknowledged_at)
            : null,
        requiresPhysicalInspection,
        recoveryEligible: Boolean(recoveryEligibility?.eligible),
        activeFaults: activeFaults.map((f) => ({
          id: String(f.id),
          faultCode: String(f.fault_code),
          severity: String(f.severity),
          investigationStatus: String(f.investigation_status ?? 'OPEN'),
          detectedAt: String(f.detected_at),
          requiresPhysicalInspection: Boolean(f.requires_physical_inspection),
          description: String(f.description ?? ''),
        })),
      },
      usbPdCompatibility: {
        reportedProtocol,
        verifiedProtocol,
        negotiatedVoltageV,
        negotiatedCurrentA,
        verifiedMaxPowerW,
        cableVerified,
        eprEligible,
        fallbackReason,
        unsupportedProtocolWarnings,
      },
      firmwareAndOta: {
        currentVersion: firmwareVersion,
        firmwareHealthState,
        activeOtaJobId: activeOtaJob?.id ? String(activeOtaJob.id) : null,
        activeOtaStatus: activeOtaJob?.status ? String(activeOtaJob.status) : null,
        latestOtaFailureReason: failedOtaJob?.failure_reason
          ? String(failedOtaJob.failure_reason)
          : null,
      },
      findings,
      recommendations: [],
    };

    snapshotCore.recommendations = deviceTroubleshootingService.buildRecommendations(
      snapshotCore,
      findings
    );

    return snapshotCore;
  },

  /**
   * Executes a bounded diagnostic run, persists run + findings (with idempotency and concurrency
   * deduplication), and dispatches meaningful notifications on state transitions.
   */
  async runAndPersistDiagnostics(
    auth: AuthenticatedUserContext,
    deviceId: string,
    input?: {
      runType?: 'MANUAL' | 'AUTOMATED' | 'SUPPORT_EXPORT';
      idempotencyKey?: string;
      nowMs?: number;
    }
  ): Promise<DeviceFullDiagnosticsSnapshotDto> {
    const runType = input?.runType ?? 'MANUAL';
    const flightKey = `${auth.userId}:${deviceId}:${runType}:${input?.idempotencyKey ?? ''}`;
    const existingFlight = inFlightDiagnosticRuns.get(flightKey);
    if (existingFlight) {
      return existingFlight;
    }

    const work = (async () => {
      const admin = createSupabaseAdminClient();
      const nowMs = input?.nowMs ?? Date.now();

      // Check idempotency key first before running checks
      if (input?.idempotencyKey) {
        const { data: existingRun } = await admin
          .from('device_diagnostic_runs')
          .select('id')
          .eq('owner_id', auth.userId)
          .eq('idempotency_key', input.idempotencyKey)
          .maybeSingle();
        if (existingRun) {
          const snap = await this.evaluateDeviceDiagnostics(auth, deviceId, { nowMs });
          return { ...snap, latestRunId: String(existingRun.id) };
        }
      }

      // Check previous completed run for honest transition detection (never fire recovery falsely)
      let prevOverallStatus: DiagnosticStatus | null = null;
      try {
        const { data: prevRun } = await admin
          .from('device_diagnostic_runs')
          .select('overall_status')
          .eq('device_id', deviceId)
          .eq('owner_id', auth.userId)
          .order('completed_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (prevRun?.overall_status) {
          prevOverallStatus = prevRun.overall_status as DiagnosticStatus;
        }
      } catch {
        // Non-fatal
      }

      const startedIso = new Date(nowMs).toISOString();
      const snapshot = await this.evaluateDeviceDiagnostics(auth, deviceId, { nowMs });
      const completedIso = snapshot.lastCheckedAt;

      const { data: insertedRun } = await admin
        .from('device_diagnostic_runs')
        .insert({
          owner_id: auth.userId,
          device_id: deviceId,
          run_type: runType,
          overall_status: snapshot.overallStatus,
          started_at: startedIso,
          completed_at: completedIso,
          diagnostic_version: DIAGNOSTIC_VERSION,
          ...(input?.idempotencyKey ? { idempotency_key: input.idempotencyKey } : {}),
          diagnostic_summary: {
            partialChecksFailed: snapshot.partialChecksFailed,
            findingsCount: snapshot.findings.length,
            criticalCount: snapshot.findings.filter((f) => f.status === 'CRITICAL').length,
            warningOrDegradedCount: snapshot.findings.filter(
              (f) => f.status === 'WARNING' || f.status === 'DEGRADED'
            ).length,
          },
        })
        .select('id')
        .maybeSingle();

      const runId = insertedRun?.id ? String(insertedRun.id) : null;
      if (runId && snapshot.findings.length > 0) {
        try {
          await admin.from('device_diagnostic_findings').insert(
            snapshot.findings.map((f) => ({
              diagnostic_run_id: runId,
              owner_id: auth.userId,
              category: f.category,
              status: f.status,
              finding_code: f.findingCode,
              title: f.title,
              explanation: f.explanation,
              source_service: f.sourceService,
              source_event_reference: f.sourceEventReference,
              data_freshness: f.dataFreshness,
              recommended_action: f.recommendedAction,
              user_action_permitted: f.userActionPermitted,
              professional_inspection_required: f.professionalInspectionRequired,
              last_checked_at: f.lastCheckedAt,
            }))
          );
        } catch {
          // Non-fatal if findings insert unavailable in older schemas
        }
      }

      await this.dispatchMeaningfulDiagnosticNotifications(
        auth.userId,
        snapshot,
        prevOverallStatus,
        runId,
        nowMs
      );

      return { ...snapshot, latestRunId: runId };
    })();

    inFlightDiagnosticRuns.set(flightKey, work);
    try {
      return await work;
    } finally {
      inFlightDiagnosticRuns.delete(flightKey);
    }
  },

  async dispatchMeaningfulDiagnosticNotifications(
    ownerId: string,
    snapshot: DeviceFullDiagnosticsSnapshotDto,
    prevOverallStatus: DiagnosticStatus | null,
    runId: string | null,
    nowMs: number
  ): Promise<void> {
    const sourceSuffix = runId ?? snapshot.lastCheckedAt.slice(0, 16);

    if (snapshot.safetyAndFaults.requiresPhysicalInspection) {
      await notificationDispatcherService
        .dispatch({
          userId: ownerId,
          deviceId: snapshot.deviceId,
          deviceName: snapshot.deviceName,
          eventType: 'diagnostic_inspection_required',
          sourceEventId: `diag_inspect_${snapshot.deviceId}_${sourceSuffix}`,
          message:
            snapshot.safetyAndFaults.safetyLockReason ??
            'Critical protection fault detected; physical hardware inspection is required.',
        })
        .catch(() => undefined);
    } else if (snapshot.overallStatus === 'CRITICAL') {
      await notificationDispatcherService
        .dispatch({
          userId: ownerId,
          deviceId: snapshot.deviceId,
          deviceName: snapshot.deviceName,
          eventType: 'diagnostic_critical_fault',
          sourceEventId: `diag_crit_${snapshot.deviceId}_${sourceSuffix}`,
          message: snapshot.findings[0]?.explanation ?? 'Critical device diagnostic issue detected.',
        })
        .catch(() => undefined);
    }

    const lastHbMs = snapshot.connectivity.lastHeartbeatAt
      ? new Date(snapshot.connectivity.lastHeartbeatAt).getTime()
      : 0;
    if (
      snapshot.connectivity.connectionStatus === 'offline' &&
      (!lastHbMs || nowMs - lastHbMs >= OFFLINE_EXTENDED_THRESHOLD_MS)
    ) {
      await notificationDispatcherService
        .dispatch({
          userId: ownerId,
          deviceId: snapshot.deviceId,
          deviceName: snapshot.deviceName,
          eventType: 'device_offline_extended',
          sourceEventId: `diag_offline_ext_${snapshot.deviceId}_${snapshot.connectivity.lastHeartbeatAt ?? 'none'}`,
          message: `${snapshot.deviceName} has remained offline past the diagnostic threshold.`,
        })
        .catch(() => undefined);
    }

    if (snapshot.telemetry.freshness === 'UNAVAILABLE') {
      await notificationDispatcherService
        .dispatch({
          userId: ownerId,
          deviceId: snapshot.deviceId,
          deviceName: snapshot.deviceName,
          eventType: 'diagnostic_telemetry_unavailable',
          sourceEventId: `diag_tel_unavail_${snapshot.deviceId}_${sourceSuffix}`,
          message: `Verified electrical telemetry is unavailable for ${snapshot.deviceName}.`,
        })
        .catch(() => undefined);
    }

    if (snapshot.chargingOperation.commandTimeoutCount >= 2) {
      await notificationDispatcherService
        .dispatch({
          userId: ownerId,
          deviceId: snapshot.deviceId,
          deviceName: snapshot.deviceName,
          eventType: 'diagnostic_command_failures_repeated',
          sourceEventId: `diag_cmd_rep_${snapshot.deviceId}_${snapshot.chargingOperation.commandTimeoutCount}`,
          message: `${snapshot.chargingOperation.commandTimeoutCount} recent charging command timeouts detected on ${snapshot.deviceName}.`,
        })
        .catch(() => undefined);
    }

    // Only notify recovery when transitioning away from a real persisted CRITICAL run and safety gates actually pass
    if (
      prevOverallStatus === 'CRITICAL' &&
      snapshot.overallStatus !== 'CRITICAL' &&
      snapshot.safetyAndFaults.recoveryEligible &&
      !snapshot.safetyAndFaults.safetyLocked &&
      snapshot.safetyAndFaults.activeCriticalFaultCount === 0
    ) {
      await notificationDispatcherService
        .dispatch({
          userId: ownerId,
          deviceId: snapshot.deviceId,
          deviceName: snapshot.deviceName,
          eventType: 'diagnostic_recovery_ready',
          sourceEventId: `diag_rec_ready_${snapshot.deviceId}_${sourceSuffix}`,
          message: `Safety and diagnostic conditions recovered cleanly on ${snapshot.deviceName}.`,
        })
        .catch(() => undefined);
    }
  },

  async listDiagnosticHistory(
    auth: AuthenticatedUserContext,
    deviceId: string,
    query: Record<string, unknown>
  ): Promise<{
    items: DiagnosticRunSummaryDto[];
    page: number;
    limit: number;
    total: number | null;
  }> {
    const { page, limit, from, to } = parsePagination(query);
    const { data, count, error } = await auth.supabase
      .from('device_diagnostic_runs')
      .select('*', { count: 'exact' })
      .eq('device_id', deviceId)
      .eq('owner_id', auth.userId)
      .order('completed_at', { ascending: false })
      .range(from, to);

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to query diagnostic run history.');
    }

    const items: DiagnosticRunSummaryDto[] = (data ?? []).map((row) => {
      const r = row as Record<string, unknown>;
      const summary =
        r.diagnostic_summary && typeof r.diagnostic_summary === 'object'
          ? (r.diagnostic_summary as Record<string, unknown>)
          : {};
      return {
        id: String(r.id),
        deviceId: String(r.device_id),
        runType: (r.run_type as DiagnosticRunSummaryDto['runType']) ?? 'MANUAL',
        overallStatus: (r.overall_status as DiagnosticStatus) ?? 'UNKNOWN',
        startedAt: String(r.started_at),
        completedAt: String(r.completed_at),
        diagnosticVersion: String(r.diagnostic_version ?? DIAGNOSTIC_VERSION),
        partialChecksFailed: asStringArray(summary.partialChecksFailed),
        findingsCount: Number(summary.findingsCount ?? 0),
        criticalCount: Number(summary.criticalCount ?? 0),
        warningOrDegradedCount: Number(summary.warningOrDegradedCount ?? 0),
      };
    });

    return { items, page, limit, total: count ?? null };
  },

  async listDiagnosticRunFindings(
    auth: AuthenticatedUserContext,
    deviceId: string,
    runId: string
  ): Promise<DiagnosticFindingDto[]> {
    const { data: runRow } = await auth.supabase
      .from('device_diagnostic_runs')
      .select('id')
      .eq('id', runId)
      .eq('device_id', deviceId)
      .eq('owner_id', auth.userId)
      .maybeSingle();

    if (!runRow) {
      throw new ApiError(404, 'DIAGNOSTIC_RUN_NOT_FOUND', 'Diagnostic run not found for this device.');
    }

    const { data, error } = await auth.supabase
      .from('device_diagnostic_findings')
      .select('*')
      .eq('diagnostic_run_id', runId)
      .eq('owner_id', auth.userId);

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to retrieve diagnostic run findings.');
    }

    return (data ?? []).map((row) => {
      const f = row as Record<string, unknown>;
      return {
        id: String(f.id),
        category: f.category as DiagnosticCategory,
        status: f.status as DiagnosticStatus,
        findingCode: String(f.finding_code),
        title: String(f.title),
        explanation: String(f.explanation),
        sourceService: String(f.source_service),
        sourceEventReference: (f.source_event_reference as string | null) ?? null,
        dataFreshness: (f.data_freshness as DiagnosticDataFreshness) ?? 'FRESH',
        recommendedAction: String(f.recommended_action),
        userActionPermitted: Boolean(f.user_action_permitted),
        professionalInspectionRequired: Boolean(f.professional_inspection_required),
        lastCheckedAt: String(f.last_checked_at),
      };
    });
  },

  async getDiagnosticTimeline(
    auth: AuthenticatedUserContext,
    deviceId: string,
    query: Record<string, unknown>
  ): Promise<{
    items: DiagnosticTimelineEventDto[];
    page: number;
    limit: number;
    total: number | null;
    unavailableSources: string[];
  }> {
    const { page, limit, from, to } = parsePagination(query);
    const admin = createSupabaseAdminClient();
    const unavailableSources: string[] = [];

    const [deviceCheck, evtRows, faultRows, cmdRows, otaRows] = await Promise.all([
      auth.supabase
        .from('devices')
        .select('id')
        .eq('id', deviceId)
        .eq('owner_id', auth.userId)
        .is('deleted_at', null)
        .maybeSingle(),
      safeSettled('device_events', unavailableSources, async () => {
        const { data, error } = await admin
          .from('device_events')
          .select('*')
          .eq('device_id', deviceId)
          .order('occurred_at', { ascending: false })
          .limit(30);
        if (error) throw error;
        return (data as Array<Record<string, unknown>> | null) ?? [];
      }, []),
      safeSettled('device_faults', unavailableSources, async () => {
        const { data, error } = await admin
          .from('device_faults')
          .select('*')
          .eq('device_id', deviceId)
          .eq('owner_id', auth.userId)
          .order('detected_at', { ascending: false })
          .limit(20);
        if (error) throw error;
        return (data as Array<Record<string, unknown>> | null) ?? [];
      }, []),
      safeSettled('device_commands', unavailableSources, async () => {
        const { data, error } = await admin
          .from('device_commands')
          .select('*')
          .eq('device_id', deviceId)
          .eq('owner_id', auth.userId)
          .order('created_at', { ascending: false })
          .limit(20);
        if (error) throw error;
        return (data as Array<Record<string, unknown>> | null) ?? [];
      }, []),
      safeSettled('firmware_update_jobs', unavailableSources, async () => {
        const { data, error } = await admin
          .from('firmware_update_jobs')
          .select('*')
          .eq('device_id', deviceId)
          .order('created_at', { ascending: false })
          .limit(10);
        if (error) throw error;
        return (data as Array<Record<string, unknown>> | null) ?? [];
      }, []),
    ]);

    if (!deviceCheck.data) {
      throw new ApiError(404, 'DEVICE_NOT_FOUND', 'Device not found for your account.');
    }

    const events: DiagnosticTimelineEventDto[] = [];
    const seenSourceIds = new Set<string>();
    const pushDedup = (item: DiagnosticTimelineEventDto) => {
      if (seenSourceIds.has(item.sourceEventId)) return;
      seenSourceIds.add(item.sourceEventId);
      events.push(item);
    };

    for (const row of evtRows) {
      const id = String(row.id ?? `${row.event_type}_${row.occurred_at}`);
      const evType = String(row.event_type ?? 'device_event');
      const dedupKey = row.source_event_id ? String(row.source_event_id) : `dev_evt_${id}`;
      pushDedup({
        id,
        sourceEventId: dedupKey,
        source: String(row.event_source ?? 'device_events'),
        eventType: evType,
        category: evType.includes('telemetry') ? 'TELEMETRY' : 'CONNECTIVITY',
        severity:
          evType.includes('offline') || evType.includes('fail') || evType.includes('missed')
            ? 'WARNING'
            : 'INFORMATIONAL',
        summary: `Event: ${evType.replace(/_/g, ' ')}`,
        occurredAt: String(row.occurred_at ?? row.created_at),
      });
    }

    for (const f of faultRows) {
      const id = String(f.id);
      const sev = String(f.severity ?? 'warning') === 'critical' ? 'CRITICAL' : 'WARNING';
      pushDedup({
        id: `fault_${id}`,
        sourceEventId: f.source_event_id ? String(f.source_event_id) : `fault_${id}`,
        source: 'device_faults',
        eventType: `fault_${String(f.fault_code ?? 'UNKNOWN').toLowerCase()}`,
        category: 'SAFETY_FAULT',
        severity: sev,
        summary: `${String(f.fault_code)}: ${String(f.description ?? f.status)}`,
        occurredAt: String(f.detected_at),
      });
    }

    for (const c of cmdRows) {
      const id = String(c.id);
      const st = String(c.command_status ?? 'PENDING');
      pushDedup({
        id: `cmd_${id}`,
        sourceEventId: `cmd_${String(c.command_identifier ?? id)}`,
        source: 'device_commands',
        eventType: `command_${String(c.command_type ?? 'CMD').toLowerCase()}_${st.toLowerCase()}`,
        category: 'CHARGING_OPERATION',
        severity: st === 'FAILED' || st === 'EXPIRED' || st === 'TIMED_OUT' ? 'WARNING' : 'INFORMATIONAL',
        summary: `Command ${String(c.command_type)} -> ${st}`,
        occurredAt: String(c.created_at ?? c.issued_at),
      });
    }

    for (const j of otaRows) {
      const id = String(j.id);
      const st = String(j.status ?? 'pending');
      pushDedup({
        id: `ota_${id}`,
        sourceEventId: `ota_${id}_${st}`,
        source: 'firmware_update_jobs',
        eventType: `ota_${st}`,
        category: 'FIRMWARE_OTA',
        severity: st === 'failed' || st === 'rollback_required' ? 'WARNING' : 'INFORMATIONAL',
        summary: `Firmware OTA to ${String(j.target_version ?? 'unknown')}: ${st}`,
        occurredAt: String(j.updated_at ?? j.created_at),
      });
    }

    events.sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime());

    return {
      items: events.slice(from, to + 1),
      page,
      limit,
      total: events.length,
      unavailableSources,
    };
  },

  async recordTroubleshootingAction(
    auth: AuthenticatedUserContext,
    deviceId: string,
    input: {
      findingCode: string;
      actionKey: string;
      selectedRecommendation: string;
      userConfirmed?: boolean;
      diagnosticRunId?: string | null;
    }
  ): Promise<DeviceTroubleshootingEventDto> {
    const snapshot = await this.evaluateDeviceDiagnostics(auth, deviceId);
    const check = deviceTroubleshootingService.validateSafeActionRequest({
      actionKey: input.actionKey,
      userConfirmed: input.userConfirmed,
      safetyLocked: snapshot.safetyAndFaults.safetyLocked,
      requiresPhysicalInspection: snapshot.safetyAndFaults.requiresPhysicalInspection,
    });

    const admin = createSupabaseAdminClient();
    const { data, error } = await admin
      .from('device_troubleshooting_events')
      .insert({
        owner_id: auth.userId,
        device_id: deviceId,
        diagnostic_run_id: input.diagnosticRunId ?? snapshot.latestRunId ?? null,
        finding_code: input.findingCode,
        action_key: input.actionKey.trim().toUpperCase(),
        selected_recommendation: input.selectedRecommendation,
        user_confirmed: Boolean(input.userConfirmed),
        action_result: check.actionResult,
        result_detail: check.detail,
      })
      .select('*')
      .single();

    if (error || !data) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to record troubleshooting event.');
    }

    if (!check.permitted) {
      throw new ApiError(
        check.actionResult === 'BLOCKED_BY_SAFETY' ? 423 : 403,
        check.actionResult,
        check.detail
      );
    }

    const r = data as Record<string, unknown>;
    return {
      id: String(r.id),
      deviceId: String(r.device_id),
      diagnosticRunId: (r.diagnostic_run_id as string | null) ?? null,
      findingCode: String(r.finding_code),
      actionKey: String(r.action_key),
      selectedRecommendation: String(r.selected_recommendation),
      userConfirmed: Boolean(r.user_confirmed),
      actionResult: r.action_result as DeviceTroubleshootingEventDto['actionResult'],
      resultDetail: (r.result_detail as string | null) ?? null,
      createdAt: String(r.created_at),
    };
  },
};
