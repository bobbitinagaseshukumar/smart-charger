import { z } from 'zod';
import type {
  CapabilityTrustSource,
  CapabilityVerificationStatus,
  ChargingProtocolFamily,
  ChargingProtocolId,
  DeviceProtocolCapabilityDto,
  DeviceProtocolCompatibilityOverviewDto,
  ProtocolCapabilityStatus,
  ProtocolCompatibilityMatrixRowDto,
  ProtocolFallbackEventDto,
  ProtocolRegistryEntryDto,
  ProtocolSelectionEventDto,
  UsbPdNegotiationState,
} from '@smart-switch/shared-types';
import { createSupabaseAdminClient } from '../../../config/supabase.js';
import { ApiError } from '../../../utils/ApiError.js';
import { parsePagination } from '../../../utils/pagination.js';
import type { AuthenticatedUserContext } from '../../../types/express.js';
import { notificationDispatcherService } from '../../notifications/services/notification-dispatcher.service.js';
import { safetyPolicyService } from '../../monitoring/services/safety-policy.service.js';
import { deviceCommandDeliveryService } from './device-command-delivery.service.js';
import { usbPdNegotiationService } from './usb-pd-negotiation.service.js';

export const CHARGING_PROTOCOL_REGISTRY: ReadonlyArray<ProtocolRegistryEntryDto> = [
  // A. USB Power Delivery family
  {
    protocolId: 'USB_PD_3_1_EPR',
    displayName: 'USB Power Delivery 3.1 EPR',
    protocolFamily: 'USB_PD',
    protocolVersion: '3.1 EPR',
    vendorOrOrg: 'USB-IF',
    protocolCategory: 'standard',
    detectionSupportedByDefault: true,
    negotiationSupportedByDefault: true,
    requiresHardwareIc: 'USB-PD 3.1 EPR controller + 48V buck-boost stage',
    requiresFirmwareFeature: 'pd_3_1_epr',
    voltageRangeV: [28, 48],
    currentRangeA: [0.1, 5],
    powerRangeW: [100.1, 240],
    requiredCableRating: 'Verified 5A 50V e-marked EPR USB-C cable',
    requiredDeviceSupport: 'Target must negotiate EPR_Mode + EPR PDOs',
  },
  {
    protocolId: 'USB_PD_AVS',
    displayName: 'USB PD 3.1 Adjustable Voltage Supply (AVS)',
    protocolFamily: 'USB_PD',
    protocolVersion: '3.1 AVS',
    vendorOrOrg: 'USB-IF',
    protocolCategory: 'programmable',
    detectionSupportedByDefault: false,
    negotiationSupportedByDefault: false,
    requiresHardwareIc: 'USB-PD 3.1 EPR AVS controller + fine DAC regulation',
    requiresFirmwareFeature: 'pd_avs',
    voltageRangeV: [15, 48],
    currentRangeA: [0.1, 5],
    powerRangeW: [15, 240],
    requiredCableRating: 'Verified 5A EPR USB-C cable',
    requiredDeviceSupport: 'Target must explicitly advertise EPR AVS APDO',
  },
  {
    protocolId: 'USB_PD_3_1',
    displayName: 'USB Power Delivery 3.1 (SPR)',
    protocolFamily: 'USB_PD',
    protocolVersion: '3.1 SPR',
    vendorOrOrg: 'USB-IF',
    protocolCategory: 'standard',
    detectionSupportedByDefault: true,
    negotiationSupportedByDefault: true,
    requiresHardwareIc: 'USB-PD 3.1 controller',
    requiresFirmwareFeature: 'pd_3_1_spr',
    voltageRangeV: [5, 20],
    currentRangeA: [0.1, 5],
    powerRangeW: [5, 100],
    requiredCableRating: 'Verified 5A e-marked cable above 60W; 3A standard <=60W',
    requiredDeviceSupport: 'USB-PD 3.1 sink PDOs',
  },
  {
    protocolId: 'USB_PD_PPS',
    displayName: 'USB PD Programmable Power Supply (PPS)',
    protocolFamily: 'USB_PD',
    protocolVersion: '3.0 PPS',
    vendorOrOrg: 'USB-IF',
    protocolCategory: 'programmable',
    detectionSupportedByDefault: true,
    negotiationSupportedByDefault: true,
    requiresHardwareIc: 'Programmable buck-boost USB-PD PPS controller',
    requiresFirmwareFeature: 'pd_pps',
    voltageRangeV: [3.3, 21],
    currentRangeA: [0.1, 5],
    powerRangeW: [5, 100],
    requiredCableRating: 'Verified 5A e-marked cable above 3A',
    requiredDeviceSupport: 'Sink must advertise APDO support',
  },
  {
    protocolId: 'USB_PD_3_0',
    displayName: 'USB Power Delivery 3.0',
    protocolFamily: 'USB_PD',
    protocolVersion: '3.0',
    vendorOrOrg: 'USB-IF',
    protocolCategory: 'standard',
    detectionSupportedByDefault: true,
    negotiationSupportedByDefault: true,
    requiresHardwareIc: 'USB-PD 3.0 CC transceiver & controller',
    requiresFirmwareFeature: 'pd_3_0',
    voltageRangeV: [5, 20],
    currentRangeA: [0.1, 5],
    powerRangeW: [5, 100],
    requiredCableRating: '3A up to 60W; verified 5A e-marker above 60W',
    requiredDeviceSupport: 'USB-PD 3.0 sink capabilities',
  },
  {
    protocolId: 'USB_PD_2_0',
    displayName: 'USB Power Delivery 2.0',
    protocolFamily: 'USB_PD',
    protocolVersion: '2.0',
    vendorOrOrg: 'USB-IF',
    protocolCategory: 'standard',
    detectionSupportedByDefault: true,
    negotiationSupportedByDefault: true,
    requiresHardwareIc: 'USB-PD 2.0 CC transceiver & controller',
    requiresFirmwareFeature: 'pd_2_0',
    voltageRangeV: [5, 20],
    currentRangeA: [0.1, 5],
    powerRangeW: [5, 100],
    requiredCableRating: '3A up to 60W; verified 5A e-marker above 60W',
    requiredDeviceSupport: 'USB-PD 2.0 sink PDOs',
  },
  // B. USB Legacy & Type-C Advertisement family
  {
    protocolId: 'USB_TYPE_C_3A',
    displayName: 'USB Type-C Current (5V / 3.0A)',
    protocolFamily: 'USB_LEGACY',
    protocolVersion: 'Type-C 1.4 (Rp 10kΩ)',
    vendorOrOrg: 'USB-IF',
    protocolCategory: 'legacy',
    detectionSupportedByDefault: true,
    negotiationSupportedByDefault: false,
    requiresHardwareIc: 'USB-C CC Rp current advertisement',
    requiresFirmwareFeature: 'typec_rp_3a',
    voltageRangeV: [4.75, 5.25],
    currentRangeA: [0.1, 3],
    powerRangeW: [0.5, 15],
    requiredCableRating: 'Standard USB-C 3A cable',
    requiredDeviceSupport: 'USB-C sink Rp sensing',
  },
  {
    protocolId: 'USB_TYPE_C_1_5A',
    displayName: 'USB Type-C Current (5V / 1.5A)',
    protocolFamily: 'USB_LEGACY',
    protocolVersion: 'Type-C 1.4 (Rp 22kΩ)',
    vendorOrOrg: 'USB-IF',
    protocolCategory: 'legacy',
    detectionSupportedByDefault: true,
    negotiationSupportedByDefault: false,
    requiresHardwareIc: 'USB-C CC Rp current advertisement',
    requiresFirmwareFeature: 'typec_rp_1_5a',
    voltageRangeV: [4.75, 5.25],
    currentRangeA: [0.1, 1.5],
    powerRangeW: [0.5, 7.5],
    requiredCableRating: 'Standard USB-C cable',
    requiredDeviceSupport: 'USB-C sink Rp sensing',
  },
  {
    protocolId: 'USB_BC_1_2_DCP',
    displayName: 'USB BC 1.2 Dedicated Charging Port (DCP)',
    protocolFamily: 'USB_LEGACY',
    protocolVersion: 'BC 1.2',
    vendorOrOrg: 'USB-IF',
    protocolCategory: 'legacy',
    detectionSupportedByDefault: true,
    negotiationSupportedByDefault: false,
    requiresHardwareIc: 'D+/D- short BC 1.2 detection switch',
    requiresFirmwareFeature: 'bc_1_2',
    voltageRangeV: [4.75, 5.25],
    currentRangeA: [0.1, 1.5],
    powerRangeW: [0.5, 7.5],
    requiredCableRating: 'Standard USB D+/D- data-line capable cable',
    requiredDeviceSupport: 'BC 1.2 D+/D- sink',
  },
  {
    protocolId: 'USB_BC_1_2_CDP',
    displayName: 'USB BC 1.2 Charging Downstream Port (CDP)',
    protocolFamily: 'USB_LEGACY',
    protocolVersion: 'BC 1.2',
    vendorOrOrg: 'USB-IF',
    protocolCategory: 'legacy',
    detectionSupportedByDefault: true,
    negotiationSupportedByDefault: false,
    requiresHardwareIc: 'BC 1.2 CDP handshake IC',
    requiresFirmwareFeature: 'bc_1_2',
    voltageRangeV: [4.75, 5.25],
    currentRangeA: [0.1, 1.5],
    powerRangeW: [0.5, 7.5],
    requiredCableRating: 'Standard USB cable',
    requiredDeviceSupport: 'BC 1.2 CDP sink',
  },
  {
    protocolId: 'USB_BC_1_2_SDP',
    displayName: 'USB BC 1.2 Standard Downstream Port (SDP)',
    protocolFamily: 'USB_LEGACY',
    protocolVersion: 'BC 1.2 / USB 2.0',
    vendorOrOrg: 'USB-IF',
    protocolCategory: 'legacy',
    detectionSupportedByDefault: true,
    negotiationSupportedByDefault: false,
    requiresHardwareIc: 'Standard 5V VBUS supply',
    requiresFirmwareFeature: 'usb_5v_default',
    voltageRangeV: [4.75, 5.25],
    currentRangeA: [0.1, 0.9],
    powerRangeW: [0.5, 4.5],
    requiredCableRating: 'Any compliant USB cable',
    requiredDeviceSupport: 'Any USB 5V sink',
  },
  {
    protocolId: 'USB_TYPE_C_DEFAULT',
    displayName: 'USB Type-C Safe Default (5V / 900mA–1.5A)',
    protocolFamily: 'USB_LEGACY',
    protocolVersion: 'Default',
    vendorOrOrg: 'USB-IF',
    protocolCategory: 'legacy',
    detectionSupportedByDefault: true,
    negotiationSupportedByDefault: false,
    requiresHardwareIc: '5V safe rail + current limiter',
    requiresFirmwareFeature: 'usb_5v_default',
    voltageRangeV: [4.75, 5.25],
    currentRangeA: [0.1, 1.5],
    powerRangeW: [0.5, 7.5],
    requiredCableRating: 'Any compliant USB cable',
    requiredDeviceSupport: 'Universal 5V fallback',
  },
  // C. Proprietary Protocols (Supported ONLY when dedicated hardware IC + firmware integration verify it)
  {
    protocolId: 'QUALCOMM_QC_5',
    displayName: 'Qualcomm Quick Charge 5',
    protocolFamily: 'PROPRIETARY',
    protocolVersion: 'QC 5',
    vendorOrOrg: 'Qualcomm',
    protocolCategory: 'proprietary',
    detectionSupportedByDefault: false,
    negotiationSupportedByDefault: false,
    requiresHardwareIc: 'Licensed QC5 PD/PPS controller IC',
    requiresFirmwareFeature: 'proprietary_qc5',
    voltageRangeV: [3.3, 20],
    currentRangeA: [0.1, 5],
    powerRangeW: [10, 100],
    requiredCableRating: 'Verified 5A e-marked cable for >60W',
    requiredDeviceSupport: 'Snapdragon / QC5 certified sink',
  },
  {
    protocolId: 'QUALCOMM_QC_4_PLUS',
    displayName: 'Qualcomm Quick Charge 4 / 4+',
    protocolFamily: 'PROPRIETARY',
    protocolVersion: 'QC 4+',
    vendorOrOrg: 'Qualcomm',
    protocolCategory: 'proprietary',
    detectionSupportedByDefault: false,
    negotiationSupportedByDefault: false,
    requiresHardwareIc: 'QC4+ compatible controller IC',
    requiresFirmwareFeature: 'proprietary_qc4',
    voltageRangeV: [3.3, 20],
    currentRangeA: [0.1, 3],
    powerRangeW: [10, 45],
    requiredCableRating: '3A USB-C cable',
    requiredDeviceSupport: 'QC4+ certified sink',
  },
  {
    protocolId: 'QUALCOMM_QC_3_0',
    displayName: 'Qualcomm Quick Charge 3.0',
    protocolFamily: 'PROPRIETARY',
    protocolVersion: 'QC 3.0',
    vendorOrOrg: 'Qualcomm',
    protocolCategory: 'proprietary',
    detectionSupportedByDefault: false,
    negotiationSupportedByDefault: false,
    requiresHardwareIc: 'D+/D- INOV QC3.0 hardware controller IC',
    requiresFirmwareFeature: 'proprietary_qc3',
    voltageRangeV: [3.6, 20],
    currentRangeA: [0.1, 3],
    powerRangeW: [5, 27],
    requiredCableRating: 'D+/D- data-line USB cable',
    requiredDeviceSupport: 'QC 3.0 sink',
  },
  {
    protocolId: 'QUALCOMM_QC_2_0',
    displayName: 'Qualcomm Quick Charge 2.0',
    protocolFamily: 'PROPRIETARY',
    protocolVersion: 'QC 2.0',
    vendorOrOrg: 'Qualcomm',
    protocolCategory: 'proprietary',
    detectionSupportedByDefault: false,
    negotiationSupportedByDefault: false,
    requiresHardwareIc: 'D+/D- HVDCP QC2.0 IC',
    requiresFirmwareFeature: 'proprietary_qc2',
    voltageRangeV: [5, 12],
    currentRangeA: [0.1, 2],
    powerRangeW: [5, 18],
    requiredCableRating: 'D+/D- USB cable',
    requiredDeviceSupport: 'QC 2.0 sink',
  },
  {
    protocolId: 'SAMSUNG_AFC',
    displayName: 'Samsung Adaptive Fast Charging (AFC)',
    protocolFamily: 'PROPRIETARY',
    protocolVersion: 'AFC',
    vendorOrOrg: 'Samsung',
    protocolCategory: 'proprietary',
    detectionSupportedByDefault: false,
    negotiationSupportedByDefault: false,
    requiresHardwareIc: 'Dedicated AFC D+/D- negotiation IC',
    requiresFirmwareFeature: 'proprietary_afc',
    voltageRangeV: [5, 9],
    currentRangeA: [0.1, 2],
    powerRangeW: [5, 18],
    requiredCableRating: 'D+/D- USB cable',
    requiredDeviceSupport: 'Samsung AFC sink (Note: newer Galaxy models prefer USB-PD PPS)',
  },
  {
    protocolId: 'HUAWEI_SUPERCHARGE',
    displayName: 'Huawei SuperCharge (SCP/FCP)',
    protocolFamily: 'PROPRIETARY',
    protocolVersion: 'SCP',
    vendorOrOrg: 'Huawei',
    protocolCategory: 'proprietary',
    detectionSupportedByDefault: false,
    negotiationSupportedByDefault: false,
    requiresHardwareIc: 'Dedicated Huawei SCP PHY IC',
    requiresFirmwareFeature: 'proprietary_scp',
    voltageRangeV: [4.5, 20],
    currentRangeA: [0.1, 5],
    powerRangeW: [5, 66],
    requiredCableRating: 'Huawei 5A/6A e-marked cable',
    requiredDeviceSupport: 'Huawei SCP sink',
  },
  {
    protocolId: 'OPPO_SUPERVOOC',
    displayName: 'OPPO VOOC / SUPERVOOC',
    protocolFamily: 'PROPRIETARY',
    protocolVersion: 'SUPERVOOC',
    vendorOrOrg: 'OPPO',
    protocolCategory: 'proprietary',
    detectionSupportedByDefault: false,
    negotiationSupportedByDefault: false,
    requiresHardwareIc: 'Proprietary VOOC/SUPERVOOC MCU & dual-cell buck PHY',
    requiresFirmwareFeature: 'proprietary_supervooc',
    voltageRangeV: [5, 11],
    currentRangeA: [0.1, 7.3],
    powerRangeW: [10, 80],
    requiredCableRating: 'Proprietary high-current VOOC pinout cable',
    requiredDeviceSupport: 'OPPO SUPERVOOC certified device',
  },
  {
    protocolId: 'ONEPLUS_WARP',
    displayName: 'OnePlus Dash / Warp / SUPERVOOC',
    protocolFamily: 'PROPRIETARY',
    protocolVersion: 'Warp Charge',
    vendorOrOrg: 'OnePlus',
    protocolCategory: 'proprietary',
    detectionSupportedByDefault: false,
    negotiationSupportedByDefault: false,
    requiresHardwareIc: 'Proprietary Warp MCU & cable ID pin detection',
    requiresFirmwareFeature: 'proprietary_warp',
    voltageRangeV: [5, 11],
    currentRangeA: [0.1, 6.5],
    powerRangeW: [10, 65],
    requiredCableRating: 'OnePlus high-current cable with ID sensing',
    requiredDeviceSupport: 'OnePlus Warp sink',
  },
  {
    protocolId: 'XIAOMI_TURBO',
    displayName: 'Xiaomi Mi Turbo Charge / HyperCharge',
    protocolFamily: 'PROPRIETARY',
    protocolVersion: 'Mi Turbo',
    vendorOrOrg: 'Xiaomi',
    protocolCategory: 'proprietary',
    detectionSupportedByDefault: false,
    negotiationSupportedByDefault: false,
    requiresHardwareIc: 'Xiaomi proprietary CC/VDM handshake controller',
    requiresFirmwareFeature: 'proprietary_mi_turbo',
    voltageRangeV: [5, 20],
    currentRangeA: [0.1, 6],
    powerRangeW: [10, 120],
    requiredCableRating: 'Xiaomi certified high-current USB-C cable',
    requiredDeviceSupport: 'Xiaomi Turbo Charge sink',
  },
  {
    protocolId: 'PROPRIETARY_OTHER',
    displayName: 'Other Vendor-Specific Protocol',
    protocolFamily: 'PROPRIETARY',
    protocolVersion: 'Vendor',
    vendorOrOrg: 'Other',
    protocolCategory: 'proprietary',
    detectionSupportedByDefault: false,
    negotiationSupportedByDefault: false,
    requiresHardwareIc: 'Vendor-certified controller IC',
    requiresFirmwareFeature: 'proprietary_other',
    voltageRangeV: [5, 20],
    currentRangeA: [0.1, 5],
    powerRangeW: [5, 100],
    requiredCableRating: 'Vendor-certified cable',
    requiredDeviceSupport: 'Vendor-specific sink',
  },
];

const REGISTRY_MAP = new Map<ChargingProtocolId, ProtocolRegistryEntryDto>(
  CHARGING_PROTOCOL_REGISTRY.map((p) => [p.protocolId, p])
);

const SELECTION_PRIORITY: ReadonlyArray<ChargingProtocolId> = [
  'USB_PD_3_1_EPR',
  'USB_PD_AVS',
  'USB_PD_3_1',
  'USB_PD_PPS',
  'USB_PD_3_0',
  'USB_PD_2_0',
  'QUALCOMM_QC_5',
  'OPPO_SUPERVOOC',
  'ONEPLUS_WARP',
  'XIAOMI_TURBO',
  'HUAWEI_SUPERCHARGE',
  'QUALCOMM_QC_4_PLUS',
  'QUALCOMM_QC_3_0',
  'SAMSUNG_AFC',
  'QUALCOMM_QC_2_0',
  'USB_TYPE_C_3A',
  'USB_TYPE_C_1_5A',
  'USB_BC_1_2_CDP',
  'USB_BC_1_2_DCP',
  'USB_BC_1_2_SDP',
  'USB_TYPE_C_DEFAULT',
];

export const controllerProtocolEventSchema = z.object({
  event_id: z.string().trim().min(3).max(128),
  sequence_no: z.coerce.number().int().min(0),
  timestamp: z.string().datetime({ offset: true }),
  protocol_id: z.string().trim().min(3).max(64),
  event_type: z.enum([
    'CAPABILITY_REPORT',
    'DETECTION_RESULT',
    'NEGOTIATION_STARTED',
    'NEGOTIATION_COMPLETED',
    'NEGOTIATION_FAILED',
    'ACTIVE_PROTOCOL_CHANGED',
    'FALLBACK_INITIATED',
    'FALLBACK_COMPLETED',
    'CAPABILITY_LOST',
  ]),
  status: z.enum([
    'UNKNOWN',
    'REPORTED',
    'DETECTED',
    'VERIFIED',
    'AVAILABLE',
    'NEGOTIATING',
    'ACTIVE',
    'UNSUPPORTED',
    'DISABLED',
    'FAILED',
    'SAFETY_BLOCKED',
  ]),
  voltage_v: z.coerce.number().min(0).max(55).nullable().optional(),
  current_a: z.coerce.number().min(0).max(15).nullable().optional(),
  power_w: z.coerce.number().min(0).max(240).nullable().optional(),
  target_device_identity: z.string().trim().max(120).nullable().optional(),
  cable_rating_summary: z.string().trim().max(160).nullable().optional(),
  detection_source: z
    .enum(['hardware_measured', 'controller_reported', 'database_configured', 'unknown'])
    .optional(),
  error_reason: z.string().trim().max(300).nullable().optional(),
  retry_count: z.coerce.number().int().min(0).max(10).optional(),
});

function numOrNull(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function buildMatrixLabel(row: {
  supported: boolean;
  verified: boolean;
  status: ProtocolCapabilityStatus;
  safetyRestricted: boolean;
}): ProtocolCompatibilityMatrixRowDto['verificationLabel'] {
  if (row.safetyRestricted || row.status === 'SAFETY_BLOCKED') return 'Safety blocked';
  if (!row.supported || row.status === 'UNSUPPORTED' || row.status === 'DISABLED') return 'Unsupported';
  if (row.verified) return 'Verified';
  if (row.status === 'REPORTED' || row.status === 'DETECTED') return 'Reported';
  return 'Unverified';
}

export const chargingProtocolCompatibilityService = {
  getProtocolRegistry(): ProtocolRegistryEntryDto[] {
    return [...CHARGING_PROTOCOL_REGISTRY];
  },

  async evaluateCompatibility(input: {
    deviceId: string;
    requestedProtocolId?: string | null;
    requestedPowerW?: number | null;
    persistSnapshot?: boolean;
  }): Promise<DeviceProtocolCompatibilityOverviewDto> {
    const admin = createSupabaseAdminClient();
    const pdEval = await usbPdNegotiationService.evaluateDeviceCapabilities(input.deviceId);
    const { dev, capRow, cableRow, targetRow, activeContract, latestMeasuredPowerW, limitExplanation } =
      pdEval;

    const safety = await safetyPolicyService.evaluateDeviceSafetyGate({
      deviceId: input.deviceId,
      deviceRow: dev,
      triggerSource: 'overview',
    });

    const safeQ = async <T>(fn: () => Promise<T>, fallback: T): Promise<T> => {
      try {
        return await fn();
      } catch {
        return fallback;
      }
    };

    const persistedCaps = await safeQ(async () => {
      const r = await admin.from('device_protocol_capabilities').select('*').eq('device_id', input.deviceId);
      return (r?.data as Array<Record<string, unknown>> | null) ?? [];
    }, []);

    const capByProto = new Map<string, Record<string, unknown>>();
    for (const c of persistedCaps) {
      capByProto.set(String(c.protocol_id), c);
    }

    const connectedTargetIdentity = targetRow?.display_name
      ? `${String(targetRow.display_name)} (${String(targetRow.category ?? 'other')})`
      : dev.target_detected_identity
      ? String(dev.target_detected_identity)
      : 'UNKNOWN_DEVICE';

    const targetIsUnknown = connectedTargetIdentity === 'UNKNOWN_DEVICE';
    const targetCategory = targetRow?.category ? String(targetRow.category) : 'unknown';
    const cableVerifiedEmarker = Boolean(cableRow?.emarker_verified ?? dev.cable_emarker_verified);
    const cableKnown = Boolean(cableRow || dev.cable_max_power_w || cableVerifiedEmarker);
    const maxVerifiedPowerW = limitExplanation.isVerifiedCeiling
      ? limitExplanation.allowedPowerW
      : null;
    const conservativeAllowedW = safety.chargingAllowed
      ? targetIsUnknown
        ? Math.min(limitExplanation.allowedPowerW, 15)
        : !cableKnown
        ? Math.min(limitExplanation.allowedPowerW, 60)
        : limitExplanation.allowedPowerW
      : 0;
    const safetyRestricted = !safety.chargingAllowed || Boolean(dev.relay_state === 'FAULT');
    const pdGeneration = String(capRow?.usb_pd_generation ?? dev.usb_pd_generation ?? 'UNKNOWN');
    const negState = (dev.negotiation_state as UsbPdNegotiationState) ?? 'DISCONNECTED';

    const capabilities: DeviceProtocolCapabilityDto[] = CHARGING_PROTOCOL_REGISTRY.map((reg) => {
      const dbRow = capByProto.get(reg.protocolId);
      const trustSource = (
        (dbRow?.detection_source as CapabilityTrustSource | undefined) ??
        (capRow?.trust_source as CapabilityTrustSource | undefined) ??
        'unknown'
      );
      const isAuthenticSource =
        trustSource === 'hardware_measured' || trustSource === 'controller_reported';

      // Never allow DB-configured-only proprietary protocol claims to become VERIFIED!
      let status: ProtocolCapabilityStatus =
        (dbRow?.status as ProtocolCapabilityStatus | undefined) ?? 'UNKNOWN';
      let verificationStatus: CapabilityVerificationStatus =
        (dbRow?.verification_status as CapabilityVerificationStatus | undefined) ?? 'UNVERIFIED';
      const limitations: string[] = Array.isArray(dbRow?.limitations)
        ? dbRow.limitations.map(String)
        : [];
      let failureReason: string | null = (dbRow?.failure_reason as string | null) ?? null;

      // Derive standard USB-PD / Type-C awareness conservatively from verified PD evaluation
      if (!dbRow && reg.protocolFamily === 'USB_PD') {
        const pdSupported =
          (reg.protocolId === 'USB_PD_3_1_EPR' && pdGeneration === 'PD_3_1_EPR') ||
          (reg.protocolId === 'USB_PD_3_1' &&
            (pdGeneration === 'PD_3_1' || pdGeneration === 'PD_3_1_EPR')) ||
          (reg.protocolId === 'USB_PD_3_0' &&
            ['PD_3_0', 'PD_3_1', 'PD_3_1_EPR'].includes(pdGeneration)) ||
          (reg.protocolId === 'USB_PD_2_0' &&
            ['PD_2_0', 'PD_3_0', 'PD_3_1', 'PD_3_1_EPR'].includes(pdGeneration)) ||
          (reg.protocolId === 'USB_PD_PPS' &&
            Array.isArray(capRow?.supported_modes) &&
            capRow.supported_modes.includes('PPS_APDO'));

        if (pdSupported && isAuthenticSource && capRow?.verification_status === 'VERIFIED') {
          verificationStatus = 'VERIFIED';
          status =
            activeContract?.isActive &&
            ((reg.protocolId === 'USB_PD_3_1_EPR' && activeContract.eprActive) ||
              (reg.protocolId === 'USB_PD_PPS' && activeContract.ppsActive) ||
              (reg.protocolId === 'USB_PD_3_0' && activeContract.pdGeneration === 'PD_3_0'))
              ? 'ACTIVE'
              : 'AVAILABLE';
        } else if (pdGeneration === 'UNKNOWN' || !isAuthenticSource) {
          verificationStatus = 'UNVERIFIED';
          status = reg.protocolFamily === 'USB_PD' && dev.connector_type === 'USB_A' ? 'UNSUPPORTED' : 'UNKNOWN';
        } else {
          status = 'UNSUPPORTED';
          verificationStatus = 'REJECTED';
        }
      } else if (!dbRow && reg.protocolFamily === 'USB_LEGACY') {
        if (reg.protocolId === 'USB_TYPE_C_DEFAULT' || reg.protocolId === 'USB_BC_1_2_SDP') {
          status = 'AVAILABLE';
          verificationStatus = 'VERIFIED';
        } else if (dev.connector_type === 'USB_C' && reg.protocolId === 'USB_TYPE_C_3A') {
          status = maxVerifiedPowerW !== null ? 'VERIFIED' : 'AVAILABLE';
          verificationStatus = maxVerifiedPowerW !== null ? 'VERIFIED' : 'UNVERIFIED';
        }
      } else if (!dbRow && reg.protocolFamily === 'PROPRIETARY') {
        status = 'UNSUPPORTED';
        verificationStatus = 'UNVERIFIED';
        limitations.push('No dedicated controller IC or firmware support reported for this proprietary protocol.');
      }

      if (reg.protocolFamily === 'PROPRIETARY' && trustSource === 'database_configured') {
        verificationStatus = 'UNVERIFIED';
        if (status === 'VERIFIED' || status === 'ACTIVE') status = 'REPORTED';
        limitations.push('Database-configured proprietary declaration cannot be promoted to VERIFIED.');
      }

      // Enforce cable e-marker & EPR restrictions
      if (reg.protocolId === 'USB_PD_3_1_EPR' || reg.protocolId === 'USB_PD_AVS') {
        if (!cableVerifiedEmarker) {
          limitations.push('Requires verified 5A e-marked cable (currently missing/unverified).');
          if (status === 'AVAILABLE' || status === 'VERIFIED' || status === 'ACTIVE') {
            status = 'DISABLED';
          }
        }
        if (maxVerifiedPowerW !== null && maxVerifiedPowerW <= 100) {
          limitations.push(`7-component verified limit (${maxVerifiedPowerW}W) prevents >100W EPR.`);
          if (status === 'AVAILABLE' || status === 'VERIFIED' || status === 'ACTIVE') {
            status = 'DISABLED';
          }
        }
      }

      if (safetyRestricted && (status === 'AVAILABLE' || status === 'VERIFIED' || status === 'ACTIVE')) {
        status = 'SAFETY_BLOCKED';
        failureReason = safety.blockReasons[0] ?? 'Blocked by active safety restriction.';
      }

      if (negState === 'DISCONNECTED' && status === 'ACTIVE') {
        status = 'AVAILABLE';
      }

      const regMaxP = reg.powerRangeW[1];
      const capMaxP =
        numOrNull(dbRow?.max_power_w) ??
        (verificationStatus === 'VERIFIED'
          ? Math.min(regMaxP, conservativeAllowedW || regMaxP)
          : null);

      return {
        protocolId: reg.protocolId,
        displayName: reg.displayName,
        protocolFamily: reg.protocolFamily,
        protocolVersion: reg.protocolVersion,
        vendorOrOrg: reg.vendorOrOrg,
        protocolCategory: reg.protocolCategory,
        detectionSupported: Boolean(dbRow?.detection_supported ?? reg.detectionSupportedByDefault),
        negotiationSupported: Boolean(dbRow?.negotiation_supported ?? reg.negotiationSupportedByDefault),
        requiresHardwareIc: reg.requiresHardwareIc,
        requiresFirmwareFeature: reg.requiresFirmwareFeature,
        minVoltageV: numOrNull(dbRow?.min_voltage_v) ?? reg.voltageRangeV[0],
        maxVoltageV: numOrNull(dbRow?.max_voltage_v) ?? reg.voltageRangeV[1],
        minCurrentA: numOrNull(dbRow?.min_current_a) ?? reg.currentRangeA[0],
        maxCurrentA: numOrNull(dbRow?.max_current_a) ?? reg.currentRangeA[1],
        minPowerW: numOrNull(dbRow?.min_power_w) ?? reg.powerRangeW[0],
        maxPowerW: capMaxP,
        requiredCableRating: reg.requiredCableRating,
        requiredDeviceSupport: reg.requiredDeviceSupport,
        status,
        verificationStatus,
        detectionSource: isAuthenticSource ? trustSource : trustSource,
        lastVerifiedAt: (dbRow?.last_verified_at as string | null) ?? null,
        limitations,
        failureReason,
        enabled: dbRow?.enabled !== false,
      };
    });

    // Determine safest eligible protocol via SELECTION_PRIORITY
    const isEligible = (c: DeviceProtocolCapabilityDto): boolean => {
      if (!c.enabled) return false;
      if (safetyRestricted) return false;
      if (negState === 'DISCONNECTED') return false;
      if (
        (negState === 'NEGOTIATION_FAILED' || negState === 'CONTRACT_LOST') &&
        c.protocolFamily === 'USB_PD'
      ) {
        return false;
      }
      if (c.verificationStatus !== 'VERIFIED') return false;
      if (c.status === 'UNSUPPORTED' || c.status === 'DISABLED' || c.status === 'FAILED' || c.status === 'SAFETY_BLOCKED') {
        return false;
      }
      if (targetIsUnknown && (c.maxPowerW ?? 0) > 15) return false;
      if (!cableVerifiedEmarker && (c.protocolId === 'USB_PD_3_1_EPR' || c.protocolId === 'USB_PD_AVS')) {
        return false;
      }
      if (!cableKnown && (c.maxPowerW ?? 0) > 60) return false;
      if ((c.protocolId === 'USB_PD_3_1_EPR' || c.protocolId === 'USB_PD_AVS') && !pdEval.activeContract?.eprActive && (maxVerifiedPowerW ?? 0) <= 100) {
        return false;
      }
      return true;
    };

    let selectedProtocolId: string = 'USB_TYPE_C_DEFAULT';
    let fallbackActive = false;
    let fallbackReason: string | null = null;

    if (safetyRestricted) {
      selectedProtocolId = 'SAFETY_BLOCKED';
      fallbackActive = true;
      fallbackReason = safety.blockReasons[0] ?? 'Safety lock active; all charging protocols blocked.';
    } else if (negState === 'DISCONNECTED') {
      selectedProtocolId = 'DISCONNECTED';
      fallbackActive = false;
      fallbackReason = 'Target device disconnected; no active charging protocol selected.';
    } else {
      const requested = input.requestedProtocolId ? String(input.requestedProtocolId).toUpperCase() : null;
      const requestedCap = requested ? capabilities.find((c) => c.protocolId === requested) : undefined;

      if (requested && (!requestedCap || !isEligible(requestedCap))) {
        fallbackActive = true;
        fallbackReason = requestedCap
          ? `Requested ${requested} unavailable/ineligible (${requestedCap.limitations[0] ?? requestedCap.failureReason ?? requestedCap.status}); selected verified fallback.`
          : `Requested protocol ${requested} is unrecognized or unsupported; fell back safely.`;
      } else if (requestedCap && isEligible(requestedCap)) {
        selectedProtocolId = requestedCap.protocolId;
      }

      if (!requested || fallbackActive) {
        for (const pid of SELECTION_PRIORITY) {
          const cand = capabilities.find((c) => c.protocolId === pid);
          if (cand && isEligible(cand)) {
            selectedProtocolId = cand.protocolId;
            break;
          }
        }
      }

      if (
        !fallbackActive &&
        (negState === 'NEGOTIATION_FAILED' || negState === 'CONTRACT_LOST' || targetIsUnknown || !cableKnown)
      ) {
        fallbackActive = true;
        fallbackReason =
          negState === 'NEGOTIATION_FAILED' || negState === 'CONTRACT_LOST'
            ? `USB-PD negotiation is ${negState}; operating safely under ${selectedProtocolId}.`
            : targetIsUnknown
            ? 'Target device identity unknown; holding conservative verified charging limits.'
            : 'Cable capability unknown; restricted to conservative non-EPR limits.';
      }
    }

    const activeCap = capabilities.find((c) => c.status === 'ACTIVE');
    const activeProtocolId: ChargingProtocolId | null =
      safetyRestricted || negState === 'DISCONNECTED'
        ? null
        : activeCap?.protocolId ??
          (dev.active_protocol_id && REGISTRY_MAP.has(dev.active_protocol_id as ChargingProtocolId)
            ? (dev.active_protocol_id as ChargingProtocolId)
            : null);

    const matrix: ProtocolCompatibilityMatrixRowDto[] = capabilities.map((c) => {
      const reg = REGISTRY_MAP.get(c.protocolId)!;
      const supported =
        c.status !== 'UNSUPPORTED' && c.status !== 'DISABLED' && c.status !== 'UNKNOWN';
      const detected =
        c.status === 'DETECTED' ||
        c.status === 'VERIFIED' ||
        c.status === 'ACTIVE' ||
        c.status === 'AVAILABLE';
      const verified =
        c.verificationStatus === 'VERIFIED' &&
        c.status !== 'DISABLED' &&
        c.status !== 'UNSUPPORTED';
      const incomp =
        c.failureReason ??
        c.limitations[0] ??
        (!verified ? 'Protocol capability has not been verified by controller hardware.' : null);

      return {
        protocolId: c.protocolId,
        displayName: c.displayName,
        protocolFamily: c.protocolFamily,
        supported,
        detected,
        verified,
        status: c.status,
        verificationLabel: buildMatrixLabel({
          supported,
          verified,
          status: c.status,
          safetyRestricted,
        }),
        requiredHardware: reg.requiresHardwareIc,
        requiredFirmware: reg.requiresFirmwareFeature,
        cableRequirements: reg.requiredCableRating,
        targetRequirements: reg.requiredDeviceSupport,
        maxVerifiedPowerW:
          verified && c.maxPowerW !== null ? Math.min(c.maxPowerW, conservativeAllowedW || c.maxPowerW) : null,
        incompatibilityReason: incomp,
        fallbackRecommendation:
          incomp && selectedProtocolId !== 'SAFETY_BLOCKED' && selectedProtocolId !== 'DISCONNECTED'
            ? `Safe fallback: ${selectedProtocolId}`
            : null,
      };
    });

    const selectedEntry = REGISTRY_MAP.get(selectedProtocolId as ChargingProtocolId);
    const overview: DeviceProtocolCompatibilityOverviewDto = {
      deviceId: input.deviceId,
      deviceName: String(dev.device_name),
      connectedTargetIdentity,
      targetCategory,
      requestedProtocolId: input.requestedProtocolId ?? null,
      advertisedProtocols: capabilities
        .filter((c) => c.status === 'REPORTED' || c.status === 'DETECTED' || c.verificationStatus === 'VERIFIED')
        .map((c) => c.protocolId),
      detectedProtocols: capabilities
        .filter((c) => c.status === 'DETECTED' || c.status === 'ACTIVE')
        .map((c) => c.protocolId),
      verifiedProtocols: capabilities
        .filter((c) => c.verificationStatus === 'VERIFIED' && c.status !== 'UNSUPPORTED')
        .map((c) => c.protocolId),
      selectedProtocolId,
      selectedProtocolLabel: selectedEntry?.displayName ?? selectedProtocolId,
      activeProtocolId,
      negotiationState: negState,
      chargingMode: activeProtocolId
        ? `${activeProtocolId} (${latestMeasuredPowerW ?? conservativeAllowedW}W ceiling)`
        : fallbackActive
        ? `Fallback (${selectedProtocolId})`
        : selectedProtocolId,
      fallbackActive,
      fallbackReason,
      maxVerifiedPowerW,
      conservativeAllowedPowerW: conservativeAllowedW,
      hardwareMeasuredPowerW: latestMeasuredPowerW,
      safetyRestricted,
      safetyRestrictions: safety.blockReasons,
      cableSummary: cableVerifiedEmarker
        ? `Verified e-marker (${numOrNull(cableRow?.max_current_a) ?? 5}A)`
        : cableKnown
        ? 'Unverified / standard 3A cable (EPR disabled)'
        : 'Unknown cable capability (conservative limit active)',
      capabilities,
      compatibilityMatrix: matrix,
      disclaimer:
        'Listed protocols are verified only when authentic hardware/controller evidence confirms them. USB-PD support never implies proprietary fast charging.',
    };

    if (input.persistSnapshot) {
      try {
        await admin.from('device_protocol_compatibility_assessments').insert({
          device_id: input.deviceId,
          owner_id: dev.owner_id ? String(dev.owner_id) : null,
          target_profile_id: targetRow?.id ? String(targetRow.id) : null,
          target_identity: connectedTargetIdentity,
          selected_protocol_id: selectedProtocolId,
          active_protocol_id: activeProtocolId,
          max_verified_power_w: maxVerifiedPowerW,
          fallback_activated: fallbackActive,
          fallback_reason: fallbackReason,
          matrix,
        });
      } catch {
        // Non-blocking audit persistence
      }
    }

    return overview;
  },

  async getCompatibilityOverview(auth: AuthenticatedUserContext, deviceId: string) {
    const { data: dev } = await auth.supabase
      .from('devices')
      .select('id')
      .eq('id', deviceId)
      .eq('owner_id', auth.userId)
      .is('deleted_at', null)
      .maybeSingle();

    if (!dev) {
      throw new ApiError(404, 'NOT_FOUND', 'Device not found for your account.');
    }

    return this.evaluateCompatibility({ deviceId, persistSnapshot: false });
  },

  async requestProtocolSelection(
    auth: AuthenticatedUserContext,
    deviceId: string,
    input: { protocolId: string; requestedPowerW?: number }
  ) {
    const { data: dev } = await auth.supabase
      .from('devices')
      .select('id, owner_id, device_name')
      .eq('id', deviceId)
      .eq('owner_id', auth.userId)
      .is('deleted_at', null)
      .maybeSingle();

    if (!dev) {
      throw new ApiError(404, 'NOT_FOUND', 'Device not found for your account.');
    }

    const reqProto = input.protocolId.trim().toUpperCase();
    const overview = await this.evaluateCompatibility({
      deviceId,
      requestedProtocolId: reqProto,
      requestedPowerW: input.requestedPowerW,
      persistSnapshot: true,
    });

    const admin = createSupabaseAdminClient();
    const safetyBlocked = overview.safetyRestricted;

    if (safetyBlocked) {
      await notificationDispatcherService
        .dispatch({
          userId: auth.userId,
          deviceId,
          deviceName: String(dev.device_name),
          eventType: 'high_power_protocol_blocked',
          sourceEventId: `proto_blk_${deviceId}_${reqProto}`,
          message: overview.safetyRestrictions.join(' '),
        })
        .catch(() => undefined);

      throw new ApiError(
        423,
        'SAFETY_LOCKED',
        overview.safetyRestrictions.join(' ') || 'Safety restrictions block protocol selection.'
      );
    }

    if (overview.fallbackActive && overview.fallbackReason) {
      const reqReg = REGISTRY_MAP.get(reqProto as ChargingProtocolId);
      const isProprietary = reqReg?.protocolFamily === 'PROPRIETARY';
      try {
        await admin.from('device_protocol_fallback_events').insert({
          device_id: deviceId,
          owner_id: auth.userId,
          previous_protocol_id: reqProto,
          fallback_protocol_id: overview.selectedProtocolId,
          scenario: isProprietary ? 'PROPRIETARY_UNAVAILABLE' : 'PROTOCOL_INELIGIBLE',
          trigger_reason: overview.fallbackReason,
          final_result: 'FALLBACK_SELECTED',
          approved_power_w: overview.conservativeAllowedPowerW,
        });
      } catch {
        // Non-blocking audit
      }

      await notificationDispatcherService
        .dispatch({
          userId: auth.userId,
          deviceId,
          deviceName: String(dev.device_name),
          eventType: isProprietary ? 'proprietary_protocol_unavailable' : 'safe_fallback_activated',
          sourceEventId: `proto_fb_${deviceId}_${reqProto}_${overview.selectedProtocolId}`,
          message: overview.fallbackReason,
        })
        .catch(() => undefined);
    }

    try {
      await admin.from('device_protocol_selection_events').insert({
        device_id: deviceId,
        owner_id: auth.userId,
        requested_protocol_id: reqProto,
        selected_protocol_id: overview.selectedProtocolId,
        active_protocol_id: overview.activeProtocolId,
        approved_power_w: overview.conservativeAllowedPowerW,
        actor_type: 'owner',
        reason: overview.fallbackActive
          ? overview.fallbackReason ?? 'Fallback selected safely'
          : `Selected verified protocol ${overview.selectedProtocolId}`,
      });
    } catch {
      // Non-blocking audit
    }

    let commandDispatched = false;
    if (overview.selectedProtocolId !== 'DISCONNECTED') {
      try {
        const res = await deviceCommandDeliveryService.dispatchRemoteCommand({
          deviceId,
          ownerId: auth.userId,
          commandType: 'UPDATE_CONFIGURATION',
          payload: {
            action: 'SET_CHARGING_PROTOCOL',
            selectedProtocolId: overview.selectedProtocolId,
            approvedMaxPowerW: overview.conservativeAllowedPowerW,
          },
        });
        commandDispatched = res.status === 'SENT';
      } catch {
        commandDispatched = false;
      }
    }

    return {
      selectedProtocolId: overview.selectedProtocolId,
      fallbackActivated: overview.fallbackActive,
      fallbackReason: overview.fallbackReason,
      approvedPowerW: overview.conservativeAllowedPowerW,
      commandDispatched,
      overview,
    };
  },

  async listFallbackHistory(
    auth: AuthenticatedUserContext,
    deviceId: string,
    query: Record<string, unknown>
  ) {
    const { data: dev } = await auth.supabase
      .from('devices')
      .select('id')
      .eq('id', deviceId)
      .eq('owner_id', auth.userId)
      .maybeSingle();

    if (!dev) {
      throw new ApiError(404, 'NOT_FOUND', 'Device not found for your account.');
    }

    const { limit, from, to } = parsePagination(query);
    const admin = createSupabaseAdminClient();
    const [{ data: fallbacks, count }, { data: selections }] = await Promise.all([
      admin
        .from('device_protocol_fallback_events')
        .select('*', { count: 'exact' })
        .eq('device_id', deviceId)
        .order('created_at', { ascending: false })
        .range(from, to),
      admin
        .from('device_protocol_selection_events')
        .select('*')
        .eq('device_id', deviceId)
        .order('created_at', { ascending: false })
        .limit(limit),
    ]);

    return {
      items: (fallbacks ?? []).map((r) => ({
        id: String(r.id),
        deviceId: String(r.device_id),
        previousProtocolId: String(r.previous_protocol_id),
        fallbackProtocolId: String(r.fallback_protocol_id),
        scenario: String(r.scenario),
        triggerReason: String(r.trigger_reason),
        finalResult: String(r.final_result) as ProtocolFallbackEventDto['finalResult'],
        approvedPowerW: Number(r.approved_power_w ?? 0),
        createdAt: String(r.created_at),
      })),
      selectionEvents: (selections ?? []).map((s) => ({
        id: String(s.id),
        deviceId: String(s.device_id),
        requestedProtocolId: (s.requested_protocol_id as string | null) ?? null,
        selectedProtocolId: String(s.selected_protocol_id),
        activeProtocolId: (s.active_protocol_id as string | null) ?? null,
        approvedPowerW: Number(s.approved_power_w ?? 0),
        actorType: (s.actor_type as ProtocolSelectionEventDto['actorType']) ?? 'compatibility_engine',
        reason: String(s.reason),
        createdAt: String(s.created_at),
      })),
      total: count ?? null,
    };
  },

  /**
   * Processes authenticated hardware controller protocol capability, negotiation,
   * active-change, and fallback events. Rejects malformed, stale, and duplicate events.
   */
  async processControllerProtocolEvent(input: {
    deviceId: string;
    ownerId: string | null;
    rawPayload: Record<string, unknown>;
    authProvenance?: string;
    nowMs?: number;
  }) {
    const parsed = controllerProtocolEventSchema.parse(input.rawPayload);
    const protoKey = parsed.protocol_id.toUpperCase() as ChargingProtocolId;
    const reg = REGISTRY_MAP.get(protoKey);
    if (!reg) {
      throw new ApiError(400, 'UNKNOWN_PROTOCOL_ID', `Unrecognized protocol identifier: ${parsed.protocol_id}`);
    }

    const admin = createSupabaseAdminClient();
    const nowIso = new Date(input.nowMs ?? Date.now()).toISOString();
    const { data: dev } = await admin
      .from('devices')
      .select('id, owner_id, device_name, last_protocol_event_seq, negotiation_state, active_protocol_id')
      .eq('id', input.deviceId)
      .maybeSingle();

    if (!dev) {
      throw new ApiError(404, 'NOT_FOUND', 'Device not found.');
    }

    // Stale event sequence guard
    const lastSeq = numOrNull(dev.last_protocol_event_seq);
    if (lastSeq !== null && parsed.sequence_no <= lastSeq) {
      return { accepted: false as const, reason: 'STALE_PROTOCOL_EVENT' };
    }

    // Duplicate event_id guard
    const { data: existingObs } = await admin
      .from('device_protocol_observations')
      .select('id')
      .eq('device_id', input.deviceId)
      .eq('event_id', parsed.event_id)
      .maybeSingle();

    if (existingObs) {
      return { accepted: false as const, reason: 'DUPLICATE_PROTOCOL_EVENT' };
    }

    const provenance = input.authProvenance ?? 'hmac_device_gateway';
    const detectionSource: CapabilityTrustSource =
      parsed.detection_source ?? 'controller_reported';
    const verified =
      (detectionSource === 'hardware_measured' || detectionSource === 'controller_reported') &&
      (parsed.status === 'VERIFIED' || parsed.status === 'ACTIVE' || parsed.status === 'AVAILABLE');

    await admin.from('device_protocol_observations').insert({
      device_id: input.deviceId,
      owner_id: input.ownerId ?? dev.owner_id,
      event_id: parsed.event_id,
      sequence_no: parsed.sequence_no,
      protocol_id: protoKey,
      event_type: parsed.event_type,
      status: parsed.status,
      voltage_v: parsed.voltage_v ?? null,
      current_a: parsed.current_a ?? null,
      power_w: parsed.power_w ?? null,
      target_device_identity: parsed.target_device_identity ?? null,
      cable_rating_summary: parsed.cable_rating_summary ?? null,
      auth_provenance: provenance,
      payload: input.rawPayload,
      observed_at: parsed.timestamp,
    });

    // Update or create protocol capability row
    const { data: existingCap } = await admin
      .from('device_protocol_capabilities')
      .select('id')
      .eq('device_id', input.deviceId)
      .eq('protocol_id', protoKey)
      .maybeSingle();

    const capPatch = {
      protocol_family: reg.protocolFamily,
      protocol_version: reg.protocolVersion,
      vendor_or_org: reg.vendorOrOrg,
      protocol_category: reg.protocolCategory,
      detection_supported: true,
      negotiation_supported: reg.negotiationSupportedByDefault || parsed.event_type === 'NEGOTIATION_COMPLETED',
      max_voltage_v: parsed.voltage_v ?? reg.voltageRangeV[1],
      max_current_a: parsed.current_a ?? reg.currentRangeA[1],
      max_power_w: parsed.power_w ?? reg.powerRangeW[1],
      status: parsed.status,
      verification_status: verified ? 'VERIFIED' : parsed.status === 'FAILED' || parsed.status === 'UNSUPPORTED' ? 'REJECTED' : 'UNVERIFIED',
      detection_source: detectionSource,
      failure_reason: parsed.error_reason ?? null,
      last_verified_at: verified ? nowIso : null,
      updated_at: nowIso,
    };

    if (existingCap) {
      await admin.from('device_protocol_capabilities').update(capPatch).eq('id', existingCap.id);
    } else {
      await admin.from('device_protocol_capabilities').insert({
        device_id: input.deviceId,
        owner_id: input.ownerId ?? dev.owner_id,
        protocol_id: protoKey,
        ...capPatch,
      });
    }

    const nextActiveProtocol =
      parsed.event_type === 'ACTIVE_PROTOCOL_CHANGED' ||
      parsed.event_type === 'NEGOTIATION_COMPLETED' ||
      parsed.event_type === 'FALLBACK_COMPLETED'
        ? parsed.status === 'ACTIVE'
          ? protoKey
          : null
        : parsed.event_type === 'CAPABILITY_LOST' || parsed.event_type === 'NEGOTIATION_FAILED'
        ? null
        : (dev.active_protocol_id as string | null);

    await admin
      .from('devices')
      .update({
        last_protocol_event_seq: parsed.sequence_no,
        ...(parsed.target_device_identity !== undefined
          ? { target_detected_identity: parsed.target_device_identity }
          : {}),
        ...(nextActiveProtocol !== undefined ? { active_protocol_id: nextActiveProtocol } : {}),
      })
      .eq('id', input.deviceId);

    const effectiveOwnerId = input.ownerId ?? (dev.owner_id ? String(dev.owner_id) : null);

    // Handle fallback or notification triggers with strict deduplication
    if (parsed.event_type === 'FALLBACK_INITIATED' || parsed.event_type === 'FALLBACK_COMPLETED') {
      const prevProto = String(dev.active_protocol_id ?? protoKey);
      await admin.from('device_protocol_fallback_events').insert({
        device_id: input.deviceId,
        owner_id: effectiveOwnerId,
        event_id: parsed.event_id,
        previous_protocol_id: prevProto,
        fallback_protocol_id: protoKey,
        scenario: 'CONTROLLER_FALLBACK',
        trigger_reason: parsed.error_reason ?? 'Controller transitioned to safe fallback protocol.',
        final_result: parsed.event_type === 'FALLBACK_COMPLETED' ? 'FALLBACK_CONFIRMED' : 'FALLBACK_SELECTED',
        approved_power_w: parsed.power_w ?? 15,
      });

      if (effectiveOwnerId) {
        await notificationDispatcherService
          .dispatch({
            userId: effectiveOwnerId,
            deviceId: input.deviceId,
            deviceName: String(dev.device_name),
            eventType: 'safe_fallback_activated',
            sourceEventId: `ctrl_fb_${input.deviceId}_${protoKey}`,
            message: parsed.error_reason ?? `Controller fell back safely to ${protoKey}.`,
          })
          .catch(() => undefined);
      }
    } else if (parsed.event_type === 'NEGOTIATION_FAILED' && effectiveOwnerId) {
      await notificationDispatcherService
        .dispatch({
          userId: effectiveOwnerId,
          deviceId: input.deviceId,
          deviceName: String(dev.device_name),
          eventType: 'protocol_negotiation_failed',
          sourceEventId: `ctrl_neg_fail_${input.deviceId}_${protoKey}`,
          message: parsed.error_reason ?? `Controller failed negotiating ${protoKey}.`,
        })
        .catch(() => undefined);
    } else if (parsed.event_type === 'CAPABILITY_LOST' && effectiveOwnerId) {
      await notificationDispatcherService
        .dispatch({
          userId: effectiveOwnerId,
          deviceId: input.deviceId,
          deviceName: String(dev.device_name),
          eventType: 'protocol_capability_lost',
          sourceEventId: `ctrl_cap_lost_${input.deviceId}_${protoKey}`,
          message: parsed.error_reason ?? `Active protocol ${protoKey} capability lost.`,
        })
        .catch(() => undefined);
    }

    return {
      accepted: true as const,
      protocolId: protoKey,
      sequenceNo: parsed.sequence_no,
      activeProtocolId: nextActiveProtocol ?? null,
    };
  },
};
