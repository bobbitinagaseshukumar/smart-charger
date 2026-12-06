import React, { useEffect, useState } from 'react';
import { Download, FileText, RefreshCw, TrendingUp, Zap } from 'lucide-react';
import type {
  EnergyDashboardOverviewDto,
  EnergyTariffProfileDto,
  SupportedTariffCurrency,
} from '@smart-switch/shared-types';
import {
  AppButton,
  AppHeader,
  AppInput,
  AppLoader,
  EmptyState,
  ErrorState,
} from '../../components';
import { InteractiveBarChart } from '../../components/domain/AnalyticsCharts';
import { useDashboard } from '../../context/DashboardContext';
import { getWebAccessToken, webApiBaseUrl, webServices } from '../../services/webServices';

const isTestEnv = import.meta.env.MODE === 'test' || Boolean(import.meta.env.VITEST);
const energySwrCache = new Map<
  string,
  { dashboard: EnergyDashboardOverviewDto; tariffs: EnergyTariffProfileDto[]; cachedAt: number }
>();
const ENERGY_CACHE_TTL_MS = 30_000;

if (typeof window !== 'undefined') {
  window.addEventListener('smartswitch:logout', () => {
    energySwrCache.clear();
  });
}

const CURRENCIES: SupportedTariffCurrency[] = [
  'USD', 'EUR', 'GBP', 'INR', 'CAD', 'AUD', 'JPY', 'SGD', 'CHF', 'CNY', 'AED', 'NZD', 'SEK', 'NOK', 'DKK',
];

export const EnergyManagementPage: React.FC = () => {
  const { devices } = useDashboard();
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [granularity, setGranularity] = useState<'daily' | 'weekly' | 'monthly' | 'yearly'>('daily');
  const [dashboard, setDashboard] = useState<EnergyDashboardOverviewDto | null>(null);
  const [tariffs, setTariffs] = useState<EnergyTariffProfileDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Tariff form state
  const [tariffName, setTariffName] = useState('Home Standard Tariff');
  const [currency, setCurrency] = useState<SupportedTariffCurrency>('USD');
  const [pricingType, setPricingType] = useState<'FLAT' | 'TIME_OF_USE'>('FLAT');
  const [pricePerKwh, setPricePerKwh] = useState('0.15');
  const [peakRate, setPeakRate] = useState('0.28');
  const [offPeakRate, setOffPeakRate] = useState('0.08');
  const [fixedDailyCharge, setFixedDailyCharge] = useState('0');
  const [effectiveStartDate, setEffectiveStartDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [effectiveEndDate, setEffectiveEndDate] = useState('');
  const [tariffTimezone, setTariffTimezone] = useState(timezone);

  const load = async (forceFresh = false) => {
    const cacheKey = `${selectedDeviceId}|${timezone}`;
    const cached = !isTestEnv && !forceFresh ? energySwrCache.get(cacheKey) : undefined;
    if (cached) {
      setDashboard(cached.dashboard);
      setTariffs(cached.tariffs);
      setLoading(false);
      if (Date.now() - cached.cachedAt < ENERGY_CACHE_TTL_MS) return;
    } else {
      setLoading(true);
    }
    setError(null);
    const [ovRes, tarRes] = await Promise.all([
      webServices.analytics.getEnergyDashboard({
        deviceId: selectedDeviceId || undefined,
        timezone,
      }),
      webServices.analytics.listTariffs(),
    ]);
    setLoading(false);
    if (!ovRes.ok) {
      if (!cached) setError(ovRes.error.message);
      return;
    }
    setDashboard(ovRes.data);
    const nextTariffs = tarRes.ok ? tarRes.data : cached?.tariffs ?? [];
    if (tarRes.ok) setTariffs(tarRes.data);
    if (!isTestEnv) {
      energySwrCache.set(cacheKey, {
        dashboard: ovRes.data,
        tariffs: nextTariffs,
        cachedAt: Date.now(),
      });
    }
  };

  useEffect(() => {
    void load();
  }, [selectedDeviceId]);

  const handleSaveTariff = async (e: React.FormEvent) => {
    e.preventDefault();
    const baseRate = Number(pricePerKwh);
    if (!tariffName.trim() || !Number.isFinite(baseRate) || baseRate < 0) {
      setFeedback('Enter a valid tariff name and non-negative price per kWh.');
      return;
    }
    setSaving(true);
    setFeedback(null);
    const res = await webServices.analytics.createTariff({
      tariffName: tariffName.trim(),
      currency,
      pricingType,
      pricePerKwh: baseRate,
      peakPricePerKwh: pricingType === 'TIME_OF_USE' ? Number(peakRate) || baseRate : null,
      offPeakPricePerKwh: pricingType === 'TIME_OF_USE' ? Number(offPeakRate) || baseRate : null,
      fixedDailyCharge: Number(fixedDailyCharge) || 0,
      effectiveStartDate,
      effectiveEndDate: effectiveEndDate.trim() || null,
      timezone: tariffTimezone.trim() || 'UTC',
      isActive: true,
      periods:
        pricingType === 'TIME_OF_USE'
          ? [
              {
                periodLabel: 'Peak',
                periodType: 'PEAK',
                startTimeLocal: '17:00',
                endTimeLocal: '21:00',
                daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
                pricePerKwh: Number(peakRate) || baseRate,
              },
              {
                periodLabel: 'Off-Peak',
                periodType: 'OFF_PEAK',
                startTimeLocal: '23:00',
                endTimeLocal: '06:00',
                daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
                pricePerKwh: Number(offPeakRate) || baseRate,
              },
            ]
          : [],
    });
    setSaving(false);
    if (!res.ok) {
      setFeedback(res.error.message);
      return;
    }
    setFeedback(`Tariff "${res.data.tariffName}" saved cleanly (${res.data.currency}).`);
    await load();
  };

  const handleDownloadReport = async (format: 'csv' | 'pdf') => {
    const base = webApiBaseUrl;
    const qs = new URLSearchParams({ format, timezone });
    if (selectedDeviceId) qs.set('deviceId', selectedDeviceId);
    const token = getWebAccessToken();
    const res = await fetch(`${base}/api/reports/energy-costs?${qs.toString()}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) {
      setFeedback('Unable to export energy cost report.');
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `smart-switch-energy-cost-report-${new Date().toISOString().slice(0, 10)}.${format}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading && !dashboard) return <AppLoader label="Loading smart energy & electricity cost analytics..." />;
  if (error || !dashboard) {
    return (
      <ErrorState
        message={error ?? 'Unable to load energy consumption analytics.'}
        onRetry={() => void load()}
      />
    );
  }

  const buckets =
    granularity === 'weekly'
      ? dashboard.weeklyBuckets
      : granularity === 'monthly'
      ? dashboard.monthlyBuckets
      : granularity === 'yearly'
      ? dashboard.yearlyBuckets
      : dashboard.dailyBuckets;

  return (
    <div>
      <AppHeader
        title="Energy Consumption & Electricity Cost"
        subtitle={`Primary Source: ${dashboard.primaryMeasurementSource} • Measurement Coverage: ${
          dashboard.energyMeasurementCoveragePercent !== null
            ? `${dashboard.energyMeasurementCoveragePercent}%`
            : 'Unavailable'
        }`}
        actions={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {devices.length > 0 && (
              <select
                aria-label="Filter Device"
                className="input"
                value={selectedDeviceId}
                onChange={(e) => setSelectedDeviceId(e.target.value)}
              >
                <option value="">All Smart Chargers</option>
                {devices.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            )}
            <AppButton size="sm" variant="outline" onClick={() => void handleDownloadReport('csv')}>
              <Download size={14} /> Export CSV
            </AppButton>
            <AppButton size="sm" variant="outline" onClick={() => void handleDownloadReport('pdf')}>
              <FileText size={14} /> Export PDF
            </AppButton>
            <AppButton size="sm" variant="outline" onClick={() => void load()} loading={loading}>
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
          {dashboard.costDisclaimer}
        </p>
        {dashboard.missingDataExplanation && (
          <p style={{ margin: '6px 0 0', fontSize: 12, color: 'var(--warning)' }}>
            {dashboard.missingDataExplanation}
          </p>
        )}
      </div>

      {/* A. Energy Overview KPI Cards */}
      <div className="grid-4" style={{ marginBottom: 20 }}>
        <div className="card">
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Today&apos;s Energy</div>
          <strong style={{ fontSize: 20 }}>
            {dashboard.todayEnergyWh !== null ? `${dashboard.todayEnergyWh} Wh` : 'Unavailable'}
          </strong>
          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            Measured: {dashboard.todayMeasuredWh} Wh • Est: {dashboard.todayEstimatedWh} Wh
          </div>
        </div>
        <div className="card">
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>This Week&apos;s Energy</div>
          <strong style={{ fontSize: 20 }}>
            {dashboard.weekEnergyWh !== null ? `${dashboard.weekEnergyWh} Wh` : 'Unavailable'}
          </strong>
          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            Measured: {dashboard.weekMeasuredWh} Wh • Est: {dashboard.weekEstimatedWh} Wh
          </div>
        </div>
        <div className="card">
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>This Month&apos;s Energy</div>
          <strong style={{ fontSize: 20 }}>
            {dashboard.monthEnergyWh !== null ? `${dashboard.monthEnergyWh} Wh` : 'Unavailable'}
          </strong>
          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            Measured: {dashboard.monthMeasuredWh} Wh • Est: {dashboard.monthEstimatedWh} Wh
          </div>
        </div>
        <div className="card">
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Est. Monthly Cost</div>
          <strong style={{ fontSize: 20 }}>
            {dashboard.estimatedMonthCostAmount !== null
              ? `${dashboard.estimatedMonthCostAmount} ${dashboard.currency ?? ''}`
              : 'No Active Tariff / Data'}
          </strong>
          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            {dashboard.activeTariff
              ? `${dashboard.activeTariff.tariffName} (${dashboard.activeTariff.pricingType})`
              : 'Configure tariff below'}
          </div>
        </div>
      </div>

      {/* B. Consumption Charts */}
      <div className="card" style={{ marginBottom: 20 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
          <h2 className="card-title" style={{ margin: 0 }}>
            <TrendingUp size={16} style={{ verticalAlign: 'middle' }} /> Consumption Breakdown ({granularity})
          </h2>
          <div style={{ display: 'flex', gap: 6 }}>
            {(['daily', 'weekly', 'monthly', 'yearly'] as const).map((g) => (
              <AppButton
                key={g}
                size="sm"
                variant={granularity === g ? 'primary' : 'outline'}
                onClick={() => setGranularity(g)}
              >
                {g.toUpperCase()}
              </AppButton>
            ))}
          </div>
        </div>
        {buckets.filter((b) => b.totalEnergyWh !== null).length === 0 ? (
          <EmptyState
            title="No energy measurements recorded for selected periods"
            description="Verified energy bars render only when real controller energy or calibrated V*I readings exist."
          />
        ) : (
          <InteractiveBarChart
            title={`${granularity.toUpperCase()} Output Energy (Wh)`}
            subtitle="Separates measured hardware energy from partial estimates; omits missing periods."
            unit="Wh"
            data={buckets
              .filter((b) => b.totalEnergyWh !== null)
              .map((b) => ({
                label: b.bucketKey,
                value: b.totalEnergyWh ?? 0,
                secondaryLabel: `M: ${b.measuredEnergyWh} Wh | E: ${b.estimatedEnergyWh} Wh${
                  b.estimatedCostAmount !== null ? ` | Est: ${b.estimatedCostAmount} ${b.currency ?? ''}` : ''
                }`,
              }))}
          />
        )}
      </div>

      {/* C. Electricity Tariffs & Target Device Comparison */}
      <div className="grid-2" style={{ marginBottom: 20 }}>
        <div className="card">
          <h2 className="card-title">
            <Zap size={16} style={{ verticalAlign: 'middle' }} /> Configure Electricity Tariff
          </h2>
          <form onSubmit={handleSaveTariff} style={{ display: 'grid', gap: 10 }}>
            <AppInput label="Tariff Name" value={tariffName} onChange={(e) => setTariffName(e.target.value)} />
            <div className="grid-2">
              <label style={{ fontSize: 12.5, display: 'grid', gap: 4 }}>
                Currency
                <select
                  aria-label="Tariff Currency"
                  className="input"
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value as SupportedTariffCurrency)}
                >
                  {CURRENCIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
              <label style={{ fontSize: 12.5, display: 'grid', gap: 4 }}>
                Pricing Structure
                <select
                  aria-label="Pricing Type"
                  className="input"
                  value={pricingType}
                  onChange={(e) => setPricingType(e.target.value as 'FLAT' | 'TIME_OF_USE')}
                >
                  <option value="FLAT">Flat Rate</option>
                  <option value="TIME_OF_USE">Time-of-Use (Peak / Off-Peak)</option>
                </select>
              </label>
            </div>
            <div className="grid-2">
              <AppInput label={`Base Price (${currency}/kWh)`} type="number" step="0.0001" value={pricePerKwh} onChange={(e) => setPricePerKwh(e.target.value)} />
              <AppInput label={`Fixed Daily Charge (${currency})`} type="number" step="0.01" value={fixedDailyCharge} onChange={(e) => setFixedDailyCharge(e.target.value)} />
            </div>
            {pricingType === 'TIME_OF_USE' && (
              <div className="grid-2">
                <AppInput label="Peak Rate (17:00–21:00)" type="number" step="0.0001" value={peakRate} onChange={(e) => setPeakRate(e.target.value)} />
                <AppInput label="Off-Peak Rate (23:00–06:00)" type="number" step="0.0001" value={offPeakRate} onChange={(e) => setOffPeakRate(e.target.value)} />
              </div>
            )}
            <div className="grid-2">
              <AppInput label="Effective Start Date" type="date" value={effectiveStartDate} onChange={(e) => setEffectiveStartDate(e.target.value)} />
              <AppInput label="Effective End Date (Optional)" type="date" value={effectiveEndDate} onChange={(e) => setEffectiveEndDate(e.target.value)} />
            </div>
            <AppInput label="Tariff Timezone (IANA)" value={tariffTimezone} onChange={(e) => setTariffTimezone(e.target.value)} />
            <AppButton type="submit" loading={saving}>
              Save Tariff Profile
            </AppButton>
          </form>
        </div>

        <div className="card table-wrap">
          <h2 className="card-title">Target Device Consumption &amp; Tariff History</h2>
          {dashboard.deviceBreakdown.length === 0 ? (
            <EmptyState title="No target consumption recorded" description="Device breakdown appears after completed sessions." />
          ) : (
            <table className="table" style={{ marginBottom: 14 }}>
              <thead>
                <tr>
                  <th>Target Device</th>
                  <th>Sessions</th>
                  <th>Measured Wh</th>
                  <th>Est. Wh</th>
                  <th>Est. Cost</th>
                </tr>
              </thead>
              <tbody>
                {dashboard.deviceBreakdown.map((d) => (
                  <tr key={`${d.deviceId}_${d.targetDeviceName}`}>
                    <td><strong>{d.targetDeviceName}</strong></td>
                    <td>{d.sessionsCount}</td>
                    <td>{d.measuredEnergyWh} Wh</td>
                    <td>{d.estimatedEnergyWh} Wh</td>
                    <td>
                      {d.estimatedCostAmount !== null ? `${d.estimatedCostAmount} ${d.currency ?? ''}` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <h3 style={{ fontSize: 14, marginBottom: 6 }}>Configured Tariffs ({tariffs.length})</h3>
          {tariffs.map((t) => (
            <div key={t.id} style={{ fontSize: 12, padding: '4px 0', borderBottom: '1px solid var(--border)' }}>
              <strong>{t.tariffName}</strong> ({t.currency} • {t.pricePerKwh}/kWh • v{t.version}) —{' '}
              {t.isActive ? 'Active' : 'Historical'} ({t.effectiveStartDate}..{t.effectiveEndDate ?? 'Open'})
            </div>
          ))}
        </div>
      </div>

      {/* D. Session Cost Reports & E. Energy Saving Insights */}
      <div className="grid-2">
        <div className="card table-wrap">
          <h2 className="card-title">Session Energy &amp; Cost Breakdown ({dashboard.recentSessionCosts.length})</h2>
          {dashboard.recentSessionCosts.length === 0 ? (
            <EmptyState title="No charging sessions found" description="Completed sessions appear with energy provenance and estimated cost." />
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>Target / Date</th>
                  <th>Source</th>
                  <th>Measured / Est Wh</th>
                  <th>TOU Peak/Off-Peak</th>
                  <th>Est. Cost</th>
                </tr>
              </thead>
              <tbody>
                {dashboard.recentSessionCosts.map((s) => (
                  <tr key={s.sessionId}>
                    <td>
                      <strong>{s.targetDeviceName}</strong>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                        {new Date(s.startedAt).toLocaleString()}
                      </div>
                    </td>
                    <td style={{ fontSize: 11.5 }}>{s.measurementSource}</td>
                    <td style={{ fontSize: 12 }}>
                      {s.measuredEnergyWh !== null ? `${s.measuredEnergyWh} Wh (M)` : ''}
                      {s.estimatedEnergyWh !== null ? `${s.estimatedEnergyWh} Wh (E)` : ''}
                      {s.measuredEnergyWh === null && s.estimatedEnergyWh === null ? 'Unavailable' : ''}
                    </td>
                    <td style={{ fontSize: 11.5 }}>
                      {s.touBreakdown
                        ? `P: ${s.touBreakdown.peakEnergyWh} Wh / OP: ${s.touBreakdown.offPeakEnergyWh} Wh`
                        : '—'}
                    </td>
                    <td>
                      {s.estimatedElectricityCost !== null
                        ? `${s.estimatedElectricityCost} ${s.currency ?? ''}`
                        : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="card">
          <h2 className="card-title">Energy Efficiency &amp; Saving Insights ({dashboard.insights.length})</h2>
          {dashboard.insights.length === 0 ? (
            <EmptyState title="No energy recommendations flagged" description="Trends and off-peak tips appear as data accumulates." />
          ) : (
            <div style={{ display: 'grid', gap: 10 }}>
              {dashboard.insights.map((ins) => (
                <div key={ins.id} className="card" style={{ padding: 12 }}>
                  <strong>{ins.title}</strong>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
                    {ins.observation}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
                    Recommendation: {ins.recommendation}
                    {ins.estimatedSavingsAmount !== null &&
                      ` (Est. potential difference: ${ins.estimatedSavingsAmount} ${ins.currency ?? ''})`}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
