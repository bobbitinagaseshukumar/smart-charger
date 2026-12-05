import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Download,
  FileText,
  RefreshCw,
  ShieldAlert,
  Wrench,
} from 'lucide-react';
import type {
  DeviceFullDiagnosticsSnapshotDto,
  DiagnosticRunSummaryDto,
  DiagnosticStatus,
  DiagnosticTimelineEventDto,
} from '@smart-switch/shared-types';
import {
  AppButton,
  AppHeader,
  AppLoader,
  EmptyState,
  ErrorState,
} from '../../components';
import { useDashboard } from '../../context/DashboardContext';
import { getWebAccessToken, webApiBaseUrl, webServices } from '../../services/webServices';

function statusBadgeClasses(status: DiagnosticStatus): string {
  switch (status) {
    case 'CRITICAL':
      return 'bg-red-100 text-red-800 border-red-300 dark:bg-red-900/40 dark:text-red-200 dark:border-red-700';
    case 'DEGRADED':
    case 'WARNING':
      return 'bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-900/40 dark:text-amber-200 dark:border-amber-700';
    case 'HEALTHY':
      return 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-900/40 dark:text-emerald-200 dark:border-emerald-700';
    case 'INFORMATIONAL':
      return 'bg-sky-100 text-sky-800 border-sky-300 dark:bg-sky-900/40 dark:text-sky-200 dark:border-sky-700';
    default:
      // Never style UNKNOWN / NOT_SUPPORTED as green healthy
      return 'bg-slate-100 text-slate-800 border-slate-300 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-600';
  }
}

export const DeviceDiagnosticsPage: React.FC = () => {
  const { deviceId: routeDeviceId } = useParams<{ deviceId?: string }>();
  const navigate = useNavigate();
  const { devices } = useDashboard();
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>(
    routeDeviceId ?? devices[0]?.id ?? ''
  );

  const [snapshot, setSnapshot] = useState<DeviceFullDiagnosticsSnapshotDto | null>(null);
  const [history, setHistory] = useState<DiagnosticRunSummaryDto[]>([]);
  const [timeline, setTimeline] = useState<DiagnosticTimelineEventDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (routeDeviceId) {
      setSelectedDeviceId(routeDeviceId);
    } else if (!selectedDeviceId && devices[0]?.id) {
      setSelectedDeviceId(devices[0].id);
    }
  }, [routeDeviceId, devices]);

  const loadDiagnostics = async (devId = selectedDeviceId) => {
    if (!devId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    const [diagRes, histRes, timeRes] = await Promise.all([
      webServices.monitoring.getDeviceDiagnosticsOverview(devId),
      webServices.monitoring.listDiagnosticHistory(devId, { page: 1, limit: 10 }),
      webServices.monitoring.getDiagnosticTimeline(devId, { page: 1, limit: 20 }),
    ]);
    setLoading(false);
    if (!diagRes.ok) {
      setError(diagRes.error.message);
      return;
    }
    setSnapshot(diagRes.data);
    if (histRes.ok) setHistory(histRes.data.items);
    if (timeRes.ok) setTimeline(timeRes.data.items);
  };

  useEffect(() => {
    void loadDiagnostics(selectedDeviceId);
  }, [selectedDeviceId]);

  const handleRunDiagnostics = async () => {
    if (!selectedDeviceId || running) return;
    setRunning(true);
    setFeedback(null);
    const res = await webServices.monitoring.runDeviceDiagnostics(selectedDeviceId, {
      runType: 'MANUAL',
      idempotencyKey: `web-run-${selectedDeviceId}-${Math.floor(Date.now() / 5000)}`,
    });
    setRunning(false);
    if (!res.ok) {
      setFeedback(res.error.message);
      return;
    }
    setSnapshot(res.data);
    setFeedback(`Diagnostic run completed (${res.data.overallStatus}).`);
    const [histRes, timeRes] = await Promise.all([
      webServices.monitoring.listDiagnosticHistory(selectedDeviceId, { page: 1, limit: 10 }),
      webServices.monitoring.getDiagnosticTimeline(selectedDeviceId, { page: 1, limit: 20 }),
    ]);
    if (histRes.ok) setHistory(histRes.data.items);
    if (timeRes.ok) setTimeline(timeRes.data.items);
  };

  const handleSafeAction = async (
    findingCode: string,
    actionKey: string,
    label: string,
    requiresConfirmation: boolean,
    targetRoute?: string
  ) => {
    if (!selectedDeviceId) return;
    if (targetRoute) {
      navigate(targetRoute);
      return;
    }
    if (actionKey === 'REFRESH_DIAGNOSTICS') {
      await handleRunDiagnostics();
      return;
    }
    if (actionKey === 'EXPORT_DIAGNOSTIC_REPORT') {
      await handleExport('json');
      return;
    }
    if (actionKey === 'CONTACT_SUPPORT') {
      navigate(`/app/support?deviceId=${encodeURIComponent(selectedDeviceId)}`);
      return;
    }

    const res = await webServices.monitoring.recordTroubleshootingAction(selectedDeviceId, {
      findingCode,
      actionKey,
      selectedRecommendation: label,
      userConfirmed: requiresConfirmation ? true : undefined,
      diagnosticRunId: snapshot?.latestRunId ?? null,
    });
    if (!res.ok) {
      setFeedback(res.error.message);
      return;
    }
    setFeedback(res.data.resultDetail ?? `${label} recorded.`);
  };

  const handleExport = async (format: 'json' | 'csv' | 'pdf') => {
    if (!selectedDeviceId) return;
    setFeedback(null);
    if (format === 'json') {
      const res = await webServices.monitoring.exportDiagnosticReportJson(selectedDeviceId);
      if (!res.ok) {
        setFeedback(res.error.message);
        return;
      }
      const blob = new Blob([JSON.stringify(res.data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `smart-switch-diagnostics-${selectedDeviceId.slice(0, 8)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setFeedback('Exported redacted JSON diagnostic report.');
      return;
    }

    const base = webApiBaseUrl;
    const token = getWebAccessToken();
    const res = await fetch(
      `${base}/api/devices/${encodeURIComponent(selectedDeviceId)}/diagnostics/export?format=${format}`,
      { headers: token ? { Authorization: `Bearer ${token}` } : {} }
    );
    if (!res.ok) {
      setFeedback(`Unable to export ${format.toUpperCase()} diagnostic report.`);
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `smart-switch-diagnostics-${selectedDeviceId.slice(0, 8)}.${format}`;
    a.click();
    URL.revokeObjectURL(url);
    setFeedback(`Exported redacted ${format.toUpperCase()} diagnostic report.`);
  };

  if (!selectedDeviceId && devices.length === 0) {
    return (
      <EmptyState
        title="No Devices Found"
        description="Register and pair a Smart Charger controller before running diagnostics."
      />
    );
  }

  if (loading && !snapshot) {
    return <AppLoader label="Evaluating controller, telemetry, safety, and USB-C diagnostics..." />;
  }

  if (error && !snapshot) {
    return <ErrorState message={error} onRetry={() => void loadDiagnostics()} />;
  }

  if (!snapshot) return null;

  return (
    <div className="space-y-6">
      <AppHeader
        title="Device Diagnostics & Troubleshooting"
        subtitle={`${snapshot.deviceName} (${snapshot.publicDeviceId}) • Last checked ${new Date(snapshot.lastCheckedAt).toLocaleString()}`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Link
              to={`/app/devices/${snapshot.deviceId}`}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <ArrowLeft size={14} /> Device Details
            </Link>
            <AppButton
              variant="primary"
              size="sm"
              loading={running}
              onClick={() => void handleRunDiagnostics()}
            >
              <RefreshCw size={14} /> Run Full Diagnostic
            </AppButton>
          </div>
        }
      />

      {devices.length > 1 && !routeDeviceId && (
        <div className="flex items-center gap-3">
          <label htmlFor="diag-device-select" className="text-sm font-medium text-slate-700 dark:text-slate-300">
            Controller:
          </label>
          <select
            id="diag-device-select"
            value={selectedDeviceId}
            onChange={(e) => setSelectedDeviceId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-900"
          >
            {devices.map((dev) => (
              <option key={dev.id} value={dev.id}>
                {dev.name}
              </option>
            ))}
          </select>
        </div>
      )}

      {feedback && (
        <div className="rounded-lg border border-sky-200 bg-sky-50 px-4 py-2.5 text-sm text-sky-900 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-100">
          {feedback}
        </div>
      )}

      {/* Disclaimer */}
      <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
        <strong>Hardware Safety Notice:</strong> {snapshot.physicalSafetyDisclaimer}
      </div>

      {/* Overview KPI Strip */}
      <section className="grid grid-cols-1 gap-4 md:grid-cols-3 lg:grid-cols-5">
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs text-slate-500">Overall Diagnostic Status</div>
          <div className="mt-2">
            <span
              className={`inline-block rounded-full border px-2.5 py-0.5 text-xs font-semibold ${statusBadgeClasses(snapshot.overallStatus)}`}
            >
              {snapshot.overallStatus}
            </span>
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs text-slate-500">Controller Connectivity</div>
          <div className="mt-1 text-base font-semibold">
            {snapshot.connectivity.connectionState} ({snapshot.connectivity.connectionStatus})
          </div>
          <div className="text-xs text-slate-500">
            Creds: {snapshot.connectivity.credentialStatus}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs text-slate-500">Telemetry Freshness</div>
          <div className="mt-1 text-base font-semibold">{snapshot.telemetry.freshness}</div>
          <div className="text-xs text-slate-500">Source: {snapshot.telemetry.measurementProvenance}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs text-slate-500">Charging Output State</div>
          <div className="mt-1 text-base font-semibold">{snapshot.chargingOperation.relayState}</div>
          <div className="text-xs text-slate-500">
            Last cmd: {snapshot.chargingOperation.lastCommandStatus ?? 'None'}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs text-slate-500">Safety Restrictions</div>
          <div className="mt-1 text-base font-semibold">
            {snapshot.safetyAndFaults.safetyLocked ? 'SAFETY LOCKED' : 'No Active Lock'}
          </div>
          <div className="text-xs text-slate-500">
            Critical faults: {snapshot.safetyAndFaults.activeCriticalFaultCount}
          </div>
        </div>
      </section>

      {/* Troubleshooting Recommendations */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-3 flex items-center gap-2">
          <Wrench size={18} className="text-sky-600" />
          <h2 className="text-base font-semibold">Safe Troubleshooting Guidance &amp; Findings</h2>
        </div>

        {snapshot.recommendations.length === 0 ? (
          <p className="text-sm text-slate-600 dark:text-slate-400">
            No abnormal conditions require user troubleshooting right now. Software checks do not replace physical electrical inspection.
          </p>
        ) : (
          <div className="space-y-4">
            {snapshot.recommendations.map((rec) => (
              <div
                key={rec.findingCode}
                className="rounded-lg border border-slate-200 p-4 dark:border-slate-700"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-semibold text-slate-900 dark:text-white">{rec.title}</div>
                  <span
                    className={`rounded-full border px-2 py-0.5 text-xs font-medium ${statusBadgeClasses(rec.severity)}`}
                  >
                    {rec.severity}
                  </span>
                </div>
                <p className="mt-1 text-sm text-slate-700 dark:text-slate-300">{rec.explanation}</p>
                {rec.professionalInspectionRequired && (
                  <div className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-red-700 dark:text-red-300">
                    <AlertTriangle size={14} /> Professional physical inspection required before restoring high-power operation.
                  </div>
                )}
                {rec.commandContext && (
                  <div className="mt-2 rounded bg-slate-50 p-2 text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                    Command {rec.commandContext.commandType} ({rec.commandContext.commandId}) • Status:{' '}
                    {rec.commandContext.status} • Relay confirmed:{' '}
                    {rec.commandContext.relayConfirmed ? 'Yes' : 'No'}
                    {rec.commandContext.failureReason ? ` • Reason: ${rec.commandContext.failureReason}` : ''}
                  </div>
                )}
                <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-slate-600 dark:text-slate-400">
                  {rec.steps.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ul>
                {rec.warnings.length > 0 && (
                  <div className="mt-2 text-xs font-medium text-amber-800 dark:text-amber-300">
                    Warning: {rec.warnings[0]}
                  </div>
                )}
                <div className="mt-3 flex flex-wrap gap-2">
                  {rec.safeActions.map((act) => (
                    <AppButton
                      key={act.actionKey}
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        void handleSafeAction(
                          rec.findingCode,
                          act.actionKey,
                          act.label,
                          act.requiresConfirmation,
                          act.targetRoute
                        )
                      }
                    >
                      {act.label}
                    </AppButton>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Detailed Diagnostic Panels */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">
            Connectivity &amp; Authentication
          </h3>
          <dl className="grid grid-cols-2 gap-y-2 text-sm">
            <dt className="text-slate-500">Registration</dt>
            <dd>{snapshot.connectivity.registrationStatus}</dd>
            <dt className="text-slate-500">Wi-Fi Provisioning</dt>
            <dd>{snapshot.connectivity.wifiProvisioningStatus ?? 'Unavailable'}</dd>
            <dt className="text-slate-500">Bluetooth Provisioning</dt>
            <dd>{snapshot.connectivity.bleProvisioningStatus ?? 'Unavailable'}</dd>
            <dt className="text-slate-500">WebSocket Socket</dt>
            <dd>{snapshot.connectivity.websocketConnected ? 'Connected' : 'Disconnected'}</dd>
            <dt className="text-slate-500">Last Heartbeat</dt>
            <dd>{snapshot.connectivity.lastHeartbeatAt ?? 'Unavailable'}</dd>
            <dt className="text-slate-500">Credential State</dt>
            <dd>{snapshot.connectivity.credentialStatus}</dd>
            <dt className="text-slate-500">Last Disconnect Reason</dt>
            <dd>{snapshot.connectivity.lastDisconnectReason ?? 'None reported'}</dd>
          </dl>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">
            Electrical &amp; Thermal Telemetry
          </h3>
          <dl className="grid grid-cols-2 gap-y-2 text-sm">
            <dt className="text-slate-500">Output Voltage</dt>
            <dd>{snapshot.telemetry.voltageAvailable ? `${snapshot.telemetry.voltageV} V` : 'Unavailable'}</dd>
            <dt className="text-slate-500">Output Current</dt>
            <dd>{snapshot.telemetry.currentAvailable ? `${snapshot.telemetry.currentA} A` : 'Unavailable'}</dd>
            <dt className="text-slate-500">Output Power</dt>
            <dd>{snapshot.telemetry.powerAvailable ? `${snapshot.telemetry.powerW} W` : 'Unavailable'}</dd>
            <dt className="text-slate-500">Charger / Connector Temp</dt>
            <dd>
              {snapshot.telemetry.chargerTempAvailable
                ? `${snapshot.telemetry.chargerTempC} °C`
                : 'Unavailable'}{' '}
              /{' '}
              {snapshot.telemetry.connectorTempAvailable
                ? `${snapshot.telemetry.connectorTempC} °C`
                : 'Unavailable'}
            </dd>
            <dt className="text-slate-500">Hardware Energy Counter</dt>
            <dd>
              {snapshot.telemetry.hardwareEnergyCounterAvailable
                ? `${snapshot.telemetry.hardwareEnergyWh} Wh`
                : 'Unavailable'}
            </dd>
            <dt className="text-slate-500">Invalid / Out-of-Order</dt>
            <dd>
              {snapshot.telemetry.invalidMeasurementCount} invalid /{' '}
              {snapshot.telemetry.outOfOrderFrameCount} out-of-order
            </dd>
          </dl>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-3 flex items-center gap-2">
            <ShieldAlert size={16} className="text-amber-600" />
            <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
              Safety, Faults &amp; USB-C PD Compatibility
            </h3>
          </div>
          <dl className="grid grid-cols-2 gap-y-2 text-sm">
            <dt className="text-slate-500">Safety Lock</dt>
            <dd>{snapshot.safetyAndFaults.safetyLocked ? 'Locked' : 'Unlocked'}</dd>
            <dt className="text-slate-500">Recovery Eligible</dt>
            <dd>{snapshot.safetyAndFaults.recoveryEligible ? 'Yes' : 'No'}</dd>
            <dt className="text-slate-500">Reported Protocol</dt>
            <dd>{snapshot.usbPdCompatibility.reportedProtocol ?? 'Unavailable'}</dd>
            <dt className="text-slate-500">Verified Protocol</dt>
            <dd>{snapshot.usbPdCompatibility.verifiedProtocol ?? 'Unverified'}</dd>
            <dt className="text-slate-500">Verified Max Power</dt>
            <dd>
              {snapshot.usbPdCompatibility.verifiedMaxPowerW !== null
                ? `${snapshot.usbPdCompatibility.verifiedMaxPowerW} W`
                : 'Unavailable'}
            </dd>
            <dt className="text-slate-500">Cable E-Marker Verified</dt>
            <dd>
              {snapshot.usbPdCompatibility.cableVerified === null
                ? 'Unavailable'
                : snapshot.usbPdCompatibility.cableVerified
                  ? 'Verified'
                  : 'Unverified'}
            </dd>
          </dl>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-3 flex items-center gap-2">
            <FileText size={16} className="text-sky-600" />
            <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
              Export Redacted Diagnostic Reports
            </h3>
          </div>
          <p className="mb-3 text-xs text-slate-600 dark:text-slate-400">
            Wi-Fi passwords, tokens, OTPs, HMAC secrets, and signing keys are never included.
          </p>
          <div className="flex flex-wrap gap-2">
            <AppButton size="sm" variant="outline" onClick={() => void handleExport('json')}>
              <Download size={14} /> Export JSON
            </AppButton>
            <AppButton size="sm" variant="outline" onClick={() => void handleExport('csv')}>
              <Download size={14} /> Export CSV
            </AppButton>
            <AppButton size="sm" variant="outline" onClick={() => void handleExport('pdf')}>
              <Download size={14} /> Export PDF
            </AppButton>
          </div>
          {history.length > 0 && (
            <div className="mt-4">
              <div className="text-xs font-semibold text-slate-500">Recent Diagnostic Runs</div>
              <ul className="mt-1 space-y-1 text-xs">
                {history.slice(0, 5).map((run) => (
                  <li key={run.id} className="flex justify-between border-b border-slate-100 py-1 dark:border-slate-800">
                    <span>
                      {run.runType} — <strong>{run.overallStatus}</strong> ({run.findingsCount} findings)
                    </span>
                    <span className="text-slate-500">{new Date(run.completedAt).toLocaleString()}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </section>

      {/* Chronological Timeline */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-3 flex items-center gap-2">
          <Activity size={16} className="text-slate-600" />
          <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
            Diagnostic Event Timeline
          </h3>
        </div>
        {timeline.length === 0 ? (
          <p className="text-xs text-slate-500">No historical diagnostic events recorded yet.</p>
        ) : (
          <ul className="space-y-2 text-xs">
            {timeline.map((evt) => (
              <li
                key={evt.sourceEventId}
                className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2 dark:border-slate-800"
              >
                <div>
                  <span className="font-semibold">{evt.summary}</span>{' '}
                  <span className="text-slate-500">({evt.source})</span>
                </div>
                <span className="text-slate-500">{new Date(evt.occurredAt).toLocaleString()}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
};
