import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type {
  AdminAuditLogDto,
  AdminEmailMonitoringResponse,
  AdminRole,
  AdminRoleAssignmentDto,
  AdminSystemSettingDto,
  SupportTicketDetailDto,
  SupportTicketDto,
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

export const AdminNotificationsPage: React.FC = () => {
  const { hasPermission } = useAdmin();
  const [data, setData] = useState<AdminEmailMonitoringResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [retrying, setRetrying] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    const res = await webServices.admin.getNotificationsOverview();
    setLoading(false);
    if (res.ok) setData(res.data);
  };

  useEffect(() => {
    void load();
  }, []);

  if (loading && !data) return <AppLoader label="Loading notification delivery metrics..." />;
  if (!data) return <ErrorState message="Unable to load notification monitoring." onRetry={() => void load()} />;

  return (
    <div>
      <AppHeader
        title="Notifications & Brevo Delivery"
        subtitle="Track queued, accepted, delivered, bounced, and failed messages cleanly."
        actions={
          hasPermission('notifications:manage') ? (
            <AppButton
              size="sm"
              loading={retrying}
              onClick={async () => {
                setRetrying(true);
                const r = await webServices.admin.retryFailedNotifications();
                setRetrying(false);
                setNotice(r.ok ? `Retried ${r.data.retried} failed deliveries.` : r.error.message);
                await load();
              }}
            >
              Retry Eligible Failures
            </AppButton>
          ) : undefined
        }
      />

      {notice && <div className="card" style={{ marginBottom: 14, fontSize: 13 }}>{notice}</div>}

      <div className="grid-3" style={{ marginBottom: 20 }}>
        <div className="card"><div>Accepted by Brevo</div><strong>{data.metrics.acceptedByBrevo}</strong></div>
        <div className="card"><div>Confirmed Delivered</div><strong>{data.metrics.deliveredConfirmed}</strong></div>
        <div className="card"><div>Failed / Bounced</div><strong>{data.metrics.failed + data.metrics.bounced}</strong></div>
      </div>

      <div className="card table-wrap">
        <h2 className="card-title">Recent Delivery Attempts</h2>
        <table className="table">
          <thead>
            <tr><th>Recipient</th><th>Status</th><th>Provider ID</th><th>Attempts</th><th>Time</th></tr>
          </thead>
          <tbody>
            {data.emailEventHistory.slice(0, 25).map((e) => (
              <tr key={e.id}>
                <td>{e.recipient_email ?? '—'}</td>
                <td>{e.status}</td>
                <td style={{ fontFamily: 'monospace', fontSize: 12 }}>{e.provider_message_id ?? '—'}</td>
                <td>{e.attempt_count}/{e.max_attempts}</td>
                <td style={{ fontSize: 12 }}>{new Date(e.created_at).toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export const AdminSupportPage: React.FC = () => {
  const { adminSession, hasPermission } = useAdmin();
  const [searchParams] = useSearchParams();
  const [q, setQ] = useState(searchParams.get('q') ?? '');
  const [statusFilter, setStatusFilter] = useState('');
  const [tickets, setTickets] = useState<SupportTicketDto[]>([]);
  const [detail, setDetail] = useState<SupportTicketDetailDto | null>(null);
  const [replyText, setReplyText] = useState('');
  const [isInternalNote, setIsInternalNote] = useState(false);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    const res = await webServices.admin.listSupportTickets({ q: q || undefined, status: statusFilter || undefined });
    setLoading(false);
    if (res.ok) setTickets(res.data.items);
  };

  useEffect(() => {
    void load();
  }, [statusFilter]);

  const openTicket = async (id: string) => {
    const res = await webServices.admin.getSupportTicketDetail(id);
    if (res.ok) setDetail(res.data);
  };

  const sendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !replyText.trim()) return;
    const res = await webServices.admin.addSupportTicketMessage(detail.ticket.id, {
      message: replyText.trim(),
      isInternalNote,
    });
    if (res.ok) {
      setReplyText('');
      setNotice(isInternalNote ? 'Internal admin note recorded (hidden from user).' : 'Public reply sent & user notified.');
      await openTicket(detail.ticket.id);
      await load();
    } else {
      setNotice(res.error.message);
    }
  };

  return (
    <div>
      <AppHeader title="Support Request Management" subtitle="Review tickets, inspect redacted diagnostics, escalate safety hazards, and post public replies or internal notes." />

      <div className="card" style={{ marginBottom: 16, display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <AppInput label="Search Ticket # / Subject / Email" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="">All Statuses</option>
          <option value="submitted">Submitted</option>
          <option value="open">Open</option>
          <option value="in_progress">In Progress</option>
          <option value="waiting_user">Waiting User</option>
          <option value="escalated">Escalated</option>
          <option value="resolved">Resolved</option>
          <option value="closed">Closed</option>
        </select>
        <AppButton size="sm" onClick={() => void load()}>Filter</AppButton>
      </div>

      {notice && <div className="card" style={{ marginBottom: 14, fontSize: 13 }}>{notice}</div>}

      {loading ? (
        <AppLoader label="Loading support queue..." />
      ) : tickets.length === 0 ? (
        <EmptyState title="No support tickets" description="Support requests submitted from Web or Mobile appear here." />
      ) : (
        <div className="card table-wrap" style={{ marginBottom: 20 }}>
          <table className="table">
            <thead>
              <tr><th>Ticket #</th><th>Subject</th><th>Requester</th><th>Priority</th><th>Status</th><th>Open</th></tr>
            </thead>
            <tbody>
              {tickets.map((t) => (
                <tr key={t.id}>
                  <td style={{ fontFamily: 'monospace' }}>{t.ticketNumber}</td>
                  <td><strong>{t.subject}</strong>{t.escalatedSafety ? ' [SAFETY]' : ''}</td>
                  <td style={{ fontSize: 12 }}>{t.requesterEmail}</td>
                  <td>{t.priority}</td>
                  <td>{t.status}</td>
                  <td><AppButton size="sm" variant="outline" onClick={() => void openTicket(t.id)}>Manage</AppButton></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {detail && (
        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
            <div>
              <h2 className="card-title" style={{ margin: 0 }}>{detail.ticket.ticketNumber}: {detail.ticket.subject}</h2>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                {detail.ticket.requesterName} ({detail.ticket.requesterEmail}) • Category: {detail.ticket.category}
              </div>
            </div>
            {hasPermission('support:manage') && (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <AppButton
                  size="sm"
                  variant="outline"
                  onClick={async () => {
                    await webServices.admin.updateSupportTicket(detail.ticket.id, {
                      assignedAdminId: adminSession?.userId ?? null,
                      status: 'in_progress',
                      reason: 'Assigned self',
                    });
                    await openTicket(detail.ticket.id);
                    await load();
                  }}
                >
                  Assign to Me
                </AppButton>
                <AppButton
                  size="sm"
                  variant="danger"
                  onClick={async () => {
                    await webServices.admin.updateSupportTicket(detail.ticket.id, {
                      escalatedSafety: true,
                      priority: 'critical',
                      status: 'escalated',
                      reason: 'Safety escalation',
                    });
                    await openTicket(detail.ticket.id);
                    await load();
                  }}
                >
                  Escalate Safety
                </AppButton>
                <AppButton
                  size="sm"
                  variant="success"
                  onClick={async () => {
                    await webServices.admin.updateSupportTicket(detail.ticket.id, {
                      status: 'resolved',
                      reason: 'Marked resolved by support',
                    });
                    await openTicket(detail.ticket.id);
                    await load();
                  }}
                >
                  Mark Resolved
                </AppButton>
              </div>
            )}
          </div>

          {detail.ticket.diagnosticReport && (
            <div style={{ padding: 10, borderRadius: 8, background: 'var(--surface-muted)', marginBottom: 12, fontSize: 12 }}>
              <strong>Attached Redacted Device Diagnostics ({detail.ticket.diagnosticReport.publicDeviceId}):</strong>{' '}
              FW {detail.ticket.diagnosticReport.firmwareVersion ?? 'N/A'} • Connection {detail.ticket.diagnosticReport.connectionStatus} • Faults: {detail.ticket.diagnosticReport.recentFaults.length}
            </div>
          )}

          {(detail.attachments?.length ?? 0) > 0 && (
            <div style={{ marginBottom: 12, fontSize: 12 }}>
              <strong>Attachments: </strong>
              {detail.attachments?.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  className="btn btn-outline btn-sm"
                  style={{ marginRight: 6 }}
                  onClick={async () => {
                    const r = await webServices.admin.getSupportAttachmentSignedUrl(detail.ticket.id, a.id);
                    if (r.ok) window.open(r.data.url, '_blank', 'noopener,noreferrer');
                  }}
                >
                  {a.fileName}
                </button>
              ))}
            </div>
          )}

          <div style={{ display: 'grid', gap: 8, marginBottom: 14 }}>
            {detail.messages.map((m) => (
              <div
                key={m.id}
                style={{
                  padding: 10,
                  borderRadius: 8,
                  border: '1px solid var(--border)',
                  background: m.isInternalNote ? 'rgba(217,119,6,0.12)' : 'var(--surface)',
                }}
              >
                <div style={{ fontSize: 11, fontWeight: 700, color: m.isInternalNote ? 'var(--warning)' : 'var(--text-muted)' }}>
                  {m.isInternalNote ? 'INTERNAL ADMIN NOTE (NEVER VISIBLE TO USER)' : `${m.authorRole.toUpperCase()} REPLY`} • {new Date(m.createdAt).toLocaleString()}
                </div>
                <div style={{ fontSize: 13, marginTop: 4 }}>{m.message}</div>
              </div>
            ))}
          </div>

          {hasPermission('support:manage') && (
            <form onSubmit={sendMessage}>
              <textarea
                rows={3}
                className="textarea"
                placeholder={isInternalNote ? 'Write internal engineering note (private to admins)...' : 'Write public reply to user...'}
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                style={{ marginBottom: 8 }}
              />
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <label style={{ fontSize: 13, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <input type="checkbox" checked={isInternalNote} onChange={(e) => setIsInternalNote(e.target.checked)} />
                  Save as Internal Admin Note (hidden from user)
                </label>
                <AppButton type="submit" size="sm" variant={isInternalNote ? 'secondary' : 'primary'}>
                  {isInternalNote ? 'Add Internal Note' : 'Send Public Reply'}
                </AppButton>
              </div>
            </form>
          )}
        </div>
      )}
    </div>
  );
};

export const AdminAuditLogsPage: React.FC = () => {
  const [logs, setLogs] = useState<AdminAuditLogDto[]>([]);
  const [q, setQ] = useState('');
  const [resultFilter, setResultFilter] = useState('');
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    const res = await webServices.admin.listAuditLogs({ q: q || undefined, result: resultFilter || undefined });
    setLoading(false);
    if (res.ok) setLogs(res.data.items);
  };

  useEffect(() => {
    void load();
  }, [resultFilter]);

  return (
    <div>
      <AppHeader title="Immutable Security & Admin Audit Logs" subtitle="Protected append-only trail of authentication, user actions, permissions, and settings." />
      <div className="card" style={{ marginBottom: 16, display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <AppInput label="Search Action / Resource" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="select" value={resultFilter} onChange={(e) => setResultFilter(e.target.value)}>
          <option value="">All Results</option>
          <option value="success">Success</option>
          <option value="denied">Denied</option>
          <option value="failure">Failure</option>
        </select>
        <AppButton size="sm" onClick={() => void load()}>Filter</AppButton>
      </div>

      {loading ? (
        <AppLoader label="Loading audit log..." />
      ) : logs.length === 0 ? (
        <EmptyState title="No audit events" description="Audit entries will appear here as administrative operations occur." />
      ) : (
        <div className="card table-wrap">
          <table className="table">
            <thead>
              <tr><th>Time</th><th>Actor</th><th>Action</th><th>Target</th><th>Result</th><th>Details</th></tr>
            </thead>
            <tbody>
              {logs.map((l) => (
                <tr key={l.id}>
                  <td style={{ fontSize: 12 }}>{new Date(l.createdAt).toLocaleString()}</td>
                  <td style={{ fontSize: 12 }}>{l.actorEmail ?? l.actorUserId ?? 'System'}</td>
                  <td><strong>{l.action}</strong></td>
                  <td style={{ fontSize: 12 }}>{l.resourceType} {l.resourceId ? `(${l.resourceId.slice(0, 12)})` : ''}</td>
                  <td>{l.result}</td>
                  <td style={{ fontSize: 11, fontFamily: 'monospace' }}>{JSON.stringify(l.metadata)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export const AdminSettingsPage: React.FC = () => {
  const { hasPermission } = useAdmin();
  const [roles, setRoles] = useState<AdminRoleAssignmentDto[]>([]);
  const [settings, setSettings] = useState<AdminSystemSettingDto[]>([]);
  const [targetUserId, setTargetUserId] = useState('');
  const [newRole, setNewRole] = useState<AdminRole>('read_only_admin');
  const [roleReason, setRoleReason] = useState('');
  const [confirmRoleOpen, setConfirmRoleOpen] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<AdminRoleAssignmentDto | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    const [rRes, sRes] = await Promise.all([webServices.admin.listRoles(), webServices.admin.listSettings()]);
    setLoading(false);
    if (rRes.ok) setRoles(rRes.data);
    if (sRes.ok) setSettings(sRes.data);
  };

  useEffect(() => {
    void load();
  }, []);

  if (loading) return <AppLoader label="Loading admin roles and system settings..." />;

  return (
    <div>
      <AppHeader title="Admin Settings & RBAC Permissions" subtitle="Manage granular administrative roles (Super Admin only) and platform-wide settings." />
      {notice && <div className="card" style={{ marginBottom: 14, fontSize: 13 }}>{notice}</div>}

      <div className="card table-wrap" style={{ marginBottom: 20 }}>
        <h2 className="card-title">Administrative Role Assignments</h2>
        <table className="table">
          <thead>
            <tr><th>Admin</th><th>Role</th><th>Status</th><th>Key Permissions</th><th>Actions</th></tr>
          </thead>
          <tbody>
            {roles.map((r) => (
              <tr key={r.userId}>
                <td><strong>{r.email ?? r.userId}</strong></td>
                <td>{r.roleLabel}</td>
                <td>{r.isActive ? 'Active' : 'Revoked'}</td>
                <td style={{ fontSize: 12 }}>{r.permissions.slice(0, 6).join(', ')}{r.permissions.length > 6 ? ` +${r.permissions.length - 6}` : ''}</td>
                <td>
                  {hasPermission('roles:manage') && r.isActive && !r.userId.startsWith('bootstrap:') && (
                    <AppButton size="sm" variant="danger" onClick={() => setRevokeTarget(r)}>
                      Revoke
                    </AppButton>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {hasPermission('roles:manage') && (
          <div style={{ marginTop: 16, paddingTop: 14, borderTop: '1px solid var(--border)', display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <AppInput label="Target User UUID" value={targetUserId} onChange={(e) => setTargetUserId(e.target.value)} />
            <div>
              <label htmlFor="new-role" className="field-label">Role</label>
              <select id="new-role" className="select" value={newRole} onChange={(e) => setNewRole(e.target.value as AdminRole)}>
                <option value="read_only_admin">Read-only Administrator</option>
                <option value="support_admin">Support Admin</option>
                <option value="admin">Admin</option>
                <option value="super_admin">Super Admin</option>
              </select>
            </div>
            <AppInput label="Reason" value={roleReason} onChange={(e) => setRoleReason(e.target.value)} />
            <AppButton size="sm" disabled={!targetUserId.trim() || roleReason.trim().length < 3} onClick={() => setConfirmRoleOpen(true)}>
              Assign / Update Role
            </AppButton>
          </div>
        )}
      </div>

      <div className="card">
        <h2 className="card-title">Platform Configuration Settings</h2>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Key</th><th>Current Value</th><th>Description</th><th>Action</th></tr></thead>
            <tbody>
              {settings.map((st) => (
                <tr key={st.key}>
                  <td style={{ fontFamily: 'monospace', fontSize: 12 }}>{st.key}</td>
                  <td style={{ fontFamily: 'monospace', fontSize: 12 }}>{JSON.stringify(st.value)}</td>
                  <td style={{ fontSize: 12 }}>{st.description ?? '—'}</td>
                  <td>
                    {hasPermission('settings:manage') && typeof st.value === 'boolean' && (
                      <AppButton
                        size="sm"
                        variant="outline"
                        onClick={async () => {
                          const res = await webServices.admin.updateSetting(st.key, {
                            value: !st.value,
                            reason: `Toggled ${st.key} from Admin Settings UI`,
                          });
                          setNotice(res.ok ? `Updated ${st.key}` : res.error.message);
                          await load();
                        }}
                      >
                        Toggle {st.value ? 'Off' : 'On'}
                      </AppButton>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <ConfirmationDialog
        open={confirmRoleOpen}
        title="Confirm Administrative Role Assignment"
        message={`Grant ${newRole} permissions to user ${targetUserId}? All role updates are recorded in immutable security_audit_logs.`}
        confirmLabel="Confirm Role Change"
        variant="primary"
        onCancel={() => setConfirmRoleOpen(false)}
        onConfirm={async () => {
          setConfirmRoleOpen(false);
          const res = await webServices.admin.upsertRole(targetUserId.trim(), {
            role: newRole,
            isActive: true,
            reason: roleReason.trim(),
          });
          setNotice(res.ok ? `Role ${res.data.roleLabel} granted to ${res.data.email ?? res.data.userId}.` : res.error.message);
          setTargetUserId('');
          setRoleReason('');
          await load();
        }}
      />

      <ConfirmationDialog
        open={Boolean(revokeTarget)}
        title="Revoke Administrative Role?"
        message={`Revoke ${revokeTarget?.roleLabel ?? 'admin'} access from ${revokeTarget?.email ?? revokeTarget?.userId ?? ''}? All active administrative permissions for this user will immediately stop working.`}
        confirmLabel="Revoke Role"
        variant="danger"
        onCancel={() => setRevokeTarget(null)}
        onConfirm={async () => {
          if (!revokeTarget) return;
          const target = revokeTarget;
          setRevokeTarget(null);
          const res = await webServices.admin.revokeRole(target.userId, {
            reason: `Revoked ${target.role} from Admin Settings UI`,
          });
          setNotice(res.ok ? `Revoked admin access for ${target.email ?? target.userId}.` : res.error.message);
          await load();
        }}
      />
    </div>
  );
};
