import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  RefreshCw,
  ShieldAlert,
  TrendingDown,
  XCircle,
} from 'lucide-react';
import type {
  EnergyTariffProfileDto,
  TariffAwareChargingPlanDto,
  TariffPlanEventDto,
  TariffPlanObjective,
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

const OBJECTIVES: Array<{ value: TariffPlanObjective; label: string }> = [
  { value: 'LOWEST_COST', label: 'Lowest Estimated Cost' },
  { value: 'BALANCED_COST_AND_DEPARTURE', label: 'Balanced Cost & Departure' },
  { value: 'DEPARTURE_READY', label: 'Departure Ready Earliest' },
  { value: 'BATTERY_LONGEVITY', label: 'Battery Longevity Oriented' },
  { value: 'USER_WINDOW', label: 'User Defined Window' },
  { value: 'MANUAL_WITH_TARIFF', label: 'Manual Schedule + Tariff Info' },
];

export const TariffChargingPlannerPage: React.FC = () => {
  const { deviceId: routeDeviceId } = useParams<{ deviceId?: string }>();
  const navigate = useNavigate();
  const { devices } = useDashboard();
  const defaultTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

  const [selectedDeviceId, setSelectedDeviceId] = useState<string>(
    routeDeviceId ?? devices[0]?.id ?? ''
  );
  const [tariffs, setTariffs] = useState<EnergyTariffProfileDto[]>([]);
  const [plans, setPlans] = useState<TariffAwareChargingPlanDto[]>([]);
  const [activePlan, setActivePlan] = useState<TariffAwareChargingPlanDto | null>(null);
  const [events, setEvents] = useState<TariffPlanEventDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Plan generation inputs
  const [objective, setObjective] = useState<TariffPlanObjective>('LOWEST_COST');
  const [tariffProfileId, setTariffProfileId] = useState<string>('');
  const [departureLocal, setDepartureLocal] = useState(() => {
    const dt = new Date(Date.now() + 8 * 3_600_000);
    return dt.toISOString().slice(0, 16);
  });
  const [durationMinutes, setDurationMinutes] = useState('120');
  const [targetPct, setTargetPct] = useState('85');
  const [timezone, setTimezone] = useState(defaultTz);

  useEffect(() => {
    if (routeDeviceId) {
      setSelectedDeviceId(routeDeviceId);
    } else if (!selectedDeviceId && devices[0]?.id) {
      setSelectedDeviceId(devices[0].id);
    }
  }, [routeDeviceId, devices]);

  const load = async (devId = selectedDeviceId) => {
    if (!devId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    const [tarRes, listRes] = await Promise.all([
      webServices.analytics.listTariffs(),
      webServices.analytics.listTariffChargingPlans(devId, { limit: 15 }),
    ]);
    setLoading(false);
    if (tarRes.ok) setTariffs(tarRes.data);
    if (!listRes.ok) {
      setError(listRes.error.message);
      return;
    }
    setPlans(listRes.data.items);
    const current = activePlan
      ? listRes.data.items.find((p) => p.id === activePlan.id) ?? listRes.data.items[0] ?? null
      : listRes.data.items[0] ?? null;
    setActivePlan(current);
    if (current) {
      const det = await webServices.analytics.getTariffChargingPlan(devId, current.id);
      if (det.ok) {
        setActivePlan(det.data.plan);
        setEvents(det.data.events);
      }
    }
  };

  useEffect(() => {
    void load(selectedDeviceId);
  }, [selectedDeviceId]);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDeviceId) return;
    const depIso = new Date(departureLocal).toISOString();
    setSubmitting(true);
    setFeedback(null);
    const res = await webServices.analytics.generateTariffChargingPlan(selectedDeviceId, {
      tariffProfileId: tariffProfileId || null,
      optimizationObjective: objective,
      departureAt: depIso,
      desiredDurationMinutes: durationMinutes.trim() ? Number(durationMinutes) : undefined,
      targetBatteryPercent: targetPct.trim() ? Number(targetPct) : undefined,
      timezone: timezone.trim() || 'UTC',
    });
    setSubmitting(false);
    if (!res.ok) {
      setFeedback(res.error.message);
      return;
    }
    setActivePlan(res.data);
    setFeedback(
      `Plan ${res.data.planStatus} generated (requires your explicit approval before scheduling).`
    );
    await load(selectedDeviceId);
  };

  const handleAccept = async (replaceExisting = false) => {
    if (!selectedDeviceId || !activePlan) return;
    setSubmitting(true);
    setFeedback(null);
    const res = await webServices.analytics.acceptTariffChargingPlan(
      selectedDeviceId,
      activePlan.id,
      { replaceExisting }
    );
    setSubmitting(false);
    if (!res.ok) {
      setFeedback(res.error.message);
      return;
    }
    setActivePlan(res.data);
    setFeedback(`Plan approved & scheduled cleanly (Status: ${res.data.planStatus}).`);
    await load(selectedDeviceId);
  };

  const handleCancel = async (planId: string) => {
    if (!selectedDeviceId) return;
    setSubmitting(true);
    setFeedback(null);
    const res = await webServices.analytics.cancelTariffChargingPlan(selectedDeviceId, planId, {
      reason: 'Cancelled by user from Tariff Planner.',
    });
    setSubmitting(false);
    if (!res.ok) {
      setFeedback(res.error.message);
      return;
    }
    setFeedback(`Plan ${planId.slice(0, 8)} cancelled.`);
    await load(selectedDeviceId);
  };

  if (!selectedDeviceId && !loading) {
    return (
      <EmptyState
        title="No Smart Charger registered"
        description="Add a Smart Charger to generate tariff-aware charging plans."
      />
    );
  }
  if (loading && plans.length === 0 && !activePlan) {
    return <AppLoader label="Loading tariff-aware charging planner..." />;
  }
  if (error) return <ErrorState message={error} onRetry={() => void load(selectedDeviceId)} />;

  return (
    <div>
      {routeDeviceId && (
        <Link to={`/app/devices/${routeDeviceId}`} className="btn btn-outline btn-sm" style={{ marginBottom: 14 }}>
          <ArrowLeft size={14} /> Back to Device
        </Link>
      )}

      <AppHeader
        title="Tariff-Aware Smart Charging Planner"
        subtitle="Generate cost-aware charging plans and explicitly approve before activating schedules (never claims guaranteed utility savings)."
        actions={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {!routeDeviceId && devices.length > 1 && (
              <select
                aria-label="Select Charger"
                className="input"
                value={selectedDeviceId}
                onChange={(e) => navigate(`/app/devices/${e.target.value}/tariff-planner`)}
              >
                {devices.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            )}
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

      {/* Plan Generator & Recommended Plan Details */}
      <div className="grid-2" style={{ marginBottom: 20 }}>
        <div className="card">
          <h2 className="card-title">
            <CalendarClock size={16} style={{ verticalAlign: 'middle' }} /> Generate Charging Plan
          </h2>
          <form onSubmit={handleGenerate} style={{ display: 'grid', gap: 10 }}>
            <label style={{ fontSize: 12.5, display: 'grid', gap: 4 }}>
              Optimization Objective
              <select
                aria-label="Optimization Objective"
                className="input"
                value={objective}
                onChange={(e) => setObjective(e.target.value as TariffPlanObjective)}
              >
                {OBJECTIVES.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
            <label style={{ fontSize: 12.5, display: 'grid', gap: 4 }}>
              Electricity Tariff Profile
              <select
                aria-label="Tariff Profile"
                className="input"
                value={tariffProfileId}
                onChange={(e) => setTariffProfileId(e.target.value)}
              >
                <option value="">Auto-select Active Tariff (or Unknown Cost)</option>
                {tariffs.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.tariffName} ({t.currency} • {t.pricingType})
                  </option>
                ))}
              </select>
            </label>
            <AppInput
              label="Departure Date & Time"
              type="datetime-local"
              value={departureLocal}
              onChange={(e) => setDepartureLocal(e.target.value)}
            />
            <div className="grid-2">
              <AppInput
                label="Desired Duration (min, optional)"
                type="number"
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(e.target.value)}
              />
              <AppInput
                label="Target Battery (%, optional)"
                type="number"
                value={targetPct}
                onChange={(e) => setTargetPct(e.target.value)}
              />
            </div>
            <AppInput label="Timezone (IANA)" value={timezone} onChange={(e) => setTimezone(e.target.value)} />
            <AppButton type="submit" loading={submitting}>
              Generate Recommended Plan
            </AppButton>
          </form>
        </div>

        <div className="card">
          <h2 className="card-title">
            <TrendingDown size={16} style={{ verticalAlign: 'middle' }} /> Recommended Plan Review
          </h2>
          {!activePlan ? (
            <EmptyState
              title="No plan generated yet"
              description="Configure your departure time and objective to evaluate eligible tariff windows."
            />
          ) : (
            <div>
              <div style={{ fontSize: 13, marginBottom: 8 }}>
                <strong>Status:</strong> {activePlan.planStatus}{' '}
                {activePlan.requiresReview && (
                  <span style={{ color: 'var(--warning)', fontWeight: 700 }}>
                    • Requires Review ({activePlan.reviewReason})
                  </span>
                )}
              </div>
              <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', display: 'grid', gap: 4 }}>
                <div>
                  Planned Window:{' '}
                  <strong>
                    {activePlan.plannedStartAt
                      ? `${new Date(activePlan.plannedStartAt).toLocaleString()} → ${new Date(
                          activePlan.plannedEndAt ?? activePlan.departureAt
                        ).toLocaleString()}`
                      : 'Unavailable / Blocked'}
                  </strong>
                </div>
                <div>
                  Estimated Duration:{' '}
                  <strong>
                    {activePlan.estimatedDurationMinutes !== null
                      ? `${activePlan.estimatedDurationMinutes} min`
                      : 'Unavailable'}
                  </strong>{' '}
                  • Departure Feasible: <strong>{activePlan.departureFeasible ? 'Yes' : 'Tight / Unmet'}</strong>
                </div>
                <div>
                  Estimated Energy ({activePlan.measurementProvenance}):{' '}
                  <strong>
                    {activePlan.estimatedEnergyWh !== null ? `${activePlan.estimatedEnergyWh} Wh` : 'Unavailable'}
                  </strong>
                </div>
                <div>
                  Estimated Cost ({activePlan.costCoverageStatus}):{' '}
                  <strong>
                    {activePlan.estimatedElectricityCost !== null
                      ? `${activePlan.estimatedElectricityCost} ${activePlan.currency ?? ''}`
                      : 'Unknown Cost (No Active Tariff / Data)'}
                  </strong>
                </div>
              </div>

              {activePlan.failureOrBlockReason && (
                <p style={{ fontSize: 12.5, color: 'var(--danger)', marginTop: 8 }}>
                  <ShieldAlert size={14} style={{ verticalAlign: 'middle' }} /> {activePlan.failureOrBlockReason}
                </p>
              )}

              {activePlan.limitations.length > 0 && (
                <ul style={{ fontSize: 12, color: 'var(--text-muted)', paddingLeft: 18 }}>
                  {activePlan.limitations.map((l, i) => (
                    <li key={i}>{l}</li>
                  ))}
                </ul>
              )}

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
                {(activePlan.planStatus === 'PLAN_RECOMMENDED' ||
                  activePlan.planStatus === 'PLAN_GENERATED') && (
                  <>
                    <AppButton size="sm" onClick={() => void handleAccept(false)} loading={submitting}>
                      <CheckCircle2 size={14} /> Accept &amp; Schedule
                    </AppButton>
                    <AppButton size="sm" variant="outline" onClick={() => void handleAccept(true)} loading={submitting}>
                      Replace Active &amp; Schedule
                    </AppButton>
                  </>
                )}
                {activePlan.planStatus !== 'PLAN_CANCELLED' &&
                  activePlan.planStatus !== 'PLAN_COMPLETED' && (
                    <AppButton
                      size="sm"
                      variant="danger"
                      onClick={() => void handleCancel(activePlan.id)}
                      loading={submitting}
                    >
                      <XCircle size={14} /> Reject / Cancel
                    </AppButton>
                  )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Evaluated Windows & Alternatives */}
      {activePlan && (
        <div className="grid-2" style={{ marginBottom: 20 }}>
          <div className="card table-wrap">
            <h2 className="card-title">Evaluated Tariff Windows ({activePlan.windows.length})</h2>
            <table className="table">
              <thead>
                <tr>
                  <th>Window</th>
                  <th>Tariff Period</th>
                  <th>Rate</th>
                  <th>Selection / Reason</th>
                </tr>
              </thead>
              <tbody>
                {activePlan.windows.slice(0, 12).map((w, i) => (
                  <tr key={i}>
                    <td style={{ fontSize: 11.5 }}>
                      {new Date(w.windowStart).toLocaleTimeString()} –{' '}
                      {new Date(w.windowEnd).toLocaleTimeString()}
                    </td>
                    <td style={{ fontSize: 12 }}>
                      {w.tariffPeriodLabel} ({w.tariffPeriodType})
                    </td>
                    <td style={{ fontSize: 12 }}>
                      {w.ratePerKwh !== null ? `${w.ratePerKwh} ${w.currency ?? ''}` : 'N/A'}
                    </td>
                    <td style={{ fontSize: 12 }}>
                      <strong>{w.selectionStatus}</strong>
                      {w.rejectionReason && (
                        <div style={{ color: 'var(--text-muted)' }}>{w.rejectionReason}</div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="card">
            <h2 className="card-title">Alternatives &amp; Event Audit ({events.length})</h2>
            {activePlan.alternatives.map((alt, i) => (
              <div key={i} className="card" style={{ padding: 10, marginBottom: 8, fontSize: 12 }}>
                <strong>{alt.label}</strong> ({alt.objective}) —{' '}
                {alt.estimatedElectricityCost !== null
                  ? `Est: ${alt.estimatedElectricityCost} ${alt.currency ?? ''}`
                  : 'Cost N/A'}
                <div style={{ color: 'var(--text-muted)' }}>{alt.reason}</div>
              </div>
            ))}
            {events.map((ev) => (
              <div key={ev.id} style={{ fontSize: 12, padding: '4px 0', borderBottom: '1px solid var(--border)' }}>
                <strong>{ev.eventType}</strong> ({ev.newState}) — {ev.explanation}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Historical Plans List */}
      <div className="card table-wrap">
        <h2 className="card-title">Historical &amp; Scheduled Plans ({plans.length})</h2>
        {plans.length === 0 ? (
          <EmptyState title="No historical plans" description="Generated plans appear here." />
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Objective</th>
                <th>Status</th>
                <th>Planned Window</th>
                <th>Est. Cost</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {plans.map((p) => (
                <tr key={p.id}>
                  <td>{p.optimizationObjective}</td>
                  <td>{p.planStatus}</td>
                  <td style={{ fontSize: 12 }}>
                    {p.plannedStartAt ? new Date(p.plannedStartAt).toLocaleString() : '—'}
                  </td>
                  <td>
                    {p.estimatedElectricityCost !== null
                      ? `${p.estimatedElectricityCost} ${p.currency ?? ''}`
                      : 'Unknown'}
                  </td>
                  <td>
                    <AppButton
                      size="sm"
                      variant="outline"
                      onClick={async () => {
                        const det = await webServices.analytics.getTariffChargingPlan(selectedDeviceId, p.id);
                        if (det.ok) {
                          setActivePlan(det.data.plan);
                          setEvents(det.data.events);
                        }
                      }}
                    >
                      Inspect
                    </AppButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};
