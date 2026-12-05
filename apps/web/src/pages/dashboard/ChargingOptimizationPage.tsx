import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  Activity,
  ArrowLeft,
  BatteryCharging,
  Clock,
  RefreshCw,
  ShieldAlert,
  Thermometer,
} from 'lucide-react';
import type {
  AdaptiveChargingDecisionDto,
  ChargingOptimizationMode,
  ChargingOptimizationOverviewDto,
} from '@smart-switch/shared-types';
import {
  AppButton,
  AppHeader,
  AppInput,
  AppLoader,
  EmptyState,
  ErrorState,
} from '../../components';
import { useDashboard } from '../../context/DashboardContext';
import { webServices } from '../../services/webServices';

const MODES: Array<{ value: ChargingOptimizationMode; label: string }> = [
  { value: 'STANDARD', label: 'Standard Mode' },
  { value: 'BATTERY_LONGEVITY', label: 'Battery Longevity Mode' },
  { value: 'FULL_CHARGE', label: 'Full Charge Mode' },
  { value: 'OVERNIGHT_OPTIMIZATION', label: 'Overnight Optimization Mode' },
  { value: 'SCHEDULE', label: 'Schedule Mode' },
  { value: 'MANUAL', label: 'Manual Mode' },
];

export const ChargingOptimizationPage: React.FC = () => {
  const { deviceId: routeDeviceId } = useParams<{ deviceId?: string }>();
  const navigate = useNavigate();
  const { devices } = useDashboard();
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>(
    routeDeviceId ?? devices[0]?.id ?? ''
  );

  const [overview, setOverview] = useState<ChargingOptimizationOverviewDto | null>(null);
  const [decisions, setDecisions] = useState<AdaptiveChargingDecisionDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Editable preference form state
  const [mode, setMode] = useState<ChargingOptimizationMode>('STANDARD');
  const [enabled, setEnabled] = useState(true);
  const [startBelow, setStartBelow] = useState('25');
  const [stopAt, setStopAt] = useState('85');
  const [minRestart, setMinRestart] = useState('20');
  const [maxTarget, setMaxTarget] = useState('95');
  const [fullChargeRequested, setFullChargeRequested] = useState(false);
  const [hysteresis, setHysteresis] = useState('5');
  const [maxDuration, setMaxDuration] = useState('240');
  const [departureTime, setDepartureTime] = useState('07:00');
  const [dailyStart, setDailyStart] = useState('');
  const [dailyEnd, setDailyEnd] = useState('');
  const [timezone, setTimezone] = useState(
    Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  );

  useEffect(() => {
    if (routeDeviceId) {
      setSelectedDeviceId(routeDeviceId);
    } else if (!selectedDeviceId && devices[0]?.id) {
      setSelectedDeviceId(devices[0].id);
    }
  }, [routeDeviceId, devices]);

  const hydratePrefs = (ov: ChargingOptimizationOverviewDto) => {
    setMode(ov.preferences.optimizationMode);
    setEnabled(ov.preferences.enabled);
    setStartBelow(String(ov.preferences.startBelowPercent));
    setStopAt(String(ov.preferences.stopAtPercent));
    setMinRestart(String(ov.preferences.minRestartThresholdPercent));
    setMaxTarget(String(ov.preferences.maxTargetPercent));
    setFullChargeRequested(ov.preferences.fullChargeRequested);
    setHysteresis(String(ov.preferences.hysteresisPercent));
    setMaxDuration(String(ov.preferences.maxChargingDurationMinutes));
    setDepartureTime(ov.preferences.overnightDepartureTime ?? '07:00');
    setDailyStart(ov.preferences.dailyWindowStart ?? '');
    setDailyEnd(ov.preferences.dailyWindowEnd ?? '');
    setTimezone(ov.preferences.timezone || 'UTC');
  };

  const load = async (targetId = selectedDeviceId) => {
    if (!targetId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    const [ovRes, decRes] = await Promise.all([
      webServices.charging.getOptimizationOverview(targetId),
      webServices.charging.listOptimizationDecisions(targetId, { limit: 15 }),
    ]);
    setLoading(false);
    if (!ovRes.ok) {
      setError(ovRes.error.message);
      return;
    }
    setOverview(ovRes.data);
    hydratePrefs(ovRes.data);
    if (decRes.ok) setDecisions(decRes.data.items);
  };

  useEffect(() => {
    void load(selectedDeviceId);
  }, [selectedDeviceId]);

  const handleSavePreferences = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDeviceId) return;

    const s = Number(startBelow);
    const t = Number(stopAt);
    const mr = Number(minRestart);
    const mt = Number(maxTarget);
    if (!Number.isFinite(s) || !Number.isFinite(t) || s < 0 || s >= t || t > 100) {
      setFeedback('Start percentage must be strictly lower than stop percentage (<= 100%).');
      return;
    }
    if (mr > s) {
      setFeedback('Minimum restart threshold cannot exceed start-below threshold.');
      return;
    }
    if (!fullChargeRequested && t > mt) {
      setFeedback('Stop threshold cannot exceed max target percentage unless full charge is requested.');
      return;
    }

    setSaving(true);
    setFeedback(null);
    const res = await webServices.charging.updateOptimizationPreferences(selectedDeviceId, {
      enabled,
      optimizationMode: mode,
      startBelowPercent: s,
      stopAtPercent: t,
      minRestartThresholdPercent: mr,
      maxTargetPercent: mt,
      fullChargeRequested,
      hysteresisPercent: Number(hysteresis) || 5,
      maxChargingDurationMinutes: Number(maxDuration) || 240,
      overnightDepartureTime: departureTime.trim() || null,
      dailyWindowStart: dailyStart.trim() || null,
      dailyWindowEnd: dailyEnd.trim() || null,
      timezone: timezone.trim() || 'UTC',
    });
    setSaving(false);
    if (!res.ok) {
      setFeedback(res.error.message);
      return;
    }
    setFeedback(`Preferences saved — Status: ${res.data.decision.decisionStatus}. ${res.data.decision.explanation}`);
    await load(selectedDeviceId);
  };

  const handleAssessNow = async () => {
    if (!selectedDeviceId) return;
    setSaving(true);
    setFeedback(null);
    const res = await webServices.charging.assessOptimizationPlan(selectedDeviceId, {
      forceMode: mode,
    });
    setSaving(false);
    if (!res.ok) {
      setFeedback(res.error.message);
      return;
    }
    setFeedback(`Assessment evaluated: ${res.data.decisionStatus} — ${res.data.explanation}`);
    await load(selectedDeviceId);
  };

  if (!selectedDeviceId && !loading) {
    return (
      <EmptyState
        title="No Smart Charger linked"
        description="Pair or add a Smart Charger to configure adaptive charging optimization and longevity settings."
      />
    );
  }
  if (loading && !overview) return <AppLoader label="Loading adaptive charging optimization..." />;
  if (error || !overview) {
    return (
      <ErrorState
        message={error ?? 'Unable to load charging optimization overview.'}
        onRetry={() => void load(selectedDeviceId)}
      />
    );
  }

  const { decision, rateEstimate, temperature, analytics, insights } = overview;

  return (
    <div>
      {routeDeviceId && (
        <Link to={`/app/devices/${routeDeviceId}`} className="btn btn-outline btn-sm" style={{ marginBottom: 14 }}>
          <ArrowLeft size={14} /> Back to Device
        </Link>
      )}

      <AppHeader
        title={`Charging Optimization — ${overview.deviceName}`}
        subtitle={`Target: ${decision.targetDeviceName} • Mode: ${decision.optimizationMode} • Session: ${
          overview.activeSessionId ? 'Active' : overview.relayState
        }`}
        actions={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {!routeDeviceId && devices.length > 1 && (
              <select
                aria-label="Select Charger"
                className="input"
                value={selectedDeviceId}
                onChange={(e) => navigate(`/app/devices/${e.target.value}/optimization`)}
              >
                {devices.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            )}
            <AppButton size="sm" variant="outline" onClick={() => void handleAssessNow()} loading={saving}>
              Assess Plan
            </AppButton>
            <AppButton size="sm" variant="outline" onClick={() => void load(selectedDeviceId)} loading={loading}>
              <RefreshCw size={14} /> Refresh
            </AppButton>
          </div>
        }
      />

      {feedback && (
        <div className="card" style={{ marginBottom: 16, fontSize: 13 }}>
          {feedback}
        </div>
      )}

      <div className="card" style={{ marginBottom: 16 }}>
        <p style={{ margin: 0, fontSize: 12.5, color: 'var(--text-secondary)' }}>
          {overview.healthAndCycleDisclaimer}
        </p>
      </div>

      {/* A. Optimization Dashboard KPIs */}
      <div className="grid-4" style={{ marginBottom: 20 }}>
        <div className="card">
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Optimization Status</div>
          <strong style={{ fontSize: 18 }}>{decision.decisionStatus}</strong>
          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            Action: {decision.recommendedAction} • Enabled: {overview.preferences.enabled ? 'Yes' : 'No'}
          </div>
        </div>
        <div className="card">
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Target &amp; Verified Battery</div>
          <strong style={{ fontSize: 18 }}>
            {decision.currentBatteryPercent !== null
              ? `${decision.currentBatteryPercent}%`
              : 'Unavailable'}{' '}
            / {decision.targetPercent ?? '—'}%
          </strong>
          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            Source: {decision.telemetrySource} ({decision.telemetryFreshness})
          </div>
        </div>
        <div className="card">
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Charging Rate Estimate</div>
          <strong style={{ fontSize: 18 }}>
            {rateEstimate.status === 'AVAILABLE' && rateEstimate.estimatedRatePctPerHour !== null
              ? `${rateEstimate.estimatedRatePctPerHour} %/hr`
              : 'ESTIMATE_UNAVAILABLE'}
          </strong>
          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            Confidence: {rateEstimate.confidenceLevel} ({rateEstimate.sampleCount} samples)
          </div>
        </div>
        <div className="card">
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Thermal State</div>
          <strong style={{ fontSize: 18 }}>{temperature.thermalStatus}</strong>
          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            Charger: {temperature.chargerTemperatureC !== null ? `${temperature.chargerTemperatureC}°C` : '—'} • Target Batt:{' '}
            {temperature.targetBatteryTemperatureC !== null ? `${temperature.targetBatteryTemperatureC}°C` : 'Unknown'}
          </div>
        </div>
      </div>

      {/* E. Safety & Availability Warnings */}
      {(decision.blockingConditions.length > 0 || decision.limitations.length > 0 || temperature.thermalRestrictionReason) && (
        <div className="card" style={{ marginBottom: 20 }}>
          <h2 className="card-title">
            <ShieldAlert size={16} style={{ verticalAlign: 'middle' }} /> Safety, Telemetry &amp; Availability Notice
          </h2>
          {decision.blockingConditions.length > 0 && (
            <ul style={{ fontSize: 12.5, color: 'var(--danger)', paddingLeft: 18 }}>
              {decision.blockingConditions.map((b, i) => (
                <li key={i}>{b}</li>
              ))}
            </ul>
          )}
          {temperature.thermalRestrictionReason && (
            <p style={{ fontSize: 12.5, color: 'var(--warning)', marginTop: 4 }}>
              <Thermometer size={14} style={{ verticalAlign: 'middle' }} /> {temperature.thermalRestrictionReason}
            </p>
          )}
          {decision.limitations.length > 0 && (
            <ul style={{ fontSize: 12, color: 'var(--text-secondary)', paddingLeft: 18, marginBottom: 0 }}>
              {decision.limitations.map((l, i) => (
                <li key={i}>{l}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* B. Preferences & C. Adaptive Plan */}
      <div className="grid-2" style={{ marginBottom: 20 }}>
        <div className="card">
          <h2 className="card-title">
            <BatteryCharging size={16} style={{ verticalAlign: 'middle' }} /> Charging Preferences
          </h2>
          <form onSubmit={handleSavePreferences} style={{ display: 'grid', gap: 10 }}>
            <label style={{ fontSize: 12.5, display: 'grid', gap: 4 }}>
              Optimization Mode
              <select
                aria-label="Optimization Mode"
                className="input"
                value={mode}
                onChange={(e) => setMode(e.target.value as ChargingOptimizationMode)}
              >
                {MODES.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
              <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
              Enable Adaptive Optimization
            </label>
            <div className="grid-2">
              <AppInput label="Start Below (%)" type="number" value={startBelow} onChange={(e) => setStartBelow(e.target.value)} />
              <AppInput label="Stop Target (%)" type="number" value={stopAt} onChange={(e) => setStopAt(e.target.value)} />
            </div>
            <div className="grid-2">
              <AppInput label="Min Restart Threshold (%)" type="number" value={minRestart} onChange={(e) => setMinRestart(e.target.value)} />
              <AppInput label="Max Longevity Target (%)" type="number" value={maxTarget} onChange={(e) => setMaxTarget(e.target.value)} />
            </div>
            <div className="grid-2">
              <AppInput label="Hysteresis (%)" type="number" value={hysteresis} onChange={(e) => setHysteresis(e.target.value)} />
              <AppInput label="Max Duration (minutes)" type="number" value={maxDuration} onChange={(e) => setMaxDuration(e.target.value)} />
            </div>
            <div className="grid-2">
              <AppInput label="Overnight Departure (HH:MM)" value={departureTime} onChange={(e) => setDepartureTime(e.target.value)} />
              <AppInput label="Timezone (IANA)" value={timezone} onChange={(e) => setTimezone(e.target.value)} />
            </div>
            <div className="grid-2">
              <AppInput label="Daily Window Start (HH:MM)" placeholder="Optional" value={dailyStart} onChange={(e) => setDailyStart(e.target.value)} />
              <AppInput label="Daily Window End (HH:MM)" placeholder="Optional" value={dailyEnd} onChange={(e) => setDailyEnd(e.target.value)} />
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
              <input
                type="checkbox"
                checked={fullChargeRequested}
                onChange={(e) => setFullChargeRequested(e.target.checked)}
              />
              Full Charge Requested (up to 100% when telemetry confirms)
            </label>
            <AppButton type="submit" loading={saving}>
              Save Optimization Preferences
            </AppButton>
          </form>
        </div>

        <div className="card">
          <h2 className="card-title">
            <Clock size={16} style={{ verticalAlign: 'middle' }} /> Adaptive Charging Plan &amp; Analytics
          </h2>
          <p style={{ fontSize: 13 }}>{decision.explanation}</p>
          {rateEstimate.status === 'ESTIMATE_UNAVAILABLE' ? (
            <div className="card" style={{ marginBottom: 12, fontSize: 12.5 }}>
              <strong>ESTIMATE_UNAVAILABLE:</strong> Duration and completion times are omitted until sufficient verified target telemetry intervals are collected.
            </div>
          ) : (
            <div style={{ fontSize: 12.5, marginBottom: 12 }}>
              <div>Recommended Start: <strong>{decision.recommendedStartAt ?? 'Immediate / Active'}</strong></div>
              <div>Estimated Duration: <strong>{decision.estimatedDurationMinutes !== null ? `${decision.estimatedDurationMinutes} min` : '—'}</strong></div>
              <div>Estimated Completion: <strong>{decision.estimatedCompletionAt ?? '—'}</strong></div>
            </div>
          )}
          <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 12 }}>
            <div>Data Sources: {decision.dataSources.length > 0 ? decision.dataSources.join(', ') : 'None verified'}</div>
            <div>Measured Electrical Input: {rateEstimate.measuredElectricalPowerW !== null ? `${rateEstimate.measuredElectricalPowerW} W` : 'Unavailable'} • Verified Max: {rateEstimate.verifiedMaxPowerW !== null ? `${rateEstimate.verifiedMaxPowerW} W` : '—'}</div>
          </div>

          <h3 style={{ fontSize: 14, marginBottom: 6 }}>Session Optimization Analytics</h3>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
            <div>Avg Duration: {analytics.averageDurationSeconds !== null ? `${Math.round(analytics.averageDurationSeconds / 60)} min` : 'Unavailable'} • Avg Energy: {analytics.averageEnergyWh !== null ? `${analytics.averageEnergyWh} Wh` : 'Unavailable'}</div>
            <div>Sessions (24h / 7d): {analytics.sessionsPerDay} / {analytics.sessionsPerWeek} • Valid Battery Coverage: {analytics.validBatteryTelemetryPercent !== null ? `${analytics.validBatteryTelemetryPercent}%` : 'Unavailable'}</div>
            <div>Target Hit Frequency: {analytics.targetReachedFrequencyPercent !== null ? `${analytics.targetReachedFrequencyPercent}%` : 'Unavailable'} • Temp Warnings: {analytics.temperatureWarningEvents}</div>
          </div>
        </div>
      </div>

      {/* D. Battery Longevity Insights & Recent Decisions */}
      <div className="grid-2">
        <div className="card">
          <h2 className="card-title">
            <Activity size={16} style={{ verticalAlign: 'middle' }} /> Battery Longevity Insights ({insights.length})
          </h2>
          {insights.length === 0 ? (
            <EmptyState
              title="No longevity patterns flagged"
              description="Informational recommendations appear as charging history accumulates."
            />
          ) : (
            <div style={{ display: 'grid', gap: 10 }}>
              {insights.map((ins) => (
                <div key={ins.id} className="card" style={{ padding: 12 }}>
                  <strong>{ins.title}</strong>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
                    {ins.observation}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
                    Recommendation (Informational): {ins.recommendation}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card table-wrap">
          <h2 className="card-title">Recent Optimization Decisions ({decisions.length})</h2>
          {decisions.length === 0 ? (
            <EmptyState
              title="No optimization decisions recorded"
              description="Assess or save preferences to record explainable decisions."
            />
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>Mode / Status</th>
                  <th>Action</th>
                  <th>Battery / Target</th>
                  <th>Reason</th>
                </tr>
              </thead>
              <tbody>
                {decisions.map((d, idx) => (
                  <tr key={d.id ?? idx}>
                    <td>
                      <strong>{d.optimizationMode}</strong>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{d.decisionStatus}</div>
                    </td>
                    <td style={{ fontSize: 12 }}>{d.recommendedAction}</td>
                    <td style={{ fontSize: 12 }}>
                      {d.currentBatteryPercent !== null ? `${d.currentBatteryPercent}%` : '—'} / {d.targetPercent ?? '—'}%
                    </td>
                    <td style={{ fontSize: 12 }}>{d.explanation}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};
