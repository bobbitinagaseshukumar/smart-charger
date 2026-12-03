import React, { useEffect, useState } from 'react';
import type {
  AdminEmailMonitoringResponse,
  ChargingHistoryEntry,
  EmailDeliveryLogEntry,
  HistoryFilterParams,
  NotificationPreferences,
  SecuritySessionInfo,
  TestEmailResponse,
} from '@smart-switch/shared-types';
import { evaluatePasswordPolicy } from '@smart-switch/shared-types';
import { PasswordStrengthMeter } from '../public/AuthPages';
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
  const { devices, notifications, refreshNotifications } = useDashboard();
  const [prefs, setPrefs] = useState<NotificationPreferences | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [testingEmail, setTestingEmail] = useState(false);
  const [testResult, setTestResult] = useState<TestEmailResponse | null>(null);
  const [testError, setTestError] = useState<string | null>(null);
  const [emailLogs, setEmailLogs] = useState<EmailDeliveryLogEntry[]>([]);
  const [adminMonitoring, setAdminMonitoring] = useState<AdminEmailMonitoringResponse | null>(null);
  const [retryingAdmin, setRetryingAdmin] = useState(false);

  const loadDeliveryLogs = async () => {
    const res = await webServices.notification.listEmailDeliveries();
    if (res.ok) setEmailLogs(res.data.items);
  };

  const loadAdminMonitoring = async () => {
    const res = await webServices.notification.getAdminEmailMonitoring();
    if (res.ok) {
      setAdminMonitoring(res.data);
    }
  };

  useEffect(() => {
    void webServices.notification.getPreferences().then((res) => {
      if (res.ok) setPrefs(res.data);
    });
    void loadDeliveryLogs();
    void loadAdminMonitoring();
  }, []);

  const updateDevicePref = (
    deviceId: string,
    key: 'email_enabled' | 'charging_events' | 'warning_emails',
    value: boolean
  ) => {
    if (!prefs) return;
    const currentMap = prefs.devicePreferences ?? {};
    const existing = currentMap[deviceId] ?? {};
    setPrefs({
      ...prefs,
      devicePreferences: {
        ...currentMap,
        [deviceId]: {
          ...existing,
          [key]: value,
        },
      },
    });
  };

  return (
    <div>
      <AppHeader
        title="Notifications & Email Alerts"
        subtitle="Real-time charging alerts, connectivity transitions, Brevo email settings, and delivery tracking."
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
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
            <div>
              <h2 className="card-title" style={{ marginBottom: 4 }}>Email Notification Settings (Brevo)</h2>
              <p style={{ fontSize: 13, color: 'var(--text-muted)', margin: 0 }}>
                Mandatory critical hardware safety faults and essential security notices remain active to protect your account and hardware.
              </p>
            </div>
            <AppButton
              variant="outline"
              size="sm"
              loading={testingEmail}
              onClick={async () => {
                setTestingEmail(true);
                setTestResult(null);
                setTestError(null);
                const res = await webServices.notification.sendTestEmail();
                setTestingEmail(false);
                if (res.ok) {
                  setTestResult(res.data);
                  void loadDeliveryLogs();
                } else {
                  setTestError(res.error.message);
                }
              }}
            >
              Send Test Email
            </AppButton>
          </div>

          {testResult && (
            <div style={{ padding: 12, borderRadius: 8, background: 'rgba(16, 185, 129, 0.12)', marginBottom: 14, fontSize: 13 }}>
              <strong>Brevo Result ({testResult.status}):</strong> Sent to {testResult.recipientEmail}.
              {testResult.providerMessageId && (
                <div>Provider Message ID: <code>{testResult.providerMessageId}</code></div>
              )}
              <div style={{ color: 'var(--text-muted)', marginTop: 4 }}>{testResult.note}</div>
            </div>
          )}

          {testError && (
            <div style={{ padding: 12, borderRadius: 8, background: 'rgba(239, 68, 68, 0.12)', color: 'var(--danger)', marginBottom: 14, fontSize: 13 }}>
              <strong>Test Email Failed:</strong> {testError}
            </div>
          )}

          <div style={{ display: 'grid', gap: 10, marginBottom: 16 }}>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input
                type="checkbox"
                checked={prefs.pushEnabled}
                onChange={(e) => setPrefs({ ...prefs, pushEnabled: e.target.checked })}
              />
              Mobile Push Notifications
            </label>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 600 }}>
              <input
                type="checkbox"
                checked={prefs.emailAlertsEnabled}
                onChange={(e) => setPrefs({ ...prefs, emailAlertsEnabled: e.target.checked })}
              />
              Enable Email Notifications
            </label>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', paddingLeft: 20 }}>
              <input
                type="checkbox"
                checked={prefs.informationalEmails ?? true}
                onChange={(e) => setPrefs({ ...prefs, informationalEmails: e.target.checked })}
              />
              Informational &amp; Recovery Emails
            </label>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', paddingLeft: 20 }}>
              <input
                type="checkbox"
                checked={prefs.chargingUpdatesEnabled ?? prefs.categories?.CHARGING_STARTED ?? true}
                onChange={(e) =>
                  setPrefs({
                    ...prefs,
                    chargingUpdatesEnabled: e.target.checked,
                    categories: {
                      ...prefs.categories,
                      CHARGING_STARTED: e.target.checked,
                      CHARGING_STOPPED: e.target.checked,
                      TARGET_REACHED: e.target.checked,
                    },
                  })
                }
              />
              Charging Updates (Confirmed Start / Stop / Target Reached)
            </label>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', paddingLeft: 20 }}>
              <input
                type="checkbox"
                checked={prefs.warningEmails ?? true}
                onChange={(e) => setPrefs({ ...prefs, warningEmails: e.target.checked })}
              />
              Operational &amp; Connectivity Warning Emails
            </label>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', paddingLeft: 20 }}>
              <input
                type="checkbox"
                checked={prefs.accountSecurityEmails ?? true}
                onChange={(e) => setPrefs({ ...prefs, accountSecurityEmails: e.target.checked })}
              />
              Account &amp; Security Login Notifications (Mandatory safety/security alerts always send)
            </label>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', paddingLeft: 20 }}>
              <input
                type="checkbox"
                checked={prefs.dailySummaryEnabled ?? false}
                onChange={(e) => setPrefs({ ...prefs, dailySummaryEnabled: e.target.checked })}
              />
              Daily Charging Activity Summary
            </label>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', paddingLeft: 20 }}>
              <input
                type="checkbox"
                checked={prefs.monthlySummaryEnabled ?? true}
                onChange={(e) => setPrefs({ ...prefs, monthlySummaryEnabled: e.target.checked })}
              />
              Monthly Charging Activity Report
            </label>
          </div>

          {devices.length > 0 && (
            <div style={{ marginTop: 14, marginBottom: 16 }}>
              <h3 style={{ fontSize: 14, fontWeight: 700, marginBottom: 8 }}>Per-Device Email Preferences</h3>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Device</th>
                      <th>Emails Enabled</th>
                      <th>Charging Updates</th>
                      <th>Warnings</th>
                    </tr>
                  </thead>
                  <tbody>
                    {devices.map((d) => {
                      const dp = prefs.devicePreferences?.[d.id] ?? {};
                      return (
                        <tr key={d.id}>
                          <td>{d.name}</td>
                          <td>
                            <input
                              type="checkbox"
                              checked={dp.email_enabled ?? true}
                              onChange={(e) => updateDevicePref(d.id, 'email_enabled', e.target.checked)}
                            />
                          </td>
                          <td>
                            <input
                              type="checkbox"
                              checked={dp.charging_events ?? true}
                              onChange={(e) => updateDevicePref(d.id, 'charging_events', e.target.checked)}
                            />
                          </td>
                          <td>
                            <input
                              type="checkbox"
                              checked={dp.warning_emails ?? true}
                              onChange={(e) => updateDevicePref(d.id, 'warning_emails', e.target.checked)}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {feedback && <p style={{ fontSize: 13, color: 'var(--info)', marginBottom: 10 }}>{feedback}</p>}
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <AppButton
              size="sm"
              loading={savingPrefs}
              onClick={async () => {
                setSavingPrefs(true);
                const res = await webServices.notification.updatePreferences(prefs);
                setSavingPrefs(false);
                setFeedback(res.ok ? 'Email notification preferences saved.' : res.error.message);
              }}
            >
              Save Preferences
            </AppButton>
            <AppButton
              variant="outline"
              size="sm"
              onClick={async () => {
                const res = await webServices.notification.triggerSummaryEmail({ period: 'monthly' });
                setFeedback(
                  res.ok
                    ? 'Monthly charging activity summary processed.'
                    : res.error.message
                );
                void loadDeliveryLogs();
              }}
            >
              Email Monthly Report Now
            </AppButton>
          </div>
        </div>
      )}

      {emailLogs.length > 0 && (
        <div className="card" style={{ marginTop: 20 }}>
          <h2 className="card-title" style={{ marginBottom: 12 }}>Recent Email Delivery Status</h2>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Subject</th>
                  <th>Status</th>
                  <th>Provider ID</th>
                </tr>
              </thead>
              <tbody>
                {emailLogs.slice(0, 15).map((log) => (
                  <tr key={log.id}>
                    <td style={{ fontSize: 12 }}>{new Date(log.created_at).toLocaleString()}</td>
                    <td>{log.subject ?? log.template_id ?? 'Email Notification'}</td>
                    <td>
                      <code>{log.status}</code>
                      {log.error_message && (
                        <div style={{ fontSize: 11, color: 'var(--danger)' }}>{log.error_message}</div>
                      )}
                    </td>
                    <td style={{ fontSize: 12 }}>
                      <code>{log.provider_message_id ?? '—'}</code>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {adminMonitoring && (
        <div className="card" style={{ marginTop: 20 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
            <div>
              <h2 className="card-title" style={{ marginBottom: 4 }}>Admin Email Delivery Monitoring (Brevo)</h2>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                Sender: {adminMonitoring.brevoStatus.senderEmail || 'Unconfigured'} (
                {adminMonitoring.brevoStatus.senderVerified === true
                  ? 'Verified Sender'
                  : adminMonitoring.brevoStatus.senderVerified === false
                  ? 'Unverified Sender'
                  : 'Status Unknown'}
                ) &bull; Webhook Auth:{' '}
                {adminMonitoring.brevoStatus.webhookSecretConfigured ? 'Configured' : 'Not Configured'}
              </div>
            </div>
            <AppButton
              size="sm"
              variant="outline"
              loading={retryingAdmin}
              onClick={async () => {
                setRetryingAdmin(true);
                await webServices.notification.retryFailedEmails();
                await loadAdminMonitoring();
                setRetryingAdmin(false);
              }}
            >
              Retry Pending Failures
            </AppButton>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(135px, 1fr))', gap: 10, marginBottom: 16 }}>
            <div style={{ padding: 10, border: '1px solid var(--border)', borderRadius: 8 }}>
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>Attempted</div>
              <strong style={{ fontSize: 18 }}>{adminMonitoring.metrics.totalAttempted}</strong>
            </div>
            <div style={{ padding: 10, border: '1px solid var(--border)', borderRadius: 8 }}>
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>Accepted by Brevo</div>
              <strong style={{ fontSize: 18 }}>{adminMonitoring.metrics.acceptedByBrevo}</strong>
            </div>
            <div style={{ padding: 10, border: '1px solid var(--border)', borderRadius: 8 }}>
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>Delivered (Webhook)</div>
              <strong style={{ fontSize: 18 }}>{adminMonitoring.metrics.deliveredConfirmed}</strong>
            </div>
            <div style={{ padding: 10, border: '1px solid var(--border)', borderRadius: 8 }}>
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>Bounced / Rejected</div>
              <strong style={{ fontSize: 18 }}>
                {adminMonitoring.metrics.bounced + adminMonitoring.metrics.rejected}
              </strong>
            </div>
            <div style={{ padding: 10, border: '1px solid var(--border)', borderRadius: 8 }}>
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>Failed / Retrying</div>
              <strong style={{ fontSize: 18 }}>
                {adminMonitoring.metrics.failed} ({adminMonitoring.metrics.pendingRetries} pending)
              </strong>
            </div>
            <div style={{ padding: 10, border: '1px solid var(--border)', borderRadius: 8 }}>
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>Critical Alerts Sent</div>
              <strong style={{ fontSize: 18 }}>{adminMonitoring.metrics.criticalAlertsSent}</strong>
            </div>
          </div>

          {adminMonitoring.recentErrors.length > 0 && (
            <div style={{ marginBottom: 14 }}>
              <h3 style={{ fontSize: 14, fontWeight: 700, marginBottom: 6 }}>Recent Delivery Errors</h3>
              {adminMonitoring.recentErrors.slice(0, 5).map((err) => (
                <div key={err.id} style={{ fontSize: 12, padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
                  <strong>[{err.status}]</strong> {err.recipientEmail ?? 'unknown'} &bull;{' '}
                  {err.errorMessage ?? 'Delivery failed'} ({new Date(err.createdAt).toLocaleString()})
                </div>
              ))}
            </div>
          )}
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
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; text: string } | null>(null);
  const [sessions, setSessions] = useState<SecuritySessionInfo[]>([]);

  useEffect(() => {
    void webServices.user.getSessions().then((res) => {
      if (res.ok) setSessions(res.data);
    });
  }, []);

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingPassword) return;
    setFeedback(null);

    if (!currentPassword) {
      setFeedback({ type: 'error', text: 'Please enter your current password.' });
      return;
    }
    const policy = evaluatePasswordPolicy(newPassword);
    if (!policy.valid) {
      setFeedback({ type: 'error', text: `New password requirements: ${policy.errors.join(', ')}.` });
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setFeedback({ type: 'error', text: 'New password and confirm password do not match.' });
      return;
    }

    setSavingPassword(true);
    const res = await webServices.auth.changePassword({
      currentPassword,
      newPassword,
      confirmPassword: confirmNewPassword,
    });
    setSavingPassword(false);

    if (res.ok) {
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setFeedback({ type: 'success', text: res.data.message });
    } else {
      setFeedback({ type: 'error', text: res.error.message });
    }
  };

  return (
    <div>
      <AppHeader title="Security Settings" subtitle="Password updates and active session governance." />
      <div className="grid-2">
        <form className="card" onSubmit={handlePasswordChange} noValidate>
          <h2 className="card-title" style={{ marginBottom: 12 }}>Change Password</h2>
          <AppInput
            label="Current Password"
            type="password"
            showPasswordToggle
            autoComplete="current-password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            required
          />
          <AppInput
            label="New Password"
            type="password"
            showPasswordToggle
            autoComplete="new-password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            required
          />
          {newPassword.length > 0 && <PasswordStrengthMeter password={newPassword} />}
          <AppInput
            label="Confirm New Password"
            type="password"
            showPasswordToggle
            autoComplete="new-password"
            value={confirmNewPassword}
            onChange={(e) => setConfirmNewPassword(e.target.value)}
            required
          />
          {feedback && (
            <p
              role={feedback.type === 'error' ? 'alert' : 'status'}
              style={{
                fontSize: 13,
                color: feedback.type === 'error' ? 'var(--danger)' : 'var(--success)',
                marginBottom: 12,
              }}
            >
              {feedback.text}
            </p>
          )}
          <AppButton type="submit" loading={savingPassword} disabled={savingPassword}>
            Update Password
          </AppButton>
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
