import type {
  DeviceEnergySummaryDto,
  EnergyDashboardOverviewDto,
  EnergyMeasurementRecordDto,
  EnergyMeasurementSource,
  EnergyPeriodBucketDto,
  EnergySavingInsightDto,
  EnergyTariffProfileDto,
  SessionEnergyCostBreakdownDto,
} from '@smart-switch/shared-types';
import { createSupabaseAdminClient } from '../../../config/supabase.js';
import { ApiError } from '../../../utils/ApiError.js';
import {
  BASE_CHARGING_SESSION_COLUMNS,
  isSchemaMismatchError,
} from '../../../utils/supabaseFallback.js';
import type { AuthenticatedUserContext } from '../../../types/express.js';
import { getZonedWallClock } from '../../automation/engine/schedule.evaluator.js';
import { notificationDispatcherService } from '../../notifications/services/notification-dispatcher.service.js';
import { getIsoWeekBucket } from './charging-statistics.service.js';
import {
  calculateSessionElectricityCost,
  chargingCostCalculationService,
  roundMoney,
  selectApplicableTariff,
} from './charging-cost-calculation.service.js';
import { estimateEnergyFromTelemetry } from './energy-estimation.service.js';

export const ENERGY_COST_DISCLAIMER =
  'Electricity cost figures are estimates derived from controller output energy measurements (Wh / 1000 * configured tariff). They exclude power supply conversion losses and do not constitute an official utility bill.';

function numOrNull(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export function resolveEnergyMeasurementSource(row: Record<string, unknown>): {
  source: EnergyMeasurementSource;
  measuredWh: number | null;
  estimatedWh: number | null;
  coveragePct: number | null;
  limitations: string[];
} {
  const method = String(row.energy_method ?? 'unavailable');
  const rawMeasured = numOrNull(row.measured_energy_wh);
  const rawEstimated = numOrNull(row.estimated_energy_wh);
  const incomplete = Boolean(row.incomplete_telemetry);
  const limitations: string[] = [];

  if (rawMeasured !== null && rawMeasured < 0) {
    limitations.push('Rejected invalid negative hardware energy value.');
    return { source: 'UNAVAILABLE', measuredWh: null, estimatedWh: null, coveragePct: 0, limitations };
  }
  if (rawEstimated !== null && rawEstimated < 0) {
    limitations.push('Rejected invalid negative estimated energy value.');
    return { source: 'UNAVAILABLE', measuredWh: null, estimatedWh: null, coveragePct: 0, limitations };
  }

  if (method === 'hardware_counter' && rawMeasured !== null) {
    return {
      source: 'HARDWARE_ENERGY_COUNTER',
      measuredWh: Number(rawMeasured.toFixed(4)),
      estimatedWh: null,
      coveragePct: incomplete ? 65 : 100,
      limitations: incomplete ? ['Incomplete session telemetry window; counter gaps possible.'] : [],
    };
  }

  if (method === 'calculated_trapezoidal' && rawMeasured !== null) {
    return {
      source: 'INTEGRATED_ELECTRICAL_TELEMETRY',
      measuredWh: Number(rawMeasured.toFixed(4)),
      estimatedWh: null,
      coveragePct: incomplete ? 70 : 95,
      limitations: incomplete
        ? ['Partial electrical telemetry window; missing intervals skipped without extrapolation.']
        : [],
    };
  }

  if (rawMeasured !== null) {
    return {
      source: 'INTEGRATED_ELECTRICAL_TELEMETRY',
      measuredWh: Number(rawMeasured.toFixed(4)),
      estimatedWh: null,
      coveragePct: incomplete ? 70 : 95,
      limitations,
    };
  }

  if (rawEstimated !== null) {
    return {
      source: 'ESTIMATED_ENERGY',
      measuredWh: null,
      estimatedWh: Number(rawEstimated.toFixed(4)),
      coveragePct: incomplete ? 50 : 75,
      limitations: ['Calculated from partial V*I telemetry integration; not hardware counter verified.'],
    };
  }

  return {
    source: 'UNAVAILABLE',
    measuredWh: null,
    estimatedWh: null,
    coveragePct: 0,
    limitations: ['No verified energy counter or calibrated V*I telemetry samples available for this session.'],
  };
}

/**
 * Safely aggregates telemetry hardware energy counters without double counting duplicate rows
 * or losing cumulative totals when a controller restarts/resets its counter to zero.
 */
export function integrateHardwareEnergyCounters(
  samples: Array<{ energy_wh?: number | null; reported_at: string; telemetry_seq?: number | null }>
): { totalWh: number | null; counterResets: number; duplicateCount: number } {
  const ordered = samples
    .filter((s) => typeof s.energy_wh === 'number' && Number.isFinite(s.energy_wh) && s.energy_wh >= 0)
    .sort((a, b) => new Date(a.reported_at).getTime() - new Date(b.reported_at).getTime());

  if (ordered.length === 0) return { totalWh: null, counterResets: 0, duplicateCount: 0 };

  let total = 0;
  let prevVal: number | null = null;
  let prevTime: string | null = null;
  let prevSeq: number | null = null;
  let resets = 0;
  let duplicates = 0;

  for (const s of ordered) {
    const val = s.energy_wh as number;
    const seq = s.telemetry_seq ?? null;
    if (prevTime === s.reported_at || (seq !== null && prevSeq !== null && seq <= prevSeq)) {
      duplicates += 1;
      continue;
    }

    if (prevVal === null) {
      prevVal = val;
      prevTime = s.reported_at;
      prevSeq = seq;
      continue;
    }

    if (val >= prevVal) {
      total += val - prevVal;
    } else {
      // Counter reset to lower value cleanly preserves prior total and accumulates new delta
      resets += 1;
      total += val;
    }
    prevVal = val;
    prevTime = s.reported_at;
    prevSeq = seq;
  }

  return {
    totalWh: Number(total.toFixed(4)),
    counterResets: resets,
    duplicateCount: duplicates,
  };
}

function getBucketKeyInTimezone(
  dateIso: string,
  granularity: 'daily' | 'weekly' | 'monthly' | 'yearly',
  timezone: string
): string {
  const ms = new Date(dateIso).getTime();
  if (!Number.isFinite(ms)) return 'unknown';
  if (granularity === 'weekly') return getIsoWeekBucket(new Date(ms), timezone);
  const clock = getZonedWallClock(ms, timezone);
  if (granularity === 'daily') return clock.dateIso;
  if (granularity === 'monthly') return clock.dateIso.slice(0, 7);
  return clock.dateIso.slice(0, 4);
}

export function buildEnergyBuckets(input: {
  sessionCosts: SessionEnergyCostBreakdownDto[];
  granularity: 'daily' | 'weekly' | 'monthly' | 'yearly';
  timezone: string;
}): EnergyPeriodBucketDto[] {
  const map = new Map<
    string,
    {
      measuredWh: number;
      estimatedWh: number;
      hasAnyEnergy: boolean;
      hasMissing: boolean;
      sessions: number;
      coverageSum: number;
      coverageCount: number;
      costSum: number;
      hasCost: boolean;
      currency: EnergyPeriodBucketDto['currency'];
    }
  >();

  for (const sc of input.sessionCosts) {
    const key = getBucketKeyInTimezone(sc.startedAt, input.granularity, input.timezone);
    const entry = map.get(key) ?? {
      measuredWh: 0,
      estimatedWh: 0,
      hasAnyEnergy: false,
      hasMissing: false,
      sessions: 0,
      coverageSum: 0,
      coverageCount: 0,
      costSum: 0,
      hasCost: false,
      currency: sc.currency,
    };

    entry.sessions += 1;
    if (sc.measuredEnergyWh !== null) {
      entry.measuredWh += sc.measuredEnergyWh;
      entry.hasAnyEnergy = true;
    }
    if (sc.estimatedEnergyWh !== null) {
      entry.estimatedWh += sc.estimatedEnergyWh;
      entry.hasAnyEnergy = true;
    }
    if (sc.measurementSource === 'UNAVAILABLE' || sc.isIncompleteCost) {
      entry.hasMissing = true;
    }
    if (sc.dataCoveragePercent !== null) {
      entry.coverageSum += sc.dataCoveragePercent;
      entry.coverageCount += 1;
    }
    if (sc.estimatedElectricityCost !== null) {
      entry.costSum += sc.estimatedElectricityCost;
      entry.hasCost = true;
      entry.currency = entry.currency ?? sc.currency;
    }
    map.set(key, entry);
  }

  return Array.from(map.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([bucketKey, e]) => ({
      bucketKey,
      granularity: input.granularity,
      measuredEnergyWh: Number(e.measuredWh.toFixed(4)),
      estimatedEnergyWh: Number(e.estimatedWh.toFixed(4)),
      totalEnergyWh: e.hasAnyEnergy
        ? Number((e.measuredWh + e.estimatedWh).toFixed(4))
        : null,
      sessionCount: e.sessions,
      dataCoveragePercent:
        e.coverageCount > 0 ? Math.round(e.coverageSum / e.coverageCount) : null,
      estimatedCostAmount: e.hasCost ? roundMoney(e.costSum, e.currency) : null,
      currency: e.currency,
      hasMissingData: e.hasMissing,
    }));
}

export function buildEnergyInsights(input: {
  sessionCosts: SessionEnergyCostBreakdownDto[];
  dailyBuckets: EnergyPeriodBucketDto[];
  deviceBreakdown: DeviceEnergySummaryDto[];
  activeTariff: EnergyTariffProfileDto | null;
  nowMs?: number;
}): EnergySavingInsightDto[] {
  const nowIso = new Date(input.nowMs ?? Date.now()).toISOString();
  const insights: EnergySavingInsightDto[] = [];

  // 1. Daily spike compared with prior daily mean
  if (input.dailyBuckets.length >= 3) {
    const withTotals = input.dailyBuckets.filter((b) => b.totalEnergyWh !== null);
    if (withTotals.length >= 3) {
      const latest = withTotals[withTotals.length - 1];
      const prior = withTotals.slice(0, -1);
      const avgPrior =
        prior.reduce((a, b) => a + (b.totalEnergyWh ?? 0), 0) / prior.length;
      if (avgPrior > 10 && (latest.totalEnergyWh ?? 0) > avgPrior * 1.45) {
        insights.push({
          id: `ins_spike_${latest.bucketKey}`,
          deviceId: null,
          insightCode: 'UNUSUAL_DAILY_CONSUMPTION',
          severity: 'warning',
          title: 'Daily energy consumption above historical average',
          observation: `${latest.bucketKey} recorded ${latest.totalEnergyWh} Wh vs ${avgPrior.toFixed(1)} Wh historical daily mean across ${prior.length} prior days.`,
          recommendation:
            'Inspect active charging durations or high-power sessions on that day.',
          comparisonPeriod: `${prior[0].bucketKey} to ${latest.bucketKey}`,
          estimatedSavingsAmount: null,
          currency: input.activeTariff?.currency ?? null,
          assumptions: ['Calculated from recorded controller input energy totals only.'],
          isInformationalOnly: true,
          createdAt: nowIso,
        });
      }
    }
  }

  // 2. Peak -> Off-Peak tariff shifting opportunity (only estimated when TOU peak/off-peak rates exist!)
  if (
    input.activeTariff?.pricingType === 'TIME_OF_USE' &&
    input.activeTariff.periods.some((p) => p.periodType === 'PEAK') &&
    input.activeTariff.periods.some((p) => p.periodType === 'OFF_PEAK')
  ) {
    const peakWh = input.sessionCosts.reduce(
      (s, c) => s + (c.touBreakdown?.peakEnergyWh ?? 0),
      0
    );
    const peakRate =
      input.activeTariff.periods.find((p) => p.periodType === 'PEAK')?.pricePerKwh ?? 0;
    const offPeakRate =
      input.activeTariff.periods.find((p) => p.periodType === 'OFF_PEAK')?.pricePerKwh ?? 0;

    if (peakWh > 50 && peakRate > offPeakRate) {
      const estSavings = roundMoney(
        ((peakWh / 1000) * (peakRate - offPeakRate)),
        input.activeTariff.currency
      );
      insights.push({
        id: `ins_tou_${input.activeTariff.id}`,
        deviceId: null,
        insightCode: 'OFF_PEAK_TARIFF_OPPORTUNITY',
        severity: 'recommendation',
        title: 'Off-peak charging window could reduce estimated cost',
        observation: `${peakWh.toFixed(1)} Wh was consumed during configured Peak tariff hours (${peakRate} vs ${offPeakRate} ${input.activeTariff.currency}/kWh off-peak).`,
        recommendation:
          'Review Overnight Optimization or charging schedules to align flexible sessions with off-peak hours.',
        comparisonPeriod: 'Recent TOU sessions',
        estimatedSavingsAmount: estSavings,
        currency: input.activeTariff.currency,
        assumptions: [
          `Assumes shifting ${peakWh.toFixed(1)} Wh from peak (${peakRate}/kWh) to off-peak (${offPeakRate}/kWh).`,
          'Informational estimate only; does not alter schedules automatically.',
        ],
        isInformationalOnly: true,
        createdAt: nowIso,
      });
    }
  }

  // 3. Measurement coverage gap warning
  const missingCount = input.sessionCosts.filter(
    (s) => s.measurementSource === 'UNAVAILABLE' || s.isIncompleteCost
  ).length;
  if (input.sessionCosts.length > 0 && missingCount > 0) {
    insights.push({
      id: 'ins_coverage_gap',
      deviceId: null,
      insightCode: 'INSUFFICIENT_ENERGY_COVERAGE',
      severity: 'info',
      title: 'Incomplete energy measurement coverage in range',
      observation: `${missingCount} of ${input.sessionCosts.length} sessions had unavailable or partial energy measurements.`,
      recommendation:
        'Check hardware telemetry connectivity; estimated totals omit missing intervals instead of extrapolating.',
      comparisonPeriod: 'Selected period',
      estimatedSavingsAmount: null,
      currency: input.activeTariff?.currency ?? null,
      assumptions: ['Battery-side conversion efficiency is not claimed from input energy alone.'],
      isInformationalOnly: true,
      createdAt: nowIso,
    });
  }

  // 4. Highest energy consumer target device
  if (input.deviceBreakdown.length >= 2) {
    const top = [...input.deviceBreakdown]
      .filter((d) => d.totalEnergyWh !== null)
      .sort((a, b) => (b.totalEnergyWh ?? 0) - (a.totalEnergyWh ?? 0))[0];
    if (top && (top.totalEnergyWh ?? 0) > 0) {
      insights.push({
        id: `ins_top_dev_${top.deviceId}`,
        deviceId: top.deviceId,
        insightCode: 'TOP_ENERGY_TARGET_DEVICE',
        severity: 'info',
        title: `${top.targetDeviceName} accounted for highest recorded energy`,
        observation: `${top.targetDeviceName} drew ${top.totalEnergyWh} Wh across ${top.sessionsCount} sessions.`,
        recommendation: 'Monitor target charging threshold and session frequency if optimizing energy use.',
        comparisonPeriod: 'Selected period',
        estimatedSavingsAmount: null,
        currency: input.activeTariff?.currency ?? null,
        assumptions: ['Reflects charger output input Wh only.'],
        isInformationalOnly: true,
        createdAt: nowIso,
      });
    }
  }

  return insights;
}

export const energyConsumptionAnalyticsService = {
  async getDashboardOverview(
    auth: AuthenticatedUserContext,
    query: { deviceId?: string; from?: string; to?: string; timezone?: string },
    nowMs = Date.now()
  ): Promise<EnergyDashboardOverviewDto> {
    const timezone = query.timezone || 'UTC';
    const [{ data: devices, error: devErr }, tariffs] = await Promise.all([
      auth.supabase
        .from('devices')
        .select('id, device_name, connection_status')
        .eq('owner_id', auth.userId)
        .is('deleted_at', null),
      chargingCostCalculationService.listTariffs(auth),
    ]);

    if (devErr) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to query owner devices.');
    }

    const devMap = new Map<string, string>(
      (devices ?? []).map((d) => [String(d.id), String(d.device_name)])
    );

    const buildSessQ = (cols: string) => {
      let sessQ = auth.supabase
        .from('charging_sessions')
        .select(cols)
        .eq('owner_id', auth.userId)
        .order('started_at', { ascending: false })
        .limit(500);

      if (query.deviceId) sessQ = sessQ.eq('device_id', query.deviceId);
      if (query.from) sessQ = sessQ.gte('started_at', query.from);
      if (query.to) sessQ = sessQ.lte('started_at', query.to);
      return sessQ;
    };

    let { data: sessRows, error: sessErr } = await buildSessQ('*');
    if (sessErr && isSchemaMismatchError(sessErr)) {
      const fallback = await buildSessQ(BASE_CHARGING_SESSION_COLUMNS);
      sessRows = fallback.data;
      sessErr = fallback.error;
    }
    if (sessErr) {
      if (isSchemaMismatchError(sessErr)) {
        console.warn('[energyConsumptionAnalyticsService.getDashboardOverview] Schema mismatch on charging_sessions:', sessErr.code, sessErr.message);
        sessRows = [];
      } else {
        throw new ApiError(500, 'DATABASE_ERROR', 'Unable to load charging sessions.');
      }
    }

    const sessions = (sessRows ?? []) as unknown as Array<Record<string, unknown>>;
    const sessionCosts: SessionEnergyCostBreakdownDto[] = [];

    for (const row of sessions) {
      const devId = String(row.device_id);
      const startedAt = String(row.started_at);
      const res = resolveEnergyMeasurementSource(row);
      const applicableTariff = selectApplicableTariff(tariffs, startedAt);

      const costRecord = calculateSessionElectricityCost({
        sessionId: String(row.id),
        deviceId: devId,
        deviceName: devMap.get(devId) ?? 'Smart Charger',
        targetProfileId: row.target_profile_id ? String(row.target_profile_id) : null,
        targetDeviceName: String(
          row.target_display_name_snapshot ?? row.target_category_snapshot ?? 'Connected Target'
        ),
        startedAt,
        stoppedAt: row.stopped_at ? String(row.stopped_at) : null,
        durationSeconds: numOrNull(row.duration_seconds),
        measurementSource: res.source,
        measuredEnergyWh: res.measuredWh,
        estimatedEnergyWh: res.estimatedWh,
        dataCoveragePercent: res.coveragePct,
        tariff: applicableTariff,
        actualUtilityBillAmount: numOrNull(row.actual_utility_bill_amount),
        limitations: res.limitations,
      });
      sessionCosts.push(costRecord);
    }

    const dailyBuckets = buildEnergyBuckets({ sessionCosts, granularity: 'daily', timezone });
    const weeklyBuckets = buildEnergyBuckets({ sessionCosts, granularity: 'weekly', timezone });
    const monthlyBuckets = buildEnergyBuckets({ sessionCosts, granularity: 'monthly', timezone });
    const yearlyBuckets = buildEnergyBuckets({ sessionCosts, granularity: 'yearly', timezone });

    const todayKey = getBucketKeyInTimezone(new Date(nowMs).toISOString(), 'daily', timezone);
    const weekKey = getBucketKeyInTimezone(new Date(nowMs).toISOString(), 'weekly', timezone);
    const monthKey = getBucketKeyInTimezone(new Date(nowMs).toISOString(), 'monthly', timezone);

    const todayBucket = dailyBuckets.find((b) => b.bucketKey === todayKey);
    const weekBucket = weeklyBuckets.find((b) => b.bucketKey === weekKey);
    const monthBucket = monthlyBuckets.find((b) => b.bucketKey === monthKey);

    // Aggregate per device / target device cleanly
    const byDeviceMap = new Map<string, DeviceEnergySummaryDto & { covSum: number; covCnt: number; costRaw: number; hasCost: boolean }>();
    for (const sc of sessionCosts) {
      const k = `${sc.deviceId}:${sc.targetProfileId ?? sc.targetDeviceName}`;
      const existing = byDeviceMap.get(k) ?? {
        deviceId: sc.deviceId,
        deviceName: sc.deviceName,
        targetProfileId: sc.targetProfileId,
        targetDeviceName: sc.targetDeviceName,
        targetCategory: 'usb_c_target',
        sessionsCount: 0,
        measuredEnergyWh: 0,
        estimatedEnergyWh: 0,
        totalEnergyWh: null,
        estimatedCostAmount: null,
        currency: sc.currency,
        dataCoveragePercent: null,
        covSum: 0,
        covCnt: 0,
        costRaw: 0,
        hasCost: false,
      };
      existing.sessionsCount += 1;
      if (sc.measuredEnergyWh !== null) {
        existing.measuredEnergyWh = Number((existing.measuredEnergyWh + sc.measuredEnergyWh).toFixed(4));
        existing.totalEnergyWh = Number((existing.measuredEnergyWh + existing.estimatedEnergyWh).toFixed(4));
      }
      if (sc.estimatedEnergyWh !== null) {
        existing.estimatedEnergyWh = Number((existing.estimatedEnergyWh + sc.estimatedEnergyWh).toFixed(4));
        existing.totalEnergyWh = Number((existing.measuredEnergyWh + existing.estimatedEnergyWh).toFixed(4));
      }
      if (sc.estimatedElectricityCost !== null) {
        existing.costRaw += sc.estimatedElectricityCost;
        existing.hasCost = true;
        existing.estimatedCostAmount = roundMoney(existing.costRaw, existing.currency ?? sc.currency);
      }
      if (sc.dataCoveragePercent !== null) {
        existing.covSum += sc.dataCoveragePercent;
        existing.covCnt += 1;
        existing.dataCoveragePercent = Math.round(existing.covSum / existing.covCnt);
      }
      byDeviceMap.set(k, existing);
    }

    const deviceBreakdown: DeviceEnergySummaryDto[] = Array.from(byDeviceMap.values()).map(
      ({ covSum: _cs, covCnt: _cc, costRaw: _cr, hasCost: _hc, ...rest }) => rest
    );

    const activeTariff =
      tariffs.find((t) => t.isActive) ??
      selectApplicableTariff(tariffs, new Date(nowMs).toISOString());

    const coveredSessions = sessionCosts.filter((s) => s.measurementSource !== 'UNAVAILABLE');
    const coveragePct =
      sessionCosts.length > 0
        ? Math.round(
            sessionCosts.reduce((s, r) => s + (r.dataCoveragePercent ?? 0), 0) / sessionCosts.length
          )
        : null;

    const primaryMeasurementSource: EnergyMeasurementSource =
      coveredSessions.find((c) => c.measurementSource === 'HARDWARE_ENERGY_COUNTER')
        ? 'HARDWARE_ENERGY_COUNTER'
        : coveredSessions.find((c) => c.measurementSource === 'INTEGRATED_ELECTRICAL_TELEMETRY')
        ? 'INTEGRATED_ELECTRICAL_TELEMETRY'
        : coveredSessions.find((c) => c.measurementSource === 'ESTIMATED_ENERGY')
        ? 'ESTIMATED_ENERGY'
        : 'UNAVAILABLE';

    const insights = buildEnergyInsights({
      sessionCosts,
      dailyBuckets,
      deviceBreakdown,
      activeTariff,
      nowMs,
    });

    // Notify on notable insights / missing coverage with deduplication
    if (sessionCosts.length > 0 && primaryMeasurementSource === 'UNAVAILABLE') {
      await notificationDispatcherService
        .dispatch({
          userId: auth.userId,
          eventType: 'energy_measurement_unavailable',
          sourceEventId: `energy_unavail_${auth.userId}_${monthKey}`,
          message: 'Recent charging sessions have unavailable energy counter or V*I telemetry.',
        })
        .catch(() => undefined);
    }

    const offPeakIns = insights.find((i) => i.insightCode === 'OFF_PEAK_TARIFF_OPPORTUNITY');
    if (offPeakIns) {
      await notificationDispatcherService
        .dispatch({
          userId: auth.userId,
          eventType: 'off_peak_savings_opportunity',
          sourceEventId: `tou_save_${auth.userId}_${monthKey}`,
          message: offPeakIns.observation,
        })
        .catch(() => undefined);
    }

    // Check expiring active tariff (within 7 days)
    if (activeTariff?.effectiveEndDate) {
      const endMs = new Date(`${activeTariff.effectiveEndDate}T23:59:59Z`).getTime();
      const daysLeft = (endMs - nowMs) / 86_400_000;
      if (daysLeft >= 0 && daysLeft <= 7) {
        await notificationDispatcherService
          .dispatch({
            userId: auth.userId,
            eventType: 'tariff_configuration_expiring',
            sourceEventId: `tariff_exp_${activeTariff.id}_${activeTariff.effectiveEndDate}`,
            message: `Electricity tariff "${activeTariff.tariffName}" expires on ${activeTariff.effectiveEndDate}.`,
          })
          .catch(() => undefined);
      }
    }

    // Persist cost records best-effort idempotently
    const admin = createSupabaseAdminClient();
    for (const sc of sessionCosts.slice(0, 20)) {
      try {
        await admin.from('energy_cost_records').insert({
          owner_id: auth.userId,
          device_id: sc.deviceId,
          session_id: sc.sessionId,
          target_profile_id: sc.targetProfileId,
          tariff_profile_id: sc.appliedTariffId,
          idempotency_key: `sess_${sc.sessionId}_${sc.appliedTariffId ?? 'none'}`,
          measurement_source: sc.measurementSource,
          measured_energy_wh: sc.measuredEnergyWh,
          estimated_energy_wh: sc.estimatedEnergyWh,
          energy_kwh: sc.energyKwh,
          currency: sc.currency,
          variable_cost_amount: sc.variableCostAmount,
          fixed_cost_amount: sc.fixedCostAmount,
          total_estimated_cost_amount: sc.estimatedElectricityCost,
          actual_utility_bill_amount: sc.actualUtilityBillAmount,
          peak_energy_wh: sc.touBreakdown?.peakEnergyWh ?? null,
          off_peak_energy_wh: sc.touBreakdown?.offPeakEnergyWh ?? null,
          peak_cost_amount: sc.touBreakdown?.peakCostAmount ?? null,
          off_peak_cost_amount: sc.touBreakdown?.offPeakCostAmount ?? null,
          data_coverage_percent: sc.dataCoveragePercent,
          confidence_level:
            sc.measurementSource === 'HARDWARE_ENERGY_COUNTER'
              ? 'HIGH'
              : sc.measurementSource === 'INTEGRATED_ELECTRICAL_TELEMETRY'
              ? 'MEDIUM'
              : sc.measurementSource === 'ESTIMATED_ENERGY'
              ? 'LOW'
              : 'UNAVAILABLE',
          calculation_method: sc.measurementSource,
          limitations: sc.limitations,
          period_start: sc.startedAt,
          period_end: sc.stoppedAt ?? sc.startedAt,
        });
      } catch {
        // Deduplicated or mocked
      }
    }

    return {
      todayEnergyWh: todayBucket?.totalEnergyWh ?? null,
      weekEnergyWh: weekBucket?.totalEnergyWh ?? null,
      monthEnergyWh: monthBucket?.totalEnergyWh ?? null,
      todayMeasuredWh: todayBucket?.measuredEnergyWh ?? 0,
      todayEstimatedWh: todayBucket?.estimatedEnergyWh ?? 0,
      weekMeasuredWh: weekBucket?.measuredEnergyWh ?? 0,
      weekEstimatedWh: weekBucket?.estimatedEnergyWh ?? 0,
      monthMeasuredWh: monthBucket?.measuredEnergyWh ?? 0,
      monthEstimatedWh: monthBucket?.estimatedEnergyWh ?? 0,
      estimatedMonthCostAmount: monthBucket?.estimatedCostAmount ?? null,
      currency: monthBucket?.currency ?? activeTariff?.currency ?? null,
      activeTariff,
      tariffHistoryCount: tariffs.length,
      energyMeasurementCoveragePercent: coveragePct,
      primaryMeasurementSource,
      dailyBuckets,
      weeklyBuckets,
      monthlyBuckets,
      yearlyBuckets,
      deviceBreakdown,
      recentSessionCosts: sessionCosts.slice(0, 30),
      insights,
      missingDataExplanation:
        coveragePct !== null && coveragePct < 100
          ? `Energy measurement coverage is ${coveragePct}%; missing intervals are omitted rather than fabricated.`
          : sessionCosts.length === 0
          ? 'No charging sessions recorded yet for the selected range.'
          : null,
      costDisclaimer: ENERGY_COST_DISCLAIMER,
    };
  },

  async getSessionBreakdown(
    auth: AuthenticatedUserContext,
    sessionId: string
  ): Promise<SessionEnergyCostBreakdownDto> {
    const [{ data: row, error }, tariffs] = await Promise.all([
      auth.supabase
        .from('charging_sessions')
        .select('*')
        .eq('id', sessionId)
        .eq('owner_id', auth.userId)
        .maybeSingle(),
      chargingCostCalculationService.listTariffs(auth),
    ]);

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to query session energy breakdown.');
    }
    if (!row) {
      throw new ApiError(404, 'SESSION_NOT_FOUND', 'Charging session not found for your account.');
    }

    const { data: dev } = await auth.supabase
      .from('devices')
      .select('device_name')
      .eq('id', row.device_id)
      .maybeSingle();

    let res = resolveEnergyMeasurementSource(row as Record<string, unknown>);

    // Fall back safely to existing electrical telemetry integration if session record lacks total Wh
    if (res.source === 'UNAVAILABLE' && row.started_at) {
      let telQ = auth.supabase
        .from('device_telemetry')
        .select('voltage, current, reported_at')
        .eq('device_id', row.device_id)
        .gte('reported_at', String(row.started_at));
      if (row.stopped_at) telQ = telQ.lte('reported_at', String(row.stopped_at));
      const { data: telRows } = await telQ;
      const est = estimateEnergyFromTelemetry(
        ((telRows ?? []) as Array<Record<string, unknown>>).map((t) => ({
          voltageV: numOrNull(t.voltage),
          currentA: numOrNull(t.current),
          reportedAt: String(t.reported_at),
        }))
      );
      if (est.available && est.estimatedEnergyWh !== null) {
        res = {
          source: 'ESTIMATED_ENERGY',
          measuredWh: null,
          estimatedWh: est.estimatedEnergyWh,
          coveragePct: est.skippedGapCount > 0 ? 60 : 85,
          limitations: [est.methodologyNote],
        };
      }
    }

    const tariff = selectApplicableTariff(tariffs, String(row.started_at));
    return calculateSessionElectricityCost({
      sessionId: String(row.id),
      deviceId: String(row.device_id),
      deviceName: dev?.device_name ? String(dev.device_name) : 'Smart Charger',
      targetProfileId: row.target_profile_id ? String(row.target_profile_id) : null,
      targetDeviceName: String(
        row.target_display_name_snapshot ?? row.target_category_snapshot ?? 'Connected Target'
      ),
      startedAt: String(row.started_at),
      stoppedAt: row.stopped_at ? String(row.stopped_at) : null,
      durationSeconds: numOrNull(row.duration_seconds),
      measurementSource: res.source,
      measuredEnergyWh: res.measuredWh,
      estimatedEnergyWh: res.estimatedWh,
      dataCoveragePercent: res.coveragePct,
      tariff,
      limitations: res.limitations,
    });
  },

  buildSessionMeasurementRecord(input: {
    sessionRow: Record<string, unknown>;
  }): EnergyMeasurementRecordDto {
    const res = resolveEnergyMeasurementSource(input.sessionRow);
    const wh = res.measuredWh ?? res.estimatedWh;
    return {
      deviceId: String(input.sessionRow.device_id),
      chargingSessionId: String(input.sessionRow.id),
      targetProfileId: input.sessionRow.target_profile_id
        ? String(input.sessionRow.target_profile_id)
        : null,
      measurementSource: res.source,
      energyWh: wh,
      startTimestamp: String(input.sessionRow.started_at),
      endTimestamp: String(input.sessionRow.stopped_at ?? input.sessionRow.started_at),
      measurementQuality:
        res.source === 'HARDWARE_ENERGY_COUNTER'
          ? 'VERIFIED'
          : res.source === 'INTEGRATED_ELECTRICAL_TELEMETRY'
          ? 'PARTIAL'
          : res.source === 'ESTIMATED_ENERGY'
          ? 'ESTIMATED'
          : 'UNAVAILABLE',
      dataCoveragePercent: res.coveragePct,
      sourceProvenance: String(input.sessionRow.telemetry_source ?? 'controller_gateway'),
      validationStatus: wh !== null && wh >= 0 ? 'VALID' : 'REJECTED',
      calculationMethod: String(input.sessionRow.energy_method ?? 'unavailable'),
      confidenceLevel:
        res.source === 'HARDWARE_ENERGY_COUNTER'
          ? 'HIGH'
          : res.source === 'INTEGRATED_ELECTRICAL_TELEMETRY'
          ? 'MEDIUM'
          : res.source === 'ESTIMATED_ENERGY'
          ? 'LOW'
          : 'UNAVAILABLE',
    };
  },
};
