import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Cable, Cpu, RefreshCw, ShieldAlert, Zap } from 'lucide-react';
import type {
  DeviceProtocolCompatibilityOverviewDto,
  ProtocolCompatibilityMatrixRowDto,
  ProtocolFallbackEventDto,
  ProtocolSelectionEventDto,
} from '@smart-switch/shared-types';
import {
  AppButton,
  AppHeader,
  AppInput,
  AppLoader,
  EmptyState,
  ErrorState,
} from '../../components';
import { webServices } from '../../services/webServices';

const verificationBadgeStyle = (
  label: ProtocolCompatibilityMatrixRowDto['verificationLabel']
): React.CSSProperties => {
  switch (label) {
    case 'Verified':
      return { background: 'rgba(16, 185, 129, 0.14)', color: '#10b981', padding: '2px 8px', borderRadius: 999, fontSize: 11, fontWeight: 700 };
    case 'Reported':
      return { background: 'rgba(59, 130, 246, 0.14)', color: '#3b82f6', padding: '2px 8px', borderRadius: 999, fontSize: 11, fontWeight: 700 };
    case 'Safety blocked':
      return { background: 'rgba(239, 68, 68, 0.14)', color: '#ef4444', padding: '2px 8px', borderRadius: 999, fontSize: 11, fontWeight: 700 };
    case 'Unsupported':
      return { background: 'rgba(148, 163, 184, 0.18)', color: 'var(--text-muted)', padding: '2px 8px', borderRadius: 999, fontSize: 11, fontWeight: 600 };
    default:
      return { background: 'rgba(245, 158, 11, 0.16)', color: '#f59e0b', padding: '2px 8px', borderRadius: 999, fontSize: 11, fontWeight: 700 };
  }
};

export const DeviceProtocolCompatibilityPage: React.FC = () => {
  const { deviceId } = useParams<{ deviceId: string }>();
  const [overview, setOverview] = useState<DeviceProtocolCompatibilityOverviewDto | null>(null);
  const [fallbackEvents, setFallbackEvents] = useState<ProtocolFallbackEventDto[]>([]);
  const [selectionEvents, setSelectionEvents] = useState<ProtocolSelectionEventDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedProtocol, setSelectedProtocol] = useState('USB_PD_3_0');
  const [requestedWatts, setRequestedWatts] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const load = async () => {
    if (!deviceId) return;
    setLoading(true);
    setError(null);
    const [ovRes, histRes] = await Promise.all([
      webServices.charging.getDeviceProtocolCompatibility(deviceId),
      webServices.charging.listProtocolFallbackHistory(deviceId, { limit: 20 }),
    ]);
    setLoading(false);
    if (!ovRes.ok) {
      setError(ovRes.error.message);
      return;
    }
    setOverview(ovRes.data);
    setSelectedProtocol(ovRes.data.selectedProtocolId || 'USB_PD_3_0');
    if (histRes.ok) {
      setFallbackEvents(histRes.data.items);
      setSelectionEvents(histRes.data.selectionEvents ?? []);
    }
  };

  useEffect(() => {
    void load();
  }, [deviceId]);

  const handleSelectProtocol = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deviceId) return;
    setSubmitting(true);
    setFeedback(null);
    const parsedWatts = requestedWatts.trim() ? Number(requestedWatts) : undefined;
    const res = await webServices.charging.selectSupportedProtocol(deviceId, {
      protocolId: selectedProtocol,
      requestedPowerW: parsedWatts && Number.isFinite(parsedWatts) ? parsedWatts : undefined,
    });
    setSubmitting(false);
    if (!res.ok) {
      setFeedback(res.error.message);
      return;
    }
    setOverview(res.data.overview);
    setFeedback(
      res.data.fallbackActivated
        ? `Safe fallback activated (${res.data.selectedProtocolId} @ ${res.data.approvedPowerW}W): ${res.data.fallbackReason ?? 'Safety/capability policy applied.'}`
        : `Selected ${res.data.selectedProtocolId} (approved limit: ${res.data.approvedPowerW}W).`
    );
    await load();
  };

  const handleAssessProtocol = async (protocolId?: string) => {
    if (!deviceId) return;
    setSubmitting(true);
    setFeedback(null);
    const parsedWatts = requestedWatts.trim() ? Number(requestedWatts) : undefined;
    const res = await webServices.charging.assessDeviceProtocolCompatibility(deviceId, {
      requestedProtocolId: protocolId ?? selectedProtocol,
      requestedPowerW: parsedWatts && Number.isFinite(parsedWatts) ? parsedWatts : undefined,
    });
    setSubmitting(false);
    if (!res.ok) {
      setFeedback(res.error.message);
      return;
    }
    setOverview(res.data);
    setFeedback(`Compatibility evaluated cleanly — active target: ${res.data.selectedProtocolLabel}.`);
  };

  if (loading && !overview) {
    return <AppLoader label="Loading universal charging protocol compatibility..." />;
  }
  if (error || !overview) {
    return (
      <ErrorState
        message={error ?? 'Unable to load protocol compatibility overview.'}
        onRetry={() => void load()}
      />
    );
  }

  return (
    <div>
      <Link to={`/app/devices/${deviceId}`} className="btn btn-outline btn-sm" style={{ marginBottom: 14 }}>
        <ArrowLeft size={14} /> Back to Device
      </Link>

      <AppHeader
        title={`Charging Protocol Compatibility — ${overview.deviceName}`}
        subtitle={`Target: ${overview.connectedTargetIdentity} (${overview.targetCategory}) • Mode: ${overview.chargingMode} • State: ${overview.negotiationState}`}
        actions={
          <div style={{ display: 'flex', gap: 8 }}>
            <AppButton
              size="sm"
              variant="outline"
              onClick={() => void handleAssessProtocol()}
              loading={submitting}
            >
              Re-Assess Compatibility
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
          {overview.disclaimer}
        </p>
      </div>

      {/* Overview KPI Grid */}
      <div className="grid-4" style={{ marginBottom: 20 }}>
        <div className="card">
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Connected Target Device</div>
          <strong style={{ fontSize: 18 }}>{overview.connectedTargetIdentity}</strong>
          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            Category: {overview.targetCategory}
          </div>
        </div>
        <div className="card">
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Selected &amp; Active Protocol</div>
          <strong style={{ fontSize: 18 }}>{overview.selectedProtocolLabel}</strong>
          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            Active: {overview.activeProtocolId ?? 'Awaiting confirmation'} • Mode: {overview.chargingMode}
          </div>
        </div>
        <div className="card">
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Verified vs Allowed Power</div>
          <strong style={{ fontSize: 18 }}>
            {overview.maxVerifiedPowerW !== null
              ? `${overview.maxVerifiedPowerW} W`
              : `${overview.conservativeAllowedPowerW} W (Safe Cap)`}
          </strong>
          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            Measured:{' '}
            {overview.hardwareMeasuredPowerW !== null
              ? `${overview.hardwareMeasuredPowerW} W`
              : 'Unavailable'}
          </div>
        </div>
        <div className="card">
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Cable &amp; Fallback Status</div>
          <strong style={{ fontSize: 16 }}>
            {overview.fallbackActive ? 'Safe Fallback Active' : 'Normal Selection'}
          </strong>
          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{overview.cableSummary}</div>
        </div>
      </div>

      {/* Restrictions & Protocol Selector */}
      <div className="grid-2" style={{ marginBottom: 20 }}>
        <div className="card">
          <h2 className="card-title">
            <ShieldAlert size={16} style={{ verticalAlign: 'middle' }} /> Safety &amp; Cable Restrictions
          </h2>
          {overview.fallbackActive && overview.fallbackReason && (
            <p style={{ fontSize: 13, color: 'var(--warning)', marginTop: 0 }}>
              <strong>Fallback Reason:</strong> {overview.fallbackReason}
            </p>
          )}
          <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginBottom: 10 }}>
            <strong>Verified Protocols:</strong>{' '}
            {overview.verifiedProtocols.length > 0 ? overview.verifiedProtocols.join(', ') : 'None (Conservative baseline)'}
            <br />
            <strong>Detected Protocols:</strong>{' '}
            {overview.detectedProtocols.length > 0 ? overview.detectedProtocols.join(', ') : 'None detected'}
          </div>
          {overview.safetyRestrictions.length === 0 ? (
            <p style={{ fontSize: 12.5, color: 'var(--text-muted)', marginBottom: 0 }}>
              No active safety lock or emergency derating restrictions.
            </p>
          ) : (
            <ul style={{ fontSize: 12, color: 'var(--warning)', paddingLeft: 18, marginBottom: 0 }}>
              {overview.safetyRestrictions.map((reason, idx) => (
                <li key={idx}>{reason}</li>
              ))}
            </ul>
          )}
        </div>

        <div className="card">
          <h2 className="card-title">
            <Zap size={16} style={{ verticalAlign: 'middle' }} /> Select Charging Protocol
          </h2>
          <form onSubmit={handleSelectProtocol} style={{ display: 'grid', gap: 10 }}>
            <label style={{ fontSize: 12.5, display: 'grid', gap: 4 }}>
              Target Charging Protocol
              <select
                aria-label="Target Charging Protocol"
                className="input"
                value={selectedProtocol}
                onChange={(e) => setSelectedProtocol(e.target.value)}
              >
                {overview.compatibilityMatrix.map((row) => (
                  <option key={row.protocolId} value={row.protocolId}>
                    {row.displayName} ({row.verificationLabel})
                  </option>
                ))}
              </select>
            </label>
            <AppInput
              label="Optional Power Cap Override (W)"
              type="number"
              placeholder="Leave blank for automatic verified limit"
              value={requestedWatts}
              onChange={(e) => setRequestedWatts(e.target.value)}
            />
            <AppButton type="submit" loading={submitting}>
              Validate &amp; Apply Protocol
            </AppButton>
          </form>
        </div>
      </div>

      {/* Compatibility Matrix Table */}
      <div className="card table-wrap" style={{ marginBottom: 20 }}>
        <h2 className="card-title">
          <Cable size={16} style={{ verticalAlign: 'middle' }} /> Universal Protocol Compatibility Matrix (
          {overview.compatibilityMatrix.length})
        </h2>
        <table className="table">
          <thead>
            <tr>
              <th>Protocol</th>
              <th>Verification</th>
              <th>Status</th>
              <th>Max Verified</th>
              <th>Requirements (HW / Cable)</th>
              <th>Incompatibility / Safe Fallback</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {overview.compatibilityMatrix.map((row) => (
              <tr key={row.protocolId}>
                <td>
                  <strong>{row.displayName}</strong>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                    {row.protocolFamily} ({row.protocolId})
                  </div>
                </td>
                <td>
                  <span style={verificationBadgeStyle(row.verificationLabel)}>{row.verificationLabel}</span>
                </td>
                <td style={{ fontSize: 12 }}>{row.status}</td>
                <td>{row.maxVerifiedPowerW !== null ? `${row.maxVerifiedPowerW} W` : '—'}</td>
                <td style={{ fontSize: 12 }}>
                  <div>{row.requiredHardware}</div>
                  <div style={{ color: 'var(--text-muted)' }}>{row.cableRequirements}</div>
                </td>
                <td style={{ fontSize: 12 }}>
                  {row.incompatibilityReason ?? 'Compatible within verified limits'}
                  {row.fallbackRecommendation && (
                    <div style={{ color: 'var(--text-muted)' }}>Fallback: {row.fallbackRecommendation}</div>
                  )}
                </td>
                <td>
                  <AppButton
                    size="sm"
                    variant="outline"
                    disabled={submitting}
                    onClick={() => {
                      setSelectedProtocol(row.protocolId);
                      void handleAssessProtocol(row.protocolId);
                    }}
                  >
                    Evaluate
                  </AppButton>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Safe Fallback & Selection History */}
      <div className="grid-2">
        <div className="card table-wrap">
          <h2 className="card-title">
            <Cpu size={16} style={{ verticalAlign: 'middle' }} /> Safe Fallback Events ({fallbackEvents.length})
          </h2>
          {fallbackEvents.length === 0 ? (
            <EmptyState
              title="No fallback events recorded"
              description="Automatic protocol downgrades, unknown-target caps, and cable fallbacks appear here."
            />
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>Transition</th>
                  <th>Scenario</th>
                  <th>Power</th>
                  <th>Reason</th>
                </tr>
              </thead>
              <tbody>
                {fallbackEvents.map((ev) => (
                  <tr key={ev.id}>
                    <td>
                      {ev.previousProtocolId} → <strong>{ev.fallbackProtocolId}</strong>
                    </td>
                    <td style={{ fontSize: 12 }}>{ev.scenario}</td>
                    <td>{ev.approvedPowerW} W</td>
                    <td style={{ fontSize: 12 }}>{ev.triggerReason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="card table-wrap">
          <h2 className="card-title">Protocol Selection Audit ({selectionEvents.length})</h2>
          {selectionEvents.length === 0 ? (
            <EmptyState
              title="No selection history recorded"
              description="Owner requests and engine selections appear here."
            />
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>Requested → Selected</th>
                  <th>Approved</th>
                  <th>Actor</th>
                  <th>Reason</th>
                </tr>
              </thead>
              <tbody>
                {selectionEvents.map((ev) => (
                  <tr key={ev.id}>
                    <td>
                      {ev.requestedProtocolId ?? 'AUTO'} → <strong>{ev.selectedProtocolId}</strong>
                    </td>
                    <td>{ev.approvedPowerW} W</td>
                    <td style={{ fontSize: 12 }}>{ev.actorType}</td>
                    <td style={{ fontSize: 12 }}>{ev.reason}</td>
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
