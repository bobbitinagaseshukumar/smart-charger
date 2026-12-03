import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type {
  AdminChargingActivityDto,
  AdminDeviceDetailDto,
  AdminDeviceSummaryDto,
  AdminUserDetailDto,
  AdminUserSummaryDto,
} from '@smart-switch/shared-types';
import {
  AppButton,
  AppHeader,
  AppInput,
  AppLoader,
  ConfirmationDialog,
  EmptyState,
  ErrorState,
} from '../../components';
import { useAdmin } from '../../context/AdminContext';
import { webServices } from '../../services/webServices';

export const AdminUsersPage: React.FC = () => {
  const { hasPermission } = useAdmin();
  const [searchParams] = useSearchParams();
  const [q, setQ] = useState(searchParams.get('q') ?? '');
  const [statusFilter, setStatusFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [users, setUsers] = useState<AdminUserSummaryDto[]>([]);
  const [selected, setSelected] = useState<AdminUserDetailDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionModal, setActionModal] = useState<{ type: 'suspend' | 'restore' | 'delete'; user: AdminUserSummaryDto } | null>(null);
  const [reason, setReason] = useState('');
  const [actionLoading, setActionLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    const res = await webServices.admin.listUsers({
      q: q || undefined,
      status: statusFilter || undefined,
      from: fromDate ? new Date(`${fromDate}T00:00:00Z`).toISOString() : undefined,
      to: toDate ? new Date(`${toDate}T23:59:59Z`).toISOString() : undefined,
      limit: 50,
    });
    setLoading(false);
    if (res.ok) setUsers(res.data.items);
    else setError(res.error.message);
  };

  useEffect(() => {
    void load();
  }, [statusFilter]);

  const inspectUser = async (userId: string) => {
    const res = await webServices.admin.getUserDetail(userId);
    if (res.ok) setSelected(res.data);
  };

  const executeAccountAction = async () => {
    if (!actionModal || reason.trim().length < 3) return;
    setActionLoading(true);
    if (actionModal.type === 'delete') {
      const delRes = await webServices.admin.deleteUser(actionModal.user.id, { reason: reason.trim() });
      setActionLoading(false);
      const deletedUserId = actionModal.user.id;
      setActionModal(null);
      setReason('');
      if (delRes.ok) {
        setNotice(`Account ${deletedUserId.slice(0, 8)} permanently deleted. Audit event logged.`);
        if (selected?.user.id === deletedUserId) setSelected(null);
        await load();
      } else {
        setNotice(delRes.error.message);
      }
      return;
    }

    const res =
      actionModal.type === 'suspend'
        ? await webServices.admin.suspendUser(actionModal.user.id, { reason: reason.trim(), notifyUser: true })
        : await webServices.admin.restoreUser(actionModal.user.id, { reason: reason.trim(), notifyUser: true });
    setActionLoading(false);
    setActionModal(null);
    setReason('');
    if (res.ok) {
      setNotice(`Account ${res.data.userId.slice(0, 8)} updated to ${res.data.accountStatus}. Audit event logged.`);
      await load();
      await inspectUser(res.data.userId);
    } else {
      setNotice(res.error.message);
    }
  };

  return (
    <div>
      <AppHeader title="User Management" subtitle="Inspect accounts, registered devices, audit trail, and verified suspension controls." />

      <div className="card" style={{ marginBottom: 16, display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <AppInput label="Search Email / User ID / Name" value={q} onChange={(e) => setQ(e.target.value)} />
        <div>
          <label htmlFor="user-status" className="field-label">Status</label>
          <select id="user-status" className="select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">All</option>
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
            <option value="pending_verification">Pending Verification</option>
          </select>
        </div>
        <AppInput label="Registered From" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
        <AppInput label="Registered To" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
        <AppButton size="sm" onClick={() => void load()}>Search</AppButton>
      </div>

      {notice && <div className="card" style={{ marginBottom: 14, fontSize: 13 }}>{notice}</div>}

      {loading ? (
        <AppLoader label="Loading users..." />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void load()} />
      ) : users.length === 0 ? (
        <EmptyState title="No users found" description="Try adjusting your search or status filter." />
      ) : (
        <div className="card table-wrap" style={{ marginBottom: 20 }}>
          <table className="table">
            <thead>
              <tr><th>User</th><th>Status</th><th>Devices</th><th>Open Tickets</th><th>Created</th><th>Actions</th></tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td>
                    <strong>{u.fullName}</strong>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{u.email ?? u.id}</div>
                  </td>
                  <td>{u.accountStatus}</td>
                  <td>{u.deviceCount}</td>
                  <td>{u.openSupportTickets}</td>
                  <td style={{ fontSize: 12 }}>{new Date(u.createdAt).toLocaleDateString()}</td>
                  <td style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <AppButton size="sm" variant="outline" onClick={() => void inspectUser(u.id)}>Inspect</AppButton>
                    {hasPermission('users:manage') && u.accountStatus !== 'suspended' && (
                      <AppButton size="sm" variant="danger" onClick={() => setActionModal({ type: 'suspend', user: u })}>Suspend</AppButton>
                    )}
                    {hasPermission('users:manage') && u.accountStatus === 'suspended' && (
                      <AppButton size="sm" variant="success" onClick={() => setActionModal({ type: 'restore', user: u })}>Restore</AppButton>
                    )}
                    {hasPermission('users:delete') && (
                      <AppButton size="sm" variant="danger" onClick={() => setActionModal({ type: 'delete', user: u })}>Delete</AppButton>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {selected && (
        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <h2 className="card-title" style={{ margin: 0 }}>Account Detail: {selected.user.email ?? selected.user.id}</h2>
            <AppButton size="sm" variant="ghost" onClick={() => setSelected(null)}>Close</AppButton>
          </div>
          <p style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
            Status: <strong>{selected.user.accountStatus}</strong> • Timezone: {selected.user.timezone} • Support Tickets: {selected.supportHistory.length}
          </p>
          {selected.devices.length > 0 && (
            <div style={{ marginBottom: 12 }}>
              <strong style={{ fontSize: 13 }}>Registered Devices ({selected.devices.length})</strong>
              <ul style={{ fontSize: 13, paddingLeft: 18 }}>
                {selected.devices.map((d) => (
                  <li key={d.id}>{d.name} ({d.publicDeviceId}) — {d.connectionStatus} • Relay {d.relayState} • FW {d.firmwareVersion ?? 'N/A'}</li>
                ))}
              </ul>
            </div>
          )}
          <div>
            <strong style={{ fontSize: 13 }}>Recent Account Activity</strong>
            <ul style={{ fontSize: 12, color: 'var(--text-muted)', paddingLeft: 18 }}>
              {selected.recentActivity.slice(0, 8).map((a) => (
                <li key={a.id}>{a.action} ({a.result}) — {new Date(a.createdAt).toLocaleString()}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {actionModal && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-panel">
            <h2 style={{ marginTop: 0 }}>
              {actionModal.type === 'suspend'
                ? 'Confirm Account Suspension'
                : actionModal.type === 'restore'
                  ? 'Confirm Account Restoration'
                  : 'Confirm Permanent Account Deletion'}
            </h2>
            <p style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
              Target: {actionModal.user.email ?? actionModal.user.id}. Provide a clear administrative audit reason:
            </p>
            <AppInput label="Audit Reason (min 3 chars)" value={reason} onChange={(e) => setReason(e.target.value)} />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <AppButton variant="secondary" onClick={() => { setActionModal(null); setReason(''); }}>Cancel</AppButton>
              <AppButton
                variant={actionModal.type === 'restore' ? 'success' : 'danger'}
                loading={actionLoading}
                disabled={reason.trim().length < 3}
                onClick={() => void executeAccountAction()}
              >
                Confirm {actionModal.type === 'suspend' ? 'Suspend' : actionModal.type === 'restore' ? 'Restore' : 'Delete'}
              </AppButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export const AdminDevicesPage: React.FC = () => {
  const { hasPermission } = useAdmin();
  const [searchParams] = useSearchParams();
  const [q, setQ] = useState(searchParams.get('q') ?? '');
  const [connFilter, setConnFilter] = useState('');
  const [devices, setDevices] = useState<AdminDeviceSummaryDto[]>([]);
  const [detail, setDetail] = useState<AdminDeviceDetailDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [emergencyTarget, setEmergencyTarget] = useState<AdminDeviceSummaryDto | null>(null);
  const [emergencyReason, setEmergencyReason] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    const res = await webServices.admin.listDevices({ q: q || undefined, connectionStatus: connFilter || undefined });
    setLoading(false);
    if (res.ok) setDevices(res.data.items);
    else setError(res.error.message);
  };

  useEffect(() => {
    void load();
  }, [connFilter]);

  const inspect = async (id: string) => {
    const res = await webServices.admin.getDeviceDetail(id);
    if (res.ok) setDetail(res.data);
  };

  const executeEmergencyOff = async () => {
    if (!emergencyTarget) return;
    const res = await webServices.admin.issueEmergencyOff(emergencyTarget.id, {
      reason: emergencyReason.trim() || 'Emergency administrative safety shutoff',
    });
    setEmergencyTarget(null);
    setEmergencyReason('');
    if (res.ok) {
      setNotice(res.data.message);
      await inspect(emergencyTarget.id);
    } else {
      setNotice(res.error.message);
    }
  };

  return (
    <div>
      <AppHeader title="Device Fleet Management" subtitle="Inspect ownership, firmware versions, telemetry, commands, and controller faults." />
      <div className="card" style={{ marginBottom: 16, display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <AppInput label="Search Device Name / ID / Owner" value={q} onChange={(e) => setQ(e.target.value)} />
        <div>
          <label htmlFor="dev-conn" className="field-label">Connection</label>
          <select id="dev-conn" className="select" value={connFilter} onChange={(e) => setConnFilter(e.target.value)}>
            <option value="">All States</option>
            <option value="online">Online</option>
            <option value="offline">Offline</option>
            <option value="reconnecting">Reconnecting</option>
          </select>
        </div>
        <AppButton size="sm" onClick={() => void load()}>Search</AppButton>
      </div>

      {notice && <div className="card" style={{ marginBottom: 14, fontSize: 13 }}>{notice}</div>}

      {loading ? (
        <AppLoader label="Loading registered devices..." />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void load()} />
      ) : devices.length === 0 ? (
        <EmptyState title="No devices match" description="No registered devices match the selected criteria." />
      ) : (
        <div className="card table-wrap" style={{ marginBottom: 20 }}>
          <table className="table">
            <thead>
              <tr><th>Device</th><th>Owner</th><th>Firmware</th><th>Connection</th><th>Charging</th><th>Faults</th><th>Actions</th></tr>
            </thead>
            <tbody>
              {devices.map((d) => (
                <tr key={d.id}>
                  <td><strong>{d.name}</strong><div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{d.publicDeviceId}</div></td>
                  <td style={{ fontSize: 12 }}>{d.ownerEmail ?? d.ownerId ?? 'Unassigned'}</td>
                  <td>{d.firmwareVersion ?? 'N/A'}</td>
                  <td>{d.connectionStatus}</td>
                  <td>{d.relayState}{d.safetyLocked ? ' (LOCKED)' : ''}</td>
                  <td>{d.activeFaultCount}</td>
                  <td style={{ display: 'flex', gap: 6 }}>
                    <AppButton size="sm" variant="outline" onClick={() => void inspect(d.id)}>Inspect</AppButton>
                    {hasPermission('devices:command_emergency_off') && d.ownerId && (
                      <AppButton size="sm" variant="danger" onClick={() => setEmergencyTarget(d)}>Emergency OFF</AppButton>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {detail && (
        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
            <h2 className="card-title" style={{ margin: 0 }}>Device Inspector: {detail.device.name} ({detail.device.publicDeviceId})</h2>
            <AppButton size="sm" variant="ghost" onClick={() => setDetail(null)}>Close</AppButton>
          </div>
          <p style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
            Model: {detail.device.model} • FW: {detail.device.firmwareVersion ?? 'N/A'} • Owner: {detail.device.ownerEmail ?? 'None'}
          </p>
          <div className="grid-2">
            <div>
              <strong style={{ fontSize: 13 }}>Recent Telemetry ({detail.telemetryHistory.length})</strong>
              <ul style={{ fontSize: 12, paddingLeft: 18 }}>
                {detail.telemetryHistory.slice(0, 6).map((t) => (
                  <li key={t.id}>V: {t.voltage ?? '—'} • I: {t.current ?? '—'} • SoC: {t.batteryPercentage ?? '—'}% ({new Date(t.reportedAt).toLocaleTimeString()})</li>
                ))}
              </ul>
            </div>
            <div>
              <strong style={{ fontSize: 13 }}>Command History ({detail.commandHistory.length})</strong>
              <ul style={{ fontSize: 12, paddingLeft: 18 }}>
                {detail.commandHistory.slice(0, 6).map((c) => (
                  <li key={c.id}>{c.commandType} — {c.status} ({new Date(c.issuedAt).toLocaleString()})</li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      <ConfirmationDialog
        open={Boolean(emergencyTarget)}
        title="Dispatch Emergency POWER_OFF?"
        message={`This transmits a signed POWER_OFF command to ${emergencyTarget?.name ?? 'device'} without modifying hardware safety protections. Hardware controller confirmation is required before state updates.`}
        confirmLabel="Send Emergency OFF"
        onCancel={() => setEmergencyTarget(null)}
        onConfirm={() => void executeEmergencyOff()}
      />
    </div>
  );
};

export const AdminChargingPage: React.FC = () => {
  const [data, setData] = useState<AdminChargingActivityDto | null>(null);
  const [statusFilter, setStatusFilter] = useState('');
  const [modeFilter, setModeFilter] = useState('');
  const [userIdFilter, setUserIdFilter] = useState('');
  const [deviceIdFilter, setDeviceIdFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    const res = await webServices.admin.listChargingActivity({
      userId: userIdFilter.trim() || undefined,
      deviceId: deviceIdFilter.trim() || undefined,
      status: statusFilter || undefined,
      mode: modeFilter || undefined,
      from: fromDate ? new Date(`${fromDate}T00:00:00Z`).toISOString() : undefined,
      to: toDate ? new Date(`${toDate}T23:59:59Z`).toISOString() : undefined,
    });
    setLoading(false);
    if (res.ok) setData(res.data);
    else setError(res.error.message);
  };

  useEffect(() => {
    void load();
  }, [statusFilter, modeFilter]);

  return (
    <div>
      <AppHeader title="Platform Charging Activity" subtitle="Monitor active, completed, interrupted, and faulted charging sessions." />
      <div className="card" style={{ marginBottom: 16, display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <AppInput label="User UUID" value={userIdFilter} onChange={(e) => setUserIdFilter(e.target.value)} />
        <AppInput label="Device UUID" value={deviceIdFilter} onChange={(e) => setDeviceIdFilter(e.target.value)} />
        <div>
          <label htmlFor="session-status-filter" className="field-label">Status</label>
          <select id="session-status-filter" className="select" aria-label="Session status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">All Statuses</option>
            <option value="active">Active</option>
            <option value="completed">Completed</option>
            <option value="interrupted">Interrupted</option>
            <option value="failed">Failed</option>
          </select>
        </div>
        <div>
          <label htmlFor="charging-mode-filter" className="field-label">Mode</label>
          <select id="charging-mode-filter" className="select" aria-label="Charging mode" value={modeFilter} onChange={(e) => setModeFilter(e.target.value)}>
            <option value="">All Modes</option>
            <option value="AUTO_SOC">Auto SoC</option>
            <option value="SCHEDULED">Scheduled</option>
            <option value="TIMER">Timer</option>
            <option value="MANUAL">Manual</option>
          </select>
        </div>
        <AppInput label="From" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
        <AppInput label="To" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
        <AppButton size="sm" onClick={() => void load()}>Filter</AppButton>
      </div>

      {loading ? (
        <AppLoader label="Loading charging activity..." />
      ) : error || !data ? (
        <ErrorState message={error ?? 'Failed loading charging activity.'} onRetry={() => void load()} />
      ) : (
        <>
          {data.sessions.length === 0 ? (
            <EmptyState title="No sessions recorded" description="No platform charging sessions match the current filters." />
          ) : (
            <div className="card table-wrap" style={{ marginBottom: 18 }}>
              <table className="table">
                <thead>
                  <tr><th>Device</th><th>Owner</th><th>Mode</th><th>Start</th><th>End</th><th>Controller State</th><th>Status</th></tr>
                </thead>
                <tbody>
                  {data.sessions.map((s) => (
                    <tr key={s.id}>
                      <td><strong>{s.deviceName}</strong></td>
                      <td style={{ fontSize: 12 }}>{s.ownerEmail ?? '—'}</td>
                      <td>{(s.automationMode ?? s.triggerMode).replace(/_/g, ' ')}</td>
                      <td style={{ fontSize: 12 }}>{new Date(s.startedAt).toLocaleString()}</td>
                      <td style={{ fontSize: 12 }}>{s.stoppedAt ? new Date(s.stoppedAt).toLocaleString() : 'Active'}</td>
                      <td>{s.latestCommandAck ?? '—'}</td>
                      <td>{s.sessionStatus}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {data.faults.length > 0 && (
            <div className="card table-wrap">
              <h2 className="card-title">Recent Device-Reported Faults ({data.faults.length})</h2>
              <table className="table">
                <thead>
                  <tr><th>Code</th><th>Severity</th><th>Description</th><th>Status</th><th>Detected</th></tr>
                </thead>
                <tbody>
                  {data.faults.map((f) => (
                    <tr key={f.id}>
                      <td><strong>{f.fault_code}</strong></td>
                      <td>{f.severity}</td>
                      <td>{f.description}</td>
                      <td>{f.status}</td>
                      <td style={{ fontSize: 12 }}>{new Date(f.detected_at).toLocaleString()}</td>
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
