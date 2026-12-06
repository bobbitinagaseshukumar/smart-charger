import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  Cpu,
  PlusCircle,
  RefreshCw,
  Settings,
  ShieldAlert,
  User,
} from 'lucide-react';
import type {
  AnalyticsOverviewSummary,
  ChargingTrendsResponse,
} from '@smart-switch/shared-types';
import {
  AppButton,
  AppHeader,
  AppLoader,
  ConnectionIndicator,
  DeviceCard,
  EmptyState,
  ErrorState,
  SmartChargingHome,
} from '../../components';
import { useDashboard } from '../../context/DashboardContext';
import { webServices } from '../../services/webServices';

export const SmartChargingHomePage: React.FC = () => {
  const { isLoading, overview, error, backendReachable, refreshOverview } = useDashboard();

  if (isLoading && !overview) {
    return <AppLoader label="Initializing Smart Switch Home..." />;
  }
  if (error) {
    return (
      <ErrorState
        title={backendReachable ? 'Unable to load Smart Charging Home' : 'Server temporarily unavailable'}
        message={error.message}
        code={error.code}
        onRetry={() => void refreshOverview()}
      />
    );
  }

  return (
    <SmartChargingHome
      portalMode="user"
      addDevicePath="/app/devices/add"
      controlPath="/app/control"
      schedulesPath="/app/schedules"
    />
  );
};

export const OverviewPage: React.FC = () => {
  const {
    overview,
    devices,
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

  const loadAnalytics = useCallback(async (signal?: AbortSignal) => {
    const [ovRes, trRes] = await Promise.all([
      webServices.analytics?.getOverview?.(undefined, signal),
      webServices.analytics?.getChargingTrends?.({ granularity: 'daily' }, signal),
    ]);
    if (signal?.aborted) return;
    if (ovRes?.ok) setAnalytics(ovRes.data);
    if (trRes?.ok) setTrends(trRes.data);
  }, []);

  useEffect(() => {
    if (!overview || devices.length === 0) return;
    const controller = new AbortController();
    void loadAnalytics(controller.signal);
    return () => controller.abort();
  }, [overview, devices.length, loadAnalytics]);

  const totalDevices = overview?.totalDevices ?? devices.length;
  const onlineDevices = overview?.connectedDevices ?? devices.filter((d) => d.isOnline).length;
  const offlineDevices = Math.max(0, totalDevices - onlineDevices);
  const activeCharging = overview?.activeChargingDevices ?? devices.filter((d) => d.isOnline && d.relayState === 'ON').length;

  return (
    <div>
      <AppHeader
        title="Dashboard Overview"
        subtitle="Account summary, device fleet status, energy statistics, and charging activity."
        actions={
          <>
            <AppButton
              variant="outline"
              size="sm"
              icon={<RefreshCw size={14} />}
              loading={isLoading}
              onClick={() => void refreshOverview()}
            >
              Refresh
            </AppButton>
            <Link to="/app" className="btn btn-primary btn-sm">
              <PlusCircle size={14} /> Connect Device
            </Link>
            <Link to="/app/preferences" className="btn btn-outline btn-sm" aria-label="Settings">
              <Settings size={14} /> Settings
            </Link>
            <Link to="/app/profile" className="btn btn-outline btn-sm" aria-label="Account">
              <User size={14} /> Account
            </Link>
          </>
        }
      />

      {isLoading && !overview ? (
        <AppLoader label="Loading dashboard overview..." />
      ) : error ? (
        <ErrorState
          title={backendReachable ? 'Unable to load dashboard data' : 'Server temporarily unavailable'}
          message={error.message}
          code={error.code}
          onRetry={() => void refreshOverview()}
        />
      ) : (
        <>
          <div className="grid-4" style={{ marginBottom: 24 }}>
            <div className="card">
              <div style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 }}>Registered Devices</div>
              <div style={{ fontSize: 28, fontWeight: 800, margin: '4px 0' }}>{totalDevices}</div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Total switches paired</div>
            </div>
            <div className="card">
              <div style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 }}>Online Devices</div>
              <div style={{ fontSize: 28, fontWeight: 800, margin: '4px 0', color: 'var(--success)' }}>{onlineDevices}</div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{offlineDevices} offline</div>
            </div>
            <div className="card">
              <div style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 }}>Active Charging</div>
              <div style={{ fontSize: 28, fontWeight: 800, margin: '4px 0', color: 'var(--accent)' }}>{activeCharging}</div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Confirmed relay ON</div>
            </div>
            <div className="card">
              <div style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 }}>Verified Sessions</div>
              <div style={{ fontSize: 28, fontWeight: 800, margin: '4px 0' }}>
                {analytics?.overview.totalChargingSessions ?? 0}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                {Math.round((analytics?.overview.totalDurationSeconds ?? 0) / 60)} total min
              </div>
            </div>
          </div>

          {devices.length === 0 && (
            <div style={{ marginBottom: 24 }}>
              <EmptyState
                title="No devices registered yet."
                description="Pair and connect a physical Smart Charging Switch from Home to monitor live electrical readings and charging sessions here."
                action={
                  <Link to="/app" className="btn btn-primary btn-sm">
                    <PlusCircle size={14} /> Connect Device
                  </Link>
                }
              />
            </div>
          )}

          {/* Connectivity & Notifications Overview */}
          <div className="grid-2" style={{ marginBottom: 24 }}>
            <div className="card">
              <div className="card-header">
                <div>
                  <h2 className="card-title">Connection &amp; Pairing Status</h2>
                  <p className="card-subtitle">Cloud gateway sync, saved devices, and Wi-Fi / BLE transport</p>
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
                  <span>Saved Devices</span>
                  <span className="badge badge-neutral">{overview?.totalDevices ?? 0} total</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>Hardware Controllers</span>
                  <span className={`badge ${(overview?.connectedDevices ?? 0) > 0 ? 'badge-success' : 'badge-neutral'}`}>
                    {(overview?.totalDevices ?? 0) === 0
                      ? 'Not Connected'
                      : (overview?.connectedDevices ?? 0) > 0
                      ? `${overview?.connectedDevices} Online`
                      : 'All Offline'}
                  </span>
                </div>
                {wsFailureReason && wsState === 'FAILED' && (
                  <p style={{ margin: '4px 0 0', fontSize: 12, color: 'var(--warning)' }}>
                    {wsFailureReason}
                  </p>
                )}
              </div>
              {analytics && (
                <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--border)', fontSize: 12.5, color: 'var(--text-muted)' }}>
                  Verified Sessions: <strong>{analytics.overview.totalChargingSessions}</strong> • Total Duration:{' '}
                  <strong>{Math.round(analytics.overview.totalDurationSeconds / 60)} min</strong>
                </div>
              )}
            </div>

            <div className="card">
              <div className="card-header">
                <div>
                  <h2 className="card-title">Notifications &amp; Safety Alerts</h2>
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

          {Array.isArray(trends?.series) && trends.series.length > 0 && (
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

          {devices.length > 0 && (
            <>
              <h2 style={{ fontSize: 18, margin: '0 0 12px' }}>Saved Devices</h2>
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
            </>
          )}

          <h2 style={{ fontSize: 18, margin: '24px 0 12px', display: 'flex', alignItems: 'center', gap: 8 }}>
            <Activity size={18} /> Recent Charging Activity
          </h2>
          {recentActivity.length === 0 ? (
            <EmptyState
              title="No recent charging activity"
              description="Charging start/stop events, automation triggers, and connection transitions will appear here once hardware sessions are recorded."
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
