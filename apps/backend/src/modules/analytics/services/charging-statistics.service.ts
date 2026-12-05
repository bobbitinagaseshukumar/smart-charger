export interface SessionRecordForStats {
  id: string;
  device_id: string;
  started_at: string;
  stopped_at: string | null;
  duration_seconds: number | null;
  starting_battery_percentage?: number | null;
  ending_battery_percentage?: number | null;
  trigger_mode: string;
  automation_mode?: string | null;
  session_status: string;
  stop_reason: string | null;
  start_trigger?: string | null;
  measured_energy_wh?: number | null;
  estimated_energy_wh?: number | null;
  target_profile_id?: string | null;
  target_category_snapshot?: string | null;
  target_display_name_snapshot?: string | null;
  peak_power_w?: number | null;
  average_power_w?: number | null;
  incomplete_telemetry?: boolean;
}

export interface DeviceRecordForStats {
  id: string;
  device_name: string;
  connection_status: string;
  last_seen_at: string | null;
  room_id?: string | null;
}

function getSafeTimezone(timeZone = 'UTC'): string {
  try {
    Intl.DateTimeFormat('en-US', { timeZone }).format(new Date());
    return timeZone;
  } catch {
    return 'UTC';
  }
}

function getLocalYmd(date: Date, timeZone: string): string {
  if (timeZone === 'UTC') return date.toISOString().slice(0, 10);
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return fmt.format(date);
}

export function getIsoWeekBucket(date: Date, timeZone = 'UTC'): string {
  const safeTz = getSafeTimezone(timeZone);
  const ymd = getLocalYmd(date, safeTz);
  const [y, m, d] = ymd.split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d));
  const day = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((utc.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function formatBucketInTimezone(
  date: Date,
  granularity: 'daily' | 'weekly' | 'monthly',
  timeZone = 'UTC'
): string {
  const safeTz = getSafeTimezone(timeZone);
  if (granularity === 'weekly') return getIsoWeekBucket(date, safeTz);
  const ymd = getLocalYmd(date, safeTz);
  return granularity === 'monthly' ? ymd.slice(0, 7) : ymd;
}

export function computeSessionOverview(
  devices: DeviceRecordForStats[],
  sessions: SessionRecordForStats[],
  rateConfig?: { ratePerKwh: number | null; currency: string; faultCount?: number }
) {
  const completedDurations = sessions
    .map((s) => s.duration_seconds)
    .filter((d): d is number => typeof d === 'number' && Number.isFinite(d) && d >= 0);

  const totalDurationSeconds = completedDurations.reduce((acc, v) => acc + v, 0);
  const averageDurationSeconds =
    completedDurations.length > 0
      ? Math.round(totalDurationSeconds / completedDurations.length)
      : 0;

  const sortedDevices = [...devices].sort((a, b) => {
    const aMs = a.last_seen_at ? new Date(a.last_seen_at).getTime() : 0;
    const bMs = b.last_seen_at ? new Date(b.last_seen_at).getTime() : 0;
    return bMs - aMs;
  });

  const mostRecentDevice = sortedDevices[0]
    ? { id: sortedDevices[0].id, name: sortedDevices[0].device_name }
    : null;

  const energyValues = sessions
    .map((s) => s.measured_energy_wh ?? s.estimated_energy_wh ?? null)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0);

  const hasMeasuredEnergyData = energyValues.length > 0;
  const totalMeasuredEnergyWh = hasMeasuredEnergyData
    ? Number(energyValues.reduce((acc, v) => acc + v, 0).toFixed(4))
    : null;
  const averageEnergyWhPerSession =
    hasMeasuredEnergyData && totalMeasuredEnergyWh !== null
      ? Number((totalMeasuredEnergyWh / energyValues.length).toFixed(4))
      : null;

  const rate = rateConfig?.ratePerKwh ?? null;
  const currency = rateConfig?.currency ?? 'USD';
  const costAvailable = hasMeasuredEnergyData && totalMeasuredEnergyWh !== null && rate !== null;
  const estimatedCostAmount = costAvailable
    ? Number(((totalMeasuredEnergyWh / 1000) * rate).toFixed(2))
    : null;

  const peakPowers = sessions
    .map((s) => (typeof s.peak_power_w === 'number' && Number.isFinite(s.peak_power_w) ? s.peak_power_w : null))
    .filter((v): v is number => v !== null);
  const avgPowers = sessions
    .map((s) => (typeof s.average_power_w === 'number' && Number.isFinite(s.average_power_w) ? s.average_power_w : null))
    .filter((v): v is number => v !== null);
  const coveredSessions = sessions.filter(
    (s) => !s.incomplete_telemetry && (s.measured_energy_wh !== null || s.estimated_energy_wh !== null || s.average_power_w !== null)
  ).length;
  const telemetryCoveragePercent =
    sessions.length > 0 ? Math.round((coveredSessions / sessions.length) * 100) : null;

  const targetMap = new Map<
    string,
    {
      targetProfileId: string | null;
      displayName: string;
      category: string;
      sessions: number;
      totalDurationSeconds: number;
      energySum: number;
      hasEnergy: boolean;
    }
  >();
  const categoryMap = new Map<
    string,
    { category: string; sessions: number; energySum: number; hasEnergy: boolean }
  >();

  for (const s of sessions) {
    const tId = s.target_profile_id ?? null;
    const cat = s.target_category_snapshot ?? 'unverified';
    const name = s.target_display_name_snapshot ?? (cat === 'unverified' ? 'Unassigned Target' : cat);
    const tKey = tId ?? `cat:${cat}:${name}`;
    const eVal = s.measured_energy_wh ?? s.estimated_energy_wh ?? null;
    const tEntry = targetMap.get(tKey) ?? {
      targetProfileId: tId,
      displayName: name,
      category: cat,
      sessions: 0,
      totalDurationSeconds: 0,
      energySum: 0,
      hasEnergy: false,
    };
    tEntry.sessions += 1;
    tEntry.totalDurationSeconds += Number(s.duration_seconds ?? 0);
    if (typeof eVal === 'number' && Number.isFinite(eVal)) {
      tEntry.energySum += eVal;
      tEntry.hasEnergy = true;
    }
    targetMap.set(tKey, tEntry);

    const cEntry = categoryMap.get(cat) ?? {
      category: cat,
      sessions: 0,
      energySum: 0,
      hasEnergy: false,
    };
    cEntry.sessions += 1;
    if (typeof eVal === 'number' && Number.isFinite(eVal)) {
      cEntry.energySum += eVal;
      cEntry.hasEnergy = true;
    }
    categoryMap.set(cat, cEntry);
  }

  return {
    totalChargingSessions: sessions.length,
    activeChargingSessions: sessions.filter((s) => s.session_status === 'active').length,
    successfulSessions: sessions.filter((s) => s.session_status === 'completed').length,
    failedSessions: sessions.filter(
      (s) => s.session_status === 'failed' || s.session_status === 'aborted'
    ).length,
    interruptedSessions: sessions.filter((s) => s.session_status === 'interrupted').length,
    totalDurationSeconds,
    totalTimeActiveSeconds: totalDurationSeconds,
    averageDurationSeconds,
    totalMeasuredEnergyWh,
    averageEnergyWhPerSession,
    hasMeasuredEnergyData,
    peakObservedPowerW: peakPowers.length > 0 ? Math.max(...peakPowers) : null,
    averageObservedPowerW:
      avgPowers.length > 0
        ? Number((avgPowers.reduce((a, b) => a + b, 0) / avgPowers.length).toFixed(2))
        : null,
    safetyShutdownCount: sessions.filter((s) => s.stop_reason === 'safety_cutoff').length,
    faultCount: rateConfig?.faultCount ?? 0,
    telemetryCoveragePercent,
    perTargetDeviceBreakdown: Array.from(targetMap.values()).map((t) => ({
      targetProfileId: t.targetProfileId,
      displayName: t.displayName,
      category: t.category,
      sessions: t.sessions,
      totalDurationSeconds: t.totalDurationSeconds,
      totalEnergyWh: t.hasEnergy ? Number(t.energySum.toFixed(4)) : null,
    })),
    perCategoryEnergyBreakdown: Array.from(categoryMap.values()).map((c) => ({
      category: c.category,
      sessions: c.sessions,
      totalEnergyWh: c.hasEnergy ? Number(c.energySum.toFixed(4)) : null,
    })),
    estimatedCost: {
      available: costAvailable,
      amount: estimatedCostAmount,
      currency,
      ratePerKwh: rate,
      isEstimated: true as const,
    },
    mostRecentDevice,
    onlineDevices: devices.filter((d) => d.connection_status === 'online').length,
    offlineDevices: devices.filter((d) => d.connection_status !== 'online').length,
  };
}

export function aggregateSessionsByGranularity(
  sessions: SessionRecordForStats[],
  devicesById: Map<string, string>,
  granularity: 'daily' | 'weekly' | 'monthly',
  timeZone = 'UTC'
) {
  const bucketMap = new Map<
    string,
    { bucket: string; sessions: number; totalDurationSeconds: number; estimatedEnergyWh: number | null }
  >();
  const deviceComparisonMap = new Map<
    string,
    { deviceId: string; deviceName: string; sessions: number; totalDurationSeconds: number }
  >();

  for (const s of sessions) {
    const dt = new Date(s.started_at);
    if (!Number.isFinite(dt.getTime())) continue;

    const bucket = formatBucketInTimezone(dt, granularity, timeZone);
    const dur = typeof s.duration_seconds === 'number' && s.duration_seconds >= 0 ? s.duration_seconds : 0;
    const energyRaw = s.measured_energy_wh ?? s.estimated_energy_wh ?? null;
    const energy = typeof energyRaw === 'number' && Number.isFinite(energyRaw) ? energyRaw : null;

    const existing = bucketMap.get(bucket) ?? {
      bucket,
      sessions: 0,
      totalDurationSeconds: 0,
      estimatedEnergyWh: null,
    };
    existing.sessions += 1;
    existing.totalDurationSeconds += dur;
    if (energy !== null) {
      existing.estimatedEnergyWh = Number(((existing.estimatedEnergyWh ?? 0) + energy).toFixed(4));
    }
    bucketMap.set(bucket, existing);

    const devEntry = deviceComparisonMap.get(s.device_id) ?? {
      deviceId: s.device_id,
      deviceName: devicesById.get(s.device_id) ?? s.device_id,
      sessions: 0,
      totalDurationSeconds: 0,
    };
    devEntry.sessions += 1;
    devEntry.totalDurationSeconds += dur;
    deviceComparisonMap.set(s.device_id, devEntry);
  }

  return {
    granularity,
    units: { duration: 'seconds', energy: 'Wh (estimated)' },
    series: [...bucketMap.values()].sort((a, b) => a.bucket.localeCompare(b.bucket)),
    deviceComparison: [...deviceComparisonMap.values()].sort(
      (a, b) => b.totalDurationSeconds - a.totalDurationSeconds
    ),
  };
}

export function computeExtendedTrendBreakdowns(
  sessions: SessionRecordForStats[],
  granularity: 'daily' | 'weekly' | 'monthly',
  timeZone = 'UTC'
) {
  const durationBins = {
    under15m: 0,
    m15to60: 0,
    h1to3: 0,
    over3h: 0,
  };
  const modeMap = new Map<string, number>();
  const outcomeBreakdown = { completed: 0, interrupted: 0, failed: 0, active: 0 };
  const batteryByBucket = new Map<
    string,
    { bucket: string; minStartPercent: number | null; maxEndPercent: number | null; sampleCount: number }
  >();

  for (const s of sessions) {
    const dur = s.duration_seconds;
    if (typeof dur === 'number' && dur >= 0) {
      if (dur < 900) durationBins.under15m += 1;
      else if (dur < 3600) durationBins.m15to60 += 1;
      else if (dur < 10800) durationBins.h1to3 += 1;
      else durationBins.over3h += 1;
    }

    const modeKey = String(s.trigger_mode || 'unknown');
    modeMap.set(modeKey, (modeMap.get(modeKey) ?? 0) + 1);

    if (s.session_status === 'completed') outcomeBreakdown.completed += 1;
    else if (s.session_status === 'interrupted') outcomeBreakdown.interrupted += 1;
    else if (s.session_status === 'failed' || s.session_status === 'aborted') outcomeBreakdown.failed += 1;
    else if (s.session_status === 'active') outcomeBreakdown.active += 1;

    const dt = new Date(s.started_at);
    if (
      Number.isFinite(dt.getTime()) &&
      (typeof s.starting_battery_percentage === 'number' || typeof s.ending_battery_percentage === 'number')
    ) {
      const b = formatBucketInTimezone(dt, granularity, timeZone);
      const curr = batteryByBucket.get(b) ?? {
        bucket: b,
        minStartPercent: null,
        maxEndPercent: null,
        sampleCount: 0,
      };
      if (typeof s.starting_battery_percentage === 'number') {
        curr.minStartPercent =
          curr.minStartPercent === null
            ? s.starting_battery_percentage
            : Math.min(curr.minStartPercent, s.starting_battery_percentage);
      }
      if (typeof s.ending_battery_percentage === 'number') {
        curr.maxEndPercent =
          curr.maxEndPercent === null
            ? s.ending_battery_percentage
            : Math.max(curr.maxEndPercent, s.ending_battery_percentage);
      }
      curr.sampleCount += 1;
      batteryByBucket.set(b, curr);
    }
  }

  return {
    durationDistribution: [
      { label: '<15m', count: durationBins.under15m },
      { label: '15-60m', count: durationBins.m15to60 },
      { label: '1-3h', count: durationBins.h1to3 },
      { label: '>3h', count: durationBins.over3h },
    ],
    modeDistribution: [...modeMap.entries()].map(([mode, count]) => ({ mode, count })),
    outcomeBreakdown,
    batteryThresholdActivity: [...batteryByBucket.values()].sort((a, b) =>
      a.bucket.localeCompare(b.bucket)
    ),
  };
}
