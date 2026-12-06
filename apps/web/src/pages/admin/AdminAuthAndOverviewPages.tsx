import React, { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, RefreshCw, ShieldCheck } from 'lucide-react';
import type {
  AdminDashboardOverviewDto,
  AdminSystemHealthDto,
  DeviceActivityEntry,
  DeviceFaultDto,
} from '@smart-switch/shared-types';
import { AppButton, AppHeader, AppInput, AppLoader, EmptyState, ErrorState, SmartChargingHome } from '../../components';
import { InteractiveBarChart } from '../../components/domain/AnalyticsCharts';
import { useAuth } from '../../context/AuthContext';
import { useAdmin } from '../../context/AdminContext';
import { webServices } from '../../services/webServices';

function serviceStatusBadge(status: 'healthy' | 'degraded' | 'unavailable'): React.CSSProperties {
  if (status === 'healthy') return { background: 'rgba(22,163,74,0.14)', color: 'var(--success)' };
  if (status === 'degraded') return { background: 'rgba(220,38,38,0.14)', color: 'var(--danger)' };
  return { background: 'rgba(217,119,6,0.14)', color: 'var(--warning)' };
}

export const AdminLoginPage: React.FC = () => {
  const { applyAuthSession } = useAuth();
  const { adminSession, establishAdminSession } = useAdmin();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (adminSession) {
    return <Navigate to="/admin/home" replace />;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!email.trim() || !password) {
      setErrorMsg('Enter your authorized administrator email and password.');
      return;
    }
    setLoading(true);
    const res = await webServices.admin.login({ email: email.trim(), password });
    setLoading(false);

    if (!res.ok) {
      setErrorMsg(res.error.message || 'Administrative authentication failed.');
      return;
    }

    applyAuthSession(res.data, false);
    establishAdminSession(res.data.admin);
    navigate('/admin/home', { replace: true });
  };

  return (
    <section className="auth-page">
      <div className="auth-shell">
        <aside className="auth-brand-panel" aria-label="Smart Switch Admin Portal Highlights">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '6px 12px', borderRadius: 999, background: 'rgba(56, 189, 248, 0.16)', color: '#7dd3fc', fontSize: 12, fontWeight: 700, alignSelf: 'flex-start' }}>
              <ShieldCheck size={14} /> Administrator Control Workspace
            </div>
            <div>
              <h2 style={{ margin: '0 0 10px', fontSize: 28, lineHeight: 1.2, color: '#ffffff' }}>
                Direct Hardware Connection &amp; Safe Charging Command
              </h2>
              <p style={{ margin: 0, fontSize: 14, color: 'rgba(226, 232, 240, 0.85)', lineHeight: 1.6 }}>
                Sign in with your verified administrator account to open the redesigned Smart
                Charging Home, pair physical switches via Wi-Fi or Bluetooth, and supervise
                confirmed hardware power controls.
              </p>
            </div>
            <div style={{ display: 'grid', gap: 12 }}>
              <div style={{ padding: 12, borderRadius: 12, background: 'rgba(15, 23, 42, 0.45)', border: '1px solid rgba(148, 163, 184, 0.2)' }}>
                <div style={{ fontWeight: 700, fontSize: 13.5, color: '#f8fafc' }}>Device-First Post-Login Home</div>
                <div style={{ fontSize: 12.5, color: 'rgba(226, 232, 240, 0.78)', marginTop: 2 }}>
                  Opens straight to hardware pairing &amp; live 3D ON/OFF control before platform reports.
                </div>
              </div>
              <div style={{ padding: 12, borderRadius: 12, background: 'rgba(15, 23, 42, 0.45)', border: '1px solid rgba(148, 163, 184, 0.2)' }}>
                <div style={{ fontWeight: 700, fontSize: 13.5, color: '#f8fafc' }}>RBAC &amp; Audit Protected</div>
                <div style={{ fontSize: 12.5, color: 'rgba(226, 232, 240, 0.78)', marginTop: 2 }}>
                  Server-verified Supabase roles with cryptographically signed device commands.
                </div>
              </div>
            </div>
          </div>
          <div style={{ fontSize: 12, color: 'rgba(226, 232, 240, 0.7)' }}>
            SMART SWITCH • Safety-Enforced Charging Infrastructure
          </div>
        </aside>

        <div className="auth-form-panel">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 18 }}>
            <span className="brand-icon" style={{ background: '#0f172a', color: '#38bdf8' }}>
              <ShieldCheck size={20} />
            </span>
            <div>
              <h1 style={{ margin: 0, fontSize: 22 }}>SMART SWITCH Admin Portal</h1>
              <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>
                Restricted operational access for verified administrators only.
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmit}>
            <AppInput
              label="Administrator Email"
              type="email"
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
            <div style={{ position: 'relative' }}>
              <AppInput
                label="Password"
                type={showPwd ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
              <button
                type="button"
                aria-label={showPwd ? 'Hide password' : 'Show password'}
                onClick={() => setShowPwd((p) => !p)}
                style={{
                  position: 'absolute',
                  right: 10,
                  top: 34,
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  color: 'var(--text-muted)',
                }}
              >
                {showPwd ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>

            {errorMsg && (
              <div role="alert" style={{ padding: 10, borderRadius: 8, background: 'var(--danger-soft)', color: 'var(--danger)', fontSize: 13, marginBottom: 12 }}>
                {errorMsg}
              </div>
            )}

            <AppButton type="submit" loading={loading} style={{ width: '100%' }}>
              Verify &amp; Enter Admin Portal
            </AppButton>
          </form>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 12 }}>
            <Link to="/login" style={{ fontSize: 13, color: 'var(--text-muted)' }}>
              User Sign In
            </Link>
            <Link to="/forgot-password?portal=admin" style={{ fontSize: 13, color: 'var(--accent)', fontWeight: 600 }}>
              Forgot password?
            </Link>
          </div>

          <p style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 14, marginBottom: 0 }}>
            Public registration is disabled for administrative portals. Roles are verified strictly on the server via Supabase Auth &amp; RBAC.
          </p>
        </div>
      </div>
    </section>
  );
};

export const AdminHomePage: React.FC = () => (
  <SmartChargingHome
    portalMode="admin"
    addDevicePath="/admin/devices"
    controlPath="/admin/charging"
    schedulesPath="/app/schedules"
    platformOverviewPath="/admin/dashboard"
  />
);

export const AdminPlatformOverviewPage: React.FC = () => {
  const [data, setData] = useState<AdminDashboardOverviewDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    const res = await webServices.admin.getDashboardOverview();
    setLoading(false);
    if (res.ok) setData(res.data);
    else setError(res.error.message);
  };

  useEffect(() => {
    void load();
  }, []);

  if (loading && !data) return <AppLoader label="Loading platform telemetry & KPIs..." />;
  if (error || !data) return <ErrorState message={error ?? 'Unable to load dashboard.'} onRetry={() => void load()} />;

  const { statistics: s, systemStatus, recentTrends } = data;
  const statsCards = [
    { label: 'Total Users', value: s.totalUsers, sub: `${s.activeUsers} active • ${s.suspendedUsers} suspended` },
    { label: 'New Users (7d)', value: s.newRegistrations7d, sub: 'Verified registrations' },
    { label: 'Registered Devices', value: s.totalDevices, sub: `${s.onlineDevices} online • ${s.offlineDevices} offline` },
    { label: 'Active Charging', value: s.activeChargingSessions, sub: `${s.completedChargingSessions} completed (7d)` },
    { label: 'Device Faults', value: s.reportedDeviceFaults, sub: `${s.activeDeviceFaults} active lockouts` },
    { label: 'Open Support Tickets', value: s.openSupportTickets, sub: `${s.escalatedSupportTickets} escalated safety` },
  ];

  return (
    <div>
      <AppHeader
        title="Platform Administration Dashboard"
        subtitle="Live database counts, connected fleet overview, and real backend service probes."
        actions={
          <>
            <Link to="/admin/home" className="btn btn-primary btn-sm">
              Connect Device
            </Link>
            <AppButton size="sm" variant="outline" onClick={() => void load()} loading={loading}>
              <RefreshCw size={14} /> Refresh
            </AppButton>
          </>
        }
      />

      {s.totalDevices === 0 && (
        <div style={{ marginBottom: 20 }}>
          <EmptyState
            title="No devices registered yet."
            description="Open Admin Smart Charging Home to connect and verify physical Smart Switch controllers."
            action={
              <Link to="/admin/home" className="btn btn-primary btn-sm">
                Connect Device
              </Link>
            }
          />
        </div>
      )}

      <div className="grid-3" style={{ marginBottom: 20 }}>
        {statsCards.map((c) => (
          <div key={c.label} className="card">
            <div style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 }}>{c.label}</div>
            <div style={{ fontSize: 28, fontWeight: 800, margin: '4px 0' }}>{c.value}</div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{c.sub}</div>
          </div>
        ))}
      </div>

      <div className="card" style={{ marginBottom: 20 }}>
        <h2 className="card-title" style={{ marginBottom: 12 }}>Real-Time Backend Service Status</h2>
        <div className="grid-3">
          {Object.values(systemStatus).map((svc) => (
            <div key={svc.name} style={{ padding: 12, borderRadius: 10, border: '1px solid var(--border)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <strong style={{ fontSize: 13 }}>{svc.name}</strong>
                <span style={{ ...serviceStatusBadge(svc.status), padding: '2px 8px', borderRadius: 999, fontSize: 11, fontWeight: 700, textTransform: 'uppercase' }}>
                  {svc.status}
                </span>
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{svc.detail}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="grid-2">
        <InteractiveBarChart
          title="7-Day Charging Sessions"
          unit="sessions"
          data={recentTrends.map((t) => ({ label: t.date.slice(5), value: t.sessions }))}
        />
        <InteractiveBarChart
          title="7-Day Registrations & Faults"
          unit="events"
          color="var(--info)"
          data={recentTrends.map((t) => ({
            label: t.date.slice(5),
            value: t.newUsers + t.faults,
            secondaryLabel: `${t.newUsers} users, ${t.faults} faults`,
          }))}
        />
      </div>
    </div>
  );
};

export const AdminSystemHealthPage: React.FC = () => {
  const [health, setHealth] = useState<AdminSystemHealthDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    const res = await webServices.admin.getSystemHealth();
    setLoading(false);
    if (res.ok) setHealth(res.data);
    else setError(res.error.message);
  };

  useEffect(() => {
    void load();
  }, []);

  if (loading && !health) return <AppLoader label="Probing backend & infrastructure services..." />;
  if (error || !health) return <ErrorState message={error ?? 'Health check failed.'} onRetry={() => void load()} />;

  return (
    <div>
      <AppHeader
        title="System Health & Monitoring"
        subtitle={`Overall Status: ${health.overallStatus.toUpperCase()} • Checked ${new Date(health.checkedAt).toLocaleString()}`}
        actions={<AppButton size="sm" variant="outline" onClick={() => void load()}><RefreshCw size={14} /> Re-probe</AppButton>}
      />

      <div className="grid-2" style={{ marginBottom: 20 }}>
        {health.checks.map((c) => (
          <div key={c.name} className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong>{c.name}</strong>
              <span style={{ ...serviceStatusBadge(c.status), padding: '2px 8px', borderRadius: 999, fontSize: 11, fontWeight: 700, textTransform: 'uppercase' }}>
                {c.status}
              </span>
            </div>
            <p style={{ margin: '6px 0 0', fontSize: 13, color: 'var(--text-secondary)' }}>{c.detail}</p>
          </div>
        ))}
      </div>

      <div className="card" style={{ marginBottom: 20 }}>
        <h2 className="card-title">Background Sweep Jobs &amp; Transport Metrics</h2>
        <p style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
          WebSocket Devices: {health.metrics.wsConnectedDevices} • Users: {health.metrics.wsConnectedUsers} • Failed Emails (24h): {health.metrics.failedEmails24h} • Active Faults: {health.metrics.activeFaults}
        </p>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr><th>Job</th><th>Interval</th><th>Last Run</th><th>Outcome</th><th>Last Error</th></tr>
            </thead>
            <tbody>
              {health.metrics.backgroundSweeps.map((j) => (
                <tr key={j.name}>
                  <td>{j.name}</td>
                  <td>{j.intervalSeconds}s</td>
                  <td>{j.lastRunAt ? new Date(j.lastRunAt).toLocaleString() : 'Not yet run in process'}</td>
                  <td>{j.lastOutcome}</td>
                  <td>{j.lastError ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <h2 className="card-title">Recent System Failures &amp; Denied Operations</h2>
        {health.recentFailures.length === 0 ? (
          <EmptyState title="No recent failures recorded" description="No active faults, delivery failures, or denied security events." />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Source</th><th>Title</th><th>Detail</th><th>Occurred</th></tr></thead>
              <tbody>
                {health.recentFailures.map((f) => (
                  <tr key={f.id}>
                    <td>{f.source}</td>
                    <td><strong>{f.title}</strong></td>
                    <td>{f.detail}</td>
                    <td>{new Date(f.occurredAt).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

export const AdminActivityPage: React.FC = () => {
  const [data, setData] = useState<{ events: DeviceActivityEntry[]; faults: DeviceFaultDto[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    const res = await webServices.admin.listActivityFeed({ limit: 40 });
    setLoading(false);
    if (res.ok) setData(res.data);
    else setError(res.error.message);
  };

  useEffect(() => {
    void load();
  }, []);

  if (loading && !data) return <AppLoader label="Loading platform activity feed..." />;
  if (error || !data) return <ErrorState message={error ?? 'Unable to load activity.'} onRetry={() => void load()} />;

  return (
    <div>
      <AppHeader title="Platform Activity Feed" subtitle="Real-time device lifecycle events and hardware-reported faults." />
      <div className="grid-2">
        <div className="card">
          <h2 className="card-title">Recent Device Events</h2>
          {data.events.length === 0 ? (
            <EmptyState title="No device events" description="Device connectivity and command events will appear here." />
          ) : (
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
              {data.events.map((e) => (
                <li key={e.id} style={{ marginBottom: 8 }}>
                  <strong>{e.eventType}</strong> — {e.summary}{' '}
                  <span style={{ color: 'var(--text-muted)' }}>({new Date(e.occurredAt).toLocaleString()})</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="card">
          <h2 className="card-title">Hardware Fault Reports</h2>
          {data.faults.length === 0 ? (
            <EmptyState title="No faults reported" description="Zero hardware fault incidents in record." />
          ) : (
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
              {data.faults.map((f) => (
                <li key={f.id} style={{ marginBottom: 8 }}>
                  <strong>[{f.fault_code}]</strong> {f.description} — <span>{f.status}</span>{' '}
                  <span style={{ color: 'var(--text-muted)' }}>({new Date(f.detected_at).toLocaleString()})</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
};
