import type { DeviceFullDiagnosticsSnapshotDto } from '@smart-switch/shared-types';
import { createSupabaseAdminClient } from '../../../config/supabase.js';
import type { AuthenticatedUserContext } from '../../../types/express.js';
import { buildPdfReportBuffer } from '../../analytics/services/pdf-report.service.js';
import { deviceDiagnosticsService } from './device-diagnostics.service.js';
import { PHYSICAL_SAFETY_DISCLAIMER } from './device-troubleshooting.service.js';
import { operationalMetrics } from '../../../utils/operationalMetrics.js';

const CREDENTIAL_LEAK_PATTERN =
  /(BEGIN [A-Z ]*PRIVATE KEY|WIFI:S:|password\s*[:=]|otp\s*[:=]|service_role|bearer\s+|eyJ[A-Za-z0-9_-]{20,}|hmac[_-]?secret|signing[_-]?key)/i;
const REDACTED_KEYS =
  /(password|passphrase|token|secret|otp|wifi_password|apikey|api_key|authorization|auth_hash|hmac|signing_key|private_key)/i;

export function redactDiagnosticPayload<T>(input: T): T {
  if (Array.isArray(input)) {
    return input.map((item) => redactDiagnosticPayload(item)) as unknown as T;
  }
  if (input && typeof input === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
      if (REDACTED_KEYS.test(key)) {
        out[key] = '[REDACTED]';
      } else {
        out[key] = redactDiagnosticPayload(value);
      }
    }
    return out as T;
  }
  if (typeof input === 'string' && CREDENTIAL_LEAK_PATTERN.test(input)) {
    return '[REDACTED_SENSITIVE_MATERIAL]' as unknown as T;
  }
  return input;
}

function maskDisplayDeviceIdentifier(publicId: string): string {
  const trimmed = publicId.trim();
  if (trimmed.length <= 8) return trimmed;
  return `${trimmed.slice(0, 4)}***${trimmed.slice(-4)}`;
}

function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const redacted = redactDiagnosticPayload(raw);
  const safeFormula = /^[=+\-@\t\r]/.test(redacted) ? `'${redacted}` : redacted;
  if (safeFormula.includes(',') || safeFormula.includes('"') || safeFormula.includes('\n')) {
    return `"${safeFormula.replace(/"/g, '""')}"`;
  }
  return safeFormula;
}

export type DiagnosticExportResult =
  | {
      format: 'json';
      filename: string;
      report: Record<string, unknown>;
    }
  | {
      format: 'csv';
      filename: string;
      contentType: string;
      body: string;
    }
  | {
      format: 'pdf';
      filename: string;
      contentType: string;
      body: Buffer;
    };

export const deviceDiagnosticReportService = {
  async exportReport(
    auth: AuthenticatedUserContext,
    deviceId: string,
    format: 'json' | 'csv' | 'pdf' = 'json',
    nowMs = Date.now()
  ): Promise<DiagnosticExportResult> {
    const rawSnapshot = await deviceDiagnosticsService.evaluateDeviceDiagnostics(auth, deviceId, {
      nowMs,
    });
    const snapshot = redactDiagnosticPayload<DeviceFullDiagnosticsSnapshotDto>(rawSnapshot);
    const displayId = maskDisplayDeviceIdentifier(snapshot.publicDeviceId);
    const tsSlug = snapshot.lastCheckedAt.slice(0, 10);
    operationalMetrics.recordDiagnosticExport();

    try {
      const admin = createSupabaseAdminClient();
      await admin.from('security_audit_logs').insert({
        user_id: auth.userId,
        device_id: deviceId,
        action: 'DIAGNOSTIC_REPORT_EXPORTED',
        resource_type: 'device_diagnostics',
        resource_id: deviceId,
        result: 'success',
        metadata: {
          format,
          overallStatus: snapshot.overallStatus,
          findingsCount: snapshot.findings.length,
        },
      });
    } catch {
      // Non-fatal best-effort audit write
    }

    const basePayload = {
      reportVersion: '1.0.0',
      generatedAt: snapshot.lastCheckedAt,
      deviceId: snapshot.deviceId,
      deviceDisplayIdentifier: displayId,
      deviceName: snapshot.deviceName,
      deviceCategory: snapshot.deviceCategory,
      targetProfileName: snapshot.targetProfileName,
      firmwareVersion: snapshot.firmwareVersion,
      overallStatus: snapshot.overallStatus,
      partialChecksFailed: snapshot.partialChecksFailed,
      physicalSafetyDisclaimer: PHYSICAL_SAFETY_DISCLAIMER,
      redactionNotice:
        'Wi-Fi passwords, access tokens, device HMAC secrets, OTPs, private keys, and other users’ data are strictly excluded.',
      connectivity: snapshot.connectivity,
      telemetry: snapshot.telemetry,
      chargingOperation: snapshot.chargingOperation,
      safetyAndFaults: snapshot.safetyAndFaults,
      usbPdCompatibility: snapshot.usbPdCompatibility,
      firmwareAndOta: snapshot.firmwareAndOta,
      findings: snapshot.findings,
      recommendations: snapshot.recommendations,
    };

    if (format === 'csv') {
      const headers = [
        'Section',
        'Category',
        'Status',
        'CodeOrMetric',
        'TitleOrValue',
        'Freshness',
        'InspectionRequired',
        'DetailOrAction',
      ];
      const rows: unknown[][] = [
        [
          'Overview',
          'SUMMARY',
          snapshot.overallStatus,
          'DEVICE_DISPLAY_ID',
          displayId,
          snapshot.telemetry.freshness,
          snapshot.safetyAndFaults.requiresPhysicalInspection,
          PHYSICAL_SAFETY_DISCLAIMER,
        ],
        [
          'Connectivity',
          'CONNECTIVITY',
          snapshot.connectivity.connectionState,
          'LAST_HEARTBEAT',
          snapshot.connectivity.lastHeartbeatAt ?? 'UNAVAILABLE',
          snapshot.connectivity.lastHeartbeatAt ? 'RECORDED' : 'UNAVAILABLE',
          false,
          `Credential=${snapshot.connectivity.credentialStatus}; AuthFailures=${snapshot.connectivity.authFailureCount}`,
        ],
        [
          'Telemetry',
          'TELEMETRY',
          snapshot.telemetry.freshness,
          'MEASUREMENTS',
          `V=${snapshot.telemetry.voltageV ?? 'N/A'}; A=${snapshot.telemetry.currentA ?? 'N/A'}; W=${snapshot.telemetry.powerW ?? 'N/A'}`,
          snapshot.telemetry.freshness,
          false,
          `Provenance=${snapshot.telemetry.measurementProvenance}; Invalid=${snapshot.telemetry.invalidMeasurementCount}`,
        ],
        [
          'Safety',
          'SAFETY_FAULT',
          snapshot.safetyAndFaults.safetyLocked ? 'CRITICAL' : 'HEALTHY',
          'SAFETY_LOCK',
          String(snapshot.safetyAndFaults.safetyLocked),
          'FRESH',
          snapshot.safetyAndFaults.requiresPhysicalInspection,
          snapshot.safetyAndFaults.safetyLockReason ?? 'No active safety lock',
        ],
        ...snapshot.findings.map((f) => [
          'Finding',
          f.category,
          f.status,
          f.findingCode,
          f.title,
          f.dataFreshness,
          f.professionalInspectionRequired,
          `${f.explanation} -> ${f.recommendedAction}`,
        ]),
        ...snapshot.recommendations.map((r) => [
          'Recommendation',
          r.category,
          r.severity,
          r.findingCode,
          r.title,
          'CURRENT',
          r.professionalInspectionRequired,
          r.steps.join(' | '),
        ]),
      ];

      const csvBody = [
        headers.map(escapeCsvCell).join(','),
        ...rows.map((row) => row.map(escapeCsvCell).join(',')),
      ].join('\n');

      return {
        format: 'csv',
        filename: `smart-switch-diagnostics-${displayId}-${tsSlug}.csv`,
        contentType: 'text/csv; charset=utf-8',
        body: csvBody,
      };
    }

    if (format === 'pdf') {
      const pdfBuf = buildPdfReportBuffer({
        title: 'Device Diagnostic Report',
        generatedAt: snapshot.lastCheckedAt,
        timezone: 'UTC',
        userLabel: `Owner (${auth.userId.slice(0, 8)}...)`,
        dateRangeLabel: `Snapshot ${snapshot.lastCheckedAt}`,
        deviceLabel: `${snapshot.deviceName} (${displayId})`,
        summaryLines: [
          `Overall Status: ${snapshot.overallStatus} | Safety Locked: ${snapshot.safetyAndFaults.safetyLocked ? 'YES' : 'NO'}`,
          `Firmware: ${snapshot.firmwareVersion ?? 'Unavailable'} | Conn: ${snapshot.connectivity.connectionStatus} | Creds: ${snapshot.connectivity.credentialStatus}`,
          `Telemetry: ${snapshot.telemetry.freshness} (${snapshot.telemetry.measurementProvenance}) | V=${snapshot.telemetry.voltageV ?? 'N/A'} I=${snapshot.telemetry.currentA ?? 'N/A'}`,
          `USB-C PD: Reported=${snapshot.usbPdCompatibility.reportedProtocol ?? 'N/A'} Verified=${snapshot.usbPdCompatibility.verifiedProtocol ?? 'N/A'} Max=${snapshot.usbPdCompatibility.verifiedMaxPowerW ?? 'N/A'}W`,
          `Active Critical Faults: ${snapshot.safetyAndFaults.activeCriticalFaultCount} | Physical Inspection Req: ${snapshot.safetyAndFaults.requiresPhysicalInspection ? 'YES' : 'NO'}`,
          `OTA State: ${snapshot.firmwareAndOta.firmwareHealthState} | Findings: ${snapshot.findings.length}`,
        ],
        chartBars: [],
        tableHeaders: ['Category', 'Status', 'Code', 'Summary / Recommended Action'],
        tableRows: snapshot.findings.map((f) => [
          f.category,
          f.status,
          f.findingCode,
          `${f.title} (${f.dataFreshness})`,
        ]),
        disclaimer: PHYSICAL_SAFETY_DISCLAIMER,
      });

      return {
        format: 'pdf',
        filename: `smart-switch-diagnostics-${displayId}-${tsSlug}.pdf`,
        contentType: 'application/pdf',
        body: pdfBuf,
      };
    }

    return {
      format: 'json',
      filename: `smart-switch-diagnostics-${displayId}-${tsSlug}.json`,
      report: basePayload,
    };
  },
};
