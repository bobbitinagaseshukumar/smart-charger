import { ApiError } from '../../../utils/ApiError.js';
import { parsePagination } from '../../../utils/pagination.js';
import type { AuthenticatedUserContext } from '../../../types/express.js';

export const TELEMETRY_BOUNDS = {
  voltageV: { min: 0, max: 100 },
  currentA: { min: 0, max: 50 },
  temperatureC: { min: -40, max: 150 },
  maxFutureSkewMs: 5 * 60 * 1000,
  staleThresholdMs: 90 * 1000,
} as const;

export interface TelemetrySampleValidationResult {
  valid: boolean;
  reasons: string[];
  powerW: number | null;
}

/**
 * Validates hardware/phone telemetry ranges, units, chronological order,
 * and distinguishes missing (null) readings from legitimate zero readings.
 */
export function validateTelemetrySample(
  sample: {
    voltage?: number | null;
    current?: number | null;
    temperature?: number | null;
    reportedAt: string;
  },
  previousReportedAtIso?: string | null,
  nowMs = Date.now()
): TelemetrySampleValidationResult {
  const reasons: string[] = [];
  const reportedMs = new Date(sample.reportedAt).getTime();

  if (!Number.isFinite(reportedMs) || reportedMs > nowMs + TELEMETRY_BOUNDS.maxFutureSkewMs) {
    reasons.push('Telemetry timestamp is invalid or outside allowed future skew.');
  }

  if (previousReportedAtIso) {
    const prevMs = new Date(previousReportedAtIso).getTime();
    if (Number.isFinite(prevMs) && Number.isFinite(reportedMs) && reportedMs < prevMs) {
      reasons.push('Telemetry sample timestamp is out of chronological order.');
    }
  }

  if (sample.voltage !== undefined && sample.voltage !== null) {
    if (
      !Number.isFinite(sample.voltage) ||
      sample.voltage < TELEMETRY_BOUNDS.voltageV.min ||
      sample.voltage > TELEMETRY_BOUNDS.voltageV.max
    ) {
      reasons.push('Output voltage (V) is outside valid range 0..100V.');
    }
  }

  if (sample.current !== undefined && sample.current !== null) {
    if (
      !Number.isFinite(sample.current) ||
      sample.current < TELEMETRY_BOUNDS.currentA.min ||
      sample.current > TELEMETRY_BOUNDS.currentA.max
    ) {
      reasons.push('Output current (A) is outside valid range 0..50A.');
    }
  }

  if (sample.temperature !== undefined && sample.temperature !== null) {
    if (
      !Number.isFinite(sample.temperature) ||
      sample.temperature < TELEMETRY_BOUNDS.temperatureC.min ||
      sample.temperature > TELEMETRY_BOUNDS.temperatureC.max
    ) {
      reasons.push('Controller temperature (°C) is outside valid range -40..150°C.');
    }
  }

  const powerW =
    reasons.length === 0 &&
    sample.voltage !== undefined &&
    sample.voltage !== null &&
    sample.current !== undefined &&
    sample.current !== null
      ? Number((sample.voltage * sample.current).toFixed(2))
      : null;

  return {
    valid: reasons.length === 0,
    reasons,
    powerW,
  };
}

export const telemetryMonitorService = {
  async getTelemetryHistory(
    auth: AuthenticatedUserContext,
    deviceId: string,
    query: Record<string, unknown>
  ) {
    const { page, limit, from, to } = parsePagination(query);
    let q = auth.supabase
      .from('device_telemetry')
      .select('*', { count: 'exact' })
      .eq('device_id', deviceId)
      .order('reported_at', { ascending: false })
      .range(from, to);

    if (typeof query.source === 'string' && query.source) {
      q = q.eq('source', query.source);
    }
    if (typeof query.from === 'string' && query.from) q = q.gte('reported_at', query.from);
    if (typeof query.to === 'string' && query.to) q = q.lte('reported_at', query.to);

    const { data, count, error } = await q;
    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to query device telemetry history.');
    }

    const enriched = (data ?? []).map((row) => {
      const v = typeof row.voltage === 'number' ? row.voltage : row.voltage !== null ? Number(row.voltage) : null;
      const i = typeof row.current === 'number' ? row.current : row.current !== null ? Number(row.current) : null;
      return {
        ...row,
        computed_power_w: v !== null && i !== null && Number.isFinite(v) && Number.isFinite(i)
          ? Number((v * i).toFixed(2))
          : null,
      };
    });

    return {
      items: enriched,
      page,
      limit,
      total: count ?? null,
    };
  },
};
