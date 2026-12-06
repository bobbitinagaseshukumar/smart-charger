import {
  computeVerifiedMaxPowerW,
  type PowerValidationInput,
  type PowerValidationResult,
} from '@smart-switch/shared-types';
import { createSupabaseAdminClient } from '../../../config/supabase.js';
import { ApiError } from '../../../utils/ApiError.js';
import { safetyPolicyService } from '../../monitoring/services/safety-policy.service.js';

const BASELINE_UNVERIFIED_USB_POWER_W = 15;

/**
 * Evaluates verified charger, cable, and target device limits to derive the lowest
 * safe power ceiling without assuming 240W or proprietary fast charging protocols.
 */
export function evaluateChargingPowerLimits(
  input: PowerValidationInput & {
    supplyMaxPowerW?: number | null;
    controllerMaxPowerW?: number | null;
    powerStageMaxPowerW?: number | null;
    connectorMaxPowerW?: number | null;
    firmwareMaxPowerW?: number | null;
    cableEmarkerVerified?: boolean;
  }
): PowerValidationResult {
  const cleanPos = (v: unknown) =>
    typeof v === 'number' && Number.isFinite(v) && v > 0 ? Number(v) : null;
  const chargerMax = cleanPos(input.chargerMaxPowerW);
  const cableMax = cleanPos(input.cableMaxPowerW);
  const deviceMax = cleanPos(input.deviceMaxPowerW);

  const maxVerifiedPowerW = computeVerifiedMaxPowerW({
    supplyMaxPowerW: cleanPos(input.supplyMaxPowerW),
    controllerMaxPowerW: cleanPos(input.controllerMaxPowerW),
    powerStageMaxPowerW: cleanPos(input.powerStageMaxPowerW),
    connectorMaxPowerW: cleanPos(input.connectorMaxPowerW),
    firmwareMaxPowerW: cleanPos(input.firmwareMaxPowerW),
    chargerMaxPowerW: chargerMax,
    cableMaxPowerW: cableMax,
    deviceMaxPowerW: deviceMax,
  });

  let limitingComponent: PowerValidationResult['limitingComponent'] = null;
  if (maxVerifiedPowerW !== null) {
    if (deviceMax !== null && deviceMax === maxVerifiedPowerW) limitingComponent = 'device';
    else if (cableMax !== null && cableMax === maxVerifiedPowerW) limitingComponent = 'cable';
    else if (chargerMax !== null && chargerMax === maxVerifiedPowerW) limitingComponent = 'charger';
    else limitingComponent = 'charger';
  } else {
    limitingComponent = 'baseline_usb';
  }

  const protocol = input.detectedProtocol ? String(input.detectedProtocol).toUpperCase() : 'UNKNOWN';
  const requestedPowerW = input.requestedPowerW;

  if (requestedPowerW !== undefined && requestedPowerW !== null) {
    if (typeof requestedPowerW !== 'number' || !Number.isFinite(requestedPowerW) || requestedPowerW <= 0) {
      return {
        allowed: false,
        code: 'INVALID_POWER_REQUEST',
        reason: 'Requested charging power must be a positive finite wattage.',
        maxVerifiedPowerW,
        limitingComponent,
        isVerifiedCap: maxVerifiedPowerW !== null,
      };
    }

    if (protocol === 'UNSUPPORTED' && requestedPowerW > BASELINE_UNVERIFIED_USB_POWER_W) {
      return {
        allowed: false,
        code: 'UNSUPPORTED_PROTOCOL',
        reason: `Proprietary or unsupported protocol cannot safely supply ${requestedPowerW}W; capped at standard ${BASELINE_UNVERIFIED_USB_POWER_W}W fallback.`,
        maxVerifiedPowerW,
        limitingComponent,
        isVerifiedCap: false,
      };
    }

    if (maxVerifiedPowerW !== null && requestedPowerW > maxVerifiedPowerW) {
      return {
        allowed: false,
        code: 'POWER_LIMIT_EXCEEDED',
        reason: `Requested ${requestedPowerW}W exceeds verified ${limitingComponent ?? 'hardware'} safe limit (${maxVerifiedPowerW}W).`,
        maxVerifiedPowerW,
        limitingComponent,
        isVerifiedCap: true,
      };
    }

    if (maxVerifiedPowerW === null && requestedPowerW > BASELINE_UNVERIFIED_USB_POWER_W) {
      return {
        allowed: false,
        code: 'POWER_LIMIT_UNVERIFIED',
        reason: `Hardware power limits are unverified; requested ${requestedPowerW}W exceeds safe ${BASELINE_UNVERIFIED_USB_POWER_W}W baseline without assuming 240W.`,
        maxVerifiedPowerW: null,
        limitingComponent: 'baseline_usb',
        isVerifiedCap: false,
      };
    }
  }

  if (
    maxVerifiedPowerW !== null &&
    typeof input.negotiatedPowerW === 'number' &&
    Number.isFinite(input.negotiatedPowerW) &&
    input.negotiatedPowerW > maxVerifiedPowerW * 1.05
  ) {
    return {
      allowed: false,
      code: 'POWER_LIMIT_EXCEEDED',
      reason: `Negotiated power (${input.negotiatedPowerW}W) exceeds verified safe limit (${maxVerifiedPowerW}W).`,
      maxVerifiedPowerW,
      limitingComponent,
      isVerifiedCap: true,
    };
  }

  return {
    allowed: true,
    code: 'OK',
    reason:
      maxVerifiedPowerW !== null
        ? `Power request within verified ${maxVerifiedPowerW}W limit (${limitingComponent} ceiling).`
        : 'Operating conservatively under standard USB baseline without unverified high-wattage assumptions.',
    maxVerifiedPowerW,
    limitingComponent,
    isVerifiedCap: maxVerifiedPowerW !== null,
  };
}

/**
 * Fail-closed server-side gate before dispatching POWER_ON commands.
 * Routes all POWER_ON authorization through the single authoritative safetyPolicyService.
 */
export async function enforceChargingSafetyAndPowerGate(input: {
  deviceId: string;
  deviceRow: Record<string, unknown>;
  commandType: string;
  payload?: Record<string, unknown>;
  triggerSource?: 'manual_command' | 'automation' | 'schedule' | 'reconnect';
  nowMs?: number;
}): Promise<PowerValidationResult> {
  const defaultPass: PowerValidationResult = {
    allowed: true,
    code: 'OK',
    reason: 'Safety and baseline checks passed.',
    maxVerifiedPowerW: null,
    limitingComponent: null,
    isVerifiedCap: false,
  };

  if (input.commandType !== 'POWER_ON') {
    return defaultPass;
  }

  const gate = await safetyPolicyService.evaluateDeviceSafetyGate({
    deviceId: input.deviceId,
    deviceRow: input.deviceRow,
    triggerSource: input.triggerSource ?? 'manual_command',
    commandType: input.commandType,
    payload: input.payload,
    nowMs: input.nowMs,
  });

  const requestedPowerRaw =
    input.payload?.requested_power_w ?? input.payload?.requestedPowerW ?? input.payload?.target_power_w;
  const requestedPowerW =
    typeof requestedPowerRaw === 'number'
      ? requestedPowerRaw
      : typeof requestedPowerRaw === 'string' && requestedPowerRaw.trim() !== ''
      ? Number(requestedPowerRaw)
      : undefined;

  const numOrNull = (v: unknown): number | null =>
    typeof v === 'number' && Number.isFinite(v) ? v : null;

  const powerEval = evaluateChargingPowerLimits({
    supplyMaxPowerW: numOrNull(input.deviceRow.supply_max_power_w),
    controllerMaxPowerW: numOrNull(input.deviceRow.controller_max_power_w),
    powerStageMaxPowerW: numOrNull(input.deviceRow.power_stage_max_power_w),
    connectorMaxPowerW: numOrNull(input.deviceRow.connector_max_power_w),
    firmwareMaxPowerW: numOrNull(input.deviceRow.firmware_max_power_w),
    chargerMaxPowerW: numOrNull(input.deviceRow.charger_max_power_w),
    cableMaxPowerW: numOrNull(input.deviceRow.cable_max_power_w),
    deviceMaxPowerW: numOrNull(input.deviceRow.device_max_power_w),
    negotiatedVoltageV: numOrNull(input.deviceRow.negotiated_voltage_v),
    negotiatedCurrentA: numOrNull(input.deviceRow.negotiated_current_a),
    negotiatedPowerW: numOrNull(input.deviceRow.negotiated_power_w),
    requestedPowerW,
    detectedProtocol:
      typeof input.deviceRow.detected_protocol === 'string' ? input.deviceRow.detected_protocol : null,
    connectorType:
      typeof input.deviceRow.connector_type === 'string' ? input.deviceRow.connector_type : null,
  });

  if (
    requestedPowerW !== undefined &&
    requestedPowerW > BASELINE_UNVERIFIED_USB_POWER_W &&
    (input.deviceRow.negotiation_state === 'CONTRACT_LOST' ||
      input.deviceRow.negotiation_state === 'NEGOTIATION_FAILED' ||
      input.deviceRow.negotiation_state === 'SAFETY_RESTRICTED')
  ) {
    throw new ApiError(
      409,
      'USB_PD_CONTRACT_INVALID',
      `USB-PD negotiation is ${String(input.deviceRow.negotiation_state)}; high-power operation (${requestedPowerW}W) is blocked.`
    );
  }

  if (input.deviceRow.epr_active === true && input.deviceRow.cable_emarker_verified === false) {
    throw new ApiError(
      422,
      'EPR_CABLE_UNVERIFIED',
      'USB-PD 3.1 EPR operation requires verified 5A e-marked cable evidence.'
    );
  }

  if (!powerEval.allowed) {
    throw new ApiError(422, powerEval.code, powerEval.reason);
  }

  if (!gate.chargingAllowed) {
    throw new ApiError(423, 'SAFETY_LOCKED', gate.blockReasons.join(' '));
  }

  return powerEval;
}
