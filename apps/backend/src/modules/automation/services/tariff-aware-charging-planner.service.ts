import { z } from 'zod';
import type {
  EnergyMeasurementSource,
  EnergyTariffPeriodDto,
  EnergyTariffProfileDto,
  SupportedTariffCurrency,
  TariffAwareChargingPlanDto,
  TariffPlanAlternativeDto,
  TariffPlanEventDto,
  TariffPlanObjective,
  TariffPlanStatus,
  TariffPlanWindowDto,
} from '@smart-switch/shared-types';
import { createSupabaseAdminClient } from '../../../config/supabase.js';
import { ApiError } from '../../../utils/ApiError.js';
import type { AuthenticatedUserContext } from '../../../types/express.js';
import { isSourceAllowedForTargetKind } from '../../../services/telemetry.service.js';
import { computeChargingRateEstimate } from '../../analytics/services/battery-longevity-insights.service.js';
import {
  chargingCostCalculationService,
  multiplyWhByRateMicroSafe,
  roundMoney,
} from '../../analytics/services/charging-cost-calculation.service.js';
import { deviceCommandDeliveryService } from '../../device-cloud/services/device-command-delivery.service.js';
import { usbPdNegotiationService } from '../../device-cloud/services/usb-pd-negotiation.service.js';
import { safetyPolicyService } from '../../monitoring/services/safety-policy.service.js';
import { notificationDispatcherService } from '../../notifications/services/notification-dispatcher.service.js';
import { TelemetryFreshness } from '../domain/automation.enums.js';
import { validateIanaTimezone } from '../domain/automation.validation.js';
import { evaluateSchedules, getZonedWallClock } from '../engine/schedule.evaluator.js';
import { classifyBatteryTelemetry } from '../engine/threshold.evaluator.js';
import { automationRepository } from '../repositories/automation.repository.js';

export const generateTariffPlanSchema = z
  .object({
    targetProfileId: z.string().uuid().nullable().optional(),
    tariffProfileId: z.string().uuid().nullable().optional(),
    optimizationObjective: z.enum([
      'LOWEST_COST',
      'DEPARTURE_READY',
      'BATTERY_LONGEVITY',
      'USER_WINDOW',
      'MANUAL_WITH_TARIFF',
      'BALANCED_COST_AND_DEPARTURE',
    ]),
    departureAt: z.string().datetime({ offset: true }),
    windowStartAt: z.string().datetime({ offset: true }).optional(),
    desiredDurationMinutes: z.coerce.number().int().min(5).max(1440).optional(),
    targetBatteryPercent: z.coerce.number().int().min(5).max(100).optional(),
    timezone: z.string().trim().min(1).max(64).optional(),
    idempotencyKey: z.string().trim().min(3).max(120).optional(),
  })
  .strict(); // Rejects any manipulated client cost/rate/energy/safety fields strictly!

export const acceptPlanSchema = z.object({
  replaceExisting: z.boolean().optional(),
});

export const cancelPlanSchema = z.object({
  reason: z.string().trim().max(300).optional(),
});

const SLOT_MINUTES = 15;
const MAX_SLOTS = 192; // Bound optimization search to at most 48h in 15-min slices

function numOrNull(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function parseHhmmMin(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

function matchPeriodForSlot(
  periods: EnergyTariffPeriodDto[],
  weekday: number,
  minute: number
): EnergyTariffPeriodDto | null {
  for (const p of periods) {
    const s = parseHhmmMin(p.startTimeLocal);
    const e = parseHhmmMin(p.endTimeLocal);
    if (s < e) {
      if (p.daysOfWeek.includes(weekday) && minute >= s && minute < e) return p;
    } else {
      const prevDay = (weekday + 6) % 7;
      if ((p.daysOfWeek.includes(weekday) && minute >= s) || (p.daysOfWeek.includes(prevDay) && minute < e)) {
        return p;
      }
    }
  }
  return null;
}

export function isTariffEffectiveInWindow(
  tariff: EnergyTariffProfileDto,
  windowStartIso: string,
  departureIso: string
): { valid: boolean; reason?: string } {
  const startYmd = windowStartIso.slice(0, 10);
  const depYmd = departureIso.slice(0, 10);
  if (tariff.effectiveEndDate && startYmd > tariff.effectiveEndDate) {
    return { valid: false, reason: `Tariff "${tariff.tariffName}" expired on ${tariff.effectiveEndDate}.` };
  }
  if (depYmd < tariff.effectiveStartDate) {
    return { valid: false, reason: `Tariff "${tariff.tariffName}" is not effective until ${tariff.effectiveStartDate}.` };
  }
  return { valid: true };
}

function formatZonedHhmm(timestampMs: number, timeZone: string): { hhmm: string; ymd: string } {
  const clock = getZonedWallClock(timestampMs, timeZone);
  const hh = String(Math.floor(clock.minutesSinceMidnight / 60)).padStart(2, '0');
  const mm = String(clock.minutesSinceMidnight % 60).padStart(2, '0');
  return { hhmm: `${hh}:${mm}`, ymd: clock.dateIso };
}

function mapPlanRow(
  row: Record<string, unknown>,
  windows: TariffPlanWindowDto[],
  tariffName: string | null = null
): TariffAwareChargingPlanDto {
  return {
    id: String(row.id),
    deviceId: String(row.device_id),
    targetProfileId: (row.target_profile_id as string | null) ?? null,
    tariffProfileId: (row.tariff_profile_id as string | null) ?? null,
    tariffName,
    tariffVersion: numOrNull(row.tariff_version),
    linkedScheduleId: (row.linked_schedule_id as string | null) ?? null,
    optimizationObjective: row.optimization_objective as TariffPlanObjective,
    planStatus: row.plan_status as TariffPlanStatus,
    userTimezone: String(row.user_timezone ?? 'UTC'),
    windowStartAt: String(row.window_start_at),
    departureAt: String(row.departure_at),
    plannedStartAt: (row.planned_start_at as string | null) ?? null,
    plannedEndAt: (row.planned_end_at as string | null) ?? null,
    targetBatteryPercent: numOrNull(row.target_battery_percent),
    estimatedDurationMinutes: numOrNull(row.estimated_duration_minutes),
    estimatedEnergyWh: numOrNull(row.estimated_energy_wh),
    measuredEnergyWh: numOrNull(row.measured_energy_wh),
    estimatedElectricityCost: numOrNull(row.estimated_electricity_cost),
    currency: (row.currency as SupportedTariffCurrency | null) ?? null,
    measurementProvenance:
      (row.measurement_provenance as EnergyMeasurementSource) ?? 'UNAVAILABLE',
    confidenceLevel:
      (row.confidence_level as TariffAwareChargingPlanDto['confidenceLevel']) ?? 'UNAVAILABLE',
    costCoverageStatus:
      (row.cost_coverage_status as TariffAwareChargingPlanDto['costCoverageStatus']) ?? 'UNKNOWN_COST',
    departureFeasible: Boolean(row.departure_feasible),
    requiresReview: Boolean(row.requires_review),
    reviewReason: (row.review_reason as string | null) ?? null,
    assumptions: Array.isArray(row.assumptions) ? row.assumptions.map(String) : [],
    limitations: Array.isArray(row.limitations) ? row.limitations.map(String) : [],
    windows,
    alternatives: Array.isArray(row.alternatives)
      ? (row.alternatives as TariffPlanAlternativeDto[])
      : [],
    failureOrBlockReason: (row.failure_or_block_reason as string | null) ?? null,
    generatedAt: String(row.generated_at ?? row.created_at ?? new Date().toISOString()),
    acceptedAt: (row.accepted_at as string | null) ?? null,
    expiresAt: String(row.expires_at ?? row.departure_at),
  };
}

export const tariffAwareChargingPlannerService = {
  /**
   * Generates a bounded, deterministic, cost-aware charging plan recommendation.
   * NEVER triggers hardware charging or skips safety checks.
   */
  async generatePlan(
    auth: AuthenticatedUserContext,
    deviceId: string,
    rawBody: Record<string, unknown>,
    nowMs = Date.now()
  ): Promise<TariffAwareChargingPlanDto> {
    const parsed = generateTariffPlanSchema.parse(rawBody);
    const timezone = parsed.timezone ?? 'UTC';
    validateIanaTimezone(timezone);

    const windowStartMs = parsed.windowStartAt
      ? new Date(parsed.windowStartAt).getTime()
      : nowMs;
    const departureMs = new Date(parsed.departureAt).getTime();

    if (!Number.isFinite(windowStartMs) || !Number.isFinite(departureMs)) {
      throw new ApiError(400, 'INVALID_PLAN_TIMESTAMPS', 'Invalid start or departure timestamp.');
    }
    if (departureMs <= nowMs + 5 * 60_000) {
      throw new ApiError(
        400,
        'INVALID_DEPARTURE_TIME',
        'Departure timestamp must be at least 5 minutes in the future.'
      );
    }
    if (departureMs <= windowStartMs) {
      throw new ApiError(
        400,
        'INVALID_PLAN_WINDOW',
        'Departure timestamp must be strictly after windowStartAt.'
      );
    }

    const admin = createSupabaseAdminClient();
    const { data: dev } = await admin
      .from('devices')
      .select('*')
      .eq('id', deviceId)
      .eq('owner_id', auth.userId)
      .is('deleted_at', null)
      .maybeSingle();

    if (!dev) {
      throw new ApiError(404, 'DEVICE_NOT_FOUND', 'Device not found for your account.');
    }

    if (parsed.targetProfileId) {
      const { data: prof } = await admin
        .from('target_device_profiles')
        .select('id, owner_id, charger_device_id, category, is_controller_phone, display_name')
        .eq('id', parsed.targetProfileId)
        .eq('owner_id', auth.userId)
        .maybeSingle();
      if (!prof) {
        throw new ApiError(403, 'FORBIDDEN', 'Target profile does not belong to your account.');
      }
    }

    // Load tariffs & enforce explicit tariff constraints if tariffProfileId was chosen
    const allTariffs = await chargingCostCalculationService.listTariffs(auth);
    const windowStartIso = new Date(windowStartMs).toISOString();
    const departureIso = new Date(departureMs).toISOString();
    let selectedTariff: EnergyTariffProfileDto | null = null;

    if (parsed.tariffProfileId) {
      const explicit = allTariffs.find((t) => t.id === parsed.tariffProfileId);
      if (!explicit) {
        throw new ApiError(404, 'TARIFF_NOT_FOUND', 'Selected electricity tariff profile not found.');
      }
      const eff = isTariffEffectiveInWindow(explicit, windowStartIso, departureIso);
      if (!eff.valid) {
        throw new ApiError(400, 'TARIFF_OUTSIDE_EFFECTIVE_DATES', eff.reason ?? 'Tariff not active in window.');
      }
      selectedTariff = explicit;
    } else {
      selectedTariff =
        allTariffs.find((t) => t.isActive && isTariffEffectiveInWindow(t, windowStartIso, departureIso).valid) ??
        null;
    }

    const safeQ = async <T>(fn: () => Promise<T>, fallback: T): Promise<T> => {
      try {
        return await fn();
      } catch {
        return fallback;
      }
    };

    const [
      telemetryRows,
      activeProfileRow,
      optPrefRow,
      schedules,
      pdEval,
    ] = await Promise.all([
      safeQ(async () => {
        const r = await admin
          .from('device_telemetry')
          .select('*')
          .eq('device_id', deviceId)
          .order('reported_at', { ascending: false })
          .limit(120);
        return (r?.data as Array<Record<string, unknown>> | null) ?? [];
      }, []),
      safeQ(async () => {
        const r = await admin
          .from('target_device_profiles')
          .select('*')
          .eq('charger_device_id', deviceId)
          .eq('is_active', true)
          .limit(1);
        return (r?.data as Array<Record<string, unknown>> | null)?.[0] ?? null;
      }, null),
      safeQ(async () => {
        const r = await admin
          .from('charging_optimization_preferences')
          .select('*')
          .eq('device_id', deviceId)
          .maybeSingle();
        return (r?.data as Record<string, unknown> | null) ?? null;
      }, null),
      safeQ(async () => automationRepository.listSchedules(admin, deviceId), []),
      safeQ(async () => usbPdNegotiationService.evaluateDeviceCapabilities(deviceId), null),
    ]);

    const safetyGate = await safetyPolicyService.evaluateDeviceSafetyGate({
      deviceId,
      deviceRow: dev as Record<string, unknown>,
      triggerSource: 'automation',
      nowMs,
    });

    const targetProfileId =
      parsed.targetProfileId ??
      (activeProfileRow?.id ? String(activeProfileRow.id) : null);
    const targetKind = activeProfileRow
      ? activeProfileRow.is_controller_phone
        ? 'controller_phone'
        : String(activeProfileRow.category ?? 'other')
      : String(dev.target_device_kind ?? 'unverified');

    // Trusted target SoC inspection (never fabricate missing target telemetry!)
    const batteryRows = telemetryRows.filter(
      (r) => r.battery_percentage !== null && r.battery_percentage !== undefined
    );
    const latestBattery = batteryRows[0];
    let trustedSoc: number | null = null;
    const assumptions: string[] = [];
    const limitations: string[] = [];

    if (
      latestBattery &&
      latestBattery.device_association_verified !== false &&
      isSourceAllowedForTargetKind(
        latestBattery.source ? String(latestBattery.source) : null,
        targetKind
      )
    ) {
      const cls = classifyBatteryTelemetry(
        {
          percentage: Number(latestBattery.battery_percentage),
          reportedAt: String(latestBattery.reported_at),
          source: String(latestBattery.source),
        },
        nowMs
      );
      if (cls.freshness === TelemetryFreshness.FRESH && cls.percentage !== null) {
        trustedSoc = cls.percentage;
      } else {
        limitations.push(cls.reason);
      }
    } else {
      limitations.push(
        'Verified target-device battery percentage is unavailable; cannot compute battery SoC completion certainty.'
      );
    }

    const longevityMaxPct = Number(optPrefRow?.max_target_percent ?? 95);
    const desiredTargetPct =
      parsed.optimizationObjective === 'BATTERY_LONGEVITY'
        ? Math.min(parsed.targetBatteryPercent ?? 85, longevityMaxPct)
        : parsed.targetBatteryPercent ?? Number(optPrefRow?.stop_at_percent ?? 85);

    const verifiedPowerW = pdEval?.limitExplanation.isVerifiedCeiling
      ? pdEval.limitExplanation.allowedPowerW
      : pdEval?.limitExplanation.allowedPowerW ?? null;

    if (!pdEval?.limitExplanation.isVerifiedCeiling) {
      limitations.push(
        `Charging power capability is conservatively bounded at ${verifiedPowerW ?? 15}W (unverified hardware/cable ceiling).`
      );
    }

    const rateEstimate = computeChargingRateEstimate({
      deviceId,
      targetProfileId,
      targetDeviceKind: targetKind,
      telemetryRows: telemetryRows.map((r) => ({
        battery_percentage: numOrNull(r.battery_percentage),
        reported_at: String(r.reported_at),
        source: r.source ? String(r.source) : null,
        device_association_verified: r.device_association_verified as boolean | null,
        target_profile_id: r.target_profile_id ? String(r.target_profile_id) : null,
        power_state: r.power_state ? String(r.power_state) : null,
      })),
      measuredElectricalPowerW: pdEval?.latestMeasuredPowerW ?? null,
      negotiatedPowerW: pdEval?.activeContract?.powerW ?? null,
      verifiedMaxPowerW: verifiedPowerW,
      nowMs,
    });

    // Determine planned duration strictly from genuine rate + SoC OR explicit user duration
    let durationMinutes: number | null = parsed.desiredDurationMinutes ?? null;
    let measurementProvenance: EnergyMeasurementSource = 'UNAVAILABLE';
    let confidenceLevel: TariffAwareChargingPlanDto['confidenceLevel'] = 'UNAVAILABLE';

    if (
      durationMinutes === null &&
      trustedSoc !== null &&
      rateEstimate.status === 'AVAILABLE' &&
      rateEstimate.estimatedRatePctPerHour
    ) {
      const deltaPct = Math.max(0, desiredTargetPct - trustedSoc);
      durationMinutes =
        deltaPct === 0
          ? 0
          : Math.max(SLOT_MINUTES, Math.ceil((deltaPct / rateEstimate.estimatedRatePctPerHour) * 60));
      confidenceLevel = rateEstimate.confidenceLevel;
      measurementProvenance = 'INTEGRATED_ELECTRICAL_TELEMETRY';
      assumptions.push(
        `Required duration (${durationMinutes}m) estimated from verified ${trustedSoc}% -> ${desiredTargetPct}% using ${rateEstimate.estimatedRatePctPerHour}%/hr historical rate.`
      );
    } else if (durationMinutes !== null) {
      confidenceLevel = pdEval?.latestMeasuredPowerW ? 'MEDIUM' : 'LOW';
      measurementProvenance = 'ESTIMATED_ENERGY';
      assumptions.push(
        `Using explicit user-configured duration of ${durationMinutes} minutes (does not claim battery chemical target completion without verified SoC telemetry).`
      );
    } else {
      // Fall back to explicit duration recommendation window (e.g., 120m bounded planning window) flagged as ESTIMATED/UNAVAILABLE
      durationMinutes = Math.min(
        Number(optPrefRow?.max_charging_duration_minutes ?? 120),
        Math.max(SLOT_MINUTES, Math.floor((departureMs - windowStartMs) / 60_000))
      );
      confidenceLevel = 'UNAVAILABLE';
      measurementProvenance = 'UNAVAILABLE';
      limitations.push(
        'Target SoC or charging-rate history unavailable; generated an estimated fallback schedule window without promising a battery charge percentage.'
      );
    }

    const activeWatts = pdEval?.latestMeasuredPowerW ?? verifiedPowerW ?? null;
    if (activeWatts !== null && measurementProvenance === 'UNAVAILABLE') {
      measurementProvenance = 'ESTIMATED_ENERGY';
    }
    if (activeWatts !== null) {
      assumptions.push(
        `Estimated controller electrical output power (${activeWatts}W) reflects USB-C output only and does not equal stored battery energy.`
      );
    }

    const totalAvailMinutes = Math.floor((departureMs - windowStartMs) / 60_000);
    const departureFeasible = durationMinutes <= totalAvailMinutes;
    if (!departureFeasible) {
      limitations.push(
        `Requested duration (${durationMinutes}m) exceeds available time (${totalAvailMinutes}m) before departure.`
      );
    }

    // Divide planning window into bounded 15-min slots & score tariff cost + schedule eligibility
    const effectiveWindowEndMs = Math.min(departureMs, windowStartMs + MAX_SLOTS * SLOT_MINUTES * 60_000);
    const totalSlots = Math.max(1, Math.floor((effectiveWindowEndMs - windowStartMs) / (SLOT_MINUTES * 60_000)));
    const neededSlots =
      durationMinutes === 0 ? 0 : Math.min(totalSlots, Math.max(1, Math.ceil(durationMinutes / SLOT_MINUTES)));

    interface EvaluatedSlot {
      idx: number;
      startMs: number;
      endMs: number;
      periodLabel: string;
      periodType: 'PEAK' | 'OFF_PEAK' | 'STANDARD' | 'NONE';
      ratePerKwh: number | null;
      slotEnergyWh: number | null;
      slotCost: number | null;
      eligible: boolean;
      rejectReason: string | null;
    }

    const slots: EvaluatedSlot[] = [];
    for (let i = 0; i < totalSlots; i += 1) {
      const sMs = windowStartMs + i * SLOT_MINUTES * 60_000;
      const eMs = Math.min(effectiveWindowEndMs, sMs + SLOT_MINUTES * 60_000);
      const midMs = (sMs + eMs) / 2;

      let periodLabel = 'No Active Tariff';
      let periodType: EvaluatedSlot['periodType'] = 'NONE';
      let ratePerKwh: number | null = null;

      if (selectedTariff) {
        if (selectedTariff.pricingType === 'TIME_OF_USE' && selectedTariff.periods.length > 0) {
          const clock = getZonedWallClock(midMs, selectedTariff.timezone);
          const matched = matchPeriodForSlot(selectedTariff.periods, clock.weekday, clock.minutesSinceMidnight);
          periodLabel = matched?.periodLabel ?? 'Standard';
          periodType = matched?.periodType ?? 'STANDARD';
          ratePerKwh = matched ? matched.pricePerKwh : selectedTariff.pricePerKwh;
        } else {
          periodLabel = selectedTariff.tariffName;
          periodType = 'STANDARD';
          ratePerKwh = selectedTariff.pricePerKwh;
        }
      }

      const slotEnergyWh =
        activeWatts !== null ? Number(((activeWatts * (eMs - sMs)) / 3_600_000).toFixed(4)) : null;
      const slotCost =
        slotEnergyWh !== null && ratePerKwh !== null
          ? multiplyWhByRateMicroSafe(slotEnergyWh, ratePerKwh)
          : null;

      // Check existing schedule conflicts (e.g. STOP_ONLY windows)
      const schedOut = evaluateSchedules(schedules, midMs);
      let eligible = safetyGate.chargingAllowed && dev.connection_status === 'online';
      let rejectReason: string | null = null;

      if (!safetyGate.chargingAllowed) {
        eligible = false;
        rejectReason = safetyGate.blockReasons[0] ?? 'Safety restriction active.';
      } else if (dev.connection_status !== 'online') {
        eligible = false;
        rejectReason = 'Charger controller is currently offline.';
      } else if (schedOut.activeSchedule?.scheduleAction === 'STOP_ONLY') {
        eligible = false;
        rejectReason = `Blocked by STOP_ONLY schedule "${schedOut.activeSchedule.scheduleName}".`;
      }

      slots.push({
        idx: i,
        startMs: sMs,
        endMs: eMs,
        periodLabel,
        periodType,
        ratePerKwh,
        slotEnergyWh,
        slotCost,
        eligible,
        rejectReason,
      });
    }

    // Bounded sliding-window candidate search across contiguous runs of neededSlots
    interface CandidateRun {
      startIdx: number;
      endIdx: number;
      startMs: number;
      endMs: number;
      energyWh: number | null;
      costRaw: number | null;
      peakRatio: number;
      score: number;
    }

    const candidates: CandidateRun[] = [];
    if (neededSlots > 0) {
      for (let s = 0; s <= totalSlots - neededSlots; s += 1) {
        const slice = slots.slice(s, s + neededSlots);
        if (slice.some((sl) => !sl.eligible)) continue;
        const eSum = slice.every((sl) => sl.slotEnergyWh !== null)
          ? slice.reduce((acc, sl) => acc + (sl.slotEnergyWh ?? 0), 0)
          : null;
        const cSum = slice.every((sl) => sl.slotCost !== null)
          ? slice.reduce((acc, sl) => acc + (sl.slotCost ?? 0), 0)
          : null;
        const peakRatio = slice.filter((sl) => sl.periodType === 'PEAK').length / slice.length;
        candidates.push({
          startIdx: s,
          endIdx: s + neededSlots - 1,
          startMs: slice[0].startMs,
          endMs: slice[slice.length - 1].endMs,
          energyWh: eSum !== null ? Number(eSum.toFixed(4)) : null,
          costRaw: cSum,
          peakRatio,
          score: 0,
        });
      }
    }

    // Rank eligible candidate windows cleanly by user objective
    const maxCost = Math.max(1e-9, ...candidates.map((c) => c.costRaw ?? 0));
    for (const c of candidates) {
      const normCost = c.costRaw !== null ? c.costRaw / maxCost : 0.5;
      const leadFrac = Math.max(0, (departureMs - c.endMs) / Math.max(1, departureMs - windowStartMs));
      const lateness = c.startMs / Math.max(1, departureMs);

      if (parsed.optimizationObjective === 'LOWEST_COST') {
        c.score = normCost * 0.9 + lateness * 0.1;
      } else if (parsed.optimizationObjective === 'DEPARTURE_READY') {
        c.score = (1 - leadFrac) * 0.8 + normCost * 0.2;
      } else if (parsed.optimizationObjective === 'BATTERY_LONGEVITY') {
        // Complete closer to departure while honoring lower cost to minimize 80%+ high-voltage dwell
        c.score = normCost * 0.55 + leadFrac * 0.45;
      } else if (
        parsed.optimizationObjective === 'USER_WINDOW' ||
        parsed.optimizationObjective === 'MANUAL_WITH_TARIFF'
      ) {
        c.score = c.startIdx === 0 ? 0 : 1 + c.startIdx;
      } else {
        // BALANCED_COST_AND_DEPARTURE
        c.score = normCost * 0.65 + (1 - leadFrac) * 0.35;
      }
    }

    candidates.sort((a, b) => a.score - b.score);
    const best = candidates[0] ?? null;

    let planStatus: TariffPlanStatus = 'PLAN_RECOMMENDED';
    let failureOrBlockReason: string | null = null;
    if (!safetyGate.chargingAllowed) {
      planStatus = 'PLAN_BLOCKED_BY_SAFETY';
      failureOrBlockReason = safetyGate.blockReasons.join(' ');
    } else if (neededSlots > 0 && !best) {
      planStatus = 'PLAN_GENERATED';
      failureOrBlockReason =
        dev.connection_status !== 'online'
          ? 'Charger controller is currently offline; cannot verify an active charging window.'
          : 'No eligible contiguous charging window satisfied schedule and safety rules.';
    }

    const totalCost =
      best?.costRaw !== null && best?.costRaw !== undefined && selectedTariff
        ? roundMoney(best.costRaw, selectedTariff.currency)
        : null;

    const costCoverageStatus: TariffAwareChargingPlanDto['costCoverageStatus'] = !selectedTariff
      ? 'UNKNOWN_COST'
      : measurementProvenance === 'UNAVAILABLE' || confidenceLevel === 'UNAVAILABLE'
      ? 'INCOMPLETE_COVERAGE'
      : 'ESTIMATED_FULL';

    // Map selected vs rejected/alternative windows clearly for explainability
    const evaluatedWindows: TariffPlanWindowDto[] = slots.slice(0, 24).map((sl) => {
      const inBest = best ? sl.idx >= best.startIdx && sl.idx <= best.endIdx : false;
      return {
        windowStart: new Date(sl.startMs).toISOString(),
        windowEnd: new Date(sl.endMs).toISOString(),
        tariffPeriodLabel: sl.periodLabel,
        tariffPeriodType: sl.periodType,
        ratePerKwh: sl.ratePerKwh,
        estimatedEnergyWh: sl.slotEnergyWh,
        estimatedCost:
          sl.slotCost !== null && selectedTariff ? roundMoney(sl.slotCost, selectedTariff.currency) : null,
        currency: selectedTariff?.currency ?? null,
        selectionStatus: inBest ? 'SELECTED' : 'REJECTED',
        rejectionReason: inBest
          ? null
          : sl.rejectReason ??
            (sl.periodType === 'PEAK'
              ? 'Peak tariff window skipped in favor of lower-cost period.'
              : 'Outside highest-ranked optimization window.'),
      };
    });

    // Build top meaningful alternatives (e.g. Immediate Start + Departure-Ready)
    const alternatives: TariffPlanAlternativeDto[] = [];
    if (candidates.length > 1) {
      const alt = candidates[candidates.length - 1];
      alternatives.push({
        label: 'Immediate / Earliest Eligible Window',
        objective: 'DEPARTURE_READY',
        plannedStartAt: new Date(candidates.find((c) => c.startIdx === 0)?.startMs ?? alt.startMs).toISOString(),
        plannedEndAt: new Date(candidates.find((c) => c.startIdx === 0)?.endMs ?? alt.endMs).toISOString(),
        estimatedDurationMinutes: durationMinutes,
        estimatedEnergyWh: alt.energyWh,
        estimatedElectricityCost:
          alt.costRaw !== null && selectedTariff ? roundMoney(alt.costRaw, selectedTariff.currency) : null,
        currency: selectedTariff?.currency ?? null,
        departureFeasible,
        reason: 'Starts immediately for maximum departure margin.',
      });
    }

    const idemKey =
      parsed.idempotencyKey ??
      `plan_${deviceId}_${parsed.optimizationObjective}_${windowStartIso.slice(0, 16)}_${departureIso.slice(0, 16)}`;

    // Return existing idempotent plan if already generated with identical key
    const existingPlan = await safeQ(async () => {
      const r = await admin
        .from('charging_optimization_plans')
        .select('*')
        .eq('owner_id', auth.userId)
        .eq('idempotency_key', idemKey)
        .maybeSingle();
      return (r?.data as Record<string, unknown> | null) ?? null;
    }, null);
    if (existingPlan) {
      return mapPlanRow(
        existingPlan as Record<string, unknown>,
        evaluatedWindows,
        selectedTariff?.tariffName ?? null
      );
    }

    const planRowPayload = {
      owner_id: auth.userId,
      device_id: deviceId,
      target_profile_id: targetProfileId,
      tariff_profile_id: selectedTariff?.id ?? null,
      tariff_version: selectedTariff?.version ?? null,
      optimization_objective: parsed.optimizationObjective,
      plan_status: planStatus,
      user_timezone: timezone,
      window_start_at: windowStartIso,
      departure_at: departureIso,
      planned_start_at: best ? new Date(best.startMs).toISOString() : null,
      planned_end_at: best ? new Date(best.endMs).toISOString() : null,
      target_battery_percent: trustedSoc !== null ? desiredTargetPct : null,
      estimated_duration_minutes: durationMinutes,
      estimated_energy_wh: best?.energyWh ?? null,
      measured_energy_wh: null,
      estimated_electricity_cost: totalCost,
      currency: selectedTariff?.currency ?? null,
      measurement_provenance: measurementProvenance,
      confidence_level: confidenceLevel,
      cost_coverage_status: costCoverageStatus,
      departure_feasible: departureFeasible,
      requires_review: false,
      assumptions,
      limitations: Array.from(new Set(limitations)),
      alternatives,
      failure_or_block_reason: failureOrBlockReason,
      idempotency_key: idemKey,
      generated_at: new Date(nowMs).toISOString(),
      expires_at: departureIso,
    };

    const { data: insertedPlan, error: insErr } = await admin
      .from('charging_optimization_plans')
      .insert(planRowPayload)
      .select('*')
      .single();

    if (insErr || !insertedPlan) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to persist tariff charging plan.');
    }

    // Persist windows & initial audit event cleanly
    if (evaluatedWindows.length > 0) {
      await safeQ(
        async () =>
          admin.from('charging_optimization_plan_windows').insert(
            evaluatedWindows.map((w) => ({
              plan_id: insertedPlan.id,
              owner_id: auth.userId,
              window_start: w.windowStart,
              window_end: w.windowEnd,
              tariff_period_label: w.tariffPeriodLabel,
              tariff_period_type: w.tariffPeriodType,
              rate_per_kwh: w.ratePerKwh,
              estimated_energy_wh: w.estimatedEnergyWh,
              estimated_cost: w.estimatedCost,
              currency: w.currency,
              selection_status: w.selectionStatus,
              rejection_reason: w.rejectionReason,
            }))
          ),
        null
      );
    }

    await safeQ(
      async () =>
        admin.from('charging_optimization_plan_events').insert({
          plan_id: insertedPlan.id,
          owner_id: auth.userId,
          event_type: planStatus,
          previous_state: null,
          new_state: planStatus,
          explanation:
            failureOrBlockReason ??
            `Generated ${parsed.optimizationObjective} charging plan without activating output relay.`,
          source_event_id: `gen_${insertedPlan.id}`,
        }),
      null
    );

    if (planStatus === 'PLAN_BLOCKED_BY_SAFETY') {
      await notificationDispatcherService
        .dispatch({
          userId: auth.userId,
          deviceId,
          deviceName: String(dev.device_name),
          eventType: 'tariff_plan_blocked_by_safety',
          sourceEventId: `plan_blk_${insertedPlan.id}`,
          message: failureOrBlockReason ?? 'Tariff charging plan blocked by safety restrictions.',
        })
        .catch(() => undefined);
    } else if (!departureFeasible) {
      await notificationDispatcherService
        .dispatch({
          userId: auth.userId,
          deviceId,
          deviceName: String(dev.device_name),
          eventType: 'tariff_plan_departure_missed',
          sourceEventId: `plan_dep_${insertedPlan.id}`,
          message: `Estimated charging duration exceeds available time before departure (${departureIso}).`,
        })
        .catch(() => undefined);
    } else if (planStatus === 'PLAN_RECOMMENDED') {
      await notificationDispatcherService
        .dispatch({
          userId: auth.userId,
          deviceId,
          deviceName: String(dev.device_name),
          eventType: 'tariff_plan_recommended',
          sourceEventId: `plan_rec_${insertedPlan.id}`,
          message: `Tariff-aware charging plan is ready for explicit approval (${parsed.optimizationObjective}).`,
        })
        .catch(() => undefined);
    }

    return mapPlanRow(
      insertedPlan as Record<string, unknown>,
      evaluatedWindows,
      selectedTariff?.tariffName ?? null
    );
  },

  /**
   * Explicit owner consent step: links accepted plan to the established `charging_schedules`
   * automation infrastructure cleanly (no separate competing scheduler!).
   */
  async acceptPlan(
    auth: AuthenticatedUserContext,
    deviceId: string,
    planId: string,
    input?: { replaceExisting?: boolean },
    nowMs = Date.now()
  ): Promise<TariffAwareChargingPlanDto> {
    const admin = createSupabaseAdminClient();
    const { data: planRow } = await admin
      .from('charging_optimization_plans')
      .select('*')
      .eq('id', planId)
      .eq('device_id', deviceId)
      .eq('owner_id', auth.userId)
      .maybeSingle();

    if (!planRow) {
      throw new ApiError(404, 'PLAN_NOT_FOUND', 'Charging plan not found for your account.');
    }

    // Idempotent accept if already accepted/scheduled
    if (planRow.plan_status === 'PLAN_ACCEPTED' || planRow.plan_status === 'PLAN_SCHEDULED') {
      return mapPlanRow(planRow as Record<string, unknown>, []);
    }

    if (
      planRow.plan_status === 'PLAN_CANCELLED' ||
      planRow.plan_status === 'PLAN_EXPIRED' ||
      planRow.plan_status === 'PLAN_FAILED'
    ) {
      throw new ApiError(
        409,
        'PLAN_NOT_ELIGIBLE',
        `Plan in status "${String(planRow.plan_status)}" cannot be accepted.`
      );
    }

    // Check expiration & missed departure
    const expiresMs = new Date(String(planRow.expires_at)).getTime();
    if (Number.isFinite(expiresMs) && nowMs >= expiresMs) {
      await admin
        .from('charging_optimization_plans')
        .update({ plan_status: 'PLAN_EXPIRED', updated_at: new Date(nowMs).toISOString() })
        .eq('id', planId);
      throw new ApiError(409, 'PLAN_EXPIRED', 'Charging plan window has expired; generate a new plan.');
    }

    // Revalidate device & safety gate immediately before scheduling
    const { data: dev } = await admin
      .from('devices')
      .select('*')
      .eq('id', deviceId)
      .eq('owner_id', auth.userId)
      .is('deleted_at', null)
      .maybeSingle();

    if (!dev) {
      throw new ApiError(404, 'DEVICE_NOT_FOUND', 'Device not found.');
    }

    const safetyGate = await safetyPolicyService.evaluateDeviceSafetyGate({
      deviceId,
      deviceRow: dev as Record<string, unknown>,
      triggerSource: 'automation',
      nowMs,
    });
    if (!safetyGate.chargingAllowed) {
      throw new ApiError(
        423,
        'SAFETY_LOCKED',
        safetyGate.blockReasons.join(' ') || 'Safety restrictions block plan scheduling.'
      );
    }

    if (!planRow.planned_start_at || !planRow.planned_end_at) {
      throw new ApiError(
        409,
        'NO_ELIGIBLE_WINDOW',
        'Plan has no eligible charging window to schedule.'
      );
    }

    // Check conflicting active plans or enabled schedules unless replaceExisting confirmed
    const { data: existingActivePlans } = await admin
      .from('charging_optimization_plans')
      .select('id, linked_schedule_id')
      .eq('device_id', deviceId)
      .eq('owner_id', auth.userId)
      .in('plan_status', ['PLAN_ACCEPTED', 'PLAN_SCHEDULED', 'PLAN_EXECUTING']);

    const conflictingPlans = (existingActivePlans ?? []).filter((p) => String(p.id) !== planId);
    if (conflictingPlans.length > 0 && !input?.replaceExisting) {
      throw new ApiError(
        409,
        'ACTIVE_PLAN_CONFLICT',
        'Another charging plan is already active; confirm replacement to substitute it.'
      );
    }

    // Also check overlapping existing schedules
    const schedules = await automationRepository.listSchedules(admin, deviceId);
    const startMs = new Date(String(planRow.planned_start_at)).getTime();
    const endMs = new Date(String(planRow.planned_end_at)).getTime();
    const midMs = (startMs + endMs) / 2;
    const schedEval = evaluateSchedules(schedules, midMs);
    if (
      schedEval.activeSchedule &&
      !conflictingPlans.some((cp) => String(cp.linked_schedule_id) === schedEval.activeSchedule?.id) &&
      !input?.replaceExisting
    ) {
      throw new ApiError(
        409,
        'SCHEDULE_CONFLICT',
        `Window overlaps existing schedule "${schedEval.activeSchedule.scheduleName}". Confirm replacement or adjust window.`
      );
    }

    // Cancel replaced active plans & disable their linked schedules safely
    const nowIso = new Date(nowMs).toISOString();
    for (const cp of conflictingPlans) {
      await admin
        .from('charging_optimization_plans')
        .update({
          plan_status: 'PLAN_CANCELLED',
          replaced_by_plan_id: planId,
          updated_at: nowIso,
        })
        .eq('id', cp.id);
      if (cp.linked_schedule_id) {
        await admin
          .from('charging_schedules')
          .update({ enabled: false, archived_at: nowIso })
          .eq('id', cp.linked_schedule_id);
      }
    }

    // Register authoritative one-time schedule on charging_schedules for the existing schedule processor
    const tz = String(planRow.user_timezone ?? 'UTC');
    const localStart = formatZonedHhmm(startMs, tz);
    const localEnd = formatZonedHhmm(endMs, tz);

    const { data: createdSchedule, error: schedErr } = await admin
      .from('charging_schedules')
      .insert({
        device_id: deviceId,
        owner_id: auth.userId,
        target_profile_id: planRow.target_profile_id ?? null,
        schedule_name: `Tariff Plan (${String(planRow.optimization_objective)})`,
        start_time: localStart.hhmm,
        end_time: localEnd.hhmm,
        timezone: tz,
        repeat_days: [],
        repeat_weekly: false,
        is_one_time: true,
        scheduled_date: localStart.ymd,
        schedule_action: 'CHARGE_WINDOW',
        priority: 25,
        enabled: true,
      })
      .select('id')
      .single();

    if (schedErr || !createdSchedule) {
      throw new ApiError(500, 'SCHEDULE_CREATION_FAILED', 'Unable to bind approved plan to scheduler.');
    }

    const { data: updatedPlan } = await admin
      .from('charging_optimization_plans')
      .update({
        plan_status: 'PLAN_SCHEDULED',
        linked_schedule_id: createdSchedule.id,
        accepted_at: nowIso,
        requires_review: false,
        review_reason: null,
        updated_at: nowIso,
      })
      .eq('id', planId)
      .select('*')
      .single();

    await admin.from('charging_optimization_plan_events').insert([
      {
        plan_id: planId,
        owner_id: auth.userId,
        event_type: 'PLAN_ACCEPTED',
        previous_state: String(planRow.plan_status),
        new_state: 'PLAN_ACCEPTED',
        explanation: 'Owner explicitly approved tariff-aware charging plan.',
        source_event_id: `acc_${planId}`,
      },
      {
        plan_id: planId,
        owner_id: auth.userId,
        event_type: 'PLAN_SCHEDULED',
        previous_state: 'PLAN_ACCEPTED',
        new_state: 'PLAN_SCHEDULED',
        explanation: `Bound to one-time schedule ${createdSchedule.id} (${localStart.ymd} ${localStart.hhmm}–${localEnd.hhmm} ${tz}).`,
        source_event_id: `sch_${planId}`,
      },
    ]);

    await notificationDispatcherService
      .dispatch({
        userId: auth.userId,
        deviceId,
        deviceName: String(dev.device_name),
        eventType: 'tariff_plan_scheduled',
        sourceEventId: `plan_sched_${planId}`,
        message: `Charging plan scheduled for ${localStart.ymd} ${localStart.hhmm}–${localEnd.hhmm} (${tz}).`,
      })
      .catch(() => undefined);

    return mapPlanRow((updatedPlan ?? planRow) as Record<string, unknown>, []);
  },

  async cancelPlan(
    auth: AuthenticatedUserContext,
    deviceId: string,
    planId: string,
    reason?: string,
    nowMs = Date.now()
  ): Promise<TariffAwareChargingPlanDto> {
    const admin = createSupabaseAdminClient();
    const { data: planRow } = await admin
      .from('charging_optimization_plans')
      .select('*')
      .eq('id', planId)
      .eq('device_id', deviceId)
      .eq('owner_id', auth.userId)
      .maybeSingle();

    if (!planRow) {
      throw new ApiError(404, 'PLAN_NOT_FOUND', 'Charging plan not found for your account.');
    }

    if (planRow.plan_status === 'PLAN_CANCELLED') {
      return mapPlanRow(planRow as Record<string, unknown>, []);
    }

    const nowIso = new Date(nowMs).toISOString();
    const prevState = String(planRow.plan_status);

    if (planRow.linked_schedule_id) {
      await admin
        .from('charging_schedules')
        .update({ enabled: false, archived_at: nowIso })
        .eq('id', planRow.linked_schedule_id);
    }

    // If pending/executing, request safe POWER_OFF through verified gateway (do not flip relay directly!)
    if (prevState === 'PLAN_EXECUTING') {
      await deviceCommandDeliveryService
        .dispatchRemoteCommand(
          {
            deviceId,
            ownerId: auth.userId,
            commandType: 'POWER_OFF',
            payload: { source: 'tariff_plan_cancelled', planId },
            commandIdentifier: `cancel_plan_${planId.slice(0, 12)}`,
            onDuplicate: 'return_existing',
          },
          nowMs
        )
        .catch(() => undefined);
    }

    const { data: updated } = await admin
      .from('charging_optimization_plans')
      .update({
        plan_status: 'PLAN_CANCELLED',
        failure_or_block_reason: reason ?? 'Cancelled by owner.',
        updated_at: nowIso,
      })
      .eq('id', planId)
      .select('*')
      .single();

    try {
      await admin.from('charging_optimization_plan_events').insert({
        plan_id: planId,
        owner_id: auth.userId,
        event_type: 'PLAN_CANCELLED',
        previous_state: prevState,
        new_state: 'PLAN_CANCELLED',
        explanation: reason ?? 'Cancelled by owner.',
        source_event_id: `can_${planId}`,
      });
    } catch {
      // Idempotent cancellation event
    }

    return mapPlanRow((updated ?? planRow) as Record<string, unknown>, []);
  },

  async listPlans(
    auth: AuthenticatedUserContext,
    deviceId: string,
    limit = 20
  ): Promise<{ items: TariffAwareChargingPlanDto[]; total: number | null }> {
    const { data, count, error } = await auth.supabase
      .from('charging_optimization_plans')
      .select('*', { count: 'exact' })
      .eq('device_id', deviceId)
      .eq('owner_id', auth.userId)
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to list tariff charging plans.');
    }

    return {
      items: (data ?? []).map((r) => mapPlanRow(r as Record<string, unknown>, [])),
      total: count ?? null,
    };
  },

  async getPlanDetail(
    auth: AuthenticatedUserContext,
    deviceId: string,
    planId: string
  ): Promise<{ plan: TariffAwareChargingPlanDto; events: TariffPlanEventDto[] }> {
    const { data: planRow } = await auth.supabase
      .from('charging_optimization_plans')
      .select('*')
      .eq('id', planId)
      .eq('device_id', deviceId)
      .eq('owner_id', auth.userId)
      .maybeSingle();

    if (!planRow) {
      throw new ApiError(404, 'PLAN_NOT_FOUND', 'Charging plan not found for your account.');
    }

    const [{ data: winRows }, { data: evtRows }] = await Promise.all([
      auth.supabase
        .from('charging_optimization_plan_windows')
        .select('*')
        .eq('plan_id', planId)
        .order('window_start', { ascending: true }),
      auth.supabase
        .from('charging_optimization_plan_events')
        .select('*')
        .eq('plan_id', planId)
        .order('created_at', { ascending: false }),
    ]);

    const windows: TariffPlanWindowDto[] = (winRows ?? []).map((w) => ({
      id: String(w.id),
      windowStart: String(w.window_start),
      windowEnd: String(w.window_end),
      tariffPeriodLabel: String(w.tariff_period_label),
      tariffPeriodType: w.tariff_period_type as TariffPlanWindowDto['tariffPeriodType'],
      ratePerKwh: numOrNull(w.rate_per_kwh),
      estimatedEnergyWh: numOrNull(w.estimated_energy_wh),
      estimatedCost: numOrNull(w.estimated_cost),
      currency: (w.currency as SupportedTariffCurrency | null) ?? null,
      selectionStatus: w.selection_status as TariffPlanWindowDto['selectionStatus'],
      rejectionReason: (w.rejection_reason as string | null) ?? null,
    }));

    const events: TariffPlanEventDto[] = (evtRows ?? []).map((e) => ({
      id: String(e.id),
      planId: String(e.plan_id),
      eventType: String(e.event_type),
      previousState: (e.previous_state as string | null) ?? null,
      newState: String(e.new_state),
      explanation: String(e.explanation),
      createdAt: String(e.created_at),
    }));

    return {
      plan: mapPlanRow(planRow as Record<string, unknown>, windows),
      events,
    };
  },

  async refreshPlan(
    auth: AuthenticatedUserContext,
    deviceId: string,
    planId: string,
    nowMs = Date.now()
  ): Promise<TariffAwareChargingPlanDto> {
    const { plan } = await this.getPlanDetail(auth, deviceId, planId);
    // Re-generate fresh recommendation without mutating an already active plan silently
    return this.generatePlan(
      auth,
      deviceId,
      {
        targetProfileId: plan.targetProfileId,
        optimizationObjective: plan.optimizationObjective,
        departureAt: plan.departureAt,
        desiredDurationMinutes: plan.estimatedDurationMinutes ?? undefined,
        timezone: plan.userTimezone,
      },
      nowMs
    );
  },

  /**
   * Called whenever a user updates an electricity tariff rate/periods:
   * marks active/scheduled plans referencing the changed tariff with `requires_review = true`
   * instead of silently changing already accepted charging windows.
   */
  async flagPlansAffectedByTariffUpdate(input: {
    ownerId: string;
    tariffId: string;
    newTariffName: string;
    nowMs?: number;
  }): Promise<number> {
    const admin = createSupabaseAdminClient();
    const { data: affected } = await admin
      .from('charging_optimization_plans')
      .select('id, device_id, plan_status')
      .eq('owner_id', input.ownerId)
      .eq('tariff_profile_id', input.tariffId)
      .in('plan_status', ['PLAN_ACCEPTED', 'PLAN_SCHEDULED']);

    const list = (affected ?? []) as Array<Record<string, unknown>>;
    if (list.length === 0) return 0;

    const nowIso = new Date(input.nowMs ?? Date.now()).toISOString();
    for (const p of list) {
      await admin
        .from('charging_optimization_plans')
        .update({
          requires_review: true,
          review_reason: `Electricity tariff "${input.newTariffName}" was updated after plan approval; review estimated costs and windows.`,
          updated_at: nowIso,
        })
        .eq('id', p.id);

      await notificationDispatcherService
        .dispatch({
          userId: input.ownerId,
          deviceId: String(p.device_id),
          eventType: 'tariff_plan_review_required',
          sourceEventId: `plan_rev_${p.id}_${input.tariffId}`,
          message: `Tariff "${input.newTariffName}" changed after plan acceptance; review your scheduled charging plan.`,
        })
        .catch(() => undefined);
    }

    return list.length;
  },
};
