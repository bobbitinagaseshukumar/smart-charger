import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Download, FileText, Mail, RefreshCw, Zap } from 'lucide-react';
import {
  resolveAnalyticsDateRange,
  type AnalyticsDateRangePreset,
  type AnalyticsOverviewSummary,
  type AutomationAnalyticsResponse,
  type ChargingSessionDetailBundle,
  type ChargingTrendsResponse,
  type DeviceAnalyticsResponse,
  type DeviceGroup,
  type DeviceRoom,
  type ElectricalTelemetryAnalyticsResponse,
  type ReportSettingsDto,
} from '@smart-switch/shared-types';
import {
  AppButton,
  AppHeader,
  AppInput,
  AppLoader,
  EmptyState,
  ErrorState,
} from '../../components';
import {
  HorizontalBreakdownCard,
  InteractiveBarChart,
} from '../../components/domain/AnalyticsCharts';
import { useDashboard } from '../../context/DashboardContext';
import { getWebAccessToken, webApiBaseUrl, webServices } from '../../services/webServices';

const isTestEnv = import.meta.env.MODE === 'test' || Boolean(import.meta.env.VITEST);

interface CachedAnalyticsSnapshot {
  overview: AnalyticsOverviewSummary | null;
  trends: ChargingTrendsResponse | null;
  automationStats: AutomationAnalyticsResponse | null;
  deviceStats: DeviceAnalyticsResponse | null;
  electricalStats: ElectricalTelemetryAnalyticsResponse | null;
  cachedAt: number;
}

const analyticsSwrCache = new Map<string, CachedAnalyticsSnapshot>();
let reportSettingsSwrCache: { data: ReportSettingsDto; cachedAt: number } | null = null;
const DASHBOARD_CACHE_TTL_MS = 30_000;

if (typeof window !== 'undefined') {
  window.addEventListener('smartswitch:logout', () => {
    analyticsSwrCache.clear();
    reportSettingsSwrCache = null;
  });
}

const PRESETS: { id: AnalyticsDateRangePreset; label: string }[] = [
  { id: 'TODAY', label: 'Today' },
  { id: 'YESTERDAY', label: 'Yesterday' },
  { id: '7D', label: 'Last 7 Days' },
  { id: '30D', label: 'Last 30 Days' },
  { id: 'THIS_MONTH', label: 'This Month' },
  { id: 'PREV_MONTH', label: 'Previous Month' },
  { id: '3M', label: 'Last 3 Months' },
  { id: '6M', label: 'Last 6 Months' },
  { id: 'CUSTOM', label: 'Custom' },
];

function formatMinutes(sec: number | null | undefined): string {
  if (sec === null || sec === undefined) return 'Not enough data yet.';
  const mins = Math.round(sec / 60);
  if (mins >= 60) {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return `${h}h ${m}m`;
  }
  return `${mins} min`;
}

export const AnalyticsDashboardPage: React.FC = () => {
  const { devices } = useDashboard();
  const userTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const [preset, setPreset] = useState<AnalyticsDateRangePreset>('30D');
  const [granularity, setGranularity] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [deviceId, setDeviceId] = useState('');
  const [roomId, setRoomId] = useState('');
  const [groupId, setGroupId] = useState('');
  const [rooms, setRooms] = useState<DeviceRoom[]>([]);
  const [groups, setGroups] = useState<DeviceGroup[]>([]);

  const [overview, setOverview] = useState<AnalyticsOverviewSummary | null>(null);
  const [trends, setTrends] = useState<ChargingTrendsResponse | null>(null);
  const [automationStats, setAutomationStats] = useState<AutomationAnalyticsResponse | null>(null);
  const [deviceStats, setDeviceStats] = useState<DeviceAnalyticsResponse | null>(null);
  const [electricalStats, setElectricalStats] = useState<ElectricalTelemetryAnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (devices.length === 0) return;
    void webServices.device.listRooms?.().then((r) => r.ok && setRooms(r.data));
    void webServices.device.listGroups?.().then((r) => r.ok && setGroups(r.data));
  }, [devices.length]);

  const loadAnalytics = async (forceFresh = false) => {
    const range = resolveAnalyticsDateRange(preset, userTz, customFrom, customTo);
    const cacheKey = `${preset}|${granularity}|${deviceId}|${roomId}|${groupId}|${range.fromIso}|${range.toIso}`;
    const cached = !isTestEnv && !forceFresh ? analyticsSwrCache.get(cacheKey) : undefined;
    const isFresh = cached && Date.now() - cached.cachedAt < DASHBOARD_CACHE_TTL_MS;

    if (cached) {
      if (cached.overview) setOverview(cached.overview);
      if (cached.trends) setTrends(cached.trends);
      if (cached.automationStats) setAutomationStats(cached.automationStats);
      if (cached.deviceStats) setDeviceStats(cached.deviceStats);
      if (cached.electricalStats) setElectricalStats(cached.electricalStats);
      setLoading(false);
      if (isFresh) return;
    } else {
      setLoading(true);
    }
    setError(null);

    const common = {
      deviceId: deviceId || undefined,
      roomId: roomId || undefined,
      groupId: groupId || undefined,
      timezone: range.timezone,
      from: range.fromIso,
      to: range.toIso,
    };

    const nextSnapshot: CachedAnalyticsSnapshot = {
      overview: cached?.overview ?? null,
      trends: cached?.trends ?? null,
      automationStats: cached?.automationStats ?? null,
      deviceStats: cached?.deviceStats ?? null,
      electricalStats: cached?.electricalStats ?? null,
      cachedAt: Date.now(),
    };

    const ovPromise = webServices.analytics.getOverview(common).then((ovRes) => {
      setLoading(false);
      if (!ovRes.ok) {
        if (!cached?.overview) setError(ovRes.error.message);
        return ovRes;
      }
      setError(null);
      setOverview(ovRes.data);
      nextSnapshot.overview = ovRes.data;
      return ovRes;
    });

    const trPromise = webServices.analytics.getChargingTrends({ ...common, granularity }).then((trRes) => {
      if (trRes.ok) {
        setTrends(trRes.data);
        nextSnapshot.trends = trRes.data;
      }
      return trRes;
    });

    const autoPromise = webServices.analytics
      .getAutomation({ deviceId: common.deviceId, from: range.fromIso, to: range.toIso })
      .then((autoRes) => {
        if (autoRes.ok) {
          setAutomationStats(autoRes.data);
          nextSnapshot.automationStats = autoRes.data;
        }
        return autoRes;
      });

    const devPromise = webServices.analytics.getDevices(common).then((devRes) => {
      if (devRes.ok) {
        setDeviceStats(devRes.data);
        nextSnapshot.deviceStats = devRes.data;
      }
      return devRes;
    });

    const elecPromise = webServices.analytics.getElectricalAnalytics
      ? webServices.analytics
          .getElectricalAnalytics({
            deviceId: common.deviceId,
            from: range.fromIso,
            to: range.toIso,
            timezone: range.timezone,
          })
          .then((elecRes) => {
            if (elecRes.ok) {
              setElectricalStats(elecRes.data);
              nextSnapshot.electricalStats = elecRes.data;
            }
            return elecRes;
          })
      : Promise.resolve(null);

    await Promise.all([ovPromise, trPromise, autoPromise, devPromise, elecPromise]);
    if (!isTestEnv && nextSnapshot.overview) {
      analyticsSwrCache.set(cacheKey, { ...nextSnapshot, cachedAt: Date.now() });
    }
  };

  useEffect(() => {
    void loadAnalytics();
  }, [preset, granularity, deviceId, roomId, groupId]);

  const ov = overview?.overview;
  const series = trends?.series ?? [];
  const hasEnergySeries = series.some((s) => s.estimatedEnergyWh !== null);

  return (
    <div>
      <AppHeader
        title="Charging Analytics"
        subtitle={`Measured charging sessions, electrical energy integration, device comparisons, and automation trends (${userTz}).`}
        actions={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Link to="/app/history" className="btn btn-outline btn-sm">
              Session History
            </Link>
            <Link to="/app/reports" className="btn btn-primary btn-sm">
              <Download size={14} /> Reports &amp; Cost Setup
            </Link>
          </div>
        }
      />

      <div className="card" style={{ marginBottom: 20, display: 'grid', gap: 14 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              className={`btn btn-sm ${preset === p.id ? 'btn-primary' : 'btn-outline'}`}
              onClick={() => setPreset(p.id)}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'flex-end' }}>
          <div className="field">
            <label htmlFor="an-granularity" className="field-label">Granularity</label>
            <select
              id="an-granularity"
              className="select"
              value={granularity}
              onChange={(e) => setGranularity(e.target.value as 'daily' | 'weekly' | 'monthly')}
            >
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="an-device" className="field-label">Device</label>
            <select id="an-device" className="select" value={deviceId} onChange={(e) => setDeviceId(e.target.value)}>
              <option value="">All Devices</option>
              {devices.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
          </div>
          {rooms.length > 0 && (
            <div className="field">
              <label htmlFor="an-room" className="field-label">Room</label>
              <select id="an-room" className="select" value={roomId} onChange={(e) => setRoomId(e.target.value)}>
                <option value="">All Rooms</option>
                {rooms.map((r) => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))}
              </select>
            </div>
          )}
          {groups.length > 0 && (
            <div className="field">
              <label htmlFor="an-group" className="field-label">Group</label>
              <select id="an-group" className="select" value={groupId} onChange={(e) => setGroupId(e.target.value)}>
                <option value="">All Groups</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>{g.name}</option>
                ))}
              </select>
            </div>
          )}
          {preset === 'CUSTOM' && (
            <>
              <AppInput label="From" type="date" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} />
              <AppInput label="To" type="date" value={customTo} onChange={(e) => setCustomTo(e.target.value)} />
            </>
          )}
          <AppButton size="sm" variant="outline" icon={<RefreshCw size={14} />} onClick={() => void loadAnalytics(true)}>
            Apply
          </AppButton>
        </div>
      </div>

      {loading ? (
        <AppLoader label="Computing server-side charging analytics..." />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void loadAnalytics()} />
      ) : !ov ? (
        <EmptyState title="Not enough data yet." description="Record charging sessions to view analytics." />
      ) : (
        <div style={{ display: 'grid', gap: 20 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 14 }}>
            <div className="card">
              <div className="card-subtitle">Total Sessions</div>
              <strong style={{ fontSize: 24 }}>{ov.totalChargingSessions}</strong>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
                Completed: {ov.successfulSessions ?? 0} • Failed: {ov.failedSessions ?? 0} • Active:{' '}
                {ov.activeChargingSessions}
              </div>
            </div>
            <div className="card">
              <div className="card-subtitle">Total Active Duration</div>
              <strong style={{ fontSize: 24 }}>
                {ov.totalChargingSessions > 0 ? formatMinutes(ov.totalDurationSeconds) : 'Not enough data yet.'}
              </strong>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
                Avg Session: {ov.totalChargingSessions > 0 ? formatMinutes(ov.averageDurationSeconds) : 'Not enough data yet.'}
              </div>
            </div>
            <div className="card">
              <div className="card-subtitle">Measured Energy Consumption</div>
              <strong style={{ fontSize: 22 }}>
                {ov.hasMeasuredEnergyData && ov.totalMeasuredEnergyWh !== null && ov.totalMeasuredEnergyWh !== undefined
                  ? `${ov.totalMeasuredEnergyWh.toFixed(2)} Wh`
                  : 'Not enough data yet.'}
              </strong>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
                {ov.averageEnergyWhPerSession !== null && ov.averageEnergyWhPerSession !== undefined
                  ? `Avg/session: ${ov.averageEnergyWhPerSession.toFixed(2)} Wh`
                  : 'Requires calibrated V*I telemetry'}
              </div>
            </div>
            <div className="card">
              <div className="card-subtitle">Estimated Electricity Cost (Estimated)</div>
              <strong style={{ fontSize: 22 }}>
                {ov.estimatedCost?.available && ov.estimatedCost.amount !== null
                  ? `${ov.estimatedCost.currency} ${ov.estimatedCost.amount.toFixed(2)}`
                  : 'Not enough data yet.'}
              </strong>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
                {ov.estimatedCost?.ratePerKwh !== null && ov.estimatedCost?.ratePerKwh !== undefined
                  ? `Rate: ${ov.estimatedCost.currency} ${ov.estimatedCost.ratePerKwh}/kWh`
                  : 'Configure rate in Reports settings'}
              </div>
            </div>
          </div>

          <div className="grid-2">
            <InteractiveBarChart
              title={`${granularity.charAt(0).toUpperCase() + granularity.slice(1)} Charging Duration`}
              unit="min"
              data={series.map((s) => ({
                label: s.bucket,
                value: Math.round(s.totalDurationSeconds / 60),
                secondaryLabel: `${s.sessions} sessions`,
              }))}
            />
            <InteractiveBarChart
              title="Charging Sessions Over Time"
              unit="sessions"
              color="var(--info)"
              data={series.map((s) => ({ label: s.bucket, value: s.sessions }))}
            />
          </div>

          <div className="grid-2">
            <InteractiveBarChart
              title="Measured Energy Consumption Over Time"
              subtitle="Calculated via trapezoidal V*I integration when hardware telemetry is available."
              unit="Wh"
              color="var(--success)"
              emptyMessage="Energy consumption cannot yet be calculated reliably for this period."
              data={
                hasEnergySeries
                  ? series
                      .filter((s) => s.estimatedEnergyWh !== null)
                      .map((s) => ({ label: s.bucket, value: Number((s.estimatedEnergyWh ?? 0).toFixed(2)) }))
                  : []
              }
            />
            <HorizontalBreakdownCard
              title="Charging Mode Distribution"
              items={(trends?.modeDistribution ?? []).map((m) => ({
                label: m.mode.replace(/_/g, ' '),
                value: m.count,
                unit: 'sessions',
              }))}
            />
          </div>

          <div className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">Hardware Electrical &amp; Thermal Telemetry Analytics</h2>
                <p className="card-subtitle">
                  {electricalStats?.summary.methodologyNote ??
                    'Rendered strictly from real stored hardware_sensor samples; missing intervals are never synthesized.'}
                </p>
              </div>
              {electricalStats && (
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <span className="badge badge-neutral">
                    Samples: {electricalStats.summary.validSampleCount}/{electricalStats.summary.sampleCount}
                  </span>
                  {electricalStats.summary.gapCount > 0 && (
                    <span className="badge badge-warning">
                      Telemetry Gaps (&gt;5m): {electricalStats.summary.gapCount}
                    </span>
                  )}
                  {electricalStats.summary.sensorFaultCount > 0 && (
                    <span className="badge badge-danger">
                      Sensor Faults: {electricalStats.summary.sensorFaultCount}
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="grid-4" style={{ marginBottom: 14 }}>
              <div>
                <div className="card-subtitle">Max Observed Power</div>
                <strong style={{ fontSize: 18 }}>
                  {electricalStats?.summary.maxObservedPowerW !== null &&
                  electricalStats?.summary.maxObservedPowerW !== undefined
                    ? `${electricalStats.summary.maxObservedPowerW} W`
                    : 'Unavailable'}
                </strong>
              </div>
              <div>
                <div className="card-subtitle">Avg Observed Power</div>
                <strong style={{ fontSize: 18 }}>
                  {electricalStats?.summary.averageObservedPowerW !== null &&
                  electricalStats?.summary.averageObservedPowerW !== undefined
                    ? `${electricalStats.summary.averageObservedPowerW} W`
                    : 'Unavailable'}
                </strong>
              </div>
              <div>
                <div className="card-subtitle">Peak Charger / Connector Temp</div>
                <strong style={{ fontSize: 18 }}>
                  {electricalStats?.summary.maxChargerTempC !== null &&
                  electricalStats?.summary.maxChargerTempC !== undefined
                    ? `${electricalStats.summary.maxChargerTempC}°C`
                    : 'Unavailable'}
                  {electricalStats?.summary.maxConnectorTempC !== null &&
                  electricalStats?.summary.maxConnectorTempC !== undefined
                    ? ` / ${electricalStats.summary.maxConnectorTempC}°C`
                    : ''}
                </strong>
              </div>
              <div>
                <div className="card-subtitle">Electrical Energy</div>
                <strong style={{ fontSize: 18 }}>
                  {electricalStats?.summary.totalEnergyWh !== null &&
                  electricalStats?.summary.totalEnergyWh !== undefined
                    ? `${electricalStats.summary.totalEnergyWh.toFixed(2)} Wh (${electricalStats.summary.totalEnergyKwh?.toFixed(3)} kWh)`
                    : 'Unavailable'}
                </strong>
              </div>
            </div>

            <div className="grid-2" style={{ marginBottom: 12 }}>
              <InteractiveBarChart
                title="Voltage History (Real Stored Readings)"
                unit="V"
                color="var(--info)"
                emptyMessage="No recorded voltage samples in this range."
                data={(electricalStats?.series ?? [])
                  .filter((p) => p.measurementValid && p.voltageV !== null)
                  .map((p) => ({
                    label: new Date(p.reportedAt).toLocaleTimeString(),
                    value: Number(p.voltageV),
                  }))}
              />
              <InteractiveBarChart
                title="Current History (Real Stored Readings)"
                unit="A"
                color="var(--accent)"
                emptyMessage="No recorded current samples in this range."
                data={(electricalStats?.series ?? [])
                  .filter((p) => p.measurementValid && p.currentA !== null)
                  .map((p) => ({
                    label: new Date(p.reportedAt).toLocaleTimeString(),
                    value: Number(p.currentA),
                  }))}
              />
            </div>

            <div className="grid-2" style={{ marginBottom: 12 }}>
              <InteractiveBarChart
                title="Output Power History (P = V x I)"
                unit="W"
                color="var(--success)"
                emptyMessage="No recorded power samples in this range."
                data={(electricalStats?.series ?? [])
                  .filter((p) => p.measurementValid && p.calculatedPowerW !== null)
                  .map((p) => ({
                    label: new Date(p.reportedAt).toLocaleTimeString(),
                    value: Number(p.calculatedPowerW),
                  }))}
              />
              <InteractiveBarChart
                title="Temperature History (Charger °C)"
                unit="°C"
                color="var(--warning)"
                emptyMessage="No temperature sensor readings in this range."
                data={(electricalStats?.series ?? [])
                  .filter((p) => p.chargerTempC !== null)
                  .map((p) => ({
                    label: new Date(p.reportedAt).toLocaleTimeString(),
                    value: Number(p.chargerTempC),
                    secondaryLabel: p.connectorTempC !== null ? `Connector ${p.connectorTempC}°C` : undefined,
                  }))}
              />
            </div>

            <div className="grid-2">
              <InteractiveBarChart
                title="Daily Electrical Energy Summary"
                unit="Wh"
                color="var(--success)"
                emptyMessage="No contiguous V*I intervals for daily energy calculation."
                data={(electricalStats?.dailyEnergySummaries ?? []).map((d) => ({
                  label: d.bucket,
                  value: Number(d.energyWh.toFixed(2)),
                  secondaryLabel: `${d.sampleCount} samples`,
                }))}
              />
              <InteractiveBarChart
                title="Weekly Electrical Energy Summary"
                unit="Wh"
                color="var(--accent)"
                emptyMessage="No contiguous V*I intervals for weekly energy calculation."
                data={(electricalStats?.weeklyEnergySummaries ?? []).map((w) => ({
                  label: w.bucket,
                  value: Number(w.energyWh.toFixed(2)),
                  secondaryLabel: `${w.sampleCount} samples`,
                }))}
              />
            </div>
          </div>

          <div className="grid-2">
            <HorizontalBreakdownCard
              title="Session Duration Distribution"
              items={(trends?.durationDistribution ?? []).map((d) => ({
                label: d.label,
                value: d.count,
                unit: 'sessions',
                color: 'var(--info)',
              }))}
            />
            <HorizontalBreakdownCard
              title="Session Outcomes (Successful vs Failed)"
              items={
                trends?.outcomeBreakdown
                  ? [
                      { label: 'Completed', value: trends.outcomeBreakdown.completed, unit: 'sessions', color: 'var(--success)' },
                      { label: 'Interrupted', value: trends.outcomeBreakdown.interrupted, unit: 'sessions', color: 'var(--warning)' },
                      { label: 'Failed / Aborted', value: trends.outcomeBreakdown.failed, unit: 'sessions', color: 'var(--danger)' },
                      { label: 'Active', value: trends.outcomeBreakdown.active, unit: 'sessions', color: 'var(--accent)' },
                    ]
                  : []
              }
            />
          </div>

          {(trends?.batteryThresholdActivity?.length ?? 0) > 0 ? (
            <InteractiveBarChart
              title="Battery Threshold Activity (Max Recorded SoC %)"
              subtitle="Only rendered when valid OS battery telemetry was recorded with sessions."
              unit="%"
              data={(trends?.batteryThresholdActivity ?? []).map((b) => ({
                label: b.bucket,
                value: b.maxEndPercent ?? b.minStartPercent ?? 0,
                secondaryLabel: `min ${b.minStartPercent ?? '—'}% / max ${b.maxEndPercent ?? '—'}%`,
              }))}
            />
          ) : (
            <div className="card">
              <h3 className="card-title">Battery Threshold Activity</h3>
              <p className="card-subtitle">Not enough verified battery telemetry linked to sessions in this range.</p>
            </div>
          )}

          {deviceStats?.deviceComparisonRows && (
            <div className="card table-wrap">
              <h2 className="card-title" style={{ marginBottom: 10 }}>Device-Wise Comparison</h2>
              {deviceStats.deviceComparisonRows.length === 0 ? (
                <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>No registered devices found.</p>
              ) : (
                <table className="table">
                  <thead>
                    <tr>
                      <th>Device</th>
                      <th>Room</th>
                      <th>Sessions</th>
                      <th>Total Duration</th>
                      <th>Avg Duration</th>
                      <th>Measured Energy</th>
                      <th>Est. Cost</th>
                    </tr>
                  </thead>
                  <tbody>
                    {deviceStats.deviceComparisonRows.map((row) => (
                      <tr key={row.deviceId}>
                        <td><strong>{row.deviceName}</strong></td>
                        <td>{row.roomName ?? '—'}</td>
                        <td>{row.sessionsCount}</td>
                        <td>{formatMinutes(row.totalDurationSeconds)}</td>
                        <td>{formatMinutes(row.averageDurationSeconds)}</td>
                        <td>
                          {row.measuredEnergyWh !== null
                            ? `${row.measuredEnergyWh.toFixed(2)} Wh`
                            : 'Unavailable'}
                        </td>
                        <td>
                          {row.estimatedCostAmount !== null
                            ? `${row.estimatedCostCurrency} ${row.estimatedCostAmount.toFixed(2)} (Est.)`
                            : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {automationStats && (
            <div className="card">
              <h2 className="card-title" style={{ marginBottom: 10 }}>Automation Analytics</h2>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, fontSize: 13, marginBottom: 12 }}>
                <span className="badge badge-neutral">Pauses: {automationStats.automationPausesCount ?? 0}</span>
                <span className="badge badge-neutral">Missed Schedules: {automationStats.missedSchedulesCount ?? 0}</span>
                <span className="badge badge-warning">Failed Commands: {automationStats.failedCommandsCount ?? 0}</span>
                <span className="badge badge-warning">Telemetry Interruptions: {automationStats.telemetryInterruptionsCount ?? 0}</span>
                <span className="badge badge-danger">Safety Overrides: {automationStats.safetyOverridesCount ?? 0}</span>
              </div>
              {(automationStats.recentTransitions?.length ?? 0) > 0 && (
                <div style={{ display: 'grid', gap: 6, fontSize: 12 }}>
                  {automationStats.recentTransitions!.slice(0, 6).map((t) => (
                    <div key={t.sessionId} style={{ borderBottom: '1px solid var(--border)', paddingBottom: 4 }}>
                      <strong>{t.deviceName}</strong> • Mode: <code>{t.triggerMode}</code> • Status:{' '}
                      <code>{t.sessionStatus}</code>
                      {t.startTrigger ? ` • Start: ${t.startTrigger}` : ''}
                      {t.stopReason ? ` • Stop: ${t.stopReason}` : ''}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export const SessionDetailPage: React.FC = () => {
  const { deviceId, sessionId } = useParams<{ deviceId: string; sessionId: string }>();
  const [detail, setDetail] = useState<ChargingSessionDetailBundle | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    if (!deviceId || !sessionId) return;
    setLoading(true);
    setError(null);
    const res = await webServices.analytics.getSessionDetail(deviceId, sessionId);
    setLoading(false);
    if (res.ok) setDetail(res.data);
    else setError(res.error.message);
  };

  useEffect(() => {
    void load();
  }, [deviceId, sessionId]);

  if (loading) return <AppLoader label="Loading session telemetry & automation details..." />;
  if (error || !detail) {
    return <ErrorState message={error ?? 'Session not found.'} onRetry={() => void load()} />;
  }

  const { session, device, battery, electrical, automation, faults, events } = detail;

  return (
    <div>
      <AppHeader
        title={`Charging Session — ${device?.name ?? session.deviceName}`}
        subtitle={`Session ID: ${session.id}`}
        actions={
          <Link to="/app/history" className="btn btn-outline btn-sm">
            <ArrowLeft size={14} /> Back to History
          </Link>
        }
      />

      <div className="grid-2" style={{ gap: 20 }}>
        <div className="card">
          <h2 className="card-title" style={{ marginBottom: 10 }}>Session Overview &amp; Target Identity</h2>
          <div style={{ display: 'grid', gap: 6, fontSize: 13 }}>
            <div>Status: <strong>{session.sessionStatus.toUpperCase()}</strong></div>
            <div>
              Target Device Snapshot:{' '}
              <strong>
                {session.targetDisplayName ?? 'Unassigned Target'}
                {session.targetCategory ? ` (${session.targetCategory})` : ''}
              </strong>
            </div>
            <div>Charging Mode: <code>{session.automationMode ?? session.triggerMode}</code></div>
            <div>Started: {new Date(session.startedAt).toLocaleString()}</div>
            <div>Ended: {session.stoppedAt ? new Date(session.stoppedAt).toLocaleString() : 'Still active'}</div>
            <div>Total Duration: <strong>{session.durationSeconds !== null ? formatMinutes(session.durationSeconds) : 'Unavailable'}</strong></div>
            <div>Start Trigger: {session.startReason ?? 'Controller / Automation'}</div>
            <div>Stop Reason: {session.stopReason ?? 'N/A'}</div>
            <div>Controller-Reported State: <strong>{session.actualControllerState ?? device?.relayState ?? 'UNKNOWN'}</strong></div>
            {(session.negotiatedPowerW !== null && session.negotiatedPowerW !== undefined) && (
              <div>
                Negotiated Profile: {session.negotiatedProtocol ?? 'USB'} •{' '}
                {session.negotiatedVoltageV ?? '—'}V / {session.negotiatedCurrentA ?? '—'}A ({session.negotiatedPowerW}W)
              </div>
            )}
          </div>
        </div>

        <div className="card">
          <h2 className="card-title" style={{ marginBottom: 10 }}>Battery Telemetry Information</h2>
          <div style={{ display: 'grid', gap: 6, fontSize: 13 }}>
            <div>
              Starting Battery %:{' '}
              <strong>{battery.startPercent !== null ? `${battery.startPercent}%` : 'Missing / Not Reported'}</strong>
            </div>
            <div>
              Ending Battery %:{' '}
              <strong>{battery.endPercent !== null ? `${battery.endPercent}%` : 'Missing / Not Reported'}</strong>
            </div>
            <div>Data Source: {battery.source ?? 'Not recorded'}</div>
            <div>
              Telemetry Timestamp:{' '}
              {battery.recordedAt ? new Date(battery.recordedAt).toLocaleString() : 'Unavailable'}
            </div>
          </div>
        </div>

        <div className="card">
          <h2 className="card-title" style={{ marginBottom: 10 }}>Electrical Measurements (Hardware Sensor)</h2>
          <div style={{ display: 'grid', gap: 6, fontSize: 13 }}>
            <div>Average Voltage: <strong>{electrical.avgVoltageV !== null ? `${electrical.avgVoltageV} V` : 'Unavailable'}</strong></div>
            <div>Average Current: <strong>{electrical.avgCurrentA !== null ? `${electrical.avgCurrentA} A` : 'Unavailable'}</strong></div>
            <div>Average Power: <strong>{electrical.avgPowerW !== null ? `${electrical.avgPowerW} W` : 'Unavailable'}</strong></div>
            <div>Peak Power: <strong>{electrical.peakPowerW !== null ? `${electrical.peakPowerW} W` : 'Unavailable'}</strong></div>
            <div>
              Charger Temp (Avg / Peak):{' '}
              <strong>
                {electrical.avgTemperatureC !== null ? `${electrical.avgTemperatureC} °C` : 'Unavailable'}
                {electrical.peakTemperatureC !== null && electrical.peakTemperatureC !== undefined
                  ? ` / ${electrical.peakTemperatureC} °C`
                  : ''}
              </strong>
            </div>
            {(electrical.avgConnectorTempC !== null && electrical.avgConnectorTempC !== undefined) && (
              <div>
                Connector Temp (Avg / Peak):{' '}
                <strong>
                  {electrical.avgConnectorTempC} °C
                  {electrical.peakConnectorTempC !== null && electrical.peakConnectorTempC !== undefined
                    ? ` / ${electrical.peakConnectorTempC} °C`
                    : ''}
                </strong>
              </div>
            )}
            <div>
              Energy Consumption:{' '}
              <strong>
                {electrical.measuredEnergyWh !== null ? `${electrical.measuredEnergyWh} Wh` : 'Unavailable'}
              </strong>{' '}
              ({electrical.energyMethod === 'hardware_counter' ? 'Measured hardware counter' : electrical.isEstimated ? 'Calculated from trapezoidal V*I integration' : 'Unavailable'})
            </div>
            {electrical.incompleteTelemetry && (
              <div style={{ color: 'var(--warning)', fontSize: 12 }}>
                Incomplete telemetry coverage noted for this session.
              </div>
            )}
            <div style={{ color: 'var(--text-muted)', fontSize: 12 }}>
              Samples: {electrical.sampleCount} • Telemetry Gaps (&gt;300s skipped): {electrical.skippedGapCount}
            </div>
            <div style={{ color: 'var(--text-muted)', fontSize: 12 }}>{electrical.methodologyNote}</div>
          </div>
        </div>

        <div className="card">
          <h2 className="card-title" style={{ marginBottom: 10 }}>Automation, Commands &amp; Event Timeline</h2>
          <div style={{ display: 'grid', gap: 6, fontSize: 13 }}>
            <div>Triggering Rule: <strong>{automation.triggeringRule ?? 'Not recorded'}</strong></div>
            <div>
              Configured Thresholds:{' '}
              {automation.startThresholdPercent !== null && automation.stopThresholdPercent !== null
                ? `${automation.startThresholdPercent}% -> ${automation.stopThresholdPercent}%`
                : 'N/A'}
            </div>
            <div>
              Start Command:{' '}
              {automation.startCommand
                ? `${automation.startCommand.status} (Ack: ${automation.startCommand.ackedAt ? new Date(automation.startCommand.ackedAt).toLocaleTimeString() : 'Pending'})`
                : 'No command linked'}
            </div>
            <div>
              Stop Command:{' '}
              {automation.stopCommand
                ? `${automation.stopCommand.status} (Ack: ${automation.stopCommand.ackedAt ? new Date(automation.stopCommand.ackedAt).toLocaleTimeString() : 'Pending'})`
                : 'No command linked'}
            </div>
            <div>Faults During Session: <strong>{faults.length}</strong> • Device Events: <strong>{events.length}</strong></div>
            {faults.map((f) => (
              <div key={f.id} style={{ color: 'var(--danger)', fontSize: 12 }}>
                [{f.fault_code}] {f.description} ({new Date(f.detected_at).toLocaleTimeString()})
              </div>
            ))}
            {events.slice(0, 8).map((ev) => (
              <div key={ev.id} style={{ color: 'var(--text-secondary)', fontSize: 12 }}>
                {new Date(ev.occurredAt).toLocaleTimeString()} • {ev.eventType}: {ev.summary}
              </div>
            ))}
          </div>
        </div>
      </div>

      {electrical.samples.length > 0 && (
        <div className="card table-wrap" style={{ marginTop: 20 }}>
          <h2 className="card-title" style={{ marginBottom: 10 }}>Session Electrical Timeline</h2>
          <table className="table">
            <thead>
              <tr>
                <th>Timestamp</th>
                <th>Voltage (V)</th>
                <th>Current (A)</th>
                <th>Calculated Power (W)</th>
                <th>Charger Temp (°C)</th>
                <th>Connector Temp (°C)</th>
              </tr>
            </thead>
            <tbody>
              {electrical.samples.slice(-20).map((s) => (
                <tr key={s.reportedAt}>
                  <td>{new Date(s.reportedAt).toLocaleTimeString()}</td>
                  <td>{s.voltageV ?? '—'}</td>
                  <td>{s.currentA ?? '—'}</td>
                  <td>{s.powerW ?? '—'}</td>
                  <td>{s.temperatureC ?? '—'}</td>
                  <td>{s.connectorTempC ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export const ReportsAndSettingsPage: React.FC = () => {
  const { devices } = useDashboard();
  const defaultTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const [preset, setPreset] = useState<AnalyticsDateRangePreset>('30D');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [reportType, setReportType] = useState<'charging-history' | 'energy-measurements' | 'energy-costs' | 'automation-history' | 'fault-history'>('charging-history');
  const [exportDeviceId, setExportDeviceId] = useState('');
  const [downloading, setDownloading] = useState(false);

  const [settings, setSettings] = useState<ReportSettingsDto | null>(null);
  const [settingsLoading, setSettingsLoading] = useState(true);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);
  const [sendingEmail, setSendingEmail] = useState(false);

  const loadSettings = async (forceFresh = false) => {
    const cached = !isTestEnv && !forceFresh ? reportSettingsSwrCache : null;
    if (cached) {
      setSettings(cached.data);
      setSettingsLoading(false);
      if (Date.now() - cached.cachedAt < DASHBOARD_CACHE_TTL_MS) return;
    } else {
      setSettingsLoading(true);
    }
    setSettingsError(null);
    const res = await webServices.analytics.getReportSettings();
    setSettingsLoading(false);
    if (res.ok) {
      setSettings(res.data);
      if (!isTestEnv) {
        reportSettingsSwrCache = { data: res.data, cachedAt: Date.now() };
      }
    } else if (!cached) {
      setSettingsError(res.error.message || 'Unable to load report settings.');
    }
  };

  useEffect(() => {
    void loadSettings();
  }, []);

  const downloadExport = async (format: 'csv' | 'pdf') => {
    setDownloading(true);
    setFeedback(null);
    const base = webApiBaseUrl || (import.meta.env.VITE_API_BASE_URL ?? '');
    const range = resolveAnalyticsDateRange(preset, settings?.reportTimezone || defaultTz, customFrom, customTo);
    const qs = new URLSearchParams({
      format,
      timezone: range.timezone,
      from: range.fromIso,
      to: range.toIso,
    });
    if (exportDeviceId) qs.set('deviceId', exportDeviceId);
    const token = getWebAccessToken();
    const res = await fetch(`${base}/api/reports/${reportType}?${qs.toString()}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    setDownloading(false);
    if (!res.ok) {
      setFeedback('Unable to export report.');
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `smart-switch-${reportType}-${new Date().toISOString().slice(0, 10)}.${format}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div>
      <AppHeader
        title="Reports & Electricity Cost Settings"
        subtitle="Download verified CSV or PDF reports, schedule Brevo summaries, and configure estimated electricity rates."
        actions={
          <Link to="/app/analytics" className="btn btn-outline btn-sm">
            <Zap size={14} /> Analytics Dashboard
          </Link>
        }
      />

      <div className="grid-2" style={{ gap: 20, alignItems: 'start' }}>
        <div className="card" style={{ display: 'grid', gap: 14 }}>
          <h2 className="card-title">Download Reports (CSV &amp; PDF)</h2>
          <div className="field">
            <label htmlFor="rep-type" className="field-label">Dataset</label>
            <select
              id="rep-type"
              className="select"
              value={reportType}
              onChange={(e) =>
                setReportType(
                  e.target.value as 'charging-history' | 'energy-measurements' | 'energy-costs' | 'automation-history' | 'fault-history'
                )
              }
            >
              <option value="charging-history">Charging Sessions &amp; Energy Summary</option>
              <option value="energy-costs">Energy Consumption &amp; Estimated Costs</option>
              <option value="energy-measurements">Measured Electrical Telemetry (V, I, W)</option>
              <option value="automation-history">Automation &amp; Command History</option>
              <option value="fault-history">Hardware Safety Faults</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="rep-device" className="field-label">Device Scope</label>
            <select id="rep-device" className="select" value={exportDeviceId} onChange={(e) => setExportDeviceId(e.target.value)}>
              <option value="">All Registered Devices</option>
              {devices.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="rep-preset" className="field-label">Reporting Period</label>
            <select
              id="rep-preset"
              className="select"
              value={preset}
              onChange={(e) => setPreset(e.target.value as AnalyticsDateRangePreset)}
            >
              {PRESETS.map((p) => (
                <option key={p.id} value={p.id}>{p.label}</option>
              ))}
            </select>
          </div>
          {preset === 'CUSTOM' && (
            <div className="grid-2">
              <AppInput label="From" type="date" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} />
              <AppInput label="To" type="date" value={customTo} onChange={(e) => setCustomTo(e.target.value)} />
            </div>
          )}

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <AppButton size="sm" loading={downloading} icon={<Download size={14} />} onClick={() => void downloadExport('csv')}>
              Export CSV
            </AppButton>
            {reportType !== 'fault-history' && (
              <AppButton size="sm" variant="outline" loading={downloading} icon={<FileText size={14} />} onClick={() => void downloadExport('pdf')}>
                Download PDF Report
              </AppButton>
            )}
          </div>
        </div>

        <div className="card" style={{ display: 'grid', gap: 14 }}>
          <h2 className="card-title">Scheduled Reports &amp; Cost Estimation</h2>
          {settingsLoading && !settings ? (
            <AppLoader label="Loading report settings..." />
          ) : settingsError && !settings ? (
            <ErrorState
              title="Unable to load report settings"
              message={settingsError}
              onRetry={() => void loadSettings(true)}
            />
          ) : !settings ? (
            <ErrorState
              title="Report settings unavailable"
              message="Could not retrieve your scheduled report settings right now."
              onRetry={() => void loadSettings(true)}
            />
          ) : (
            <>
              <div className="field">
                <label htmlFor="sched-freq" className="field-label">Scheduled Email Frequency (Brevo)</label>
                <select
                  id="sched-freq"
                  className="select"
                  value={settings.reportFrequency}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      reportFrequency: e.target.value as ReportSettingsDto['reportFrequency'],
                      dailySummaryEnabled: e.target.value === 'daily',
                      weeklySummaryEnabled: e.target.value === 'weekly',
                      monthlySummaryEnabled: e.target.value === 'monthly',
                    })
                  }
                >
                  <option value="none">Disabled</option>
                  <option value="daily">Daily Summary</option>
                  <option value="weekly">Weekly Summary</option>
                  <option value="monthly">Monthly Report</option>
                </select>
              </div>
              <AppInput
                label="Delivery Email"
                type="email"
                value={settings.reportDeliveryEmail ?? ''}
                onChange={(e) => setSettings({ ...settings, reportDeliveryEmail: e.target.value || null })}
              />
              <AppInput
                label="Preferred Timezone (IANA)"
                value={settings.reportTimezone}
                onChange={(e) => setSettings({ ...settings, reportTimezone: e.target.value })}
              />
              <div className="grid-2">
                <AppInput
                  label="Electricity Rate per kWh (Optional)"
                  type="number"
                  step="0.001"
                  min={0}
                  value={settings.electricityRatePerKwh ?? ''}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      electricityRatePerKwh: e.target.value === '' ? null : Number(e.target.value),
                    })
                  }
                />
                <AppInput
                  label="Currency Code"
                  value={settings.electricityCurrency}
                  onChange={(e) => setSettings({ ...settings, electricityCurrency: e.target.value.toUpperCase() })}
                />
              </div>
              <p style={{ margin: 0, fontSize: 12, color: 'var(--text-muted)' }}>
                Cost = Estimated Energy (kWh) × Rate. Clearly labeled as estimated and never presented
                as an official utility bill.
              </p>

              {feedback && <p style={{ margin: 0, fontSize: 13, color: 'var(--info)' }}>{feedback}</p>}
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <AppButton
                  size="sm"
                  loading={savingSettings}
                  onClick={async () => {
                    setSavingSettings(true);
                    const res = await webServices.analytics.updateReportSettings(settings);
                    setSavingSettings(false);
                    if (res.ok) {
                      setSettings(res.data);
                      setFeedback('Report & cost settings saved.');
                    } else {
                      setFeedback(res.error.message);
                    }
                  }}
                >
                  Save Settings
                </AppButton>
                <AppButton
                  size="sm"
                  variant="outline"
                  loading={sendingEmail}
                  icon={<Mail size={14} />}
                  onClick={async () => {
                    setSendingEmail(true);
                    const period =
                      settings.reportFrequency === 'daily' || settings.reportFrequency === 'weekly'
                        ? settings.reportFrequency
                        : 'monthly';
                    const res = await webServices.analytics.triggerScheduledReport({
                      period,
                      deviceId: settings.reportDeviceId,
                    });
                    setSendingEmail(false);
                    setFeedback(res.ok ? `Triggered ${period} report via Brevo.` : res.error.message);
                  }}
                >
                  Send Scheduled Summary Now
                </AppButton>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
