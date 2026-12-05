import type {
  DeviceFullDiagnosticsSnapshotDto,
  DiagnosticCategory,
  DiagnosticFindingDto,
  DiagnosticStatus,
  TroubleshootingRecommendationDto,
} from '@smart-switch/shared-types';
import { ApiError } from '../../../utils/ApiError.js';

export const SAFE_TROUBLESHOOTING_ACTIONS = new Set([
  'REFRESH_DIAGNOSTICS',
  'RETRY_WIFI_PROVISIONING',
  'RETRY_BLE_PROVISIONING',
  'VIEW_CONNECTION_INFO',
  'VIEW_FAULT_DETAILS',
  'VIEW_COMMAND_HISTORY',
  'VIEW_FIRMWARE_VERSION',
  'REVIEW_FIRMWARE_UPDATES',
  'EXPORT_DIAGNOSTIC_REPORT',
  'OPEN_TROUBLESHOOTING_GUIDE',
  'CONTACT_SUPPORT',
  'REQUEST_SAFETY_RECOVERY',
]);

export const STATE_CHANGING_ACTIONS = new Set([
  'RETRY_WIFI_PROVISIONING',
  'RETRY_BLE_PROVISIONING',
  'REQUEST_SAFETY_RECOVERY',
]);

export const FORBIDDEN_UNSAFE_ACTIONS = new Set([
  'BYPASS_SAFETY_LOCK',
  'DELETE_FAULTS',
  'FORCE_RELAY_ON',
  'FORCE_HIGH_POWER_PD',
  'UNAUTHENTICATED_RESET',
  'CALIBRATE_SENSOR',
  'FORCE_ROLLBACK',
  'DISABLE_PROTECTION',
]);

export const PHYSICAL_SAFETY_DISCLAIMER =
  'Software diagnostics and troubleshooting assess cloud telemetry and controller communication only; they cannot certify physical electrical safety, relay contact state without hardware confirmation, sensor calibration, thermal cutoff operation, electrical isolation, or physical 240W capability.';

interface RuleContext {
  snapshot: Pick<
    DeviceFullDiagnosticsSnapshotDto,
    'deviceId' | 'connectivity' | 'telemetry' | 'chargingOperation' | 'safetyAndFaults' | 'usbPdCompatibility' | 'firmwareAndOta'
  >;
  finding: DiagnosticFindingDto;
}

type RecommendationRule = (ctx: RuleContext) => TroubleshootingRecommendationDto | null;

const SEVERITY_WEIGHT: Record<DiagnosticStatus, number> = {
  CRITICAL: 70,
  DEGRADED: 60,
  WARNING: 50,
  UNKNOWN: 40,
  INFORMATIONAL: 20,
  NOT_SUPPORTED: 15,
  HEALTHY: 10,
};

function makeAction(
  actionKey: string,
  label: string,
  requiresConfirmation = false,
  targetRoute?: string
) {
  return { actionKey, label, requiresConfirmation, ...(targetRoute ? { targetRoute } : {}) };
}

const RULES: Record<string, RecommendationRule> = {
  DEVICE_OFFLINE: ({ snapshot, finding }) => ({
    findingCode: finding.findingCode,
    category: 'CONNECTIVITY',
    severity: finding.status,
    title: 'Controller Offline or Missing Heartbeat',
    explanation:
      'The controller has not sent a recent authenticated heartbeat. The application cannot confirm the charger output physical state while offline.',
    steps: [
      'Verify AC mains power and indicator LEDs on the Smart Charger controller.',
      'Check that your local Wi-Fi router is online and within controller range.',
      'Retry Wi-Fi or Bluetooth provisioning if network credentials changed.',
      snapshot.connectivity.lastDisconnectReason
        ? `Review last reported disconnect reason: ${snapshot.connectivity.lastDisconnectReason}.`
        : 'Review recent disconnect events in the diagnostic timeline.',
    ],
    warnings: [
      'Do not assume the output port is physically de-energized while offline unless a hardware-confirmed POWER_OFF ACK was recorded.',
    ],
    safeActions: [
      makeAction('REFRESH_DIAGNOSTICS', 'Refresh Diagnostics'),
      makeAction('RETRY_WIFI_PROVISIONING', 'Retry Wi-Fi Provisioning', true),
      makeAction('RETRY_BLE_PROVISIONING', 'Retry Bluetooth Provisioning', true),
      makeAction('CONTACT_SUPPORT', 'Contact Support'),
    ],
    professionalInspectionRequired: false,
  }),

  HEARTBEAT_STALE: (ctx) => RULES.DEVICE_OFFLINE!(ctx),
  HEARTBEAT_MISSING: (ctx) => RULES.DEVICE_OFFLINE!(ctx),

  WEBSOCKET_DISCONNECTED: ({ finding }) => ({
    findingCode: finding.findingCode,
    category: 'CONNECTIVITY',
    severity: finding.status,
    title: 'Realtime WebSocket Channel Disconnected',
    explanation:
      'The controller currently lacks an active WebSocket control socket. Immediate cloud commands may fall back or expire under offline safety rules.',
    steps: [
      'Confirm Wi-Fi signal strength and outbound TLS/WSS connectivity on the router.',
      'Allow the controller to complete its normal reconnection cycle or refresh diagnostics.',
      'Export diagnostics before contacting support if disconnects recur.',
    ],
    warnings: [
      'Safety-sensitive POWER_ON commands do not queue indefinitely across disconnected sessions.',
    ],
    safeActions: [
      makeAction('REFRESH_DIAGNOSTICS', 'Refresh Diagnostics'),
      makeAction('VIEW_CONNECTION_INFO', 'Review Connection Info'),
      makeAction('EXPORT_DIAGNOSTIC_REPORT', 'Export Diagnostic Report'),
    ],
    professionalInspectionRequired: false,
  }),

  DEVICE_AUTH_FAILED: ({ finding }) => ({
    findingCode: finding.findingCode,
    category: 'AUTHENTICATION',
    severity: finding.status,
    title: 'Controller Authentication Failure',
    explanation:
      'One or more recent controller HMAC handshakes failed signature or clock-skew validation.',
    steps: [
      'Ensure controller time sync (NTP) is accurate and check device provisioning integrity.',
      'Review active device faults and security logs.',
      'Export the redacted diagnostic report and contact support if the controller rejects rotated credentials.',
    ],
    warnings: ['Unauthenticated or mis-signed controller sessions are blocked for safety.'],
    safeActions: [
      makeAction('VIEW_FAULT_DETAILS', 'View Security Fault Details'),
      makeAction('EXPORT_DIAGNOSTIC_REPORT', 'Export Diagnostic Report'),
      makeAction('CONTACT_SUPPORT', 'Contact Support'),
    ],
    professionalInspectionRequired: finding.professionalInspectionRequired,
  }),

  CREDENTIALS_REVOKED: ({ finding }) => ({
    findingCode: finding.findingCode,
    category: 'AUTHENTICATION',
    severity: finding.status,
    title: 'Device Credentials Revoked or Missing',
    explanation:
      'The controller credentials are revoked or absent, so cloud communication and remote control are disabled.',
    steps: [
      'Confirm device ownership status on your account.',
      'Use official owner re-pairing / provisioning flow if you intend to recommission this unit.',
    ],
    warnings: ['Application diagnostics cannot override revoked device credentials.'],
    safeActions: [
      makeAction('OPEN_TROUBLESHOOTING_GUIDE', 'Open Re-Pairing Guide'),
      makeAction('CONTACT_SUPPORT', 'Contact Support'),
    ],
    professionalInspectionRequired: false,
  }),

  TELEMETRY_STALE: ({ finding }) => ({
    findingCode: finding.findingCode,
    category: 'TELEMETRY',
    severity: finding.status,
    title: 'Electrical or Thermal Telemetry Is Stale or Unavailable',
    explanation:
      'Recent hardware voltage, current, or temperature measurements are unavailable or exceeded the freshness threshold.',
    steps: [
      'Check controller connectivity first and wait for a fresh hardware telemetry frame.',
      'Inspect controller-reported sensor error flags below.',
      'Pause high-power unsupervised loads if sensor reporting remains degraded.',
    ],
    warnings: [
      'Do not rely on outdated voltage, current, or temperature readings as proof of safe hardware operation.',
    ],
    safeActions: [
      makeAction('REFRESH_DIAGNOSTICS', 'Refresh Diagnostics'),
      makeAction('VIEW_FAULT_DETAILS', 'Review Sensor Faults'),
      makeAction('CONTACT_SUPPORT', 'Contact Support'),
    ],
    professionalInspectionRequired: false,
  }),

  TELEMETRY_UNAVAILABLE: (ctx) => RULES.TELEMETRY_STALE!(ctx),
  PARTIAL_TELEMETRY: (ctx) => RULES.TELEMETRY_STALE!(ctx),

  TELEMETRY_INVALID: ({ finding, snapshot }) => ({
    findingCode: finding.findingCode,
    category: 'TELEMETRY',
    severity: finding.status,
    title: 'Invalid or Out-of-Range Telemetry Frames Detected',
    explanation:
      finding.explanation,
    steps: [
      `Verify sensor integrity (${snapshot.telemetry.invalidMeasurementCount} invalid / ${snapshot.telemetry.outOfOrderFrameCount} out-of-order recent frame(s)).`,
      'Disconnect the load if readings behave erratically and unplug mains power.',
      'Export the diagnostic report for technical review.',
    ],
    warnings: ['Sensor calibration and analog integrity cannot be corrected in software.'],
    safeActions: [
      makeAction('EXPORT_DIAGNOSTIC_REPORT', 'Export Diagnostic Report'),
      makeAction('CONTACT_SUPPORT', 'Contact Support'),
    ],
    professionalInspectionRequired: finding.professionalInspectionRequired,
  }),

  TELEMETRY_OUT_OF_ORDER: (ctx) => RULES.TELEMETRY_INVALID!(ctx),

  TEMPERATURE_SENSOR_MISSING: ({ finding }) => ({
    findingCode: finding.findingCode,
    category: 'TELEMETRY',
    severity: finding.status,
    title: 'Temperature Sensor Reporting Unavailable',
    explanation:
      'Hardware temperature telemetry is currently missing, limiting software thermal monitoring visibility.',
    steps: [
      'Confirm controller firmware health and recent sensor status flags.',
      'Do not assume thermal headroom without physical hardware inspection.',
    ],
    warnings: ['Independent hardware thermal cutoffs remain responsible for physical thermal protection.'],
    safeActions: [
      makeAction('REFRESH_DIAGNOSTICS', 'Refresh Diagnostics'),
      makeAction('EXPORT_DIAGNOSTIC_REPORT', 'Export Diagnostic Report'),
      makeAction('CONTACT_SUPPORT', 'Contact Support'),
    ],
    professionalInspectionRequired: finding.professionalInspectionRequired,
  }),

  ENERGY_COUNTER_UNAVAILABLE: ({ finding }) => ({
    findingCode: finding.findingCode,
    category: 'TELEMETRY',
    severity: finding.status,
    title: 'Hardware Cumulative Energy Counter Unavailable',
    explanation:
      'The controller has not reported a cumulative hardware Wh register in recent telemetry.',
    steps: [
      'Use integrated power estimates cautiously where labeled ESTIMATED.',
      'Review controller firmware release notes for energy-register support.',
    ],
    warnings: ['Software never substitutes missing hardware counters with fabricated utility billing totals.'],
    safeActions: [
      makeAction('VIEW_FIRMWARE_VERSION', 'Check Firmware Version'),
      makeAction('OPEN_TROUBLESHOOTING_GUIDE', 'View Telemetry Documentation'),
    ],
    professionalInspectionRequired: false,
  }),

  COMMAND_FAILED: ({ finding, snapshot }) => ({
    findingCode: finding.findingCode,
    category: 'CHARGING_OPERATION',
    severity: finding.status,
    title: 'Charging Command Not Confirmed by Controller',
    explanation:
      'The requested charging command was not acknowledged as executed by the hardware controller.',
    steps: [
      `Inspect command ${snapshot.chargingOperation.lastCommandId ?? 'unknown'} (${snapshot.chargingOperation.lastCommandType ?? 'COMMAND'}) status: ${snapshot.chargingOperation.lastCommandStatus ?? 'UNKNOWN'}.`,
      snapshot.chargingOperation.lastCommandFailureReason
        ? `Recorded failure reason: ${snapshot.chargingOperation.lastCommandFailureReason}`
        : 'Confirm device connectivity, safety locks, and relay interlock conditions.',
      'Do not retry repeatedly while safety faults are active.',
    ],
    warnings: ['Unacknowledged POWER_ON or POWER_OFF commands never represent confirmed relay transitions.'],
    safeActions: [
      makeAction('VIEW_COMMAND_HISTORY', 'Review Command History'),
      makeAction('VIEW_FAULT_DETAILS', 'Check Active Faults'),
      makeAction('CONTACT_SUPPORT', 'Contact Support'),
    ],
    professionalInspectionRequired: finding.professionalInspectionRequired,
    commandContext: snapshot.chargingOperation.lastCommandId
      ? {
          commandId: snapshot.chargingOperation.lastCommandId,
          commandType: snapshot.chargingOperation.lastCommandType ?? 'UNKNOWN',
          issuedAt: snapshot.chargingOperation.lastCommandIssuedAt ?? finding.lastCheckedAt,
          status: snapshot.chargingOperation.lastCommandStatus ?? 'UNKNOWN',
          failureReason: snapshot.chargingOperation.lastCommandFailureReason,
          relayConfirmed: false,
        }
      : null,
  }),

  COMMAND_TIMEOUT: (ctx) => RULES.COMMAND_FAILED!(ctx),
  POWER_OFF_UNCONFIRMED: (ctx) => RULES.COMMAND_FAILED!(ctx),

  SAFETY_LOCK_ACTIVE: ({ finding, snapshot }) => ({
    findingCode: finding.findingCode,
    category: 'SAFETY_FAULT',
    severity: finding.status,
    title: snapshot.safetyAndFaults.requiresPhysicalInspection
      ? 'Safety Lock Active — Physical Inspection Required'
      : 'Charging Blocked by Active Safety Protection',
    explanation:
      snapshot.safetyAndFaults.safetyLockReason ??
      'The safety engine has locked charging activation following a protection or fault condition.',
    steps: [
      'Unplug USB-C cables and inspect charger, cable, connector, and target device for heat or physical damage.',
      snapshot.safetyAndFaults.requiresPhysicalInspection
        ? 'Physical hardware inspection is required before recovery may be requested.'
        : 'Resolve active fault conditions and review recovery eligibility requirements.',
      'Use the official Safety Recovery flow only after physical checks are complete.',
    ],
    warnings: [
      'Application-level safety lock bypass or fault deletion is strictly prohibited.',
    ],
    safeActions: [
      makeAction('VIEW_FAULT_DETAILS', 'View Fault & Safety Details', false, `/app/devices/${snapshot.deviceId}/safety`),
      ...(snapshot.safetyAndFaults.recoveryEligible
        ? [makeAction('REQUEST_SAFETY_RECOVERY', 'Review Safety Recovery', true, `/app/devices/${snapshot.deviceId}/safety`)]
        : []),
      makeAction('EXPORT_DIAGNOSTIC_REPORT', 'Export Redacted Report'),
      makeAction('CONTACT_SUPPORT', 'Escalate to Support'),
    ],
    professionalInspectionRequired: snapshot.safetyAndFaults.requiresPhysicalInspection,
  }),

  CRITICAL_ACTIVE_FAULT: (ctx) => RULES.SAFETY_LOCK_ACTIVE!(ctx),
  PHYSICAL_INSPECTION_REQUIRED: (ctx) => RULES.SAFETY_LOCK_ACTIVE!(ctx),

  PROTOCOL_UNSUPPORTED: ({ finding, snapshot }) => ({
    findingCode: finding.findingCode,
    category: 'USB_PD_COMPATIBILITY',
    severity: finding.status,
    title: 'USB-C Protocol or High-Power Capability Restricted',
    explanation:
      'The requested USB-C PD, EPR, or proprietary charging capability is unverified or restricted by lower verified hardware, cable, or device limits.',
    steps: [
      'Verify an authentic 5A/50V e-marked USB-C EPR cable if requesting >60W or >100W charging.',
      'Check verified protocol compatibility matrix for your connected device.',
      'Allow safe fallback charging at verified baseline limits.',
    ],
    warnings: [
      'Never force unsupported USB-PD EPR, PPS, or proprietary fast-charging modes.',
    ],
    safeActions: [
      makeAction('OPEN_TROUBLESHOOTING_GUIDE', 'Review Protocol Compatibility', false, `/app/devices/${snapshot.deviceId}/protocol-compatibility`),
      makeAction('EXPORT_DIAGNOSTIC_REPORT', 'Export Diagnostic Report'),
    ],
    professionalInspectionRequired: false,
    compatibilityContext: {
      reportedProtocol: snapshot.usbPdCompatibility.reportedProtocol,
      verifiedProtocol: snapshot.usbPdCompatibility.verifiedProtocol,
      maxVerifiedPowerW: snapshot.usbPdCompatibility.verifiedMaxPowerW,
      restrictionReason: snapshot.usbPdCompatibility.fallbackReason,
    },
  }),

  CABLE_OR_POWER_RESTRICTED: (ctx) => RULES.PROTOCOL_UNSUPPORTED!(ctx),

  OTA_FAILURE_OR_RECOVERY: ({ finding, snapshot }) => ({
    findingCode: finding.findingCode,
    category: 'FIRMWARE_OTA',
    severity: finding.status,
    title: 'Firmware Update Failure or Recovery State',
    explanation:
      snapshot.firmwareAndOta.latestOtaFailureReason ??
      'The firmware management engine reports an incomplete or recovery firmware state.',
    steps: [
      'Ensure output charging is OFF and mains power remains stable.',
      'Review signed firmware releases and supported OTA channels in the Firmware screen.',
      'Never perform unverified rollbacks outside the signed OTA pipeline.',
    ],
    warnings: ['Power-cycling mid-flash can trigger bootloader recovery mode.'],
    safeActions: [
      makeAction('REVIEW_FIRMWARE_UPDATES', 'Review Firmware & OTA', false, `/app/devices/${snapshot.deviceId}/firmware`),
      makeAction('EXPORT_DIAGNOSTIC_REPORT', 'Export Diagnostic Report'),
      makeAction('CONTACT_SUPPORT', 'Contact Support'),
    ],
    professionalInspectionRequired: finding.professionalInspectionRequired,
  }),
};

export const deviceTroubleshootingService = {
  buildRecommendations(
    snapshot: RuleContext['snapshot'],
    findings: DiagnosticFindingDto[]
  ): TroubleshootingRecommendationDto[] {
    const out: TroubleshootingRecommendationDto[] = [];
    const seenCodes = new Set<string>();
    const sorted = [...findings].sort(
      (a, b) => (SEVERITY_WEIGHT[b.status] ?? 0) - (SEVERITY_WEIGHT[a.status] ?? 0)
    );

    for (const finding of sorted) {
      if (finding.status === 'HEALTHY' || finding.status === 'INFORMATIONAL') continue;
      if (seenCodes.has(finding.findingCode)) continue;
      seenCodes.add(finding.findingCode);

      const rule = RULES[finding.findingCode];
      if (rule) {
        const rec = rule({ snapshot, finding });
        if (rec) out.push(rec);
        continue;
      }

      out.push({
        findingCode: finding.findingCode,
        category: finding.category as DiagnosticCategory,
        severity: finding.status,
        title: finding.title,
        explanation: finding.explanation,
        steps: [finding.recommendedAction],
        warnings: [PHYSICAL_SAFETY_DISCLAIMER],
        safeActions: [
          makeAction('REFRESH_DIAGNOSTICS', 'Refresh Diagnostics'),
          makeAction('EXPORT_DIAGNOSTIC_REPORT', 'Export Diagnostic Report'),
          makeAction('CONTACT_SUPPORT', 'Contact Support'),
        ],
        professionalInspectionRequired: finding.professionalInspectionRequired,
      });
    }

    return out;
  },

  validateSafeActionRequest(input: {
    actionKey: string;
    userConfirmed?: boolean;
    safetyLocked?: boolean;
    requiresPhysicalInspection?: boolean;
  }): {
    permitted: boolean;
    actionResult: 'INITIATED' | 'COMPLETED' | 'GUIDANCE_VIEWED' | 'BLOCKED_BY_SAFETY' | 'NOT_PERMITTED';
    detail: string;
  } {
    const key = input.actionKey.trim().toUpperCase();
    if (FORBIDDEN_UNSAFE_ACTIONS.has(key) || !SAFE_TROUBLESHOOTING_ACTIONS.has(key)) {
      return {
        permitted: false,
        actionResult: 'NOT_PERMITTED',
        detail: `Action "${key}" is not permitted because safety locks, physical inspections, and hardware protections cannot be bypassed in software.`,
      };
    }

    if (STATE_CHANGING_ACTIONS.has(key) && !input.userConfirmed) {
      throw new ApiError(
        400,
        'USER_CONFIRMATION_REQUIRED',
        `Troubleshooting action "${key}" requires explicit user confirmation.`
      );
    }

    if (
      key === 'REQUEST_SAFETY_RECOVERY' &&
      input.safetyLocked &&
      input.requiresPhysicalInspection
    ) {
      return {
        permitted: false,
        actionResult: 'BLOCKED_BY_SAFETY',
        detail:
          'Active critical fault requires physical hardware inspection through the authenticated Safety Recovery endpoint.',
      };
    }

    const isGuidance =
      key.startsWith('VIEW_') ||
      key === 'OPEN_TROUBLESHOOTING_GUIDE' ||
      key === 'EXPORT_DIAGNOSTIC_REPORT';

    return {
      permitted: true,
      actionResult: isGuidance ? 'GUIDANCE_VIEWED' : 'COMPLETED',
      detail: `Safe troubleshooting action "${key}" recorded cleanly.`,
    };
  },
};
