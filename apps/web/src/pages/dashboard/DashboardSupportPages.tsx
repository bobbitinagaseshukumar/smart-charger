import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { FileUp, LifeBuoy, ShieldAlert } from 'lucide-react';
import type {
  DeviceDiagnosticReportDto,
  SupportTicketDetailDto,
  SupportTicketDto,
} from '@smart-switch/shared-types';
import { AppButton, AppHeader, AppInput, AppLoader, EmptyState, ErrorState } from '../../components';
import { useDashboard } from '../../context/DashboardContext';
import { webServices } from '../../services/webServices';

export const DashboardSupportPage: React.FC = () => {
  const { devices } = useDashboard();
  const [tickets, setTickets] = useState<SupportTicketDto[]>([]);
  const [selectedDetail, setSelectedDetail] = useState<SupportTicketDetailDto | null>(null);
  const [searchQ, setSearchQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Create Ticket state
  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState<
    | 'general'
    | 'account'
    | 'login_otp'
    | 'pairing'
    | 'bluetooth'
    | 'wifi'
    | 'charging'
    | 'automation'
    | 'hardware'
    | 'safety_fault'
    | 'bug_report'
    | 'feature_request'
  >('general');
  const [priority, setPriority] = useState<'low' | 'normal' | 'high' | 'critical'>('normal');
  const [deviceId, setDeviceId] = useState('');
  const [message, setMessage] = useState('');
  const [diagPreview, setDiagPreview] = useState<DeviceDiagnosticReportDto | null>(null);
  const [confirmDiagAttach, setConfirmDiagAttach] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // Reply / Feedback state
  const [replyMsg, setReplyMsg] = useState('');
  const [rating, setRating] = useState(5);
  const [feedbackComment, setFeedbackComment] = useState('');
  const [reopenReason, setReopenReason] = useState('');

  const loadTickets = async () => {
    setLoading(true);
    setError(null);
    const res = await webServices.support.listMyTickets();
    setLoading(false);
    if (res.ok) setTickets(res.data);
    else setError(res.error.message);
  };

  useEffect(() => {
    void loadTickets();
  }, []);

  const openTicket = async (ticketId: string) => {
    const res = await webServices.support.getMyTicketDetail(ticketId);
    if (res.ok) setSelectedDetail(res.data);
  };

  const handleGenerateDiagnostics = async () => {
    if (!deviceId) return;
    setNotice(null);
    const res = await webServices.support.getDeviceDiagnostics(deviceId);
    if (res.ok) {
      setDiagPreview(res.data);
      setConfirmDiagAttach(false);
    } else {
      setNotice(res.error.message);
    }
  };

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    if (diagPreview && !confirmDiagAttach) {
      setNotice('Confirm attachment of the redacted diagnostic bundle before submitting.');
      return;
    }
    setSubmitting(true);
    const res = await webServices.support.createTicket({
      subject: subject.trim(),
      category,
      priority,
      deviceId: deviceId || null,
      message: message.trim(),
      diagnosticReport: diagPreview && confirmDiagAttach ? diagPreview : null,
    });
    setSubmitting(false);
    if (res.ok) {
      setNotice(`Ticket ${res.data.ticketNumber} created cleanly.`);
      setSubject('');
      setMessage('');
      setDiagPreview(null);
      setConfirmDiagAttach(false);
      await loadTickets();
      await openTicket(res.data.id);
    } else {
      setNotice(res.error.message);
    }
  };

  const handleFileUpload = async (ticketId: string, file: File) => {
    if (file.size > 5 * 1024 * 1024) {
      setNotice('Attachments must be 5 MB or smaller.');
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      const base64 = String(reader.result ?? '');
      const res = await webServices.support.uploadAttachment(ticketId, {
        fileName: file.name,
        mimeType: file.type || 'text/plain',
        contentBase64: base64,
      });
      if (res.ok) {
        setNotice(`Uploaded private attachment: ${res.data.fileName}`);
        await openTicket(ticketId);
      } else {
        setNotice(res.error.message);
      }
    };
    reader.readAsDataURL(file);
  };

  const filteredTickets = tickets.filter((t) => {
    if (statusFilter && t.status !== statusFilter) return false;
    if (searchQ.trim()) {
      const q = searchQ.trim().toLowerCase();
      return (
        t.ticketNumber.toLowerCase().includes(q) ||
        t.subject.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <div>
      <AppHeader
        title="Help & Support Desk"
        subtitle="Submit support requests with optional redacted device diagnostics, upload private files, and track conversations."
        actions={
          <Link to="/help" className="btn btn-outline btn-sm">
            <LifeBuoy size={14} /> Open Full Help Center
          </Link>
        }
      />

      {notice && <div className="card" style={{ marginBottom: 16, fontSize: 13 }}>{notice}</div>}

      <div className="grid-2" style={{ marginBottom: 24, alignItems: 'start' }}>
        <form className="card" onSubmit={handleCreateTicket}>
          <h2 className="card-title">Submit a Support Ticket</h2>
          <AppInput label="Subject" value={subject} onChange={(e) => setSubject(e.target.value)} required />
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <div className="field" style={{ flex: 1 }}>
              <label htmlFor="sup-cat" className="field-label">Category</label>
              <select
                id="sup-cat"
                className="select"
                value={category}
                onChange={(e) => setCategory(e.target.value as typeof category)}
              >
                <option value="general">General Question</option>
                <option value="account">Account Problem</option>
                <option value="login_otp">Login / OTP Problem</option>
                <option value="pairing">Device Pairing</option>
                <option value="bluetooth">Bluetooth Issue</option>
                <option value="wifi">Wi-Fi Issue</option>
                <option value="charging">Charging Issue</option>
                <option value="automation">Automation Problem</option>
                <option value="hardware">Hardware Problem</option>
                <option value="safety_fault">Safety Concern</option>
                <option value="bug_report">Bug Report</option>
                <option value="feature_request">Feature Request</option>
              </select>
            </div>
            <div className="field" style={{ flex: 1 }}>
              <label htmlFor="sup-prio" className="field-label">Priority Suggestion</label>
              <select
                id="sup-prio"
                className="select"
                value={priority}
                onChange={(e) => setPriority(e.target.value as typeof priority)}
              >
                <option value="low">Low</option>
                <option value="normal">Normal</option>
                <option value="high">High</option>
                <option value="critical">Critical</option>
              </select>
            </div>
          </div>

          {(category === 'safety_fault' || category === 'hardware') && (
            <div style={{ padding: 10, borderRadius: 8, background: 'var(--danger-soft)', color: 'var(--danger)', fontSize: 12, marginBottom: 12 }}>
              <ShieldAlert size={14} style={{ verticalAlign: 'middle', marginRight: 6 }} />
              Safety Guidance: If you notice excessive heat, odor, arcing, or housing damage, unplug mains power safely right away and never open or repair energized hardware.
            </div>
          )}

          <div className="field">
            <label htmlFor="sup-dev" className="field-label">Related Device (Optional)</label>
            <div style={{ display: 'flex', gap: 8 }}>
              <select
                id="sup-dev"
                className="select"
                style={{ flex: 1 }}
                value={deviceId}
                onChange={(e) => {
                  setDeviceId(e.target.value);
                  setDiagPreview(null);
                  setConfirmDiagAttach(false);
                }}
              >
                <option value="">None</option>
                {devices.map((d) => (
                  <option key={d.id} value={d.id}>{d.name} ({d.publicDeviceId})</option>
                ))}
              </select>
              {deviceId && (
                <AppButton type="button" size="sm" variant="outline" onClick={() => void handleGenerateDiagnostics()}>
                  Generate Diagnostics
                </AppButton>
              )}
            </div>
          </div>

          {diagPreview && (
            <div style={{ padding: 10, borderRadius: 8, background: 'var(--surface-muted)', fontSize: 12, marginBottom: 12 }}>
              <strong>Diagnostic Preview ({diagPreview.publicDeviceId}):</strong> FW {diagPreview.firmwareVersion ?? 'Unavailable'} • Status {diagPreview.connectionStatus} • Faults: {diagPreview.recentFaults.length} • Failed Commands: {diagPreview.recentCommandFailures.length}
              <div style={{ color: 'var(--text-muted)', margin: '4px 0' }}>{diagPreview.redactionNotice}</div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
                <input
                  type="checkbox"
                  checked={confirmDiagAttach}
                  onChange={(e) => setConfirmDiagAttach(e.target.checked)}
                />
                I confirm attaching this redacted diagnostic report to my ticket.
              </label>
            </div>
          )}

          <div className="field">
            <label htmlFor="sup-desc" className="field-label">Problem Description</label>
            <textarea
              id="sup-desc"
              rows={4}
              className="textarea"
              placeholder="Describe what happened. Never include passwords, OTP codes, or Wi-Fi credentials."
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              required
            />
          </div>
          <AppButton type="submit" loading={submitting}>Submit Support Ticket</AppButton>
        </form>

        <div className="card">
          <h2 className="card-title">My Support Tickets ({filteredTickets.length})</h2>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
            <input
              type="search"
              className="input"
              placeholder="Search ticket # or subject..."
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              style={{ flex: 1, minWidth: 160 }}
            />
            <select className="select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="">All Statuses</option>
              <option value="submitted">Submitted</option>
              <option value="open">Open</option>
              <option value="in_progress">In Progress</option>
              <option value="waiting_user">Waiting for User</option>
              <option value="escalated">Escalated</option>
              <option value="resolved">Resolved</option>
              <option value="closed">Closed</option>
            </select>
          </div>

          {loading ? (
            <AppLoader label="Loading your tickets..." />
          ) : error ? (
            <ErrorState message={error} onRetry={() => void loadTickets()} />
          ) : filteredTickets.length === 0 ? (
            <EmptyState title="No support tickets found" description="Submitted tickets will appear here cleanly with tracking status." />
          ) : (
            <div style={{ display: 'grid', gap: 8 }}>
              {filteredTickets.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => void openTicket(t.id)}
                  style={{
                    textAlign: 'left',
                    padding: 12,
                    borderRadius: 10,
                    border: selectedDetail?.ticket.id === t.id ? '2px solid var(--accent)' : '1px solid var(--border)',
                    background: 'var(--surface)',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                    <strong style={{ fontFamily: 'monospace' }}>{t.ticketNumber}{t.unreadByUser ? ' (NEW REPLY)' : ''}</strong>
                    <span style={{ textTransform: 'uppercase', fontWeight: 700, color: t.escalatedSafety ? 'var(--danger)' : 'var(--accent)' }}>
                      {t.status.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <div style={{ fontWeight: 700, marginTop: 4 }}>{t.subject}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    Priority: {t.priority} • Updated {new Date(t.updatedAt).toLocaleString()}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {selectedDetail && (
        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <div>
              <h2 className="card-title" style={{ margin: 0 }}>
                {selectedDetail.ticket.ticketNumber}: {selectedDetail.ticket.subject}
              </h2>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                Status: {selectedDetail.ticket.status.toUpperCase()} • Priority: {selectedDetail.ticket.priority.toUpperCase()}
              </div>
            </div>
            <AppButton size="sm" variant="ghost" onClick={() => setSelectedDetail(null)}>Close</AppButton>
          </div>

          <div style={{ display: 'grid', gap: 8, marginBottom: 14 }}>
            {selectedDetail.messages.map((m) => (
              <div
                key={m.id}
                style={{
                  padding: 10,
                  borderRadius: 8,
                  border: '1px solid var(--border)',
                  background: m.authorRole === 'admin' ? 'var(--surface-muted)' : 'var(--surface)',
                }}
              >
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)' }}>
                  {m.authorRole === 'admin' ? 'SMART SWITCH SUPPORT' : 'YOU'} • {new Date(m.createdAt).toLocaleString()}
                </div>
                <div style={{ fontSize: 13, marginTop: 4 }}>{m.message}</div>
              </div>
            ))}
          </div>

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', marginBottom: 16 }}>
            <label className="btn btn-outline btn-sm" style={{ cursor: 'pointer' }}>
              <FileUp size={14} /> Attach File (PNG/JPG/PDF/JSON ≤5MB)
              <input
                type="file"
                accept=".png,.jpg,.jpeg,.pdf,.json,.txt"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleFileUpload(selectedDetail.ticket.id, f);
                }}
              />
            </label>
            {selectedDetail.attachments?.map((a) => (
              <AppButton
                key={a.id}
                size="sm"
                variant="outline"
                onClick={async () => {
                  const res = await webServices.support.getAttachmentSignedUrl(selectedDetail.ticket.id, a.id);
                  if (res.ok) window.open(res.data.url, '_blank', 'noopener,noreferrer');
                }}
              >
                Download {a.fileName}
              </AppButton>
            ))}
          </div>

          <form
            style={{ display: 'flex', gap: 8, marginBottom: 16 }}
            onSubmit={async (e) => {
              e.preventDefault();
              if (!replyMsg.trim()) return;
              const r = await webServices.support.replyMyTicket(selectedDetail.ticket.id, replyMsg.trim());
              if (r.ok) {
                setReplyMsg('');
                await openTicket(selectedDetail.ticket.id);
              }
            }}
          >
            <input
              className="input"
              style={{ flex: 1 }}
              placeholder="Write a reply..."
              value={replyMsg}
              onChange={(e) => setReplyMsg(e.target.value)}
            />
            <AppButton type="submit" size="sm">Send Reply</AppButton>
          </form>

          {(selectedDetail.ticket.status === 'resolved' || selectedDetail.ticket.status === 'closed') && (
            <div style={{ paddingTop: 14, borderTop: '1px solid var(--border)', display: 'grid', gap: 10 }}>
              <strong style={{ fontSize: 14 }}>Resolution Feedback &amp; Confirmation</strong>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <select className="select" value={rating} onChange={(e) => setRating(Number(e.target.value))}>
                  <option value={5}>5 Stars — Excellent</option>
                  <option value={4}>4 Stars — Good</option>
                  <option value={3}>3 Stars — Average</option>
                  <option value={2}>2 Stars — Poor</option>
                  <option value={1}>1 Star — Unresolved</option>
                </select>
                <input
                  className="input"
                  style={{ flex: 1 }}
                  placeholder="Optional feedback comment"
                  value={feedbackComment}
                  onChange={(e) => setFeedbackComment(e.target.value)}
                />
                <AppButton
                  size="sm"
                  onClick={async () => {
                    const res = await webServices.support.submitFeedback(selectedDetail.ticket.id, {
                      rating,
                      comment: feedbackComment.trim() || undefined,
                      resolutionConfirmed: rating >= 4,
                    });
                    if (res.ok) {
                      setNotice('Feedback submitted cleanly.');
                      await openTicket(selectedDetail.ticket.id);
                    }
                  }}
                >
                  Submit Feedback
                </AppButton>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  className="input"
                  style={{ flex: 1 }}
                  placeholder="Issue persists? Enter reason to reopen..."
                  value={reopenReason}
                  onChange={(e) => setReopenReason(e.target.value)}
                />
                <AppButton
                  size="sm"
                  variant="outline"
                  disabled={reopenReason.trim().length < 3}
                  onClick={async () => {
                    const res = await webServices.support.reopenTicket(selectedDetail.ticket.id, reopenReason.trim());
                    if (res.ok) {
                      setReopenReason('');
                      await openTicket(selectedDetail.ticket.id);
                      await loadTickets();
                    }
                  }}
                >
                  Reopen Ticket
                </AppButton>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
