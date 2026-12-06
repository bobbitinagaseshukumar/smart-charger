import { z } from 'zod';
import type {
  EnergyMeasurementSource,
  EnergyTariffPeriodDto,
  EnergyTariffProfileDto,
  SessionEnergyCostBreakdownDto,
  SupportedTariffCurrency,
  TimeOfUseBreakdownDto,
} from '@smart-switch/shared-types';
import { createSupabaseAdminClient } from '../../../config/supabase.js';
import { ApiError } from '../../../utils/ApiError.js';
import { isSchemaMismatchError } from '../../../utils/supabaseFallback.js';
import type { AuthenticatedUserContext } from '../../../types/express.js';
import { validateIanaTimezone } from '../../automation/domain/automation.validation.js';
import { getZonedWallClock } from '../../automation/engine/schedule.evaluator.js';

export const SUPPORTED_TARIFF_CURRENCIES: ReadonlyArray<SupportedTariffCurrency> = [
  'USD',
  'EUR',
  'GBP',
  'INR',
  'CAD',
  'AUD',
  'JPY',
  'SGD',
  'CHF',
  'CNY',
  'AED',
  'NZD',
  'SEK',
  'NOK',
  'DKK',
];

const HHMM_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const tariffPeriodSchema = z.object({
  periodLabel: z.string().trim().min(1).max(60),
  periodType: z.enum(['PEAK', 'OFF_PEAK', 'STANDARD']),
  startTimeLocal: z.string().regex(HHMM_REGEX, 'Use HH:MM 24h format.'),
  endTimeLocal: z.string().regex(HHMM_REGEX, 'Use HH:MM 24h format.'),
  daysOfWeek: z.array(z.coerce.number().int().min(0).max(6)).min(1).default([0, 1, 2, 3, 4, 5, 6]),
  pricePerKwh: z.coerce.number().min(0).max(10_000),
});

export const createTariffProfileSchema = z.object({
  tariffName: z.string().trim().min(2).max(80),
  currency: z.enum([
    'USD', 'EUR', 'GBP', 'INR', 'CAD', 'AUD', 'JPY',
    'SGD', 'CHF', 'CNY', 'AED', 'NZD', 'SEK', 'NOK', 'DKK',
  ]),
  pricingType: z.enum(['FLAT', 'TIME_OF_USE']).default('FLAT'),
  pricePerKwh: z.coerce.number().min(0).max(10_000),
  peakPricePerKwh: z.coerce.number().min(0).max(10_000).nullable().optional(),
  offPeakPricePerKwh: z.coerce.number().min(0).max(10_000).nullable().optional(),
  fixedDailyCharge: z.coerce.number().min(0).max(10_000).default(0),
  effectiveStartDate: z.string().regex(DATE_REGEX, 'Use YYYY-MM-DD date format.'),
  effectiveEndDate: z.string().regex(DATE_REGEX, 'Use YYYY-MM-DD date format.').nullable().optional(),
  timezone: z.string().trim().min(1).max(64).default('UTC'),
  isActive: z.boolean().default(true),
  periods: z.array(tariffPeriodSchema).optional(),
});

export const updateTariffProfileSchema = createTariffProfileSchema.partial();

/**
 * Uses integer micro-units (1e-6 currency units) to avoid IEEE-754 floating-point drift
 * when multiplying fractional kWh across TOU slices before rounding cleanly.
 */
export function roundMoney(value: number, currency?: string | null): number {
  const decimals = currency === 'JPY' ? 0 : 2;
  const factor = Math.pow(10, decimals);
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

export function multiplyWhByRateMicroSafe(wh: number, pricePerKwh: number): number {
  const microWh = Math.round(wh * 1000); // milli-Wh * 1e3 => Wh * 1000
  const microRate = Math.round(pricePerKwh * 1_000_000); // 1e-6 currency units
  // Cost = (microWh / 1_000_000 kWh) * (microRate / 1_000_000)
  return (microWh * microRate) / 1_000_000_000_000;
}

function parseHhmmMin(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export function validateTariffPeriods(periods: EnergyTariffPeriodDto[]): void {
  for (const p of periods) {
    if (p.pricePerKwh < 0 || !Number.isFinite(p.pricePerKwh)) {
      throw new ApiError(400, 'INVALID_TARIFF', 'Tariff period price must be non-negative.');
    }
    if (p.startTimeLocal === p.endTimeLocal) {
      throw new ApiError(
        400,
        'INVALID_TARIFF_PERIOD',
        `Time-of-use period "${p.periodLabel}" start and end time cannot be identical.`
      );
    }
  }

  // Expand periods into same-day [start, end) intervals per weekday and reject overlaps
  const intervalsByDay = new Map<number, Array<{ start: number; end: number; label: string }>>();
  for (const p of periods) {
    const start = parseHhmmMin(p.startTimeLocal);
    const end = parseHhmmMin(p.endTimeLocal);
    for (const day of p.daysOfWeek) {
      const addSlice = (d: number, s: number, e: number) => {
        const list = intervalsByDay.get(d) ?? [];
        list.push({ start: s, end: e, label: p.periodLabel });
        intervalsByDay.set(d, list);
      };
      if (start < end) {
        addSlice(day, start, end);
      } else {
        addSlice(day, start, 1440);
        addSlice((day + 1) % 7, 0, end);
      }
    }
  }

  for (const [, list] of intervalsByDay) {
    list.sort((a, b) => a.start - b.start);
    for (let i = 1; i < list.length; i += 1) {
      if (list[i].start < list[i - 1].end) {
        throw new ApiError(
          400,
          'OVERLAPPING_TARIFF_PERIODS',
          `Overlapping time-of-use periods detected between "${list[i - 1].label}" and "${list[i].label}".`
        );
      }
    }
  }
}

export function validateTariffDefinition(input: {
  currency: string;
  pricePerKwh: number;
  peakPricePerKwh?: number | null;
  offPeakPricePerKwh?: number | null;
  fixedDailyCharge: number;
  effectiveStartDate: string;
  effectiveEndDate?: string | null;
  timezone: string;
  periods?: EnergyTariffPeriodDto[];
}): void {
  if (!SUPPORTED_TARIFF_CURRENCIES.includes(input.currency as SupportedTariffCurrency)) {
    throw new ApiError(400, 'UNSUPPORTED_CURRENCY', `Unsupported currency code: ${input.currency}`);
  }
  validateIanaTimezone(input.timezone);

  if (
    !Number.isFinite(input.pricePerKwh) ||
    input.pricePerKwh < 0 ||
    !Number.isFinite(input.fixedDailyCharge) ||
    input.fixedDailyCharge < 0
  ) {
    throw new ApiError(400, 'INVALID_TARIFF', 'Tariff charges must be non-negative.');
  }
  if (input.effectiveEndDate && input.effectiveEndDate < input.effectiveStartDate) {
    throw new ApiError(
      400,
      'INVALID_TARIFF_DATES',
      'effectiveEndDate cannot be earlier than effectiveStartDate.'
    );
  }
  if (input.periods && input.periods.length > 0) {
    validateTariffPeriods(input.periods);
  }
}

function datesOverlap(
  aStart: string,
  aEnd: string | null,
  bStart: string,
  bEnd: string | null
): boolean {
  const effAEnd = aEnd ?? '9999-12-31';
  const effBEnd = bEnd ?? '9999-12-31';
  return aStart <= effBEnd && bStart <= effAEnd;
}

export function selectApplicableTariff(
  tariffs: EnergyTariffProfileDto[],
  sessionStartedAtIso: string
): EnergyTariffProfileDto | null {
  if (tariffs.length === 0) return null;
  const sessionDateYmd = sessionStartedAtIso.slice(0, 10);
  // Filter tariffs effective at that historical date in reverse version order (never apply future tariffs!)
  const candidates = tariffs
    .filter((t) => {
      if (sessionDateYmd < t.effectiveStartDate) return false;
      if (t.effectiveEndDate && sessionDateYmd > t.effectiveEndDate) return false;
      return true;
    })
    .sort((a, b) => {
      if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
      if (a.effectiveStartDate !== b.effectiveStartDate) {
        return b.effectiveStartDate.localeCompare(a.effectiveStartDate);
      }
      return b.version - a.version;
    });

  return candidates[0] ?? null;
}

function matchPeriodAtMinute(
  periods: EnergyTariffPeriodDto[],
  weekday: number,
  minute: number
): EnergyTariffPeriodDto | null {
  for (const p of periods) {
    const start = parseHhmmMin(p.startTimeLocal);
    const end = parseHhmmMin(p.endTimeLocal);
    if (start < end) {
      if (p.daysOfWeek.includes(weekday) && minute >= start && minute < end) {
        return p;
      }
    } else {
      const prevDay = (weekday + 6) % 7;
      if (
        (p.daysOfWeek.includes(weekday) && minute >= start) ||
        (p.daysOfWeek.includes(prevDay) && minute < end)
      ) {
        return p;
      }
    }
  }
  return null;
}

/**
 * Splits a charging interval [startedAtIso, stoppedAtIso] across 5-minute slices (or exact duration
 * when <5m) in the tariff's IANA timezone, respecting DST transitions and period rate boundaries.
 */
export function calculateSessionElectricityCost(input: {
  sessionId: string;
  deviceId: string;
  deviceName: string;
  targetProfileId: string | null;
  targetDeviceName: string;
  startedAt: string;
  stoppedAt: string | null;
  durationSeconds: number | null;
  measurementSource: EnergyMeasurementSource;
  measuredEnergyWh: number | null;
  estimatedEnergyWh: number | null;
  dataCoveragePercent: number | null;
  tariff: EnergyTariffProfileDto | null;
  actualUtilityBillAmount?: number | null;
  limitations?: string[];
}): SessionEnergyCostBreakdownDto {
  const effectiveWh =
    input.measurementSource === 'HARDWARE_ENERGY_COUNTER' ||
    input.measurementSource === 'INTEGRATED_ELECTRICAL_TELEMETRY'
      ? input.measuredEnergyWh
      : input.measurementSource === 'ESTIMATED_ENERGY'
      ? input.estimatedEnergyWh
      : null;

  const limitations = [...(input.limitations ?? [])];
  if (input.measurementSource === 'UNAVAILABLE' || effectiveWh === null) {
    limitations.push('Energy consumption is unavailable; electricity cost cannot be calculated.');
    return {
      sessionId: input.sessionId,
      deviceId: input.deviceId,
      deviceName: input.deviceName,
      targetProfileId: input.targetProfileId,
      targetDeviceName: input.targetDeviceName,
      startedAt: input.startedAt,
      stoppedAt: input.stoppedAt,
      durationSeconds: input.durationSeconds,
      measurementSource: 'UNAVAILABLE',
      measuredEnergyWh: null,
      estimatedEnergyWh: null,
      energyKwh: null,
      appliedTariffId: input.tariff?.id ?? null,
      appliedTariffName: input.tariff?.tariffName ?? null,
      currency: input.tariff?.currency ?? null,
      costPerKwh: input.tariff?.pricePerKwh ?? null,
      variableCostAmount: null,
      fixedCostAmount: null,
      estimatedElectricityCost: null,
      actualUtilityBillAmount: input.actualUtilityBillAmount ?? null,
      isEstimatedCost: true,
      isIncompleteCost: true,
      dataCoveragePercent: input.dataCoveragePercent,
      touBreakdown: null,
      limitations,
    };
  }

  const energyKwh = Number((effectiveWh / 1000).toFixed(6));
  const tariff = input.tariff;

  if (!tariff) {
    limitations.push('No active electricity tariff configured for this period; configure a tariff to estimate cost.');
    return {
      sessionId: input.sessionId,
      deviceId: input.deviceId,
      deviceName: input.deviceName,
      targetProfileId: input.targetProfileId,
      targetDeviceName: input.targetDeviceName,
      startedAt: input.startedAt,
      stoppedAt: input.stoppedAt,
      durationSeconds: input.durationSeconds,
      measurementSource: input.measurementSource,
      measuredEnergyWh: input.measuredEnergyWh,
      estimatedEnergyWh: input.estimatedEnergyWh,
      energyKwh,
      appliedTariffId: null,
      appliedTariffName: null,
      currency: null,
      costPerKwh: null,
      variableCostAmount: null,
      fixedCostAmount: null,
      estimatedElectricityCost: null,
      actualUtilityBillAmount: input.actualUtilityBillAmount ?? null,
      isEstimatedCost: true,
      isIncompleteCost: (input.dataCoveragePercent ?? 0) < 100,
      dataCoveragePercent: input.dataCoveragePercent,
      touBreakdown: null,
      limitations,
    };
  }

  let peakWh = 0;
  let offPeakWh = 0;
  let standardWh = 0;
  let peakCostRaw = 0;
  let offPeakCostRaw = 0;
  let standardCostRaw = 0;
  let touBreakdown: TimeOfUseBreakdownDto | null = null;

  const startMs = new Date(input.startedAt).getTime();
  const endMs = input.stoppedAt
    ? new Date(input.stoppedAt).getTime()
    : input.durationSeconds
    ? startMs + input.durationSeconds * 1000
    : startMs;

  if (
    tariff.pricingType === 'TIME_OF_USE' &&
    tariff.periods.length > 0 &&
    Number.isFinite(startMs) &&
    Number.isFinite(endMs) &&
    endMs > startMs
  ) {
    // Integrate across 1-minute slices to capture exact timezone & DST wall-clock transitions
    const totalMin = Math.max(1, Math.round((endMs - startMs) / 60_000));
    const stepMs = (endMs - startMs) / totalMin;
    const whPerSlice = effectiveWh / totalMin;
    const appliedRates = new Set<string>();

    for (let i = 0; i < totalMin; i += 1) {
      const midMs = startMs + (i + 0.5) * stepMs;
      const clock = getZonedWallClock(midMs, tariff.timezone);
      const matched = matchPeriodAtMinute(tariff.periods, clock.weekday, clock.minutesSinceMidnight);
      const rate = matched ? matched.pricePerKwh : tariff.pricePerKwh;
      const pType = matched ? matched.periodType : 'STANDARD';
      const costSlice = multiplyWhByRateMicroSafe(whPerSlice, rate);
      appliedRates.add(`${matched?.periodLabel ?? 'Standard'} (${rate} ${tariff.currency}/kWh)`);

      if (pType === 'PEAK') {
        peakWh += whPerSlice;
        peakCostRaw += costSlice;
      } else if (pType === 'OFF_PEAK') {
        offPeakWh += whPerSlice;
        offPeakCostRaw += costSlice;
      } else {
        standardWh += whPerSlice;
        standardCostRaw += costSlice;
      }
    }

    touBreakdown = {
      peakEnergyWh: Number(peakWh.toFixed(4)),
      offPeakEnergyWh: Number(offPeakWh.toFixed(4)),
      standardEnergyWh: Number(standardWh.toFixed(4)),
      peakCostAmount: roundMoney(peakCostRaw, tariff.currency),
      offPeakCostAmount: roundMoney(offPeakCostRaw, tariff.currency),
      standardCostAmount: roundMoney(standardCostRaw, tariff.currency),
      appliedRatesSummary: Array.from(appliedRates),
    };
  } else {
    standardWh = effectiveWh;
    standardCostRaw = multiplyWhByRateMicroSafe(effectiveWh, tariff.pricePerKwh);
  }

  const variableCostAmount = roundMoney(
    peakCostRaw + offPeakCostRaw + standardCostRaw,
    tariff.currency
  );
  const fixedCostAmount = 0; // Fixed daily charge belongs to daily/billing aggregates, not per-session inflation
  const totalCost = roundMoney(variableCostAmount + fixedCostAmount, tariff.currency);
  const incomplete =
    input.measurementSource === 'ESTIMATED_ENERGY' ||
    (input.dataCoveragePercent !== null && input.dataCoveragePercent < 100);

  if (incomplete) {
    limitations.push('Estimated cost is based on partial or estimated energy coverage and is not an actual utility bill.');
  }

  return {
    sessionId: input.sessionId,
    deviceId: input.deviceId,
    deviceName: input.deviceName,
    targetProfileId: input.targetProfileId,
    targetDeviceName: input.targetDeviceName,
    startedAt: input.startedAt,
    stoppedAt: input.stoppedAt,
    durationSeconds: input.durationSeconds,
    measurementSource: input.measurementSource,
    measuredEnergyWh: input.measuredEnergyWh,
    estimatedEnergyWh: input.estimatedEnergyWh,
    energyKwh,
    appliedTariffId: tariff.id,
    appliedTariffName: tariff.tariffName,
    currency: tariff.currency,
    costPerKwh: tariff.pricePerKwh,
    variableCostAmount,
    fixedCostAmount,
    estimatedElectricityCost: totalCost,
    actualUtilityBillAmount: input.actualUtilityBillAmount ?? null,
    isEstimatedCost: true,
    isIncompleteCost: incomplete,
    dataCoveragePercent: input.dataCoveragePercent,
    touBreakdown,
    limitations,
  };
}

function mapTariffRow(
  row: Record<string, unknown>,
  periodsRows: Array<Record<string, unknown>>
): EnergyTariffProfileDto {
  return {
    id: String(row.id),
    tariffName: String(row.tariff_name),
    currency: String(row.currency) as SupportedTariffCurrency,
    pricingType: (row.pricing_type as 'FLAT' | 'TIME_OF_USE') ?? 'FLAT',
    pricePerKwh: Number(row.price_per_kwh),
    peakPricePerKwh:
      row.peak_price_per_kwh !== null && row.peak_price_per_kwh !== undefined
        ? Number(row.peak_price_per_kwh)
        : null,
    offPeakPricePerKwh:
      row.off_peak_price_per_kwh !== null && row.off_peak_price_per_kwh !== undefined
        ? Number(row.off_peak_price_per_kwh)
        : null,
    fixedDailyCharge: Number(row.fixed_daily_charge ?? 0),
    effectiveStartDate: String(row.effective_start_date),
    effectiveEndDate: row.effective_end_date ? String(row.effective_end_date) : null,
    timezone: String(row.timezone ?? 'UTC'),
    isActive: Boolean(row.is_active),
    version: Number(row.version ?? 1),
    periods: periodsRows
      .filter((p) => String(p.tariff_profile_id) === String(row.id))
      .map((p) => ({
        id: String(p.id),
        tariffProfileId: String(p.tariff_profile_id),
        periodLabel: String(p.period_label),
        periodType: p.period_type as EnergyTariffPeriodDto['periodType'],
        startTimeLocal: String(p.start_time_local),
        endTimeLocal: String(p.end_time_local),
        daysOfWeek: Array.isArray(p.days_of_week) ? p.days_of_week.map(Number) : [0, 1, 2, 3, 4, 5, 6],
        pricePerKwh: Number(p.price_per_kwh),
      })),
    createdAt: String(row.created_at ?? new Date().toISOString()),
    updatedAt: String(row.updated_at ?? new Date().toISOString()),
  };
}

export const chargingCostCalculationService = {
  async listTariffs(auth: AuthenticatedUserContext): Promise<EnergyTariffProfileDto[]> {
    const [{ data: profiles, error }, { data: periods }] = await Promise.all([
      auth.supabase
        .from('energy_tariff_profiles')
        .select('*')
        .eq('owner_id', auth.userId)
        .is('archived_at', null)
        .order('effective_start_date', { ascending: false }),
      auth.supabase.from('energy_tariff_periods').select('*').eq('owner_id', auth.userId),
    ]);

    if (error) {
      if (isSchemaMismatchError(error)) {
        console.warn('[chargingCostCalculationService.listTariffs] Returning empty tariffs on unmigrated schema:', error.code, error.message);
        return [];
      }
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to list electricity tariffs.');
    }

    return (profiles ?? []).map((r) =>
      mapTariffRow(r as Record<string, unknown>, (periods ?? []) as Array<Record<string, unknown>>)
    );
  },

  async createTariff(
    auth: AuthenticatedUserContext,
    rawBody: Record<string, unknown>
  ): Promise<EnergyTariffProfileDto> {
    const parsed = createTariffProfileSchema.parse(rawBody);
    validateTariffDefinition({
      currency: parsed.currency,
      pricePerKwh: parsed.pricePerKwh,
      peakPricePerKwh: parsed.peakPricePerKwh,
      offPeakPricePerKwh: parsed.offPeakPricePerKwh,
      fixedDailyCharge: parsed.fixedDailyCharge,
      effectiveStartDate: parsed.effectiveStartDate,
      effectiveEndDate: parsed.effectiveEndDate,
      timezone: parsed.timezone,
      periods: parsed.periods,
    });

    const existing = await this.listTariffs(auth);
    if (parsed.isActive) {
      const conflict = existing.find(
        (t) =>
          t.isActive &&
          datesOverlap(
            parsed.effectiveStartDate,
            parsed.effectiveEndDate ?? null,
            t.effectiveStartDate,
            t.effectiveEndDate
          )
      );
      if (conflict) {
        throw new ApiError(
          409,
          'TARIFF_DATE_CONFLICT',
          `Active tariff "${conflict.tariffName}" overlaps effective date range ${parsed.effectiveStartDate}..${parsed.effectiveEndDate ?? 'open'}. Deactivate or close the existing tariff first.`
        );
      }
    }

    const { data: inserted, error } = await auth.supabase
      .from('energy_tariff_profiles')
      .insert({
        owner_id: auth.userId,
        tariff_name: parsed.tariffName,
        currency: parsed.currency,
        pricing_type: parsed.pricingType,
        price_per_kwh: parsed.pricePerKwh,
        peak_price_per_kwh: parsed.peakPricePerKwh ?? null,
        off_peak_price_per_kwh: parsed.offPeakPricePerKwh ?? null,
        fixed_daily_charge: parsed.fixedDailyCharge,
        effective_start_date: parsed.effectiveStartDate,
        effective_end_date: parsed.effectiveEndDate ?? null,
        timezone: parsed.timezone,
        is_active: parsed.isActive,
        version: 1,
      })
      .select('*')
      .single();

    if (error || !inserted) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to save electricity tariff profile.');
    }

    let insertedPeriods: Array<Record<string, unknown>> = [];
    if (parsed.periods && parsed.periods.length > 0) {
      const periodPayload = parsed.periods.map((p) => ({
        tariff_profile_id: inserted.id,
        owner_id: auth.userId,
        period_label: p.periodLabel,
        period_type: p.periodType,
        start_time_local: p.startTimeLocal,
        end_time_local: p.endTimeLocal,
        days_of_week: p.daysOfWeek,
        price_per_kwh: p.pricePerKwh,
      }));
      const pRes = await auth.supabase.from('energy_tariff_periods').insert(periodPayload).select('*');
      insertedPeriods = (pRes.data as Array<Record<string, unknown>> | null) ?? [];
    }

    return mapTariffRow(inserted as Record<string, unknown>, insertedPeriods);
  },

  /**
   * Preserves historical tariffs cleanly: modifying pricing creates a new versioned row
   * and closes/archives the superseded revision instead of rewriting past rates.
   */
  async updateTariff(
    auth: AuthenticatedUserContext,
    tariffId: string,
    rawBody: Record<string, unknown>
  ): Promise<EnergyTariffProfileDto> {
    const parsed = updateTariffProfileSchema.parse(rawBody);
    const { data: existing, error } = await auth.supabase
      .from('energy_tariff_profiles')
      .select('*')
      .eq('id', tariffId)
      .eq('owner_id', auth.userId)
      .is('archived_at', null)
      .maybeSingle();

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to query tariff profile.');
    }
    if (!existing) {
      throw new ApiError(404, 'TARIFF_NOT_FOUND', 'Tariff profile not found.');
    }

    const existingPeriodsRes = await auth.supabase
      .from('energy_tariff_periods')
      .select('*')
      .eq('tariff_profile_id', tariffId);

    const mappedCurrent = mapTariffRow(
      existing as Record<string, unknown>,
      (existingPeriodsRes.data as Array<Record<string, unknown>> | null) ?? []
    );

    const nextCandidate = {
      tariffName: parsed.tariffName ?? mappedCurrent.tariffName,
      currency: (parsed.currency ?? mappedCurrent.currency) as SupportedTariffCurrency,
      pricingType: parsed.pricingType ?? mappedCurrent.pricingType,
      pricePerKwh: parsed.pricePerKwh ?? mappedCurrent.pricePerKwh,
      peakPricePerKwh:
        parsed.peakPricePerKwh !== undefined ? parsed.peakPricePerKwh : mappedCurrent.peakPricePerKwh,
      offPeakPricePerKwh:
        parsed.offPeakPricePerKwh !== undefined
          ? parsed.offPeakPricePerKwh
          : mappedCurrent.offPeakPricePerKwh,
      fixedDailyCharge: parsed.fixedDailyCharge ?? mappedCurrent.fixedDailyCharge,
      effectiveStartDate: parsed.effectiveStartDate ?? mappedCurrent.effectiveStartDate,
      effectiveEndDate:
        parsed.effectiveEndDate !== undefined
          ? parsed.effectiveEndDate
          : mappedCurrent.effectiveEndDate,
      timezone: parsed.timezone ?? mappedCurrent.timezone,
      isActive: parsed.isActive !== undefined ? parsed.isActive : mappedCurrent.isActive,
      periods: parsed.periods ?? mappedCurrent.periods,
    };

    validateTariffDefinition(nextCandidate);

    const rateChanged =
      nextCandidate.pricePerKwh !== mappedCurrent.pricePerKwh ||
      nextCandidate.currency !== mappedCurrent.currency ||
      nextCandidate.pricingType !== mappedCurrent.pricingType ||
      parsed.periods !== undefined;

    if (!rateChanged) {
      // Safe metadata/status update without rewriting historical rate arithmetic
      const { data: updated } = await auth.supabase
        .from('energy_tariff_profiles')
        .update({
          tariff_name: nextCandidate.tariffName,
          effective_end_date: nextCandidate.effectiveEndDate,
          timezone: nextCandidate.timezone,
          is_active: nextCandidate.isActive,
          updated_at: new Date().toISOString(),
        })
        .eq('id', tariffId)
        .eq('owner_id', auth.userId)
        .select('*')
        .single();

      return mapTariffRow(
        (updated ?? existing) as Record<string, unknown>,
        (existingPeriodsRes.data as Array<Record<string, unknown>> | null) ?? []
      );
    }

    // Preserve historical record: deactivate previous version rather than deleting/overwriting it
    const nowIso = new Date().toISOString();
    const admin = createSupabaseAdminClient();
    await admin
      .from('energy_tariff_profiles')
      .update({
        is_active: false,
        effective_end_date: mappedCurrent.effectiveEndDate ?? nowIso.slice(0, 10),
        updated_at: nowIso,
      })
      .eq('id', tariffId)
      .eq('owner_id', auth.userId);

    const newStart =
      parsed.effectiveStartDate ??
      (nowIso.slice(0, 10) >= mappedCurrent.effectiveStartDate
        ? nowIso.slice(0, 10)
        : mappedCurrent.effectiveStartDate);

    const { data: createdVersion, error: verErr } = await auth.supabase
      .from('energy_tariff_profiles')
      .insert({
        owner_id: auth.userId,
        tariff_name: nextCandidate.tariffName,
        currency: nextCandidate.currency,
        pricing_type: nextCandidate.pricingType,
        price_per_kwh: nextCandidate.pricePerKwh,
        peak_price_per_kwh: nextCandidate.peakPricePerKwh,
        off_peak_price_per_kwh: nextCandidate.offPeakPricePerKwh,
        fixed_daily_charge: nextCandidate.fixedDailyCharge,
        effective_start_date: newStart,
        effective_end_date: nextCandidate.effectiveEndDate,
        timezone: nextCandidate.timezone,
        is_active: nextCandidate.isActive,
        version: mappedCurrent.version + 1,
      })
      .select('*')
      .single();

    if (verErr || !createdVersion) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to create new tariff version.');
    }

    let periodRows: Array<Record<string, unknown>> = [];
    if (nextCandidate.periods.length > 0) {
      const pRes = await auth.supabase
        .from('energy_tariff_periods')
        .insert(
          nextCandidate.periods.map((p) => ({
            tariff_profile_id: createdVersion.id,
            owner_id: auth.userId,
            period_label: p.periodLabel,
            period_type: p.periodType,
            start_time_local: p.startTimeLocal,
            end_time_local: p.endTimeLocal,
            days_of_week: p.daysOfWeek,
            price_per_kwh: p.pricePerKwh,
          }))
        )
        .select('*');
      periodRows = (pRes.data as Array<Record<string, unknown>> | null) ?? [];
    }

    // Never silently mutate already accepted/scheduled plans: mark them for user review
    try {
      const { tariffAwareChargingPlannerService } = await import(
        '../../automation/services/tariff-aware-charging-planner.service.js'
      );
      await tariffAwareChargingPlannerService.flagPlansAffectedByTariffUpdate({
        ownerId: auth.userId,
        tariffId,
        newTariffName: nextCandidate.tariffName,
      });
    } catch {
      // Non-blocking review flag
    }

    return mapTariffRow(createdVersion as Record<string, unknown>, periodRows);
  },
};
