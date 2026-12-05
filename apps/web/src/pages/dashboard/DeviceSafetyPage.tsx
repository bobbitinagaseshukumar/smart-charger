import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Lock, RefreshCw, ShieldAlert, ShieldCheck, Unlock } from 'lucide-react';
import type {
  DeviceFaultDetailDto,
  DeviceFaultDto,
  DeviceSafetyOverviewDto,
} from '@smart-switch/shared-types';
import { AppButton, AppHeader, AppLoader, ConfirmationDialog, EmptyState, ErrorState } from '../../components';
import { webServices } from '../../services/webServices';

function badgeClassForSafety(state: DeviceSafetyOverviewDto['overallState']): string {
  if (state === 'SAFE') return 'badge-success';
  if (state === 'WARNING' || state === 'UNAVAILABLE') return 'badge-warning';
  return 'badge-danger';
}

export const DeviceSafetyPage: React.FC = () => {
  const { deviceId } = useParams<{ deviceId: string }>();
  const [overview, setOverview] = useState<DeviceSafetyOverviewDto | null>(null);
  const [faultHistory, setFaultHistory] = useState<DeviceFaultDto[]>([]);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'RECOVERED'>('ALL');
  const [selectedDetail, setSelectedDetail] = useState<DeviceFaultDetailDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [physicalConfirmed, setPhysicalConfirmed] = useState(false);
  const [recoveryNotes, setRecoveryNotes] = useState('');
  const lockReason = 'Manual safety inspection requested by owner';
  const [confirmLockOpen, setConfirmLockOpen] = useState(false);
  const [busyAction, setBusyAction] = useState(false);

  const load = async () => {
    if (!deviceId) return;
    setLoading(true);
    setError(null);
    const [ovRes, histRes] = await Promise.all([
      webServices.monitoring.getDeviceSafetyOverview(deviceId),
      webServices.monitoring.listDeviceFaults(deviceId, {
        ...(statusFilter !== 'ALL' ? { status: statusFilter } : {}),
        limit: 25,
      }),
    ]);
    setLoading(false);
    if (!ovRes.ok) {
      setError(ovRes.error.message);
      return;
    }
    setOverview(ovRes.data);
    if (histRes.ok) setFaultHistory(histRes.data.items);
  };

  useEffect(() => {
    void load();
  }, [deviceId, statusFilter]);

  const handleAcknowledge = async (faultId: string, investigationStatus: 'ACKNOWLEDGED' | 'INVESTIGATING') => {
    if (!deviceId) return;
    setBusyAction(true);
    const res = await webServices.monitoring.acknowledgeFault(deviceId, faultId, {
      investigationStatus,
    });
    setBusyAction(false);
    setFeedback(
      res.ok
        ? `Fault ${res.data.fault_code} marked ${investigationStatus}. Critical safety protections remain active until recovery.`
        : res.error.message
    );
    await load();
  };

  const handleRecover = async () => {
    if (!deviceId) return;
    setBusyAction(true);
    const res = await webServices.monitoring.requestSafetyRecovery(deviceId, {
      physicalInspectionConfirmed: physicalConfirmed,
      notes: recoveryNotes.trim() || undefined,
    });
    setBusyAction(false);
    if (res.ok) {
      setFeedback('Verified safety recovery completed. Safety lock released; issue a new validated charging command to resume.');
      setPhysicalConfirmed(false);
      setRecoveryNotes('');
    } else {
      setFeedback(res.error.message);
    }
    await load();
  };

  const handleManualLock = async () => {
    if (!deviceId) return;
    setConfirmLockOpen(false);
    setBusyAction(true);
    const res = await webServices.monitoring.activateManualSafetyLock(deviceId, {
      reason: lockReason.trim() || 'Manual owner safety lock',
    });
    setBusyAction(false);
    setFeedback(res.ok ? `Manual safety lock active: ${res.data.reason}` : res.error.message);
    await load();
  };

  if (loading && !overview) return <AppLoader label="Evaluating hardware safety & fault policy..." />;
  if (error || !overview) return <ErrorState message={error ?? 'Unable to load safety overview.'} onRetry={() => void load()} />;

  const { recoveryEligibility } = overview;

  return (
    <div>
      <Link to={`/app/devices/${deviceId}`} className="btn btn-outline btn-sm" style={{ marginBottom: 14 }}>
        <ArrowLeft size={14} /> Back to Device
      </Link>

      <AppHeader
        title={`Safety & Protection — ${overview.deviceName}`}
        subtitle={`Policy ${overview.policyVersion} • Last Evaluated: ${new Date(overview.lastSafetyEvaluationAt).toLocaleString()}`}
        actions={
          <div style={{ display: 'flex', gap: 8 }}>
            <AppButton size="sm" variant="outline" onClick={() => void load()} loading={loading}>
              <RefreshCw size={14} /> Re-evaluate
            </AppButton>
            <AppButton size="sm" variant="danger" onClick={() => setConfirmLockOpen(true)}>
              <Lock size={14} /> Engage Safety Lock
            </AppButton>
          </div>
        }
      />

      {feedback && (
        <div className="card" style={{ marginBottom: 16, fontSize: 13 }}>
          {feedback}
        </div>
      )}

      {/* Overall State Banner (Never shows green SAFE when sensors unavailable or stale) */}
      <div
        className="card"
        style={{
          marginBottom: 18,
          borderColor:
            overview.overallState === 'CRITICAL' || overview.overallState === 'LOCKED'
              ? 'var(--danger)'
              : overview.overallState === 'SAFE'
              ? 'var(--success)'
              : 'var(--warning)',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {overview.overallState === 'SAFE' ? (
              <ShieldCheck size={20} color="var(--success)" />
            ) : (
              <ShieldAlert size={20} color={overview.overallState === 'WARNING' || overview.overallState === 'UNAVAILABLE' ? 'var(--warning)' : 'var(--danger)'} />
            )}
            <div>
              <strong style={{ fontSize: 16 }}>
                Overall Safety State: {overview.overallState}
              </strong>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                POWER_ON Allowed: <strong>{overview.chargingAllowed ? 'Yes' : 'Blocked'}</strong> • Hardware Safety Lock:{' '}
                <strong>{overview.hardwareSafetyLocked ? 'LOCKED' : 'Unlocked'}</strong> • Sensors:{' '}
                <strong>
                  {!overview.sensorsAvailable
                    ? 'Unavailable'
                    : overview.sensorsFresh
                    ? 'Valid & Fresh'
                    : 'Stale'}
                </strong>
              </div>
            </div>
          </div>
          <span className={`badge ${badgeClassForSafety(overview.overallState)}`}>
            {overview.overallState}
          </span>
        </div>
        <p style={{ margin: '10px 0 0', fontSize: 12, color: 'var(--text-muted)' }}>
          {overview.safetyDisclaimer}
        </p>

        {overview.blockReasons.length > 0 && (
          <ul style={{ margin: '8px 0 0', paddingLeft: 18, color: 'var(--danger)', fontSize: 13 }}>
            {overview.blockReasons.map((r, i) => <li key={i}>{r}</li>)}
          </ul>
        )}
      </div>

      <div className="grid-2" style={{ marginBottom: 20 }}>
        {/* Verified Operating Limits & Telemetry */}
        <div className="card">
          <h2 className="card-title">Verified Limits &amp; Sensor Health</h2>
          <div style={{ display: 'grid', gap: 6, fontSize: 13 }}>
            <div>
              Verified Power Ceiling:{' '}
              <strong>
                {overview.verifiedLimits.maxVerifiedPowerW !== null
                  ? `${overview.verifiedLimits.maxVerifiedPowerW}W (${overview.verifiedLimits.limitingComponent ?? 'component'} limit)`
                  : 'Unverified (15W conservative USB baseline)'}
              </strong>
            </div>
            <div>
              Negotiated USB-PD Contract:{' '}
              <strong>
                {overview.verifiedLimits.negotiatedPowerW !== null
                  ? `${overview.verifiedLimits.negotiatedVoltageV ?? '—'}V × ${overview.verifiedLimits.negotiatedCurrentA ?? '—'}A (${overview.verifiedLimits.negotiatedPowerW}W, ${overview.verifiedLimits.detectedProtocol ?? 'PD'})`
                  : 'Unnegotiated'}
              </strong>
            </div>
            <div>
              Thermal Thresholds: Warning <strong>{overview.verifiedLimits.thermalWarningC}°C</strong> • Critical Shutdown{' '}
              <strong>{overview.verifiedLimits.thermalCriticalC}°C</strong>
            </div>
            <div>
              Live Measurements:{' '}
              <strong>
                {overview.latestTelemetry.voltageV !== null ? `${overview.latestTelemetry.voltageV}V` : '—'} •{' '}
                {overview.latestTelemetry.currentA !== null ? `${overview.latestTelemetry.currentA}A` : '—'} •{' '}
                {overview.latestTelemetry.powerW !== null ? `${overview.latestTelemetry.powerW}W` : '—'} •{' '}
                {overview.latestTelemetry.chargerTempC !== null ? `${overview.latestTelemetry.chargerTempC}°C` : 'Temp Unavailable'}
              </strong>
            </div>
            <div>
              Controller Communication: <strong>{overview.communicationHealthy ? 'Online' : 'Offline / Degraded'}</strong> (Health:{' '}
              {overview.controllerHealth})
            </div>
          </div>
        </div>

        {/* Recovery Eligibility & Lock Release */}
        <div className="card">
          <h2 className="card-title">Controlled Recovery Workflow</h2>
          <div style={{ display: 'grid', gap: 4, fontSize: 12.5, marginBottom: 10 }}>
            {[
              ['Fault condition cleared in live telemetry', recoveryEligibility.checks.faultConditionCleared],
              ['Critical electrical & thermal sensors valid/fresh', recoveryEligibility.checks.sensorsValidAndFresh],
              ['Controller communication online', recoveryEligibility.checks.controllerCommunicationHealthy],
              ['Hardware relay/device health normal', recoveryEligibility.checks.hardwareSafetyStatusHealthy],
              ['Firmware OTA compatible (no recovery lock)', recoveryEligibility.checks.firmwareAndConfigCompatible],
            ].map(([label, ok], idx) => (
              <div key={idx} style={{ color: ok ? 'var(--success)' : 'var(--danger)' }}>
                {ok ? '✓' : '✗'} {label}
              </div>
            ))}
          </div>

          {recoveryEligibility.blockingReasons.length > 0 && (
            <div style={{ fontSize: 12, color: 'var(--danger)', marginBottom: 10 }}>
              <strong>Recovery Blocked:</strong> {recoveryEligibility.blockingReasons.join(' ')}
            </div>
          )}

          {recoveryEligibility.requiresPhysicalInspection && (
            <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: 12, marginBottom: 10, color: 'var(--warning)' }}>
              <input
                type="checkbox"
                checked={physicalConfirmed}
                onChange={(e) => setPhysicalConfirmed(e.target.checked)}
              />
              <span>
                I have physically inspected the charger, cable, and outlet for heat, damage, or loose wiring. Software cannot certify hardware safety.
              </span>
            </label>
          )}

          <input
            className="input"
            placeholder="Recovery verification notes (optional)"
            value={recoveryNotes}
            onChange={(e) => setRecoveryNotes(e.target.value)}
            style={{ marginBottom: 10 }}
          />

          <AppButton
            disabled={
              !recoveryEligibility.eligible ||
              (recoveryEligibility.requiresPhysicalInspection && !physicalConfirmed)
            }
            loading={busyAction}
            onClick={() => void handleRecover()}
          >
            <Unlock size={14} /> Release Safety Lock
          </AppButton>
        </div>
      </div>

      {/* Fault History & Details */}
      <div className="card table-wrap" style={{ marginBottom: 20 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
          <h2 className="card-title" style={{ margin: 0 }}>Fault History ({faultHistory.length})</h2>
          <div style={{ display: 'flex', gap: 6 }}>
            {(['ALL', 'ACTIVE', 'RECOVERED'] as const).map((st) => (
              <button
                key={st}
                type="button"
                className={`btn btn-sm ${statusFilter === st ? 'btn-primary' : 'btn-outline'}`}
                onClick={() => setStatusFilter(st)}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        {faultHistory.length === 0 ? (
          <EmptyState title="No fault records" description="Recorded electrical, thermal, communication, and system faults appear here." />
        ) : (
          <table className="table">
            <thead>
              <tr><th>Code</th><th>Severity</th><th>Status / Ack</th><th>Shutdown ACK</th><th>Occurrences</th><th>Actions</th></tr>
            </thead>
            <tbody>
              {faultHistory.map((f) => (
                <tr key={f.id}>
                  <td>
                    <code>{f.fault_code}</code>
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{f.description}</div>
                  </td>
                  <td><strong>{f.severity.toUpperCase()}</strong></td>
                  <td style={{ fontSize: 12 }}>
                    {f.status} ({f.investigation_status ?? 'OPEN'})
                  </td>
                  <td style={{ fontSize: 12 }}>{f.shutdown_ack_status ?? 'NOT_REQUIRED'}</td>
                  <td style={{ fontSize: 12 }}>
                    {f.occurrence_count ?? 1}× • {new Date(f.latest_occurrence_at ?? f.detected_at).toLocaleString()}
                  </td>
                  <td style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <AppButton
                      size="sm"
                      variant="outline"
                      onClick={async () => {
                        const res = await webServices.monitoring.getFaultDetail(deviceId!, f.id);
                        if (res.ok) setSelectedDetail(res.data);
                      }}
                    >
                      Events
                    </AppButton>
                    {f.status === 'ACTIVE' && (
                      <AppButton
                        size="sm"
                        variant="outline"
                        disabled={busyAction}
                        onClick={() => void handleAcknowledge(f.id, f.acknowledged_at ? 'INVESTIGATING' : 'ACKNOWLEDGED')}
                      >
                        <CheckCircle2 size={13} /> {f.acknowledged_at ? 'Investigating' : 'Acknowledge'}
                      </AppButton>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {selectedDetail && (
        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 className="card-title" style={{ margin: 0 }}>Fault Event Audit: {selectedDetail.fault.fault_code}</h3>
            <AppButton size="sm" variant="ghost" onClick={() => setSelectedDetail(null)}>Close</AppButton>
          </div>
          <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            Measured: {JSON.stringify(selectedDetail.fault.measured_values ?? {})} • Thresholds:{' '}
            {JSON.stringify(selectedDetail.fault.threshold_values ?? {})} • Automatic Action:{' '}
            {selectedDetail.fault.automatic_action_taken ?? 'Recorded'}
          </p>
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5 }}>
            {selectedDetail.events.map((ev) => (
              <li key={ev.id}>
                <strong>{ev.eventType}</strong> ({ev.actorType}): {ev.summary} —{' '}
                {new Date(ev.createdAt).toLocaleString()}
              </li>
            ))}
          </ul>
        </div>
      )}

      <ConfirmationDialog
        open={confirmLockOpen}
        title="Engage Manual Safety Lock?"
        message="This immediately disables POWER_ON requests across Web, Mobile, Automation, and Schedules until controlled recovery verification is completed."
        confirmLabel="Lock Charging"
        variant="danger"
        onCancel={() => setConfirmLockOpen(false)}
        onConfirm={() => void handleManualLock()}
      />
    </div>
  );
};
