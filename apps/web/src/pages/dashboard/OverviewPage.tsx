import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { PlusCircle, RefreshCw } from 'lucide-react';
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
} from '../../components';
import { useDashboard } from '../../context/DashboardContext';
import { webServices } from '../../services/webServices';

export const OverviewPage: React.FC = () => {
  const { overview, devices, recentActivity, wsState, isLoading, error, refreshOverview, selectDevice } =
    useDashboard();
  const navigate = useNavigate();
  const [analytics, setAnalytics] = useState<AnalyticsOverviewSummary | null>(null);
  const [trends, setTrends] = useState<ChargingTrendsResponse | null>(null);

  useEffect(() => {
    void webServices.analytics?.getOverview?.().then((res) => {
      if (res.ok) setAnalytics(res.data);
    });
    void webServices.analytics?.getChargingTrends?.({ granularity: 'daily' }).then((res) => {
      if (res.ok) setTrends(res.data);
    });
  }, [devices.length]);

  return (
    <div>
      <AppHeader
        title="Dashboard Overview"
        subtitle="Live status across your registered SMART SWITCH controllers."
        actions={
          <>
            <AppButton
              variant="outline"
              size="sm"
              icon={<RefreshCw size={14} />}
              onClick={() => void refreshOverview()}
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
        <AppLoader label="Loading dashboard overview..." />
      ) : error ? (
        <ErrorState
          title="Dashboard data unavailable"
          message={error.message}
          code={error.code}
          onRetry={() => void refreshOverview()}
        />
      ) : (
        <>
          <div className="grid-4" style={{ marginBottom: 24 }}>
            <div className="card">
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Total Registered</div>
              <div style={{ fontSize: 28, fontWeight: 700, marginTop: 4 }}>
                {overview?.totalDevices ?? 0}
              </div>
            </div>
            <div className="card">
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Connected</div>
              <div style={{ fontSize: 28, fontWeight: 700, color: 'var(--success)', marginTop: 4 }}>
                {overview?.connectedDevices ?? 0}
              </div>
            </div>
            <div className="card">
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Disconnected</div>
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

          <div className="card" style={{ marginBottom: 24 }}>
            <div className="card-header">
              <div>
                <h2 className="card-title">Realtime &amp; Automation Summary</h2>
                <p className="card-subtitle">Cloud WebSocket link and device connection state</p>
              </div>
              <ConnectionIndicator wsState={wsState} />
            </div>
            <p style={{ margin: 0, fontSize: 14, color: 'var(--text-secondary)' }}>
              {devices.length === 0
                ? 'No devices are currently registered to your account.'
                : `${devices.filter((d) => d.activeMode === 'AUTO_SOC').length} device(s) configured for Automatic % mode.`}
            </p>
            {analytics && (
              <div style={{ marginTop: 12, fontSize: 13, color: 'var(--text-muted)' }}>
                Verified Sessions: <strong>{analytics.overview.totalChargingSessions}</strong> • Total Duration:{' '}
                <strong>{Math.round(analytics.overview.totalDurationSeconds / 60)} min</strong> • Avg Duration:{' '}
                <strong>{Math.round(analytics.overview.averageDurationSeconds / 60)} min</strong>
              </div>
            )}
          </div>

          {trends && trends.series.length > 0 && (
            <div className="card" style={{ marginBottom: 24 }}>
              <div className="card-header">
                <div>
                  <h2 className="card-title">Daily Charging Activity</h2>
                  <p className="card-subtitle">Duration per day (seconds) across verified controller sessions</p>
                </div>
              </div>
              <svg viewBox="0 0 600 130" style={{ width: '100%', height: 130 }} role="img" aria-label="Daily charging duration chart">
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

          <h2 style={{ fontSize: 18, margin: '24px 0 12px' }}>Recent Device Activity</h2>
          {recentActivity.length === 0 ? (
            <EmptyState
              title="No recent charging activity"
              description="Charging start/stop events, automation triggers, and connection transitions will appear here once recorded."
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
