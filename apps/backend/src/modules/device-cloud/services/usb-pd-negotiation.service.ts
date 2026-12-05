import type {
  CapabilityTrustSource,
  CapabilityVerificationStatus,
  DeviceUsbPdCapabilityOverviewDto,
  UsbPdComponentLimitDto,
  UsbPdContractDto,
  UsbPdGeneration,
  UsbPdNegotiationEventDto,
  UsbPdNegotiationState,
  UsbPdPdoDescriptor,
  UsbPdPowerLimitExplanationDto,
  UsbPdPowerMode,
} from '@smart-switch/shared-types';
import { createSupabaseAdminClient } from '../../../config/supabase.js';
import { ApiError } from '../../../utils/ApiError.js';
import { parsePagination } from '../../../utils/pagination.js';
import type { AuthenticatedUserContext } from '../../../types/express.js';
import { faultMonitorService } from '../../monitoring/services/fault-monitor.service.js';
import { safetyPolicyService } from '../../monitoring/services/safety-policy.service.js';
import { deviceCommandDeliveryService } from './device-command-delivery.service.js';

export const USB_PD_EPR_MAX_WATTS = 240;
export const USB_DEFAULT_BASELINE_WATTS = 15;
export const USB_STANDARD_CABLE_MAX_CURRENT_A = 3.0;
export const USB_STANDARD_CABLE_MAX_POWER_W = 60;

export const PD_ALLOWED_TRANSITIONS: Record<UsbPdNegotiationState, ReadonlyArray<UsbPdNegotiationState>> = {
  DISCONNECTED: ['DISCONNECTED', 'DISCOVERING_CAPABILITIES', 'SAFETY_RESTRICTED'],
  DISCOVERING_CAPABILITIES: [
    'DISCONNECTED',
    'DISCOVERING_CAPABILITIES',
    'CAPABILITIES_VALIDATED',
    'NEGOTIATION_FAILED',
    'SAFETY_RESTRICTED',
  ],
  CAPABILITIES_VALIDATED: [
    'DISCONNECTED',
    'DISCOVERING_CAPABILITIES',
    'NEGOTIATING',
    'NEGOTIATION_FAILED',
    'SAFETY_RESTRICTED',
  ],
  NEGOTIATING: [
    'DISCONNECTED',
    'CONTRACT_ESTABLISHED',
    'NEGOTIATION_FAILED',
    'CONTRACT_LOST',
    'SAFETY_RESTRICTED',
  ],
  CONTRACT_ESTABLISHED: [
    'DISCONNECTED',
    'DISCOVERING_CAPABILITIES',
    'NEGOTIATING',
    'PPS_ADJUSTING',
    'EPR_ENTERING',
    'CONTRACT_LOST',
    'SAFETY_RESTRICTED',
  ],
  PPS_ADJUSTING: [
    'DISCONNECTED',
    'CONTRACT_ESTABLISHED',
    'NEGOTIATION_FAILED',
    'CONTRACT_LOST',
    'SAFETY_RESTRICTED',
  ],
  EPR_ENTERING: [
    'DISCONNECTED',
    'EPR_ACTIVE',
    'CONTRACT_ESTABLISHED',
    'NEGOTIATION_FAILED',
    'CONTRACT_LOST',
    'SAFETY_RESTRICTED',
  ],
  EPR_ACTIVE: [
    'DISCONNECTED',
    'DISCOVERING_CAPABILITIES',
    'CONTRACT_ESTABLISHED',
    'CONTRACT_LOST',
    'SAFETY_RESTRICTED',
  ],
  NEGOTIATION_FAILED: [
    'DISCONNECTED',
    'DISCOVERING_CAPABILITIES',
    'CAPABILITIES_VALIDATED',
    'SAFETY_RESTRICTED',
  ],
  CONTRACT_LOST: [
    'DISCONNECTED',
    'DISCOVERING_CAPABILITIES',
    'CAPABILITIES_VALIDATED',
    'SAFETY_RESTRICTED',
  ],
  SAFETY_RESTRICTED: ['DISCONNECTED', 'DISCOVERING_CAPABILITIES', 'CONTRACT_LOST', 'SAFETY_RESTRICTED'],
};

export function canTransitionPdState(
  fromState: UsbPdNegotiationState,
  toState: UsbPdNegotiationState
): boolean {
  const allowed = PD_ALLOWED_TRANSITIONS[fromState];
  return Array.isArray(allowed) && allowed.includes(toState);
}

export function validatePdoDescriptor(pdo: UsbPdPdoDescriptor): { valid: boolean; reason?: string } {
  if (!Number.isInteger(pdo.index) || pdo.index < 1 || pdo.index > 20) {
    return { valid: false, reason: `Invalid PDO index (${String(pdo.index)}).` };
  }
  if (!Number.isFinite(pdo.maxCurrentA) || pdo.maxCurrentA <= 0 || pdo.maxCurrentA > 5.0) {
    return {
      valid: false,
      reason: `PDO #${pdo.index} current (${pdo.maxCurrentA}A) is outside valid 0..5.0A USB-PD limit.`,
    };
  }

  if (pdo.kind === 'PPS_APDO' || pdo.kind === 'EPR_AVS') {
    const minV = pdo.minVoltageV ?? 0;
    const maxV = pdo.maxVoltageV ?? 0;
    const maxPermittedV = pdo.kind === 'EPR_AVS' ? 48 : 21;
    if (
      !Number.isFinite(minV) ||
      !Number.isFinite(maxV) ||
      minV < 3.0 ||
      maxV > maxPermittedV ||
      minV >= maxV
    ) {
      return {
        valid: false,
        reason: `${pdo.kind} #${pdo.index} voltage range [${minV}V..${maxV}V] is malformed.`,
      };
    }
    const maxW = pdo.maxPowerW ?? maxV * pdo.maxCurrentA;
    if (!Number.isFinite(maxW) || maxW <= 0 || maxW > USB_PD_EPR_MAX_WATTS) {
      return {
        valid: false,
        reason: `${pdo.kind} #${pdo.index} power ${maxW}W exceeds 240W EPR limit.`,
      };
    }
    return { valid: true };
  }

  const v = pdo.voltageV ?? pdo.maxVoltageV ?? 0;
  const maxPermittedV = pdo.kind === 'EPR_FIXED_PDO' || pdo.isEpr ? 48 : 21;
  if (!Number.isFinite(v) || v < 4.5 || v > maxPermittedV) {
    return {
      valid: false,
      reason: `Fixed PDO #${pdo.index} voltage ${v}V is invalid for ${pdo.kind}.`,
    };
  }
  if (pdo.kind === 'FIXED_PDO' && v > 20.5 && !pdo.isEpr) {
    return {
      valid: false,
      reason: `Standard Fixed PDO #${pdo.index} (${v}V) cannot exceed 20V without EPR support.`,
    };
  }
  const computedW = v * pdo.maxCurrentA;
  if (computedW > USB_PD_EPR_MAX_WATTS + 0.01) {
    return {
      valid: false,
      reason: `PDO #${pdo.index} computed power (${computedW.toFixed(1)}W) exceeds 240W USB-PD 3.1 EPR envelope.`,
    };
  }
  return { valid: true };
}

export function validateCableCapability(input: {
  emarkerPresent?: boolean;
  emarkerVerified?: boolean;
  eprCapable?: boolean;
  maxVoltageV?: number | null;
  maxCurrentA?: number | null;
  maxPowerW?: number | null;
  trustSource?: CapabilityTrustSource;
}): {
  valid: boolean;
  emarkerVerified: boolean;
  eprAllowed: boolean;
  verifiedMaxCurrentA: number;
  verifiedMaxVoltageV: number;
  verifiedMaxPowerW: number;
  verificationStatus: CapabilityVerificationStatus;
  reason: string;
} {
  const source = input.trustSource ?? 'unknown';
  const hasAuthenticSource = source === 'hardware_measured' || source === 'controller_reported';
  const emarkerOk = Boolean(input.emarkerPresent && input.emarkerVerified && hasAuthenticSource);

  if (!emarkerOk) {
    const cappedPowerW =
      typeof input.maxPowerW === 'number' && Number.isFinite(input.maxPowerW) && input.maxPowerW > 0
        ? Math.min(input.maxPowerW, USB_STANDARD_CABLE_MAX_POWER_W)
        : USB_STANDARD_CABLE_MAX_POWER_W;
    return {
      valid: true,
      emarkerVerified: false,
      eprAllowed: false,
      verifiedMaxCurrentA: USB_STANDARD_CABLE_MAX_CURRENT_A,
      verifiedMaxVoltageV: 20,
      verifiedMaxPowerW: cappedPowerW,
      verificationStatus: hasAuthenticSource ? 'VERIFIED' : 'UNVERIFIED',
      reason:
        'Cable lacks verified e-marker evidence; conservatively capped at 3A / 20V (60W max) with EPR disabled.',
    };
  }

  const maxV = typeof input.maxVoltageV === 'number' && Number.isFinite(input.maxVoltageV) ? input.maxVoltageV : 20;
  const maxA = typeof input.maxCurrentA === 'number' && Number.isFinite(input.maxCurrentA) ? input.maxCurrentA : 3;

  if (maxV <= 0 || maxV > 50 || maxA <= 0 || maxA > 5.0) {
    return {
      valid: false,
      emarkerVerified: false,
      eprAllowed: false,
      verifiedMaxCurrentA: USB_STANDARD_CABLE_MAX_CURRENT_A,
      verifiedMaxVoltageV: 20,
      verifiedMaxPowerW: USB_STANDARD_CABLE_MAX_POWER_W,
      verificationStatus: 'REJECTED',
      reason: `Cable rating (${maxV}V / ${maxA}A) is outside valid USB-C e-marker bounds.`,
    };
  }

  const eprAllowed = Boolean(input.eprCapable && maxV >= 48 && maxA >= 5.0);
  const effectivePower = Math.min(maxV * maxA, USB_PD_EPR_MAX_WATTS);
  return {
    valid: true,
    emarkerVerified: true,
    eprAllowed,
    verifiedMaxCurrentA: maxA,
    verifiedMaxVoltageV: maxV,
    verifiedMaxPowerW: Number(effectivePower.toFixed(2)),
    verificationStatus: 'VERIFIED',
    reason: eprAllowed
      ? `Verified ${maxV}V / ${maxA}A EPR e-marked cable (${effectivePower}W).`
      : `Verified ${maxV}V / ${maxA}A e-marked cable (${effectivePower}W, SPR only).`,
  };
}

/**
 * Authoritative 7-component minimum power limit intersection:
 * P_allowed = min(P_supply, P_controller, P_power_stage, P_connector, P_cable, P_target, P_verified_firmware).
 * Never promotes unverified/unknown values to verified limits and falls back to 15W baseline when unverified.
 */
export function calculateAuthoritativePowerLimit(input: {
  components: UsbPdComponentLimitDto[];
  requestedPowerW?: number | null;
  safetyLocked?: boolean;
}): UsbPdPowerLimitExplanationDto {
  const verifiedValues: Array<{ component: string; powerW: number }> = [];
  const restrictionReasons: string[] = [];

  for (const c of input.components) {
    if (
      c.verificationStatus === 'VERIFIED' &&
      c.verifiedPowerW !== null &&
      Number.isFinite(c.verifiedPowerW) &&
      c.verifiedPowerW > 0
    ) {
      verifiedValues.push({ component: c.component, powerW: Math.min(c.verifiedPowerW, USB_PD_EPR_MAX_WATTS) });
    } else if (c.verificationStatus === 'REJECTED') {
      restrictionReasons.push(`${c.component} capability verification rejected (${c.notes ?? 'invalid rating'}).`);
    }
  }

  if (input.safetyLocked) {
    return {
      allowedPowerW: 0,
      isVerifiedCeiling: false,
      limitingComponent: 'safety_lock',
      decision: 'REJECTED',
      requestedPowerW: input.requestedPowerW ?? null,
      approvedPowerW: 0,
      explanation: 'Hardware safety lock is active; operating power restricted to 0W.',
      restrictionReasons: ['Hardware safety lock active.'],
      components: input.components,
    };
  }

  if (verifiedValues.length === 0) {
    const req = input.requestedPowerW ?? null;
    const approved = req !== null && req > 0 ? Math.min(req, USB_DEFAULT_BASELINE_WATTS) : USB_DEFAULT_BASELINE_WATTS;
    const decision =
      req !== null && req > USB_DEFAULT_BASELINE_WATTS
        ? 'REDUCED'
        : 'CONSERVATIVE_BASELINE';
    return {
      allowedPowerW: USB_DEFAULT_BASELINE_WATTS,
      isVerifiedCeiling: false,
      limitingComponent: 'conservative_baseline',
      decision,
      requestedPowerW: req,
      approvedPowerW: approved,
      explanation:
        'No verified component capability limits recorded; enforcing 15W conservative USB baseline (never assumes 240W).',
      restrictionReasons: [
        ...restrictionReasons,
        'Verified capabilities unavailable — restricted to 15W USB default baseline.',
      ],
      components: input.components,
    };
  }

  verifiedValues.sort((a, b) => a.powerW - b.powerW);
  const lowest = verifiedValues[0];
  const allowedPowerW = Number(lowest.powerW.toFixed(2));

  // If cable or target is unverified while supply/charger is higher, cap conservatively if unverified high wattage
  const req = input.requestedPowerW ?? null;
  if (req === null || req === undefined) {
    return {
      allowedPowerW,
      isVerifiedCeiling: true,
      limitingComponent: lowest.component,
      decision: 'ACCEPTED',
      requestedPowerW: null,
      approvedPowerW: allowedPowerW,
      explanation: `Authorized maximum ${allowedPowerW}W limited by verified ${lowest.component} capability.`,
      restrictionReasons,
      components: input.components,
    };
  }

  if (!Number.isFinite(req) || req <= 0) {
    return {
      allowedPowerW,
      isVerifiedCeiling: true,
      limitingComponent: lowest.component,
      decision: 'REJECTED',
      requestedPowerW: req,
      approvedPowerW: 0,
      explanation: 'Requested power target must be a positive finite wattage.',
      restrictionReasons: ['Invalid power target request.'],
      components: input.components,
    };
  }

  if (req > allowedPowerW) {
    return {
      allowedPowerW,
      isVerifiedCeiling: true,
      limitingComponent: lowest.component,
      decision: 'REDUCED',
      requestedPowerW: req,
      approvedPowerW: allowedPowerW,
      explanation: `Requested ${req}W exceeds verified ${lowest.component} ceiling (${allowedPowerW}W); reduced to ${allowedPowerW}W.`,
      restrictionReasons: [
        ...restrictionReasons,
        `Reduced from ${req}W to ${allowedPowerW}W due to verified ${lowest.component} limit.`,
      ],
      components: input.components,
    };
  }

  return {
    allowedPowerW,
    isVerifiedCeiling: true,
    limitingComponent: lowest.component,
    decision: 'ACCEPTED',
    requestedPowerW: req,
    approvedPowerW: Number(req.toFixed(2)),
    explanation: `Requested ${req}W approved within verified ${allowedPowerW}W ceiling (${lowest.component} bottleneck).`,
    restrictionReasons,
    components: input.components,
  };
}

export function validatePpsAdjustmentRequest(input: {
  contract: {
    powerMode: UsbPdPowerMode;
    ppsActive: boolean;
    selectedPdo?: Record<string, unknown>;
    allowedMaxPowerW?: number | null;
  } | null;
  requestedVoltageV: number;
  requestedCurrentA: number;
}): { valid: boolean; reason?: string } {
  if (!input.contract || (!input.contract.ppsActive && input.contract.powerMode !== 'PPS_APDO')) {
    return { valid: false, reason: 'Current USB-PD contract does not support PPS/APDO adjustments.' };
  }
  const pdo = input.contract.selectedPdo ?? {};
  const minV = typeof pdo.minVoltageV === 'number' ? pdo.minVoltageV : 3.3;
  const maxV = typeof pdo.maxVoltageV === 'number' ? pdo.maxVoltageV : 21;
  const maxA = typeof pdo.maxCurrentA === 'number' ? pdo.maxCurrentA : 3;
  const stepMv = typeof pdo.stepMv === 'number' && pdo.stepMv > 0 ? pdo.stepMv : 20;
  const stepMa = typeof pdo.stepMa === 'number' && pdo.stepMa > 0 ? pdo.stepMa : 50;

  if (input.requestedVoltageV < minV || input.requestedVoltageV > maxV) {
    return {
      valid: false,
      reason: `PPS voltage ${input.requestedVoltageV}V outside negotiated APDO range [${minV}V..${maxV}V].`,
    };
  }
  if (input.requestedCurrentA <= 0 || input.requestedCurrentA > maxA) {
    return {
      valid: false,
      reason: `PPS current ${input.requestedCurrentA}A exceeds APDO ceiling (${maxA}A).`,
    };
  }
  const mv = Math.round(input.requestedVoltageV * 1000);
  const ma = Math.round(input.requestedCurrentA * 1000);
  if (mv % stepMv !== 0) {
    return {
      valid: false,
      reason: `PPS voltage step (${input.requestedVoltageV}V) must align to ${stepMv}mV increments.`,
    };
  }
  if (ma % stepMa !== 0) {
    return {
      valid: false,
      reason: `PPS current step (${input.requestedCurrentA}A) must align to ${stepMa}mA increments.`,
    };
  }
  const reqW = input.requestedVoltageV * input.requestedCurrentA;
  const maxW = input.contract.allowedMaxPowerW ?? USB_PD_EPR_MAX_WATTS;
  if (reqW > maxW + 0.01) {
    return {
      valid: false,
      reason: `PPS power target ${reqW.toFixed(2)}W exceeds verified operating limit (${maxW}W).`,
    };
  }
  return { valid: true };
}

function numOrNull(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function buildComponentLimits(
  dev: Record<string, unknown>,
  capRow: Record<string, unknown> | null,
  cableRow: Record<string, unknown> | null,
  targetRow: Record<string, unknown> | null
): UsbPdComponentLimitDto[] {
  const trustSource: CapabilityTrustSource =
    (capRow?.trust_source as CapabilityTrustSource | undefined) ??
    (dev.charger_max_power_w || dev.supply_max_power_w ? 'controller_reported' : 'unknown');
  const verifiedTrust =
    trustSource === 'hardware_measured' || trustSource === 'controller_reported';

  const makeComp = (
    component: UsbPdComponentLimitDto['component'],
    rawPower: number | null,
    explicitVerified?: boolean
  ): UsbPdComponentLimitDto => {
    if (rawPower === null || rawPower <= 0) {
      return {
        component,
        reportedPowerW: null,
        verifiedPowerW: null,
        trustSource: 'unknown',
        verificationStatus: 'UNVERIFIED',
      };
    }
    const isVer = explicitVerified ?? verifiedTrust;
    return {
      component,
      reportedPowerW: rawPower,
      verifiedPowerW: isVer ? Math.min(rawPower, USB_PD_EPR_MAX_WATTS) : null,
      trustSource: isVer ? trustSource : 'database_configured',
      verificationStatus: isVer ? 'VERIFIED' : 'UNVERIFIED',
    };
  };

  const supplyP = numOrNull(capRow?.supply_max_power_w) ?? numOrNull(dev.supply_max_power_w) ?? numOrNull(dev.charger_max_power_w);
  const ctrlP = numOrNull(capRow?.controller_max_power_w) ?? numOrNull(dev.controller_max_power_w);
  const stageP = numOrNull(capRow?.power_stage_max_power_w) ?? numOrNull(dev.power_stage_max_power_w);
  const connP = numOrNull(capRow?.connector_max_power_w) ?? numOrNull(dev.connector_max_power_w);
  const fwP = numOrNull(capRow?.firmware_max_power_w) ?? numOrNull(dev.firmware_max_power_w);
  const targetP =
    numOrNull(targetRow?.device_max_power_w) ??
    numOrNull(capRow?.target_max_power_w) ??
    numOrNull(dev.device_max_power_w);

  // Cable checks: validate e-marker evidence explicitly!
  const rawCableW =
    numOrNull(cableRow?.max_power_w) ??
    numOrNull(dev.cable_max_power_w) ??
    numOrNull(targetRow?.cable_max_power_w);
  const cableEval =
    rawCableW !== null || cableRow
      ? validateCableCapability({
          emarkerPresent: Boolean(cableRow?.emarker_present ?? dev.cable_emarker_verified),
          emarkerVerified: Boolean(cableRow?.emarker_verified ?? dev.cable_emarker_verified),
          eprCapable: Boolean(cableRow?.epr_capable),
          maxVoltageV: numOrNull(cableRow?.max_voltage_v) ?? numOrNull(dev.cable_max_voltage_v),
          maxCurrentA: numOrNull(cableRow?.max_current_a) ?? numOrNull(dev.cable_max_current_a),
          maxPowerW: rawCableW,
          trustSource: (cableRow?.trust_source as CapabilityTrustSource) ?? (dev.cable_emarker_verified ? 'controller_reported' : trustSource),
        })
      : null;

  const cableComp: UsbPdComponentLimitDto = cableEval
    ? {
        component: 'cable',
        reportedPowerW: rawCableW,
        verifiedPowerW:
          cableEval.verificationStatus === 'VERIFIED' || (rawCableW !== null && !cableEval.emarkerVerified)
            ? Math.min(rawCableW ?? cableEval.verifiedMaxPowerW, cableEval.verifiedMaxPowerW)
            : null,
        trustSource:
          (cableRow?.trust_source as CapabilityTrustSource) ??
          (cableEval.emarkerVerified ? 'controller_reported' : trustSource),
        verificationStatus:
          rawCableW !== null && verifiedTrust
            ? cableEval.verificationStatus
            : cableEval.emarkerVerified
            ? 'VERIFIED'
            : 'UNVERIFIED',
        notes: cableEval.reason,
      }
    : {
        component: 'cable',
        reportedPowerW: null,
        verifiedPowerW: null,
        trustSource: 'unknown',
        verificationStatus: 'UNVERIFIED',
      };

  return [
    makeComp('supply', supplyP),
    makeComp('controller', ctrlP),
    makeComp('power_stage', stageP),
    makeComp('connector', connP),
    cableComp,
    makeComp('target', targetP),
    makeComp('firmware', fwP),
  ];
}

function mapContractRow(r: Record<string, unknown>): UsbPdContractDto {
  return {
    id: String(r.id),
    deviceId: String(r.device_id),
    targetProfileId: (r.target_profile_id as string | null) ?? null,
    pdGeneration: (r.pd_generation as UsbPdGeneration) ?? 'UNKNOWN',
    powerMode: (r.power_mode as UsbPdPowerMode) ?? 'FIXED_PDO',
    pdoIndex: numOrNull(r.pdo_index),
    selectedPdo: (r.selected_pdo as Record<string, unknown>) ?? {},
    voltageV: Number(r.voltage_v),
    currentA: Number(r.current_a),
    powerW: Number(r.power_w),
    requestedPowerW: numOrNull(r.requested_power_w),
    allowedMaxPowerW: numOrNull(r.allowed_max_power_w),
    ppsActive: Boolean(r.pps_active),
    eprActive: Boolean(r.epr_active),
    isActive: Boolean(r.is_active),
    contractState: (r.contract_state as UsbPdNegotiationState) ?? 'CONTRACT_ESTABLISHED',
    negotiationSeq: Number(r.negotiation_seq ?? 1),
    limitExplanation: String(r.limit_explanation ?? ''),
    establishedAt: String(r.established_at),
    expiredAt: (r.expired_at as string | null) ?? null,
  };
}

export const usbPdNegotiationService = {
  /**
   * Computes authoritative power limits and capability overview for a device without inventing capabilities.
   */
  async evaluateDeviceCapabilities(deviceId: string): Promise<{
    dev: Record<string, unknown>;
    capRow: Record<string, unknown> | null;
    cableRow: Record<string, unknown> | null;
    targetRow: Record<string, unknown> | null;
    activeContract: UsbPdContractDto | null;
    latestMeasuredPowerW: number | null;
    limitExplanation: UsbPdPowerLimitExplanationDto;
  }> {
    const admin = createSupabaseAdminClient();
    const { data: dev } = await admin
      .from('devices')
      .select('*')
      .eq('id', deviceId)
      .is('deleted_at', null)
      .maybeSingle();

    if (!dev) {
      throw new ApiError(404, 'NOT_FOUND', 'Device not found.');
    }

    const safeQ = async <T>(fn: () => Promise<T>, fallback: T): Promise<T> => {
      try {
        return await fn();
      } catch {
        return fallback;
      }
    };

    const [capRow, cableRow, targetRow, contractRow, telRow, cfgRow] = await Promise.all([
      safeQ(async () => {
        const r = await admin.from('device_power_capabilities').select('*').eq('device_id', deviceId).maybeSingle();
        return (r?.data as Record<string, unknown> | null) ?? null;
      }, null),
      safeQ(async () => {
        const r = await admin
          .from('cable_capability_observations')
          .select('*')
          .eq('device_id', deviceId)
          .order('observed_at', { ascending: false })
          .limit(1);
        return ((r?.data as Array<Record<string, unknown>> | null)?.[0] ?? null);
      }, null),
      safeQ(async () => {
        const r = await admin
          .from('target_device_profiles')
          .select('*')
          .eq('charger_device_id', deviceId)
          .eq('is_active', true)
          .limit(1);
        return ((r?.data as Array<Record<string, unknown>> | null)?.[0] ?? null);
      }, null),
      safeQ(async () => {
        const r = await admin
          .from('usb_pd_negotiated_contracts')
          .select('*')
          .eq('device_id', deviceId)
          .eq('is_active', true)
          .limit(1);
        return ((r?.data as Array<Record<string, unknown>> | null)?.[0] ?? null);
      }, null),
      safeQ(async () => {
        const r = await admin
          .from('device_telemetry')
          .select('voltage, current, calculated_power_w')
          .eq('device_id', deviceId)
          .eq('source', 'hardware_sensor')
          .order('reported_at', { ascending: false })
          .limit(1);
        return ((r?.data as Array<Record<string, unknown>> | null)?.[0] ?? null);
      }, null),
      safeQ(async () => {
        const r = await admin
          .from('charging_configurations')
          .select('safety_locked')
          .eq('device_id', deviceId)
          .eq('enabled', true)
          .maybeSingle();
        return (r?.data as Record<string, unknown> | null) ?? null;
      }, null),
    ]);

    const components = buildComponentLimits(
      dev as Record<string, unknown>,
      capRow,
      cableRow,
      targetRow
    );
    const limitExplanation = calculateAuthoritativePowerLimit({
      components,
      safetyLocked: Boolean(cfgRow?.safety_locked) || dev.relay_state === 'FAULT',
    });

    const v = numOrNull(telRow?.voltage);
    const c = numOrNull(telRow?.current);
    const latestMeasuredPowerW =
      numOrNull(telRow?.calculated_power_w) ??
      (v !== null && c !== null ? Number((v * c).toFixed(3)) : null);

    return {
      dev: dev as Record<string, unknown>,
      capRow,
      cableRow,
      targetRow,
      activeContract: contractRow ? mapContractRow(contractRow) : null,
      latestMeasuredPowerW,
      limitExplanation,
    };
  },

  async getDeviceCapabilitiesOverview(
    auth: AuthenticatedUserContext,
    deviceId: string
  ): Promise<DeviceUsbPdCapabilityOverviewDto> {
    const { data: dev } = await auth.supabase
      .from('devices')
      .select('id, owner_id')
      .eq('id', deviceId)
      .eq('owner_id', auth.userId)
      .is('deleted_at', null)
      .maybeSingle();

    if (!dev) {
      throw new ApiError(404, 'NOT_FOUND', 'Device not found for your account.');
    }

    const evalData = await this.evaluateDeviceCapabilities(deviceId);
    const { dev: d, capRow, cableRow, activeContract, latestMeasuredPowerW, limitExplanation } =
      evalData;

    const sourcePdos = (Array.isArray(capRow?.source_pdos) ? capRow.source_pdos : []) as UsbPdPdoDescriptor[];
    const sinkPdos = (Array.isArray(capRow?.sink_pdos) ? capRow.sink_pdos : []) as UsbPdPdoDescriptor[];
    const supportedModes = (
      Array.isArray(capRow?.supported_modes) ? capRow.supported_modes : []
    ) as UsbPdPowerMode[];

    const pdGen =
      (capRow?.usb_pd_generation as UsbPdGeneration) ??
      (d.usb_pd_generation as UsbPdGeneration) ??
      'UNKNOWN';
    const cableComp = limitExplanation.components.find((c) => c.component === 'cable');
    const targetComp = limitExplanation.components.find((c) => c.component === 'target');
    const supplyComp = limitExplanation.components.find((c) => c.component === 'supply');

    const ppsSupported =
      supportedModes.includes('PPS_APDO') ||
      sourcePdos.some((p) => p.kind === 'PPS_APDO');
    const ppsActive = Boolean(activeContract?.ppsActive || d.pps_active);
    const eprSupported =
      pdGen === 'PD_3_1_EPR' &&
      Boolean(cableRow?.emarker_verified ?? d.cable_emarker_verified) &&
      limitExplanation.allowedPowerW > 100;
    const eprActive = Boolean(activeContract?.eprActive || d.epr_active);

    return {
      deviceId,
      deviceName: String(d.device_name),
      usbPdGeneration: pdGen,
      supportedModes,
      negotiationState: (d.negotiation_state as UsbPdNegotiationState) ?? 'DISCONNECTED',
      verificationStatus:
        (capRow?.verification_status as CapabilityVerificationStatus) ??
        (limitExplanation.isVerifiedCeiling ? 'VERIFIED' : 'UNVERIFIED'),
      trustSource:
        (capRow?.trust_source as CapabilityTrustSource) ??
        (limitExplanation.isVerifiedCeiling ? 'controller_reported' : 'unknown'),
      sourcePdos,
      sinkPdos,
      cable: {
        observed: Boolean(cableRow || d.cable_max_power_w || d.cable_emarker_verified),
        cableIdentity: (cableRow?.cable_identity as string | null) ?? null,
        emarkerPresent: Boolean(cableRow?.emarker_present ?? d.cable_emarker_verified),
        emarkerVerified: Boolean(cableRow?.emarker_verified ?? d.cable_emarker_verified),
        eprCapable: Boolean(cableRow?.epr_capable),
        maxVoltageV: numOrNull(cableRow?.max_voltage_v) ?? numOrNull(d.cable_max_voltage_v),
        maxCurrentA: numOrNull(cableRow?.max_current_a) ?? numOrNull(d.cable_max_current_a),
        maxPowerW: cableComp?.verifiedPowerW ?? cableComp?.reportedPowerW ?? null,
        trustSource: cableComp?.trustSource ?? 'unknown',
        verificationStatus: cableComp?.verificationStatus ?? 'UNVERIFIED',
      },
      powers: {
        userRequestedW: activeContract?.requestedPowerW ?? null,
        maxVerifiedW: limitExplanation.isVerifiedCeiling ? limitExplanation.allowedPowerW : null,
        sourceAdvertisedW: supplyComp?.reportedPowerW ?? null,
        sinkAdvertisedW: targetComp?.reportedPowerW ?? null,
        cableSupportedW: cableComp?.verifiedPowerW ?? cableComp?.reportedPowerW ?? null,
        negotiatedContractW: activeContract?.powerW ?? numOrNull(d.negotiated_power_w),
        hardwareMeasuredW: latestMeasuredPowerW,
        conservativeAllowedW: limitExplanation.allowedPowerW,
      },
      pps: {
        supported: ppsSupported,
        active: ppsActive,
        statusLabel: ppsActive ? 'Active' : ppsSupported ? 'Available' : 'Unsupported',
      },
      epr: {
        supported: eprSupported,
        active: eprActive,
        statusLabel: eprActive
          ? 'Active (Confirmed)'
          : eprSupported
          ? 'Available'
          : pdGen === 'PD_3_1_EPR'
          ? 'Blocked / Unverified'
          : 'Unsupported',
      },
      activeContract,
      limitExplanation,
      protocolNote:
        'Requested, negotiated, verified, and hardware-measured power are strictly separated. USB-PD 3.1 EPR (up to 240W) requires authenticated controller, e-marker cable, and target confirmation.',
    };
  },

  async getCurrentContract(auth: AuthenticatedUserContext, deviceId: string) {
    const overview = await this.getDeviceCapabilitiesOverview(auth, deviceId);
    return {
      activeContract: overview.activeContract,
      negotiationState: overview.negotiationState,
      eprActive: overview.epr.active,
      ppsActive: overview.pps.active,
    };
  },

  async listNegotiationHistory(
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
    const [{ data: events, count }, { data: contracts }] = await Promise.all([
      admin
        .from('usb_pd_negotiation_events')
        .select('*', { count: 'exact' })
        .eq('device_id', deviceId)
        .order('created_at', { ascending: false })
        .range(from, to),
      admin
        .from('usb_pd_negotiated_contracts')
        .select('*')
        .eq('device_id', deviceId)
        .order('established_at', { ascending: false })
        .limit(limit),
    ]);

    return {
      items: (events ?? []).map((e) => ({
        id: String(e.id),
        deviceId: String(e.device_id),
        contractId: (e.contract_id as string | null) ?? null,
        fromState: String(e.from_state),
        toState: String(e.to_state),
        eventType: String(e.event_type),
        negotiationSeq: numOrNull(e.negotiation_seq),
        requestedPowerW: numOrNull(e.requested_power_w),
        approvedPowerW: numOrNull(e.approved_power_w),
        errorCode: (e.error_code as string | null) ?? null,
        errorMessage: (e.error_message as string | null) ?? null,
        actorType: (e.actor_type as UsbPdNegotiationEventDto['actorType']) ?? 'controller',
        createdAt: String(e.created_at),
      })),
      contracts: (contracts ?? []).map((c) => mapContractRow(c as Record<string, unknown>)),
      total: count ?? null,
    };
  },

  async getPowerLimitExplanation(
    auth: AuthenticatedUserContext,
    deviceId: string,
    requestedPowerW?: number
  ) {
    const { data: dev } = await auth.supabase
      .from('devices')
      .select('*')
      .eq('id', deviceId)
      .eq('owner_id', auth.userId)
      .maybeSingle();

    if (!dev) {
      throw new ApiError(404, 'NOT_FOUND', 'Device not found for your account.');
    }

    const evalData = await this.evaluateDeviceCapabilities(deviceId);
    return calculateAuthoritativePowerLimit({
      components: evalData.limitExplanation.components,
      requestedPowerW: requestedPowerW ?? null,
      safetyLocked: evalData.limitExplanation.limitingComponent === 'safety_lock',
    });
  },

  /**
   * Processes authenticated controller USB-PD negotiation & capability reports.
   * Rejects malformed PDOs, prevents invalid/stale transitions, enforces 7-component caps,
   * and triggers safety faults if controller contract exceeds verified capabilities.
   */
  async processControllerPdEvent(input: {
    deviceId: string;
    ownerId: string | null;
    rawPayload: Record<string, unknown>;
    nowMs?: number;
  }) {
    const nowMs = input.nowMs ?? Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const admin = createSupabaseAdminClient();
    const { dev, activeContract, limitExplanation } = await this.evaluateDeviceCapabilities(
      input.deviceId
    );

    const prevState = (dev.negotiation_state as UsbPdNegotiationState) ?? 'DISCONNECTED';
    const nextState = String(input.rawPayload.negotiation_state ?? prevState) as UsbPdNegotiationState;
    const seq = typeof input.rawPayload.negotiation_seq === 'number' ? input.rawPayload.negotiation_seq : null;

    if (seq !== null && activeContract && seq <= activeContract.negotiationSeq) {
      return { accepted: false as const, reason: 'STALE_NEGOTIATION_EVENT' };
    }

    if (!canTransitionPdState(prevState, nextState)) {
      throw new ApiError(
        409,
        'INVALID_PD_TRANSITION',
        `Invalid USB-PD negotiation state transition from ${prevState} to ${nextState}.`
      );
    }

    // Validate PDO/APDO descriptors if supplied
    const sourcePdos = (Array.isArray(input.rawPayload.source_pdos) ? input.rawPayload.source_pdos : []) as UsbPdPdoDescriptor[];
    const sinkPdos = (Array.isArray(input.rawPayload.sink_pdos) ? input.rawPayload.sink_pdos : []) as UsbPdPdoDescriptor[];
    for (const p of [...sourcePdos, ...sinkPdos]) {
      const check = validatePdoDescriptor(p);
      if (!check.valid) {
        throw new ApiError(400, 'INVALID_PDO_DESCRIPTOR', check.reason ?? 'Malformed USB-PD PDO.');
      }
    }

    // Check EPR authorization before allowing EPR_ACTIVE
    if (nextState === 'EPR_ACTIVE') {
      const cableOk = Boolean(input.rawPayload.cable_emarker_verified ?? dev.cable_emarker_verified);
      if (!cableOk || limitExplanation.allowedPowerW <= 100) {
        throw new ApiError(
          409,
          'EPR_NOT_AUTHORIZED',
          'Cannot confirm EPR_ACTIVE without verified 5A e-marked cable and >100W component limits.'
        );
      }
    }

    const negV = numOrNull(input.rawPayload.negotiated_voltage_v);
    const negA = numOrNull(input.rawPayload.negotiated_current_a);
    const negW =
      numOrNull(input.rawPayload.negotiated_power_w) ??
      (negV !== null && negA !== null ? Number((negV * negA).toFixed(2)) : null);

    // If contract lost or disconnected or failed -> expire previous active contract cleanly
    if (
      nextState === 'DISCONNECTED' ||
      nextState === 'CONTRACT_LOST' ||
      nextState === 'NEGOTIATION_FAILED' ||
      nextState === 'SAFETY_RESTRICTED'
    ) {
      if (activeContract) {
        await admin
          .from('usb_pd_negotiated_contracts')
          .update({ is_active: false, expired_at: nowIso, contract_state: nextState })
          .eq('id', activeContract.id);
      }
      await admin
        .from('devices')
        .update({
          negotiation_state: nextState,
          epr_active: false,
          pps_active: false,
          active_contract_id: null,
        })
        .eq('id', input.deviceId);

      try {
        await admin.from('usb_pd_negotiation_events').insert({
          device_id: input.deviceId,
          owner_id: input.ownerId,
          contract_id: activeContract?.id ?? null,
          from_state: prevState,
          to_state: nextState,
          event_type: String(input.rawPayload.event_type ?? nextState),
          negotiation_seq: seq,
          error_code: input.rawPayload.error_code ? String(input.rawPayload.error_code) : null,
          error_message: input.rawPayload.error_message ? String(input.rawPayload.error_message) : null,
          actor_type: 'controller',
        });
      } catch {
        // Non-blocking audit
      }

      return { accepted: true as const, negotiationState: nextState, contractId: null };
    }

    let createdContractId: string | null = activeContract?.id ?? null;
    if (
      (nextState === 'CONTRACT_ESTABLISHED' || nextState === 'EPR_ACTIVE') &&
      negV !== null &&
      negA !== null &&
      negW !== null
    ) {
      if (limitExplanation.allowedPowerW > 0 && negW > limitExplanation.allowedPowerW * 1.05) {
        await faultMonitorService
          .reportFault({
            deviceId: input.deviceId,
            ownerId: input.ownerId,
            faultCode: 'POWER_LIMIT_EXCEEDED',
            faultDomain: 'ELECTRICAL',
            category: 'power_limit',
            severity: 'critical',
            source: 'safety_engine',
            description: `Controller reported negotiated contract (${negW}W) exceeding verified safe limit (${limitExplanation.allowedPowerW}W).`,
            chargingDisabled: true,
            safetyLockActivated: true,
            sourceEventId: `pd_overlimit_${input.deviceId}_${seq ?? nowMs}`,
            measuredValues: { negotiatedPowerW: negW, voltageV: negV, currentA: negA },
            thresholdValues: { allowedMaxPowerW: limitExplanation.allowedPowerW },
          })
          .catch(() => undefined);
      }

      if (activeContract) {
        await admin
          .from('usb_pd_negotiated_contracts')
          .update({ is_active: false, expired_at: nowIso })
          .eq('id', activeContract.id);
      }

      const { data: newC } = await admin
        .from('usb_pd_negotiated_contracts')
        .insert({
          device_id: input.deviceId,
          owner_id: input.ownerId,
          pd_generation: (input.rawPayload.pd_generation as UsbPdGeneration) ?? 'PD_3_0',
          power_mode: (input.rawPayload.power_mode as UsbPdPowerMode) ?? 'FIXED_PDO',
          pdo_index: numOrNull(input.rawPayload.pdo_index),
          selected_pdo: (input.rawPayload.selected_pdo as Record<string, unknown>) ?? {},
          voltage_v: negV,
          current_a: negA,
          power_w: Math.min(negW, USB_PD_EPR_MAX_WATTS),
          requested_power_w: numOrNull(input.rawPayload.requested_power_w),
          allowed_max_power_w: limitExplanation.allowedPowerW,
          pps_active: Boolean(input.rawPayload.pps_active),
          epr_active: nextState === 'EPR_ACTIVE',
          is_active: true,
          contract_state: nextState,
          negotiation_seq: seq ?? (activeContract ? activeContract.negotiationSeq + 1 : 1),
          limit_explanation: limitExplanation.explanation,
          established_at: nowIso,
        })
        .select('id')
        .single();
      createdContractId = newC?.id ? String(newC.id) : null;
    }

    await admin
      .from('devices')
      .update({
        negotiation_state: nextState,
        epr_active: nextState === 'EPR_ACTIVE',
        pps_active: nextState === 'PPS_ADJUSTING' || Boolean(input.rawPayload.pps_active),
        ...(createdContractId ? { active_contract_id: createdContractId } : {}),
        ...(negV !== null ? { negotiated_voltage_v: negV } : {}),
        ...(negA !== null ? { negotiated_current_a: negA } : {}),
        ...(negW !== null ? { negotiated_power_w: negW } : {}),
      })
      .eq('id', input.deviceId);

    try {
      await admin.from('usb_pd_negotiation_events').insert({
        device_id: input.deviceId,
        owner_id: input.ownerId,
        contract_id: createdContractId,
        from_state: prevState,
        to_state: nextState,
        event_type: String(input.rawPayload.event_type ?? nextState),
        negotiation_seq: seq,
        approved_power_w: negW,
        actor_type: 'controller',
      });
    } catch {
      // Non-blocking audit
    }

    return { accepted: true as const, negotiationState: nextState, contractId: createdContractId };
  },

  /**
   * Owner request for a target power ceiling or PPS/EPR adjustment.
   * Never marks capabilities as verified from user input, reduces excess requests cleanly,
   * and transmits validated constraint to controller.
   */
  async requestPowerTarget(
    auth: AuthenticatedUserContext,
    deviceId: string,
    input: {
      requestedPowerW?: number;
      requestedVoltageV?: number;
      requestedCurrentA?: number;
      mode?: 'AUTO' | 'FIXED_PDO' | 'PPS_APDO' | 'EPR_FIXED_PDO' | 'EPR_AVS';
      requestEpr?: boolean;
    }
  ) {
    const overview = await this.getDeviceCapabilitiesOverview(auth, deviceId);
    const safety = await safetyPolicyService.evaluateDeviceSafetyGate({
      deviceId,
      deviceRow: { id: deviceId, owner_id: auth.userId },
      triggerSource: 'manual_command',
    });

    if (!safety.chargingAllowed) {
      throw new ApiError(423, 'SAFETY_LOCKED', safety.blockReasons.join(' '));
    }

    if (input.requestEpr || input.mode === 'EPR_FIXED_PDO' || input.mode === 'EPR_AVS') {
      if (!overview.epr.supported) {
        throw new ApiError(
          409,
          'EPR_NOT_SUPPORTED',
          'USB PD 3.1 EPR requires verified EPR controller, 5A e-marked cable, and compatible component limits.'
        );
      }
    }

    if (input.mode === 'PPS_APDO' && input.requestedVoltageV && input.requestedCurrentA) {
      const ppsCheck = validatePpsAdjustmentRequest({
        contract: overview.activeContract
          ? {
              powerMode: overview.activeContract.powerMode,
              ppsActive: overview.activeContract.ppsActive,
              selectedPdo: overview.activeContract.selectedPdo,
              allowedMaxPowerW: overview.limitExplanation.allowedPowerW,
            }
          : null,
        requestedVoltageV: input.requestedVoltageV,
        requestedCurrentA: input.requestedCurrentA,
      });
      if (!ppsCheck.valid) {
        throw new ApiError(400, 'INVALID_PPS_ADJUSTMENT', ppsCheck.reason ?? 'PPS adjustment rejected.');
      }
    }

    const reqPower =
      input.requestedPowerW ??
      (input.requestedVoltageV && input.requestedCurrentA
        ? Number((input.requestedVoltageV * input.requestedCurrentA).toFixed(2))
        : overview.limitExplanation.allowedPowerW);

    const evalLimit = calculateAuthoritativePowerLimit({
      components: overview.limitExplanation.components,
      requestedPowerW: reqPower,
      safetyLocked: false,
    });

    if (evalLimit.decision === 'REJECTED') {
      throw new ApiError(400, 'INVALID_POWER_REQUEST', evalLimit.explanation);
    }

    const admin = createSupabaseAdminClient();
    let commandDispatched = false;
    let commandStatus: string | null = null;
    try {
      const outcome = await deviceCommandDeliveryService.dispatchRemoteCommand({
        deviceId,
        ownerId: auth.userId,
        commandType: 'UPDATE_CONFIGURATION',
        payload: {
          action: 'SET_POWER_LIMIT',
          requestedPowerW: reqPower,
          approvedMaxPowerW: evalLimit.approvedPowerW,
          mode: input.mode ?? 'AUTO',
          requestEpr: Boolean(input.requestEpr && overview.epr.supported),
          ...(input.requestedVoltageV ? { requestedVoltageV: input.requestedVoltageV } : {}),
          ...(input.requestedCurrentA ? { requestedCurrentA: input.requestedCurrentA } : {}),
        },
      });
      commandDispatched = outcome.status === 'SENT';
      commandStatus = outcome.status;
    } catch {
      commandDispatched = false;
    }

    try {
      await admin.from('usb_pd_negotiation_events').insert({
        device_id: deviceId,
        owner_id: auth.userId,
        contract_id: overview.activeContract?.id ?? null,
        from_state: overview.negotiationState,
        to_state: overview.negotiationState,
        event_type: 'POWER_TARGET_REQUESTED',
        requested_power_w: reqPower,
        approved_power_w: evalLimit.approvedPowerW,
        actor_type: 'owner',
        metadata: {
          decision: evalLimit.decision,
          limitingComponent: evalLimit.limitingComponent,
        },
      });
    } catch {
      // Non-blocking audit
    }

    return {
      approved: true,
      decision: evalLimit.decision,
      requestedPowerW: reqPower,
      approvedPowerW: evalLimit.approvedPowerW,
      explanation: evalLimit,
      commandDispatched,
      commandStatus,
    };
  },
};
