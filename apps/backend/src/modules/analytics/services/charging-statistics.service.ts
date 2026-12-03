export interface SessionRecordForStats {
  id: string;
  device_id: string;
  started_at: string;
  stopped_at: string | null;
  duration_seconds: number | null;
  trigger_mode: string;
  session_status: string;
  stop_reason: string | null;
  estimated_energy_wh?: number | null;
}

export interface DeviceRecordForStats {
  id: string;
  device_name: string;
  connection_status: string;
  last_seen_at: string | null;
}

export function getIsoWeekBucket(date: Date): string {
  const utc = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((utc.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function computeSessionOverview(
  devices: DeviceRecordForStats[],
  sessions: SessionRecordForStats[]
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

  return {
    totalChargingSessions: sessions.length,
    activeChargingSessions: sessions.filter((s) => s.session_status === 'active').length,
    totalDurationSeconds,
    averageDurationSeconds,
    mostRecentDevice,
    onlineDevices: devices.filter((d) => d.connection_status === 'online').length,
    offlineDevices: devices.filter((d) => d.connection_status !== 'online').length,
  };
}

export function aggregateSessionsByGranularity(
  sessions: SessionRecordForStats[],
  devicesById: Map<string, string>,
  granularity: 'daily' | 'weekly' | 'monthly'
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

    const bucket =
      granularity === 'monthly'
        ? dt.toISOString().slice(0, 7)
        : granularity === 'weekly'
        ? getIsoWeekBucket(dt)
        : dt.toISOString().slice(0, 10);

    const dur = typeof s.duration_seconds === 'number' && s.duration_seconds >= 0 ? s.duration_seconds : 0;
    const energy = typeof s.estimated_energy_wh === 'number' ? s.estimated_energy_wh : null;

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
