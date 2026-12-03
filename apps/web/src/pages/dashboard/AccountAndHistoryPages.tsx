import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  resolveAnalyticsDateRange,
  type AnalyticsDateRangePreset,
  type ChargingSessionRecord,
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
import { getWebAccessToken, webServices } from '../../services/webServices';

function formatSessionDuration(seconds: number | null): string {
  if (seconds === null || seconds === undefined) return 'In progress';
  const mins = Math.round(seconds / 60);
  if (mins >= 60) {
    return `${Math.floor(mins / 60)}h ${mins % 60}m`;
  }
  return `${mins} min`;
}

function statusPillStyle(status: ChargingSessionRecord['sessionStatus']): React.CSSProperties {
  const palette: Record<ChargingSessionRecord['sessionStatus'], { bg: string; fg: string }> = {
    completed: { bg: 'rgba(22, 163, 74, 0.14)', fg: 'var(--success)' },
    active: { bg: 'rgba(37, 99, 235, 0.14)', fg: 'var(--accent)' },
    interrupted: { bg: 'rgba(217, 119, 6, 0.14)', fg: 'var(--warning)' },
    failed: { bg: 'rgba(220, 38, 38, 0.14)', fg: 'var(--danger)' },
    unknown: { bg: 'rgba(100, 116, 139, 0.14)', fg: 'var(--text-muted)' },
  };
  const colors = palette[status] ?? palette.unknown;
  return {
    display: 'inline-block',
    padding: '2px 8px',
    borderRadius: 999,
    fontSize: 11,
    fontWeight: 700,
    textTransform: 'uppercase',
    backgroundColor: colors.bg,
    color: colors.fg,
  };
}

export const HistoryPage: React.FC = () => {
  const { devices } = useDashboard();
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const [preset, setPreset] = useState<AnalyticsDateRangePreset>('30D');
  const [deviceId, setDeviceId] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [modeFilter, setModeFilter] = useState<string>('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState<number | null>(null);
  const [sessions, setSessions] = useState<ChargingSessionRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<{ message: string; code?: string } | null>(null);
  const limit = 20;

  const resolvedRange = resolveAnalyticsDateRange(
    preset,
    timezone,
    preset === 'CUSTOM' ? fromDate : undefined,
    preset === 'CUSTOM' ? toDate : undefined
  );

  const loadHistory = async (targetPage = page) => {
    setLoading(true);
    setError(null);
    const res = await webServices.analytics.listSessions({
      deviceId: deviceId || undefined,
      status: statusFilter || undefined,
      mode: modeFilter || undefined,
      from: resolvedRange.fromIso,
      to: resolvedRange.toIso,
      page: targetPage,
      limit,
    });
    setLoading(false);
    if (res.ok) {
      setSessions(res.data.items);
      setTotal(res.data.total);
    } else {
      setError({ message: res.error.message, code: res.error.code });
    }
  };

  useEffect(() => {
    void loadHistory(page);
  }, [preset, deviceId, statusFilter, modeFilter, page]);

  const downloadReport = async (format: 'csv' | 'pdf') => {
    const base = import.meta.env.VITE_API_BASE_URL ?? '';
    const qs = new URLSearchParams({ format, timezone });
    if (deviceId) qs.set('deviceId', deviceId);
    if (resolvedRange.fromIso) qs.set('from', resolvedRange.fromIso);
    if (resolvedRange.toIso) qs.set('to', resolvedRange.toIso);
    const token = getWebAccessToken();
    const res = await fetch(`${base}/api/reports/charging-history?${qs.toString()}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `smart-switch-charging-history.${format}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const durations = sessions.filter((s) => s.durationSeconds !== null).slice(0, 12);
  const maxDuration = Math.max(1, ...durations.map((d) => d.durationSeconds ?? 0));
  const totalPages = total !== null ? Math.max(1, Math.ceil(total / limit)) : null;

  return (
    <div>
      <AppHeader
        title="Charging History"
        subtitle="Complete session ledger with electrical energy measurements, trigger reasons, controller states, and session diagnostics."
        actions={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Link to="/app/analytics" className="btn btn-outline btn-sm">
              Analytics Dashboard
            </Link>
            <Link to="/app/reports" className="btn btn-outline btn-sm">
              Reports &amp; Exports
            </Link>
          </div>
        }
      />

      <div className="card" style={{ marginBottom: 20, display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-end' }}>
        <div>
          <label htmlFor="hist-range" className="field-label">Range</label>
          <select
            id="hist-range"
            className="select"
            value={preset}
            onChange={(e) => {
              setPage(1);
              setPreset(e.target.value as AnalyticsDateRangePreset);
            }}
          >
            <option value="TODAY">Today</option>
            <option value="YESTERDAY">Yesterday</option>
            <option value="7D">Last 7 Days</option>
            <option value="30D">Last 30 Days</option>
            <option value="THIS_MONTH">This Month</option>
            <option value="PREV_MONTH">Previous Month</option>
            <option value="3M">Last 3 Months</option>
            <option value="6M">Last 6 Months</option>
            <option value="CUSTOM">Custom Range</option>
          </select>
        </div>

        <div>
          <label htmlFor="hist-device" className="field-label">Device</label>
          <select
            id="hist-device"
            className="select"
            value={deviceId}
            onChange={(e) => {
              setPage(1);
              setDeviceId(e.target.value);
            }}
          >
            <option value="">All Devices</option>
            {devices.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="hist-status" className="field-label">Status</label>
          <select
            id="hist-status"
            className="select"
            value={statusFilter}
            onChange={(e) => {
              setPage(1);
              setStatusFilter(e.target.value);
            }}
          >
            <option value="">All Statuses</option>
            <option value="completed">Completed</option>
            <option value="active">Active</option>
            <option value="interrupted">Interrupted</option>
            <option value="failed">Failed</option>
          </select>
        </div>

        <div>
          <label htmlFor="hist-mode" className="field-label">Mode</label>
          <select
            id="hist-mode"
            className="select"
            value={modeFilter}
            onChange={(e) => {
              setPage(1);
              setModeFilter(e.target.value);
            }}
          >
            <option value="">All Modes</option>
            <option value="MANUAL">Manual</option>
            <option value="AUTO_SOC">Auto SoC</option>
            <option value="SCHEDULED">Scheduled</option>
            <option value="TIMER">Timer</option>
          </select>
        </div>

        {preset === 'CUSTOM' && (
          <>
            <AppInput label="From" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
            <AppInput label="To" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
            <AppButton size="sm" onClick={() => { setPage(1); void loadHistory(1); }}>
              Apply
            </AppButton>
          </>
        )}

        <AppButton variant="outline" size="sm" onClick={() => void downloadReport('csv')}>
          Export CSV
        </AppButton>
        <AppButton variant="outline" size="sm" onClick={() => void downloadReport('pdf')}>
          Export PDF
        </AppButton>
      </div>

      {loading ? (
        <AppLoader label="Loading charging sessions..." />
      ) : error ? (
        <ErrorState message={error.message} code={error.code} onRetry={() => void loadHistory(page)} />
      ) : sessions.length === 0 ? (
        <EmptyState
          title="No charging sessions found"
          description="No recorded charging sessions match the selected filters."
        />
      ) : (
        <>
          {durations.length > 0 && (
            <div className="card" style={{ marginBottom: 20 }}>
              <h2 className="card-title" style={{ marginBottom: 12 }}>Recent Session Durations</h2>
              <svg viewBox="0 0 600 140" style={{ width: '100%', height: 140 }} role="img" aria-label="Charging duration chart">
                {durations.map((d, idx) => {
                  const h = Math.round(((d.durationSeconds ?? 0) / maxDuration) * 100);
                  const x = idx * 48 + 16;
                  return (
                    <g key={d.id}>
                      <rect x={x} y={115 - h} width={28} height={h} rx={4} fill="var(--accent)" />
                      <text x={x + 14} y={132} textAnchor="middle" fontSize="10" fill="var(--text-muted)">
                        {Math.round((d.durationSeconds ?? 0) / 60)}m
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          )}

          <div className="card table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Session ID</th>
                  <th>Device</th>
                  <th>Start / End</th>
                  <th>Duration</th>
                  <th>Battery SoC</th>
                  <th>Mode &amp; Trigger</th>
                  <th>Stop Reason &amp; State</th>
                  <th>Measured Energy</th>
                  <th>Status</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {sessions.map((s) => (
                  <tr key={s.id}>
                    <td style={{ fontFamily: 'monospace', fontSize: 12 }}>
                      {s.id.slice(0, 8)}
                    </td>
                    <td>
                      <strong>{s.deviceName}</strong>
                      {s.publicDeviceId && (
                        <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{s.publicDeviceId}</div>
                      )}
                    </td>
                    <td style={{ fontSize: 12 }}>
                      <div>{new Date(s.startedAt).toLocaleString()}</div>
                      <div style={{ color: 'var(--text-muted)' }}>
                        {s.stoppedAt ? new Date(s.stoppedAt).toLocaleString() : 'Ongoing'}
                      </div>
                    </td>
                    <td>{formatSessionDuration(s.durationSeconds)}</td>
                    <td style={{ fontSize: 12 }}>
                      {s.startPercent !== null || s.endPercent !== null
                        ? `${s.startPercent ?? '—'}% → ${s.endPercent ?? '—'}%`
                        : 'Unavailable'}
                    </td>
                    <td style={{ fontSize: 12 }}>
                      <div>{(s.automationMode ?? s.triggerMode).replace(/_/g, ' ')}</div>
                      {s.startReason && (
                        <div style={{ color: 'var(--text-muted)' }}>{s.startReason}</div>
                      )}
                    </td>
                    <td style={{ fontSize: 12 }}>
                      <div>{s.stopReason ?? '—'}</div>
                      <div style={{ color: 'var(--text-muted)' }}>
                        State: {s.actualControllerState ?? 'Unavailable'}
                      </div>
                    </td>
                    <td>
                      {s.measuredEnergyWh !== null && s.measuredEnergyWh !== undefined
                        ? `${s.measuredEnergyWh.toFixed(2)} Wh`
                        : 'Not measured'}
                    </td>
                    <td>
                      <span style={statusPillStyle(s.sessionStatus)}>{s.sessionStatus}</span>
                    </td>
                    <td>
                      <Link
                        to={`/app/history/${s.deviceId}/${s.id}`}
                        className="btn btn-outline btn-sm"
                      >
                        Inspect
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 14 }}>
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                Page {page}{totalPages !== null ? ` of ${totalPages}` : ''}{total !== null ? ` (${total} total sessions)` : ''}
              </span>
              <div style={{ display: 'flex', gap: 8 }}>
                <AppButton
                  variant="outline"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </AppButton>
                <AppButton
                  variant="outline"
                  size="sm"
                  disabled={totalPages !== null ? page >= totalPages : sessions.length < limit}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </AppButton>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};

export {
  NotificationCenterPage as NotificationsPage,
} from './NotificationCenterPages';

export {
  AccountProfilePage as ProfilePage,
  AccountSecurityPage as SecurityPage,
  AccountPreferencesPage,
} from './AccountManagementPages';

export const DashboardSupportPage: React.FC = () => (
  <div>
    <AppHeader title="Help & Support" subtitle="Operational guidance and troubleshooting for your SMART SWITCH." />
    <div className="grid-2">
      <div className="card">
        <h2 className="card-title">Hardware Offline Troubleshooting</h2>
        <ul style={{ fontSize: 14, color: 'var(--text-secondary)', paddingLeft: 18 }}>
          <li>Verify the wall outlet has mains power and the switch status LED is lit.</li>
          <li>If your Wi-Fi password changed, use the SMART SWITCH Mobile App over BLE to update Wi-Fi credentials.</li>
          <li>Saved schedules and safety limits keep running locally during internet outages.</li>
        </ul>
      </div>
      <div className="card">
        <h2 className="card-title">OS Battery Automation Notes</h2>
        <p style={{ fontSize: 14, color: 'var(--text-secondary)' }}>
          Automatic percentage charging requires battery telemetry from your smartphone. Keep
          background permission enabled on Android or configure the guided Shortcuts automation on
          iOS for unattended triggers.
        </p>
      </div>
    </div>
  </div>
);
