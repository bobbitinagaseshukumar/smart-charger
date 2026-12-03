import React, { useEffect, useState } from 'react';
import type {
  ChargingHistoryEntry,
  HistoryFilterParams,
  NotificationPreferences,
  SecuritySessionInfo,
} from '@smart-switch/shared-types';
import {
  AppButton,
  AppHeader,
  AppInput,
  AppLoader,
  EmptyState,
  ErrorState,
  HistoryItem,
  NotificationItem,
} from '../../components';
import { useDashboard } from '../../context/DashboardContext';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { getWebAccessToken, webServices } from '../../services/webServices';

export const HistoryPage: React.FC = () => {
  const { devices } = useDashboard();
  const [range, setRange] = useState<HistoryFilterParams['range']>('7D');
  const [deviceId, setDeviceId] = useState<string>('');
  const [fromIso, setFromIso] = useState('');
  const [toIso, setToIso] = useState('');
  const [entries, setEntries] = useState<ChargingHistoryEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<{ message: string; code?: string } | null>(null);

  const loadHistory = async () => {
    setLoading(true);
    setError(null);
    const res = await webServices.history.listHistory({
      range,
      deviceId: deviceId || undefined,
      fromIso: range === 'CUSTOM' && fromIso ? fromIso : undefined,
      toIso: range === 'CUSTOM' && toIso ? toIso : undefined,
    });
    setLoading(false);
    if (res.ok) {
      setEntries(res.data);
    } else {
      setError({ message: res.error.message, code: res.error.code });
    }
  };

  useEffect(() => {
    void loadHistory();
  }, [range, deviceId]);

  const durations = entries.filter((e) => e.durationSeconds !== null).slice(0, 12);
  const maxDuration = Math.max(1, ...durations.map((d) => d.durationSeconds ?? 0));

  return (
    <div>
      <AppHeader
        title="Charging History"
        subtitle="Audit log of charging sessions, automation triggers, manual actions, and connectivity."
      />

      <div className="card" style={{ marginBottom: 20, display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-end' }}>
        <div>
          <label htmlFor="hist-range" className="field-label">Range</label>
          <select
            id="hist-range"
            className="select"
            value={range}
            onChange={(e) => setRange(e.target.value as HistoryFilterParams['range'])}
          >
            <option value="TODAY">Today</option>
            <option value="7D">Last 7 Days</option>
            <option value="30D">Last 30 Days</option>
            <option value="CUSTOM">Custom Range</option>
          </select>
        </div>

        <div>
          <label htmlFor="hist-device" className="field-label">Device</label>
          <select
            id="hist-device"
            className="select"
            value={deviceId}
            onChange={(e) => setDeviceId(e.target.value)}
          >
            <option value="">All Devices</option>
            {devices.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </div>

        {range === 'CUSTOM' && (
          <>
            <AppInput label="From" type="date" value={fromIso} onChange={(e) => setFromIso(e.target.value)} />
            <AppInput label="To" type="date" value={toIso} onChange={(e) => setToIso(e.target.value)} />
            <AppButton size="sm" onClick={() => void loadHistory()}>
              Apply
            </AppButton>
          </>
        )}
        <AppButton
          variant="outline"
          size="sm"
          onClick={async () => {
            const base = import.meta.env.VITE_API_BASE_URL ?? '';
            const qs = new URLSearchParams({
              format: 'csv',
              timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            });
            if (deviceId) qs.set('deviceId', deviceId);
            if (range === 'CUSTOM' && fromIso) qs.set('from', new Date(fromIso).toISOString());
            if (range === 'CUSTOM' && toIso) qs.set('to', new Date(toIso).toISOString());
            const token = getWebAccessToken();
            const res = await fetch(`${base}/api/reports/charging-history?${qs.toString()}`, {
              headers: token ? { Authorization: `Bearer ${token}` } : {},
            });
            if (!res.ok) return;
            const blob = await res.blob();
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `smart-switch-charging-history.csv`;
            a.click();
            URL.revokeObjectURL(url);
          }}
        >
          Export CSV
        </AppButton>
      </div>

      {loading ? (
        <AppLoader label="Loading charging history..." />
      ) : error ? (
        <ErrorState message={error.message} code={error.code} onRetry={() => void loadHistory()} />
      ) : entries.length === 0 ? (
        <EmptyState
          title="No historical records found"
          description="No verified charging sessions or device events match the selected filter."
        />
      ) : (
        <>
          {durations.length > 0 && (
            <div className="card" style={{ marginBottom: 20 }}>
              <h2 className="card-title" style={{ marginBottom: 12 }}>Session Duration Chart</h2>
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
                  <th>Started</th>
                  <th>Device</th>
                  <th>Event</th>
                  <th>Trigger</th>
                  <th>Duration</th>
                  <th>Reported %</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((entry) => (
                  <HistoryItem key={entry.id} entry={entry} />
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
};

export const NotificationsPage: React.FC = () => {
  const { notifications, refreshNotifications } = useDashboard();
  const [prefs, setPrefs] = useState<NotificationPreferences | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    void webServices.notification.getPreferences().then((res) => {
      if (res.ok) setPrefs(res.data);
    });
  }, []);

  return (
    <div>
      <AppHeader
        title="Notifications"
        subtitle="Real-time charging alerts, connectivity transitions, and safety notifications."
        actions={
          notifications.length > 0 ? (
            <div style={{ display: 'flex', gap: 8 }}>
              <AppButton
                variant="outline"
                size="sm"
                onClick={async () => {
                  const res = await webServices.notification.markAllRead?.();
                  if (res?.ok) await refreshNotifications();
                }}
              >
                Mark All Read
              </AppButton>
              <AppButton
                variant="outline"
                size="sm"
                onClick={async () => {
                  const res = await webServices.notification.clearAll();
                  if (res.ok) await refreshNotifications();
                }}
              >
                Clear All
              </AppButton>
            </div>
          ) : undefined
        }
      />

      {notifications.length === 0 ? (
        <EmptyState
          title="No notifications"
          description="Target percentage alerts, safety cutoffs, and device connectivity updates will appear here."
        />
      ) : (
        <div style={{ display: 'grid', gap: 12, marginBottom: 24 }}>
          {notifications.map((n) => (
            <NotificationItem
              key={n.id}
              item={n}
              onMarkRead={async (id) => {
                const res = await webServices.notification.markRead(id);
                if (res.ok) await refreshNotifications();
              }}
            />
          ))}
        </div>
      )}

      {prefs && (
        <div className="card" style={{ marginTop: 20 }}>
          <h2 className="card-title" style={{ marginBottom: 10 }}>Notification Preferences</h2>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 }}>
            <input
              type="checkbox"
              checked={prefs.pushEnabled}
              onChange={(e) => setPrefs({ ...prefs, pushEnabled: e.target.checked })}
            />
            Mobile Push Notifications
          </label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 14 }}>
            <input
              type="checkbox"
              checked={prefs.emailAlertsEnabled}
              onChange={(e) => setPrefs({ ...prefs, emailAlertsEnabled: e.target.checked })}
            />
            Security &amp; Fault Email Alerts
          </label>
          {feedback && <p style={{ fontSize: 13, color: 'var(--info)' }}>{feedback}</p>}
          <AppButton
            size="sm"
            onClick={async () => {
              const res = await webServices.notification.updatePreferences(prefs);
              setFeedback(res.ok ? 'Preferences saved.' : res.error.message);
            }}
          >
            Save Preferences
          </AppButton>
        </div>
      )}
    </div>
  );
};

export const ProfilePage: React.FC = () => {
  const { user, refreshProfile } = useAuth();
  const { theme, setTheme } = useTheme();
  const [fullName, setFullName] = useState(user?.fullName ?? '');
  const [timezone, setTimezone] = useState(
    user?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone
  );
  const [feedback, setFeedback] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const res = await webServices.user.updateProfile({ fullName, timezone });
    setSaving(false);
    if (res.ok) {
      await refreshProfile();
      setFeedback('Profile updated.');
    } else {
      setFeedback(res.error.message);
    }
  };

  return (
    <div>
      <AppHeader title="Account Profile" subtitle="Manage your personal information and theme preferences." />
      <div className="grid-2">
        <form className="card" onSubmit={handleSave}>
          <AppInput label="Email" value={user?.email ?? ''} disabled />
          <AppInput label="Full Name" value={fullName} onChange={(e) => setFullName(e.target.value)} required />
          <AppInput label="Timezone" value={timezone} onChange={(e) => setTimezone(e.target.value)} required />
          {feedback && <p style={{ fontSize: 13, color: 'var(--info)' }}>{feedback}</p>}
          <AppButton type="submit" loading={saving}>Save Profile</AppButton>
        </form>

        <div className="card">
          <h2 className="card-title" style={{ marginBottom: 12 }}>Appearance</h2>
          <div style={{ display: 'flex', gap: 10 }}>
            <AppButton
              variant={theme === 'light' ? 'primary' : 'outline'}
              onClick={() => setTheme('light')}
            >
              Light Theme
            </AppButton>
            <AppButton
              variant={theme === 'dark' ? 'primary' : 'outline'}
              onClick={() => setTheme('dark')}
            >
              Dark Theme
            </AppButton>
          </div>
        </div>
      </div>
    </div>
  );
};

export const SecurityPage: React.FC = () => {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [sessions, setSessions] = useState<SecuritySessionInfo[]>([]);

  useEffect(() => {
    void webServices.user.getSessions().then((res) => {
      if (res.ok) setSessions(res.data);
    });
  }, []);

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      setFeedback('New password must be at least 8 characters.');
      return;
    }
    const res = await webServices.user.changePassword({ currentPassword, newPassword });
    setFeedback(res.ok ? res.data.message : res.error.message);
  };

  return (
    <div>
      <AppHeader title="Security Settings" subtitle="Password updates and active session governance." />
      <div className="grid-2">
        <form className="card" onSubmit={handlePasswordChange}>
          <h2 className="card-title" style={{ marginBottom: 12 }}>Change Password</h2>
          <AppInput
            label="Current Password"
            type="password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            required
          />
          <AppInput
            label="New Password"
            type="password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            required
          />
          {feedback && <p style={{ fontSize: 13, color: 'var(--info)' }}>{feedback}</p>}
          <AppButton type="submit">Update Password</AppButton>
        </form>

        <div className="card">
          <h2 className="card-title" style={{ marginBottom: 12 }}>Active Sessions</h2>
          {sessions.length === 0 ? (
            <p style={{ fontSize: 14, color: 'var(--text-muted)' }}>
              Session list will appear once connected to the authenticated backend.
            </p>
          ) : (
            sessions.map((s) => (
              <div
                key={s.id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  padding: '10px 0',
                  borderBottom: '1px solid var(--border)',
                }}
              >
                <div>
                  <strong>{s.deviceLabel}</strong>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    {s.platform} • Last active {new Date(s.lastActiveAt).toLocaleString()}
                  </div>
                </div>
                {!s.current && (
                  <AppButton
                    variant="outline"
                    size="sm"
                    onClick={async () => {
                      const res = await webServices.user.revokeSession(s.id);
                      if (res.ok) setSessions((prev) => prev.filter((x) => x.id !== s.id));
                    }}
                  >
                    Revoke
                  </AppButton>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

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
