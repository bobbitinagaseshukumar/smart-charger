import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle2,
  History,
  Settings,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import type {
  AdminEmailMonitoringResponse,
  AppNotification,
  CriticalAlertItem,
  EmailDeliveryLogEntry,
  NotificationDetailBundle,
  NotificationFilterTab,
  NotificationHistoryItem,
  NotificationPreferences,
  TestEmailResponse,
} from '@smart-switch/shared-types';
import {
  AppButton,
  AppHeader,
  AppInput,
  AppLoader,
  ConfirmationDialog,
  EmptyState,
  ErrorState,
  NotificationItem,
} from '../../components';
import { useDashboard } from '../../context/DashboardContext';
import { webServices } from '../../services/webServices';

const FILTER_TABS: { id: NotificationFilterTab; label: string }[] = [
  { id: 'ALL', label: 'All' },
  { id: 'UNREAD', label: 'Unread' },
  { id: 'READ', label: 'Read' },
  { id: 'CHARGING', label: 'Charging' },
  { id: 'DEVICE', label: 'Devices' },
  { id: 'WARNING', label: 'Warnings' },
  { id: 'CRITICAL', label: 'Critical Alerts' },
  { id: 'SECURITY', label: 'Security' },
  { id: 'SUCCESS', label: 'Success' },
];

export const NotificationCenterPage: React.FC = () => {
  const { devices, notifications: globalNotifications, refreshNotifications, activeCriticalAlertsCount } =
    useDashboard();
  const [filter, setFilter] = useState<NotificationFilterTab>('ALL');
  const [search, setSearch] = useState('');
  const [deviceId, setDeviceId] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<AppNotification[]>(globalNotifications);
  const [total, setTotal] = useState<number | null>(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  const limit = 20;

  const loadList = async () => {
    setLoading(true);
    setError(null);
    const res = await webServices.notification.listNotifications({
      page,
      limit,
      filter,
      search: search.trim() || undefined,
      deviceId: deviceId || undefined,
      from: fromDate ? new Date(`${fromDate}T00:00:00.000Z`).toISOString() : undefined,
      to: toDate ? new Date(`${toDate}T23:59:59.999Z`).toISOString() : undefined,
    });
    setLoading(false);
    if (res.ok) {
      setItems(res.data.items);
      setTotal(res.data.total ?? null);
      setUnreadCount(res.data.unreadCount);
    } else {
      setError(res.error.message);
    }
  };

  useEffect(() => {
    void loadList();
  }, [filter, deviceId, page, fromDate, toDate]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const totalPages = total ? Math.max(1, Math.ceil(total / limit)) : 1;

  return (
    <div>
      <AppHeader
        title="Notification Center"
        subtitle={`Real-time charging, device, safety, and security alerts (${unreadCount} unread).`}
        actions={
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <Link to="/app/alerts" className="btn btn-outline btn-sm">
              <ShieldAlert size={14} /> Critical Alerts
              {activeCriticalAlertsCount > 0 ? ` (${activeCriticalAlertsCount})` : ''}
            </Link>
            <Link to="/app/notifications/history" className="btn btn-outline btn-sm">
              <History size={14} /> Delivery History
            </Link>
            <Link to="/app/notifications/settings" className="btn btn-outline btn-sm">
              <Settings size={14} /> Settings
            </Link>
          </div>
        }
      />

      <div className="card" style={{ marginBottom: 18, display: 'grid', gap: 14 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {FILTER_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={`btn btn-sm ${filter === tab.id ? 'btn-primary' : 'btn-outline'}`}
              onClick={() => {
                setPage(1);
                setFilter(tab.id);
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            void loadList();
          }}
          style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'flex-end' }}
        >
          <div style={{ flex: '1 1 220px' }}>
            <AppInput
              label="Search Title, Message, or Device"
              placeholder="Search notifications..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="field" style={{ minWidth: 170 }}>
            <label htmlFor="notif-device-filter" className="field-label">
              Device
            </label>
            <select
              id="notif-device-filter"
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
          <AppInput
            label="From Date"
            type="date"
            value={fromDate}
            onChange={(e) => {
              setPage(1);
              setFromDate(e.target.value);
            }}
          />
          <AppInput
            label="To Date"
            type="date"
            value={toDate}
            onChange={(e) => {
              setPage(1);
              setToDate(e.target.value);
            }}
          />
          <AppButton type="submit" size="sm">
            Search
          </AppButton>
        </form>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <AppButton
            size="sm"
            variant="outline"
            disabled={items.length === 0}
            onClick={async () => {
              const res = await webServices.notification.markAllRead();
              if (res.ok) {
                await Promise.all([loadList(), refreshNotifications()]);
              }
            }}
          >
            Mark All Read
          </AppButton>
          {selectedIds.length > 0 && (
            <AppButton
              size="sm"
              variant="danger"
              icon={<Trash2 size={14} />}
              onClick={async () => {
                const res = await webServices.notification.bulkDelete(selectedIds);
                if (res.ok) {
                  setSelectedIds([]);
                  await Promise.all([loadList(), refreshNotifications()]);
                }
              }}
            >
              Delete Selected ({selectedIds.length})
            </AppButton>
          )}
          <AppButton
            size="sm"
            variant="ghost"
            disabled={items.length === 0}
            onClick={() => setConfirmClearOpen(true)}
          >
            Clear All
          </AppButton>
        </div>
      </div>

      {loading ? (
        <AppLoader label="Loading notifications..." />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void loadList()} />
      ) : items.length === 0 ? (
        <EmptyState
          title="No notifications found"
          description="No verified alerts or activity notifications match your active filters."
        />
      ) : (
        <div style={{ display: 'grid', gap: 12 }}>
          {items.map((n) => (
            <NotificationItem
              key={n.id}
              item={n}
              selected={selectedIds.includes(n.id)}
              onToggleSelect={toggleSelect}
              onMarkRead={async (id) => {
                const res = await webServices.notification.markRead(id);
                if (res.ok) await Promise.all([loadList(), refreshNotifications()]);
              }}
              onMarkUnread={async (id) => {
                const res = await webServices.notification.markUnread(id);
                if (res.ok) await Promise.all([loadList(), refreshNotifications()]);
              }}
              onDelete={async (id) => {
                const res = await webServices.notification.deleteNotification(id);
                if (res.ok) {
                  setSelectedIds((prev) => prev.filter((x) => x !== id));
                  await Promise.all([loadList(), refreshNotifications()]);
                }
              }}
            />
          ))}

          {totalPages > 1 && (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 }}>
              <AppButton
                size="sm"
                variant="outline"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </AppButton>
              <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                Page {page} of {totalPages}
              </span>
              <AppButton
                size="sm"
                variant="outline"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </AppButton>
            </div>
          )}
        </div>
      )}

      <ConfirmationDialog
        open={confirmClearOpen}
        title="Clear All Inbox Notifications?"
        message="This removes notifications from your inbox. Mandatory security audit logs and email delivery records are preserved separately."
        confirmLabel="Clear Inbox"
        onConfirm={async () => {
          setConfirmClearOpen(false);
          const res = await webServices.notification.clearAll();
          if (res.ok) {
            setSelectedIds([]);
            await Promise.all([loadList(), refreshNotifications()]);
          }
        }}
        onCancel={() => setConfirmClearOpen(false)}
      />
    </div>
  );
};

export const NotificationDetailPage: React.FC = () => {
  const { notificationId } = useParams<{ notificationId: string }>();
  const navigate = useNavigate();
  const { refreshNotifications } = useDashboard();
  const [detail, setDetail] = useState<NotificationDetailBundle | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDetail = async () => {
    if (!notificationId) return;
    setLoading(true);
    setError(null);
    const res = await webServices.notification.getNotificationDetail(notificationId);
    setLoading(false);
    if (res.ok) {
      setDetail(res.data);
    } else {
      setError(res.error.message);
    }
  };

  useEffect(() => {
    void loadDetail();
  }, [notificationId]);

  if (loading) return <AppLoader label="Loading notification details..." />;
  if (error || !detail) {
    return <ErrorState message={error ?? 'Notification not found.'} onRetry={() => void loadDetail()} />;
  }

  const { notification, device, latestTelemetry, recommendedAction, deliveryAttempts, relatedActivity } =
    detail;

  return (
    <div>
      <AppHeader
        title={notification.title}
        subtitle={`Notification ID: ${notification.id}`}
        actions={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Link to="/app/notifications" className="btn btn-outline btn-sm">
              <ArrowLeft size={14} /> Back to Inbox
            </Link>
            {!notification.isRead ? (
              <AppButton
                size="sm"
                variant="outline"
                onClick={async () => {
                  const res = await webServices.notification.markRead(notification.id);
                  if (res.ok) await Promise.all([loadDetail(), refreshNotifications()]);
                }}
              >
                Mark Read
              </AppButton>
            ) : (
              <AppButton
                size="sm"
                variant="outline"
                onClick={async () => {
                  const res = await webServices.notification.markUnread(notification.id);
                  if (res.ok) await Promise.all([loadDetail(), refreshNotifications()]);
                }}
              >
                Mark Unread
              </AppButton>
            )}
            <AppButton
              size="sm"
              variant="danger"
              onClick={async () => {
                const res = await webServices.notification.deleteNotification(notification.id);
                if (res.ok) {
                  await refreshNotifications();
                  navigate('/app/notifications');
                }
              }}
            >
              Delete
            </AppButton>
          </div>
        }
      />

      <div className="grid-2" style={{ gap: 20 }}>
        <div className="card">
          <h2 className="card-title" style={{ marginBottom: 10 }}>Event Summary</h2>
          <p style={{ fontSize: 14, color: 'var(--text-secondary)', marginBottom: 14 }}>
            {notification.body}
          </p>
          <div style={{ display: 'grid', gap: 8, fontSize: 13 }}>
            <div>Category: <strong>{notification.category}</strong></div>
            <div>Priority: <strong>{notification.priority ?? 'INFO'}</strong> • Severity: <strong>{notification.severity ?? 'info'}</strong></div>
            <div>Type: <code>{notification.notificationType ?? 'event'}</code></div>
            <div>Occurred At: <strong>{new Date(notification.createdAt).toLocaleString()}</strong></div>
            <div>
              Status:{' '}
              <strong>
                {notification.isRead
                  ? `Read (${notification.readAt ? new Date(notification.readAt).toLocaleString() : 'Yes'})`
                  : 'Unread'}
              </strong>
            </div>
          </div>

          <div
            style={{
              marginTop: 18,
              padding: 12,
              borderRadius: 10,
              background: 'var(--accent-soft)',
            }}
          >
            <strong style={{ fontSize: 13 }}>Recommended Action</strong>
            <p style={{ fontSize: 13, margin: '4px 0 10px' }}>{recommendedAction.description}</p>
            <Link to={recommendedAction.route} className="btn btn-primary btn-sm">
              {recommendedAction.label}
            </Link>
          </div>
        </div>

        <div className="card">
          <h2 className="card-title" style={{ marginBottom: 10 }}>Device &amp; Telemetry Context</h2>
          {device ? (
            <div style={{ display: 'grid', gap: 8, fontSize: 13, marginBottom: 16 }}>
              <div>Device: <strong>{device.name}</strong> (<code>{device.publicDeviceId}</code>)</div>
              <div>
                Reported Hardware State: <strong>{device.relayState}</strong> •{' '}
                {device.isOnline ? 'Online' : 'Offline'}
              </div>
              <div>Firmware: <strong>{device.firmwareVersion ?? 'Not reported'}</strong></div>
              <div>
                Last Seen:{' '}
                <strong>{device.lastSeenAt ? new Date(device.lastSeenAt).toLocaleString() : 'Never'}</strong>
              </div>
              <div>
                Target Device Battery Telemetry:{' '}
                <strong>
                  {latestTelemetry?.batteryPercentage !== null &&
                  latestTelemetry?.batteryPercentage !== undefined
                    ? `${latestTelemetry.batteryPercentage}% (${latestTelemetry.isStale ? 'Stale' : 'Fresh'})`
                    : 'Unavailable'}
                </strong>
              </div>
            </div>
          ) : (
            <p style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 16 }}>
              Account-level notification (no hardware device attached).
            </p>
          )}

          <h3 style={{ fontSize: 14, fontWeight: 700, marginBottom: 8 }}>Delivery Attempts</h3>
          {deliveryAttempts.length === 0 ? (
            <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>No external delivery attempts logged.</p>
          ) : (
            <div style={{ display: 'grid', gap: 8 }}>
              {deliveryAttempts.map((a) => (
                <div key={a.id} style={{ fontSize: 12, padding: 8, border: '1px solid var(--border)', borderRadius: 8 }}>
                  <strong>{a.channel.toUpperCase()}</strong> • Status: <code>{a.status}</code>
                  {a.providerMessageId ? ` • ID: ${a.providerMessageId}` : ''}
                  {a.errorMessage ? <div style={{ color: 'var(--danger)' }}>{a.errorMessage}</div> : null}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {relatedActivity.length > 0 && (
        <div className="card" style={{ marginTop: 20 }}>
          <h2 className="card-title" style={{ marginBottom: 10 }}>Related Device Activity</h2>
          <div style={{ display: 'grid', gap: 8 }}>
            {relatedActivity.map((act) => (
              <div key={act.id} style={{ fontSize: 13, borderBottom: '1px solid var(--border)', paddingBottom: 6 }}>
                <strong>{act.eventType}</strong> — {act.summary}{' '}
                <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>
                  ({new Date(act.occurredAt).toLocaleString()})
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export const CriticalAlertsPage: React.FC = () => {
  const { refreshCriticalAlerts } = useDashboard();
  const [statusFilter, setStatusFilter] = useState<'ACTIVE' | 'RECOVERED' | 'ALL'>('ACTIVE');
  const [alerts, setAlerts] = useState<CriticalAlertItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadAlerts = async () => {
    setLoading(true);
    const res = await webServices.notification.listCriticalAlerts(
      statusFilter === 'ALL' ? undefined : { status: statusFilter }
    );
    setLoading(false);
    if (res.ok) setAlerts(res.data);
  };

  useEffect(() => {
    void loadAlerts();
  }, [statusFilter]);

  return (
    <div>
      <AppHeader
        title="Critical Safety Alerts"
        subtitle="Hardware fault monitoring, safety lock states, and verified recovery history."
        actions={
          <Link to="/app/notifications" className="btn btn-outline btn-sm">
            Back to Notification Center
          </Link>
        }
      />

      <div
        className="card"
        style={{
          marginBottom: 18,
          borderColor: 'var(--warning)',
          background: 'var(--warning-soft)',
          color: 'var(--text-primary)',
          fontSize: 13,
        }}
      >
        <strong>Safety Lock Guarantee:</strong> Acknowledging a critical alert records your review
        only. Physical hardware faults and safety locks remain active and charging stays disabled
        until the controller confirms verified hardware recovery.
      </div>

      <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
        {(['ACTIVE', 'RECOVERED', 'ALL'] as const).map((st) => (
          <button
            key={st}
            type="button"
            className={`btn btn-sm ${statusFilter === st ? 'btn-primary' : 'btn-outline'}`}
            onClick={() => setStatusFilter(st)}
          >
            {st === 'ACTIVE' ? 'Active Alerts' : st === 'RECOVERED' ? 'Resolved / Recovered' : 'All'}
          </button>
        ))}
      </div>

      {feedback && <p style={{ fontSize: 13, color: 'var(--info)', marginBottom: 12 }}>{feedback}</p>}

      {loading ? (
        <AppLoader label="Loading critical safety alerts..." />
      ) : alerts.length === 0 ? (
        <EmptyState
          title="No critical safety alerts"
          description="No hardware fault events match the selected filter."
        />
      ) : (
        <div style={{ display: 'grid', gap: 12 }}>
          {alerts.map((alert) => (
            <div
              key={alert.id}
              className="card"
              style={{
                borderColor: alert.status === 'ACTIVE' ? 'var(--danger)' : 'var(--border)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
                <div>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    <ShieldAlert size={16} color={alert.status === 'ACTIVE' ? 'var(--danger)' : 'var(--success)'} />
                    <strong>{alert.deviceName}</strong>
                    <code>{alert.faultCode}</code>
                    <span className={`badge ${alert.status === 'ACTIVE' ? 'badge-danger' : 'badge-success'}`}>
                      {alert.status}
                    </span>
                    {alert.acknowledgedAt && (
                      <span className="badge badge-info">
                        <CheckCircle2 size={12} /> Acknowledged
                      </span>
                    )}
                  </div>
                  <p style={{ margin: '6px 0', fontSize: 14, color: 'var(--text-secondary)' }}>
                    {alert.description}
                  </p>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', display: 'grid', gap: 3 }}>
                    <div>Controller Safety State: <strong>{alert.controllerSafetyState}</strong></div>
                    <div>
                      First Occurrence: {new Date(alert.detectedAt).toLocaleString()} • Latest:{' '}
                      {new Date(alert.latestOccurrenceAt).toLocaleString()} (Count: {alert.occurrenceCount})
                    </div>
                    {alert.recoveredAt && (
                      <div>Verified Controller Recovery: {new Date(alert.recoveredAt).toLocaleString()}</div>
                    )}
                    {alert.acknowledgedAt && (
                      <div>Acknowledged At: {new Date(alert.acknowledgedAt).toLocaleString()}</div>
                    )}
                  </div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'flex-end' }}>
                  {alert.status === 'ACTIVE' && !alert.acknowledgedAt && (
                    <AppButton
                      size="sm"
                      variant="outline"
                      onClick={async () => {
                        const res = await webServices.notification.acknowledgeCriticalAlert(alert.id);
                        if (res.ok) {
                          setFeedback(`Acknowledged fault ${alert.faultCode}. Hardware safety protections remain active until controller recovery.`);
                          await Promise.all([loadAlerts(), refreshCriticalAlerts()]);
                        } else {
                          setFeedback(res.error.message);
                        }
                      }}
                    >
                      Acknowledge Alert
                    </AppButton>
                  )}
                  <Link to={`/app/devices/${encodeURIComponent(alert.deviceId)}/safety`} className="btn btn-outline btn-sm">
                    Safety &amp; Recovery
                  </Link>
                  <Link to={`/app/devices/${encodeURIComponent(alert.deviceId)}`} className="btn btn-ghost btn-sm">
                    Inspect Device
                  </Link>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const NotificationHistoryPage: React.FC = () => {
  const [channel, setChannel] = useState('');
  const [status, setStatus] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [items, setItems] = useState<NotificationHistoryItem[]>([]);
  const [loading, setLoading] = useState(true);

  const loadHistory = async () => {
    setLoading(true);
    const res = await webServices.notification.listNotificationHistory({
      limit: 50,
      channel: channel || undefined,
      status: status || undefined,
      from: fromDate ? new Date(`${fromDate}T00:00:00.000Z`).toISOString() : undefined,
      to: toDate ? new Date(`${toDate}T23:59:59.999Z`).toISOString() : undefined,
    });
    setLoading(false);
    if (res.ok) setItems(res.data.items);
  };

  useEffect(() => {
    void loadHistory();
  }, [channel, status, fromDate, toDate]);

  return (
    <div>
      <AppHeader
        title="Notification Delivery & Audit History"
        subtitle="Track notification delivery attempts across in-app, push, and Brevo email channels."
        actions={
          <Link to="/app/notifications" className="btn btn-outline btn-sm">
            Back to Notification Center
          </Link>
        }
      />

      <div className="card" style={{ marginBottom: 18, display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-end' }}>
        <div className="field">
          <label htmlFor="hist-channel" className="field-label">Channel</label>
          <select id="hist-channel" className="select" value={channel} onChange={(e) => setChannel(e.target.value)}>
            <option value="">All Channels</option>
            <option value="in_app">In-App WebSocket</option>
            <option value="email">Brevo Email</option>
            <option value="push">Mobile Push</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="hist-status" className="field-label">Delivery Status</label>
          <select id="hist-status" className="select" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All Statuses</option>
            <option value="SENT">SENT</option>
            <option value="ACCEPTED_BY_BREVO">ACCEPTED_BY_BREVO</option>
            <option value="DELIVERED">DELIVERED</option>
            <option value="BOUNCED">BOUNCED</option>
            <option value="FAILED">FAILED</option>
            <option value="SUPPRESSED_COOLDOWN">SUPPRESSED_COOLDOWN</option>
            <option value="SKIPPED_PREFERENCE">SKIPPED_PREFERENCE</option>
          </select>
        </div>
        <AppInput label="From" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
        <AppInput label="To" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
      </div>

      {loading ? (
        <AppLoader label="Loading notification delivery audit..." />
      ) : items.length === 0 ? (
        <EmptyState
          title="No delivery history found"
          description="Notification delivery attempts across in-app, push, and Brevo appear here."
        />
      ) : (
        <div className="card table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Time</th>
                <th>Event ID</th>
                <th>Type</th>
                <th>Device</th>
                <th>Channel</th>
                <th>Read Status</th>
                <th>Delivery Status</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id}>
                  <td style={{ fontSize: 12 }}>{new Date(item.createdAt).toLocaleString()}</td>
                  <td><code>{item.eventId.slice(0, 18)}</code></td>
                  <td>{item.notificationType}</td>
                  <td>{item.deviceName ?? 'Account / System'}</td>
                  <td><code>{item.channel}</code></td>
                  <td>{item.isRead === null ? 'Inbox deleted' : item.isRead ? 'Read' : 'Unread'}</td>
                  <td>
                    <code>{item.deliveryStatus}</code>
                    {item.failureReason && (
                      <div style={{ fontSize: 11, color: 'var(--danger)' }}>{item.failureReason}</div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export const NotificationSettingsPage: React.FC = () => {
  const { devices } = useDashboard();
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
    if (res.ok) setAdminMonitoring(res.data);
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
        [deviceId]: { ...existing, [key]: value },
      },
    });
  };

  return (
    <div>
      <AppHeader
        title="Notification Settings"
        subtitle="Configure in-app, push, Brevo email preferences, per-device rules, and summaries."
        actions={
          <Link to="/app/notifications" className="btn btn-outline btn-sm">
            Back to Notification Center
          </Link>
        }
      />

      {!prefs ? (
        <AppLoader label="Loading notification preferences..." />
      ) : (
        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
            <div>
              <h2 className="card-title" style={{ marginBottom: 4 }}>Channels &amp; Category Preferences</h2>
              <p style={{ fontSize: 13, color: 'var(--text-muted)', margin: 0 }}>
                Mandatory critical hardware safety faults and essential security alerts cannot be silenced.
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
                checked={prefs.inAppEnabled ?? true}
                onChange={(e) => setPrefs({ ...prefs, inAppEnabled: e.target.checked })}
              />
              In-App Realtime Notifications
            </label>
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
              Enable Email Notifications (Brevo)
            </label>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', paddingLeft: 20 }}>
              <input
                type="checkbox"
                checked={prefs.chargingUpdatesEnabled ?? true}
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
              Charging &amp; Threshold Notifications
            </label>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', paddingLeft: 20 }}>
              <input
                type="checkbox"
                checked={prefs.automationUpdatesEnabled ?? true}
                onChange={(e) =>
                  setPrefs({
                    ...prefs,
                    automationUpdatesEnabled: e.target.checked,
                    categories: {
                      ...prefs.categories,
                      SCHEDULE_STARTED: e.target.checked,
                      SCHEDULE_COMPLETED: e.target.checked,
                    },
                  })
                }
              />
              Schedule &amp; Timer Notifications
            </label>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', paddingLeft: 20 }}>
              <input
                type="checkbox"
                checked={prefs.deviceConnectivityEnabled ?? true}
                onChange={(e) =>
                  setPrefs({
                    ...prefs,
                    deviceConnectivityEnabled: e.target.checked,
                    categories: {
                      ...prefs.categories,
                      DEVICE_DISCONNECTED: e.target.checked,
                      DEVICE_RECONNECTED: e.target.checked,
                      PAIRING_COMPLETED: e.target.checked,
                    },
                  })
                }
              />
              Device Connectivity Notifications
            </label>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', paddingLeft: 20 }}>
              <input
                type="checkbox"
                checked={prefs.warningEmails ?? true}
                onChange={(e) => setPrefs({ ...prefs, warningEmails: e.target.checked })}
              />
              Warning Notifications
            </label>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', paddingLeft: 20 }}>
              <input
                type="checkbox"
                checked={prefs.accountSecurityEmails ?? true}
                onChange={(e) => setPrefs({ ...prefs, accountSecurityEmails: e.target.checked })}
              />
              Security Notifications
            </label>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', paddingLeft: 20 }}>
              <input
                type="checkbox"
                checked={prefs.dailySummaryEnabled ?? false}
                onChange={(e) => setPrefs({ ...prefs, dailySummaryEnabled: e.target.checked })}
              />
              Daily Summaries
            </label>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', paddingLeft: 20 }}>
              <input
                type="checkbox"
                checked={prefs.monthlySummaryEnabled ?? true}
                onChange={(e) => setPrefs({ ...prefs, monthlySummaryEnabled: e.target.checked })}
              />
              Monthly Reports
            </label>
          </div>

          {devices.length > 0 && (
            <div style={{ marginTop: 14, marginBottom: 16 }}>
              <h3 style={{ fontSize: 14, fontWeight: 700, marginBottom: 8 }}>Per-Device Notification Rules</h3>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Device</th>
                      <th>Emails Enabled</th>
                      <th>Charging Activity</th>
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
                setFeedback(res.ok ? 'Notification preferences saved.' : res.error.message);
              }}
            >
              Save Preferences
            </AppButton>
            <AppButton
              variant="outline"
              size="sm"
              onClick={async () => {
                const res = await webServices.notification.triggerSummaryEmail({ period: 'monthly' });
                setFeedback(res.ok ? 'Monthly summary triggered.' : res.error.message);
                void loadDeliveryLogs();
              }}
            >
              Send Monthly Report Now
            </AppButton>
          </div>
        </div>
      )}

      {emailLogs.length > 0 && (
        <div className="card" style={{ marginTop: 20 }}>
          <h2 className="card-title" style={{ marginBottom: 12 }}>Recent Brevo Email Deliveries</h2>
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
                    <td><code>{log.status}</code></td>
                    <td style={{ fontSize: 12 }}><code>{log.provider_message_id ?? '—'}</code></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {adminMonitoring && (
        <div className="card" style={{ marginTop: 20 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <h2 className="card-title">Admin Email Delivery Monitoring (Brevo)</h2>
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
          <div style={{ fontSize: 13 }}>
            Attempted: {adminMonitoring.metrics.totalAttempted} • Accepted:{' '}
            {adminMonitoring.metrics.acceptedByBrevo} • Delivered:{' '}
            {adminMonitoring.metrics.deliveredConfirmed} • Bounced: {adminMonitoring.metrics.bounced}
          </div>
        </div>
      )}
    </div>
  );
};
