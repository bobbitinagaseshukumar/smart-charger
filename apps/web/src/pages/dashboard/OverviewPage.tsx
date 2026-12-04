import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  BatteryCharging,
  CalendarClock,
  Clock,
  Cpu,
  PlusCircle,
  Power,
  RefreshCw,
  ShieldAlert,
  Sliders,
} from 'lucide-react';
import type {
  AnalyticsOverviewSummary,
  AutomationStatusSummary,
  ChargingRuleConfig,
  ChargingSchedule,
  ChargingTrendsResponse,
  CommandLifecycleStatus,
} from '@smart-switch/shared-types';
import {
  AppButton,
  AppHeader,
  AppLoader,
  ConnectionIndicator,
  DeviceCard,
  EmptyState,
  ErrorState,
} from '../../components';
import { useDashboard } from '../../context/DashboardContext';
import { webServices } from '../../services/webServices';

function formatSyncTime(iso: string | null | undefined): string {
  if (!iso) return 'Not yet synchronized';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? 'Not yet synchronized' : d.toLocaleString();
}

function formatRemainingSec(sec: number | null | undefined): string {
  if (sec === null || sec === undefined || sec <= 0) return 'Not active';
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${mins}m ${rem}s`;
}

export const OverviewPage: React.FC = () => {
  const {
    overview,
    devices,
    selectedDevice,
    recentActivity,
    notifications,
    unreadCount,
    activeCriticalAlertsCount,
    wsState,
    wsFailureReason,
    backendReachable,
    isLoading,
    error,
    refreshOverview,
    selectDevice,
    retryRealtimeConnection,
  } = useDashboard();
  const navigate = useNavigate();

  const [analytics, setAnalytics] = useState<AnalyticsOverviewSummary | null>(null);
  const [trends, setTrends] = useState<ChargingTrendsResponse | null>(null);
  const [activeRule, setActiveRule] = useState<ChargingRuleConfig | null>(null);
  const [activeStatus, setActiveStatus] = useState<AutomationStatusSummary | null>(null);
  const [schedules, setSchedules] = useState<ChargingSchedule[]>([]);
  const [cmdStatus, setCmdStatus] = useState<CommandLifecycleStatus>('IDLE');
  const [cmdMessage, setCmdMessage] = useState<string | null>(null);

  const activeDevice = selectedDevice ?? devices[0] ?? null;

  const loadAnalytics = useCallback(async (signal?: AbortSignal) => {
    const [ovRes, trRes] = await Promise.all([
      webServices.analytics?.getOverview?.(undefined, signal),
      webServices.analytics?.getChargingTrends?.({ granularity: 'daily' }, signal),
    ]);
    if (signal?.aborted) return;
    if (ovRes?.ok) setAnalytics(ovRes.data);
    if (trRes?.ok) setTrends(trRes.data);
  }, []);

  const loadSelectedDeviceDetails = useCallback(async (deviceId: string, signal?: AbortSignal) => {
    const [ruleRes, statusRes, schedRes] = await Promise.all([
      webServices.automation?.getRule?.(deviceId, signal),
      webServices.automation?.getAutomationStatus?.(deviceId, signal),
      webServices.automation?.listSchedules?.(deviceId, signal),
    ]);
    if (signal?.aborted) return;
    if (ruleRes?.ok) setActiveRule(ruleRes.data);
    if (statusRes?.ok) setActiveStatus(statusRes.data);
    if (schedRes?.ok) setSchedules(schedRes.data);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadAnalytics(controller.signal);
    return () => controller.abort();
  }, [devices.length, loadAnalytics]);

  useEffect(() => {
    if (!activeDevice?.id) {
      setActiveRule(null);
      setActiveStatus(null);
      setSchedules([]);
      return;
    }
    const controller = new AbortController();
    void loadSelectedDeviceDetails(activeDevice.id, controller.signal);
    return () => controller.abort();
  }, [activeDevice?.id, loadSelectedDeviceDetails]);

  const issueControlCommand = async (commandType: 'POWER_ON' | 'POWER_OFF' | 'SET_MODE') => {
    if (!activeDevice || cmdStatus === 'SENDING') return;
    setCmdStatus('SENDING');
    setCmdMessage('Sending command to backend gateway...');

    const res = await webServices.charging.issueCommand({
      deviceId: activeDevice.id,
      commandType,
      mode: commandType === 'SET_MODE' ? 'AUTO_SOC' : undefined,
    });

    if (res.ok) {
      setCmdStatus(res.data.status);
      setCmdMessage(res.data.message);
      await Promise.all([refreshOverview(), loadSelectedDeviceDetails(activeDevice.id)]);
    } else {
      setCmdStatus('FAILED');
      setCmdMessage(res.error.message);
    }
  };

  const enabledSchedules = schedules.filter((s) => s.enabled);
  const batteryPct = activeStatus?.telemetry?.percentage ?? activeDevice?.latestBatteryPercent ?? null;
  const remainingSec =
    activeStatus?.duration?.remainingSeconds ?? activeDevice?.remainingDurationSec ?? null;
  const lastSyncIso =
    activeStatus?.telemetry?.reportedAt ??
    activeDevice?.lastSynchronizedAt ??
    activeDevice?.lastSeenAt ??
    null;

  return (
    <div>
      <AppHeader
        title="Charging Control Dashboard"
        subtitle="Direct relay control, verified battery automation, device telemetry, and system health."
        actions={
          <>
            <AppButton
              variant="outline"
              size="sm"
              icon={<RefreshCw size={14} />}
              loading={isLoading}
              onClick={() => {
                void refreshOverview();
                if (activeDevice) void loadSelectedDeviceDetails(activeDevice.id);
              }}
            >
              Refresh
            </AppButton>
            <Link to="/app/devices/add" className="btn btn-primary btn-sm">
              <PlusCircle size={14} /> Add Device
            </Link>
          </>
        }
      />

      {isLoading && !overview ? (
        <AppLoader label="Loading your charging dashboard..." />
      ) : error ? (
        <ErrorState
          title={backendReachable ? 'Database or API query failed' : 'Backend server unreachable'}
          message={error.message}
          code={error.code}
          onRetry={() => void refreshOverview()}
        />
      ) : (
        <>
          {/* Direct Charging Control Panel (Primary Post-Login Focus) */}
          <div className="card" style={{ marginBottom: 24 }}>
            <div className="card-header">
              <div>
                <h2 className="card-title">Direct Charging Control</h2>
                <p className="card-subtitle">
                  Control hardware relay output, view real charging status, thresholds, and schedules
                </p>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                {devices.length > 1 && (
                  <select
                    aria-label="Select Smart Switch controller"
                    className="input"
                    style={{ width: 'auto', minWidth: 180, padding: '6px 10px', fontSize: 13 }}
                    value={activeDevice?.id ?? ''}
                    onChange={(e) => selectDevice(e.target.value)}
                  >
                    {devices.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name} ({d.isOnline ? 'Online' : 'Offline'})
                      </option>
                    ))}
                  </select>
                )}
                <Link to="/app/control" className="btn btn-outline btn-sm">
                  <Sliders size={14} /> Full Control Panel
                </Link>
              </div>
            </div>

            {!activeDevice ? (
              <div
                style={{
                  padding: 18,
                  borderRadius: 10,
                  background: 'var(--surface-muted)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 16,
                  flexWrap: 'wrap',
                }}
              >
                <div>
                  <strong style={{ display: 'block', fontSize: 15, marginBottom: 4 }}>
                    No SMART SWITCH hardware registered yet
                  </strong>
                  <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                    Hardware offline or unregistered. Pair a physical SMART SWITCH controller to view real battery readings and control charging. Your account, notifications, and settings remain active.
                  </span>
                </div>
                <Link to="/app/devices/add" className="btn btn-primary btn-sm">
                  <PlusCircle size={14} /> Register Controller
                </Link>
              </div>
            ) : (
              <>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 16,
                    flexWrap: 'wrap',
                    padding: '14px 16px',
                    borderRadius: 10,
                    background: 'var(--surface-muted)',
                    marginBottom: 16,
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: 16 }}>{activeDevice.name}</strong>
                      <span className={`badge ${activeDevice.isOnline ? 'badge-success' : 'badge-neutral'}`}>
                        {activeDevice.isOnline ? 'Device Online' : 'Device Offline'}
                      </span>
                      <span
                        className={`badge ${
                          activeDevice.relayState === 'ON'
                            ? 'badge-success'
                            : activeDevice.relayState === 'FAULT'
                            ? 'badge-danger'
                            : 'badge-neutral'
                        }`}
                      >
                        Relay: {activeDevice.relayState}
                      </span>
                      {activeStatus?.safetyLocked && (
                        <span className="badge badge-danger">Safety Locked</span>
                      )}
                    </div>
                    <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 4 }}>
                      ID: {activeDevice.publicDeviceId} • Model: {activeDevice.model} • Mode:{' '}
                      <strong>{activeDevice.activeMode}</strong>
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <AppButton
                      size="sm"
                      variant="primary"
                      icon={<Power size={14} />}
                      loading={cmdStatus === 'SENDING'}
                      disabled={cmdStatus === 'SENDING' || !activeDevice.isOnline || activeStatus?.safetyLocked}
                      onClick={() => void issueControlCommand('POWER_ON')}
                    >
                      Charging ON
                    </AppButton>
                    <AppButton
                      size="sm"
                      variant="danger"
                      icon={<Power size={14} />}
                      loading={cmdStatus === 'SENDING'}
                      disabled={cmdStatus === 'SENDING' || !activeDevice.isOnline}
                      onClick={() => void issueControlCommand('POWER_OFF')}
                    >
                      Charging OFF
                    </AppButton>
                    <AppButton
                      size="sm"
                      variant="outline"
                      icon={<BatteryCharging size={14} />}
                      loading={cmdStatus === 'SENDING'}
                      disabled={cmdStatus === 'SENDING' || !activeDevice.isOnline || activeStatus?.safetyLocked}
                      onClick={() => void issueControlCommand('SET_MODE')}
                    >
                      Auto % Mode
                    </AppButton>
                  </div>
                </div>

                {!activeDevice.isOnline && (
                  <div
                    role="status"
                    style={{
                      padding: '10px 14px',
                      borderRadius: 8,
                      background: 'var(--surface-muted)',
                      border: '1px solid var(--border)',
                      fontSize: 13,
                      color: 'var(--text-secondary)',
                      marginBottom: 14,
                    }}
                  >
                    <strong>Hardware Offline:</strong> Controller &ldquo;{activeDevice.name}&rdquo; is not currently connected to the cloud gateway. Commands require an active device link and no live readings are simulated.
                  </div>
                )}

                {cmdMessage && (
                  <div
                    role="status"
                    style={{
                      padding: '10px 14px',
                      borderRadius: 8,
                      background: cmdStatus === 'FAILED' ? 'var(--danger-soft)' : 'var(--accent-soft)',
                      color: cmdStatus === 'FAILED' ? 'var(--danger)' : 'var(--text-primary)',
                      fontSize: 13,
                      marginBottom: 14,
                    }}
                  >
                    <strong>{cmdStatus}:</strong> {cmdMessage}
                  </div>
                )}

                <div className="grid-4" style={{ gap: 12 }}>
                  <div style={{ padding: 12, borderRadius: 10, border: '1px solid var(--border)' }}>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
                      <BatteryCharging size={14} /> Battery Level
                    </div>
                    <div style={{ fontSize: 20, fontWeight: 700, marginTop: 4 }}>
                      {batteryPct !== null ? `${batteryPct}%` : 'Not reported'}
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
                      {activeDevice.batteryTelemetryIsStale ? 'Last reading stale' : batteryPct !== null ? 'Verified reading' : 'Awaiting device telemetry'}
                    </div>
                  </div>

                  <div style={{ padding: 12, borderRadius: 10, border: '1px solid var(--border)' }}>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
                      <Sliders size={14} /> Target Thresholds
                    </div>
                    <div style={{ fontSize: 20, fontWeight: 700, marginTop: 4 }}>
                      {activeRule ? `${activeRule.startPercent}% – ${activeRule.stopPercent}%` : '—'}
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
                      {activeRule ? `Target stop: ${activeRule.stopPercent}% • Automation: ${activeRule.mode}` : 'Configure under Automation'}
                    </div>
                  </div>

                  <div style={{ padding: 12, borderRadius: 10, border: '1px solid var(--border)' }}>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
                      <CalendarClock size={14} /> Schedule &amp; Remaining
                    </div>
                    <div style={{ fontSize: 16, fontWeight: 700, marginTop: 6 }}>
                      {remainingSec !== null && remainingSec > 0
                        ? formatRemainingSec(remainingSec)
                        : enabledSchedules.length > 0
                        ? `${enabledSchedules[0].startTimeLocal} – ${enabledSchedules[0].endTimeLocal}`
                        : 'No active timer'}
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
                      {enabledSchedules.length} enabled schedule(s)
                    </div>
                  </div>

                  <div style={{ padding: 12, borderRadius: 10, border: '1px solid var(--border)' }}>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
                      <Clock size={14} /> Last Synchronization
                    </div>
                    <div style={{ fontSize: 13.5, fontWeight: 600, marginTop: 6 }}>
                      {formatSyncTime(lastSyncIso)}
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
                      Notifications: {unreadCount} unread{activeCriticalAlertsCount > 0 ? ` • ${activeCriticalAlertsCount} critical` : ''}
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Summary KPI Row */}
          <div className="grid-4" style={{ marginBottom: 24 }}>
            <div className="card">
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Total Registered</div>
              <div style={{ fontSize: 28, fontWeight: 700, marginTop: 4 }}>
                {overview?.totalDevices ?? 0}
              </div>
            </div>
            <div className="card">
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Devices Online</div>
              <div style={{ fontSize: 28, fontWeight: 700, color: 'var(--success)', marginTop: 4 }}>
                {overview?.connectedDevices ?? 0}
              </div>
            </div>
            <div className="card">
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Devices Offline</div>
              <div style={{ fontSize: 28, fontWeight: 700, color: 'var(--warning)', marginTop: 4 }}>
                {overview?.disconnectedDevices ?? 0}
              </div>
            </div>
            <div className="card">
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Currently Charging ON</div>
              <div style={{ fontSize: 28, fontWeight: 700, color: 'var(--accent)', marginTop: 4 }}>
                {overview?.activeChargingDevices ?? 0}
              </div>
            </div>
          </div>

          {/* Separated Connection Layer Diagnostics & Notifications */}
          <div className="grid-2" style={{ marginBottom: 24 }}>
            <div className="card">
              <div className="card-header">
                <div>
                  <h2 className="card-title">System &amp; Connection Layers</h2>
                  <p className="card-subtitle">Distinguished API, Database, Realtime &amp; Hardware status</p>
                </div>
                <ConnectionIndicator wsState={wsState} onRetry={retryRealtimeConnection} />
              </div>
              <div style={{ display: 'grid', gap: 8, fontSize: 13 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>Website ↔ Backend API</span>
                  <span className={`badge ${backendReachable ? 'badge-success' : 'badge-danger'}`}>
                    {backendReachable ? 'Connected' : 'Unreachable'}
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>Backend ↔ Database</span>
                  <span className={`badge ${overview ? 'badge-success' : 'badge-warning'}`}>
                    {overview ? 'Connected' : 'Pending'}
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>Hardware Controllers</span>
                  <span className={`badge ${(overview?.connectedDevices ?? 0) > 0 ? 'badge-success' : 'badge-neutral'}`}>
                    {(overview?.totalDevices ?? 0) === 0
                      ? 'Not Registered'
                      : (overview?.connectedDevices ?? 0) > 0
                      ? `${overview?.connectedDevices} Online`
                      : 'All Offline'}
                  </span>
                </div>
                {wsFailureReason && wsState === 'FAILED' && (
                  <p style={{ margin: '4px 0 0', fontSize: 12, color: 'var(--danger)' }}>
                    Realtime note: {wsFailureReason}
                  </p>
                )}
              </div>
              {analytics && (
                <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--border)', fontSize: 12.5, color: 'var(--text-muted)' }}>
                  Verified Sessions: <strong>{analytics.overview.totalChargingSessions}</strong> • Total Duration:{' '}
                  <strong>{Math.round(analytics.overview.totalDurationSeconds / 60)} min</strong> • Avg Duration:{' '}
                  <strong>{Math.round(analytics.overview.averageDurationSeconds / 60)} min</strong>
                </div>
              )}
            </div>

            <div className="card">
              <div className="card-header">
                <div>
                  <h2 className="card-title">Notifications &amp; Safety Warnings</h2>
                  <p className="card-subtitle">
                    {activeCriticalAlertsCount > 0
                      ? `${activeCriticalAlertsCount} active critical safety alert(s)`
                      : `${unreadCount} unread notification(s)`}
                  </p>
                </div>
                <Link to={activeCriticalAlertsCount > 0 ? '/app/alerts' : '/app/notifications'} className="btn btn-outline btn-sm">
                  {activeCriticalAlertsCount > 0 ? <ShieldAlert size={14} /> : <AlertTriangle size={14} />}
                  <span>{activeCriticalAlertsCount > 0 ? 'Review Alerts' : 'View All'}</span>
                </Link>
              </div>
              {notifications.length === 0 ? (
                <p style={{ margin: 0, fontSize: 13.5, color: 'var(--text-muted)' }}>
                  No recent alerts or warnings on your account.
                </p>
              ) : (
                <div style={{ display: 'grid', gap: 8 }}>
                  {notifications.slice(0, 3).map((n) => (
                    <Link
                      key={n.id}
                      to={`/app/notifications/${encodeURIComponent(n.id)}`}
                      style={{
                        display: 'block',
                        padding: '8px 10px',
                        borderRadius: 8,
                        border: '1px solid var(--border)',
                        background: n.isRead ? 'transparent' : 'var(--accent-soft)',
                        fontSize: 13,
                      }}
                    >
                      <div style={{ fontWeight: 600 }}>{n.title}</div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        {new Date(n.createdAt).toLocaleString()}
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          </div>

          {trends && trends.series.length > 0 && (
            <div className="card" style={{ marginBottom: 24 }}>
              <div className="card-header">
                <div>
                  <h2 className="card-title">Daily Charging Activity</h2>
                  <p className="card-subtitle">Duration per day (seconds) across verified controller sessions</p>
                </div>
              </div>
              <svg viewBox="0 0 600 130" style={{ width: '100%', height: 'auto', minHeight: 110, maxHeight: 150 }} role="img" aria-label="Daily charging duration chart">
                {(() => {
                  const slice = trends.series.slice(-10);
                  const maxSec = Math.max(1, ...slice.map((b) => b.totalDurationSeconds));
                  return slice.map((item, idx) => {
                    const h = Math.round((item.totalDurationSeconds / maxSec) * 90);
                    const x = idx * 56 + 16;
                    return (
                      <g key={item.bucket}>
                        <rect x={x} y={102 - h} width={34} height={h} rx={4} fill="var(--accent)" />
                        <text x={x + 17} y={120} textAnchor="middle" fontSize="9" fill="var(--text-muted)">
                          {item.bucket.slice(5)}
                        </text>
                      </g>
                    );
                  });
                })()}
              </svg>
            </div>
          )}

          <h2 style={{ fontSize: 18, margin: '0 0 12px' }}>Registered Devices</h2>
          {devices.length === 0 ? (
            <EmptyState
              title="No SMART SWITCH devices yet"
              description="Pair a physical SMART SWITCH using the mobile app QR/BLE onboarding flow or claim a device identifier here."
              action={
                <Link to="/app/devices/add" className="btn btn-primary btn-sm">
                  Register Your First Device
                </Link>
              }
            />
          ) : (
            <div className="grid-3" style={{ marginBottom: 28 }}>
              {devices.map((dev) => (
                <DeviceCard
                  key={dev.id}
                  device={dev}
                  onSelect={(d) => {
                    selectDevice(d.id);
                    navigate(`/app/devices/${d.id}`);
                  }}
                />
              ))}
            </div>
          )}

          <h2 style={{ fontSize: 18, margin: '24px 0 12px', display: 'flex', alignItems: 'center', gap: 8 }}>
            <Activity size={18} /> Recent Charging History
          </h2>
          {recentActivity.length === 0 ? (
            <EmptyState
              title="No recent charging activity"
              description="Charging start/stop events, automation triggers, and connection transitions will appear here once recorded."
              action={
                <Link to="/app/history" className="btn btn-outline btn-sm">
                  <Cpu size={14} /> View Full History
                </Link>
              }
            />
          ) : (
            <div className="card table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Timestamp</th>
                    <th>Device</th>
                    <th>Event</th>
                    <th>Trigger</th>
                  </tr>
                </thead>
                <tbody>
                  {recentActivity.map((item) => (
                    <tr key={item.id}>
                      <td>{new Date(item.startedAt).toLocaleString()}</td>
                      <td>{item.deviceName}</td>
                      <td>{item.eventType}</td>
                      <td>{item.triggerSource}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
};
