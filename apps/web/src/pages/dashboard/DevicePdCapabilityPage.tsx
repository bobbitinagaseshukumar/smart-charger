import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Cable, Cpu, RefreshCw, Zap } from 'lucide-react';
import type {
  DeviceUsbPdCapabilityOverviewDto,
  UsbPdNegotiationEventDto,
} from '@smart-switch/shared-types';
import { AppButton, AppHeader, AppInput, AppLoader, EmptyState, ErrorState } from '../../components';
import { webServices } from '../../services/webServices';

export const DevicePdCapabilityPage: React.FC = () => {
  const { deviceId } = useParams<{ deviceId: string }>();
  const [overview, setOverview] = useState<DeviceUsbPdCapabilityOverviewDto | null>(null);
  const [events, setEvents] = useState<UsbPdNegotiationEventDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reqPower, setReqPower] = useState('65');
  const [requestEpr, setRequestEpr] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const load = async () => {
    if (!deviceId) return;
    setLoading(true);
    setError(null);
    const [ovRes, histRes] = await Promise.all([
      webServices.charging.getDeviceCapabilities(deviceId),
      webServices.charging.listNegotiationHistory(deviceId, { limit: 20 }),
    ]);
    setLoading(false);
    if (!ovRes.ok) {
      setError(ovRes.error.message);
      return;
    }
    setOverview(ovRes.data);
    if (histRes.ok) setEvents(histRes.data.items);
  };

  useEffect(() => {
    void load();
  }, [deviceId]);

  const handleRequestPowerTarget = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deviceId) return;
    setSubmitting(true);
    setFeedback(null);
    const res = await webServices.charging.requestPowerTarget(deviceId, {
      requestedPowerW: Number(reqPower) || 15,
      requestEpr,
    });
    setSubmitting(false);
    setFeedback(res.ok ? res.data.explanation.explanation : res.error.message);
    await load();
  };

  if (loading && !overview) return <AppLoader label="Loading USB-C PD capabilities & contract..." />;
  if (error || !overview) return <ErrorState message={error ?? 'Unable to load USB-PD capabilities.'} onRetry={() => void load()} />;

  const { powers, cable, pps, epr, limitExplanation } = overview;

  return (
    <div>
      <Link to={`/app/devices/${deviceId}`} className="btn btn-outline btn-sm" style={{ marginBottom: 14 }}>
        <ArrowLeft size={14} /> Back to Device
      </Link>

      <AppHeader
        title={`USB-C Power Delivery — ${overview.deviceName}`}
        subtitle={`Generation: ${overview.usbPdGeneration} • Negotiation State: ${overview.negotiationState} • Trust: ${overview.verificationStatus} (${overview.trustSource})`}
        actions={
          <AppButton size="sm" variant="outline" onClick={() => void load()} loading={loading}>
            <RefreshCw size={14} /> Refresh Capabilities
          </AppButton>
        }
      />

      {feedback && (
        <div className="card" style={{ marginBottom: 16, fontSize: 13 }}>
          {feedback}
        </div>
      )}

      <div className="card" style={{ marginBottom: 18 }}>
        <p style={{ margin: 0, fontSize: 12.5, color: 'var(--text-secondary)' }}>
          {overview.protocolNote}
        </p>
      </div>

      {/* Distinct Power Separation Cards */}
      <div className="grid-4" style={{ marginBottom: 20 }}>
        <div className="card">
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Verified Ceiling (P_allowed)</div>
          <strong style={{ fontSize: 20 }}>
            {powers.maxVerifiedW !== null ? `${powers.maxVerifiedW} W` : `${powers.conservativeAllowedW} W (Baseline)`}
          </strong>
          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            Bottleneck: {limitExplanation.limitingComponent}
          </div>
        </div>
        <div className="card">
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Negotiated Contract</div>
          <strong style={{ fontSize: 20 }}>
            {powers.negotiatedContractW !== null ? `${powers.negotiatedContractW} W` : 'No Active Contract'}
          </strong>
          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            {overview.activeContract
              ? `${overview.activeContract.voltageV}V × ${overview.activeContract.currentA}A (${overview.activeContract.powerMode})`
              : 'Awaiting PD contract confirmation'}
          </div>
        </div>
        <div className="card">
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Hardware Measured Output</div>
          <strong style={{ fontSize: 20 }}>
            {powers.hardwareMeasuredW !== null ? `${powers.hardwareMeasuredW} W` : 'Unavailable'}
          </strong>
          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>Live sensor V × I only</div>
        </div>
        <div className="card">
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>PPS / EPR Status</div>
          <div style={{ fontSize: 13, marginTop: 4 }}>
            PPS: <strong>{pps.statusLabel}</strong>
          </div>
          <div style={{ fontSize: 13 }}>
            EPR (240W): <strong>{epr.statusLabel}</strong>
          </div>
        </div>
      </div>

      <div className="grid-2" style={{ marginBottom: 20 }}>
        {/* Cable & Component Verification Table */}
        <div className="card table-wrap">
          <h2 className="card-title"><Cable size={16} style={{ verticalAlign: 'middle' }} /> Component &amp; Cable Verification</h2>
          <p style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 0 }}>
            E-Marker: <strong>{cable.emarkerVerified ? 'Verified' : cable.emarkerPresent ? 'Present (Unverified)' : 'None / Unknown (3A / 60W cap)'}</strong>
            {cable.maxVoltageV || cable.maxCurrentA
              ? ` • Cable Rating: ${cable.maxVoltageV ?? '—'}V / ${cable.maxCurrentA ?? '—'}A`
              : ''}
          </p>
          <table className="table">
            <thead>
              <tr><th>Component</th><th>Reported</th><th>Verified Limit</th><th>Source &amp; Status</th></tr>
            </thead>
            <tbody>
              {limitExplanation.components.map((c) => (
                <tr key={c.component}>
                  <td><strong>{c.component}</strong></td>
                  <td>{c.reportedPowerW !== null ? `${c.reportedPowerW} W` : 'Unknown'}</td>
                  <td>{c.verifiedPowerW !== null ? `${c.verifiedPowerW} W` : 'Unverified'}</td>
                  <td style={{ fontSize: 12 }}>{c.verificationStatus} ({c.trustSource})</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Request Allowed Power Target */}
        <div className="card">
          <h2 className="card-title"><Zap size={16} style={{ verticalAlign: 'middle' }} /> Power Target &amp; Restrictions</h2>
          <p style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
            {limitExplanation.explanation}
          </p>
          {limitExplanation.restrictionReasons.length > 0 && (
            <ul style={{ fontSize: 12, color: 'var(--warning)', paddingLeft: 18 }}>
              {limitExplanation.restrictionReasons.map((r, i) => <li key={i}>{r}</li>)}
            </ul>
          )}

          <form onSubmit={handleRequestPowerTarget} style={{ display: 'grid', gap: 10 }}>
            <AppInput
              label="Requested Power Target (Watts)"
              type="number"
              value={reqPower}
              onChange={(e) => setReqPower(e.target.value)}
            />
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
              <input
                type="checkbox"
                checked={requestEpr}
                disabled={!epr.supported}
                onChange={(e) => setRequestEpr(e.target.checked)}
              />
              Request USB PD 3.1 EPR ({epr.supported ? 'Eligible' : 'Requires verified EPR controller + 5A e-marked cable'})
            </label>
            <AppButton type="submit" loading={submitting}>
              Validate &amp; Apply Power Limit
            </AppButton>
          </form>
        </div>
      </div>

      {/* PDO Tables & Negotiation History */}
      <div className="card table-wrap" style={{ marginBottom: 20 }}>
        <h2 className="card-title"><Cpu size={16} style={{ verticalAlign: 'middle' }} /> Negotiation Events ({events.length})</h2>
        {events.length === 0 ? (
          <EmptyState title="No USB-PD negotiation events recorded" description="Negotiation state transitions and power-target requests appear here." />
        ) : (
          <table className="table">
            <thead>
              <tr><th>Transition</th><th>Event</th><th>Approved Power</th><th>Error / Reason</th><th>Timestamp</th></tr>
            </thead>
            <tbody>
              {events.map((ev) => (
                <tr key={ev.id}>
                  <td>{ev.fromState} → <strong>{ev.toState}</strong></td>
                  <td>{ev.eventType}</td>
                  <td>{ev.approvedPowerW !== null ? `${ev.approvedPowerW} W` : '—'}</td>
                  <td style={{ fontSize: 12 }}>{ev.errorMessage ?? ev.errorCode ?? '—'}</td>
                  <td style={{ fontSize: 12 }}>{new Date(ev.createdAt).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};
