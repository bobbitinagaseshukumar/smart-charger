import crypto from 'node:crypto';
import { createSupabaseAdminClient } from '../../../config/supabase.js';
import { ApiError } from '../../../utils/ApiError.js';
import { parsePagination } from '../../../utils/pagination.js';
import type { AdminAuthContext, AuthenticatedUserContext } from '../../../types/express.js';
import { recordAdminAudit } from '../../admin/services/admin-auth.service.js';
import { notificationDispatcherService } from '../../notifications/services/notification-dispatcher.service.js';

const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'application/pdf',
  'application/json',
  'text/plain',
]);
const CREDENTIAL_LEAK_PATTERN = /(BEGIN [A-Z ]*PRIVATE KEY|WIFI:S:|password\s*[:=]|otp\s*[:=]|service_role|eyJ[A-Za-z0-9_-]{20,})/i;
const REDACTED_TEXT_KEYS = /(password|token|secret|otp|wifi|apikey|api_key|authorization|auth_hash)/i;

function makeTicketNumber(): string {
  return `SUP-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

function redactDiagnosticObject(input: unknown): unknown {
  if (Array.isArray(input)) {
    return input.map(redactDiagnosticObject);
  }
  if (input && typeof input === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      if (REDACTED_TEXT_KEYS.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactDiagnosticObject(v);
      }
    }
    return out;
  }
  if (typeof input === 'string' && CREDENTIAL_LEAK_PATTERN.test(input)) {
    return '[REDACTED_CREDENTIAL_PATTERN]';
  }
  return input;
}

function validateAttachmentBytes(mimeType: string, buf: Buffer): string | null {
  if (buf.length === 0 || buf.length > MAX_ATTACHMENT_BYTES) {
    return 'Attachment size must be between 1 byte and 5 MB.';
  }
  if (mimeType === 'image/png') {
    const isPng =
      buf.length >= 8 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47;
    return isPng ? null : 'Invalid PNG file signature.';
  }
  if (mimeType === 'image/jpeg') {
    const isJpg = buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    return isJpg ? null : 'Invalid JPEG file signature.';
  }
  if (mimeType === 'application/pdf') {
    const isPdf = buf.length >= 5 && buf.subarray(0, 5).toString('ascii') === '%PDF-';
    return isPdf ? null : 'Invalid PDF file header.';
  }
  if (mimeType === 'application/json' || mimeType === 'text/plain') {
    const text = buf.toString('utf8');
    if (CREDENTIAL_LEAK_PATTERN.test(text)) {
      return 'Attachments must never contain passwords, OTPs, Wi-Fi credentials, or private keys.';
    }
    if (mimeType === 'application/json') {
      try {
        JSON.parse(text);
      } catch {
        return 'Malformed JSON diagnostic attachment.';
      }
    }
    return null;
  }
  return 'Unsupported attachment MIME type.';
}

function mapTicketRow(
  row: Record<string, unknown>,
  extras?: { deviceName?: string | null; assignedAdminEmail?: string | null }
) {
  return {
    id: String(row.id),
    ticketNumber: String(row.ticket_number),
    userId: (row.user_id as string | null) ?? null,
    requesterName: String(row.requester_name),
    requesterEmail: String(row.requester_email),
    deviceId: (row.device_id as string | null) ?? null,
    deviceName: extras?.deviceName ?? null,
    sessionId: (row.session_id as string | null) ?? null,
    subject: String(row.subject),
    category: String(row.category),
    priority: row.priority as 'low' | 'normal' | 'high' | 'critical',
    status: row.status as 'submitted' | 'open' | 'in_progress' | 'waiting_user' | 'escalated' | 'resolved' | 'closed',
    assignedAdminId: (row.assigned_admin_id as string | null) ?? null,
    assignedAdminEmail: extras?.assignedAdminEmail ?? null,
    escalatedSafety: Boolean(row.escalated_safety),
    diagnosticReport: (row.diagnostic_report as Record<string, unknown> | null) ?? null,
    satisfactionRating:
      row.satisfaction_rating !== null && row.satisfaction_rating !== undefined
        ? Number(row.satisfaction_rating)
        : null,
    satisfactionComment: (row.satisfaction_comment as string | null) ?? null,
    resolutionConfirmed:
      row.resolution_confirmed !== null && row.resolution_confirmed !== undefined
        ? Boolean(row.resolution_confirmed)
        : null,
    unreadByUser: Boolean(row.unread_by_user),
    unreadByAdmin: Boolean(row.unread_by_admin),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapMessageRow(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    ticketId: String(row.ticket_id),
    authorUserId: (row.author_user_id as string | null) ?? null,
    authorRole: row.author_role as 'user' | 'admin' | 'system',
    isInternalNote: Boolean(row.is_internal_note),
    message: String(row.message),
    createdAt: String(row.created_at),
  };
}

function mapAttachmentRow(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    ticketId: String(row.ticket_id),
    messageId: (row.message_id as string | null) ?? null,
    fileName: String(row.file_name),
    mimeType: String(row.mime_type),
    sizeBytes: Number(row.size_bytes),
    scanStatus: String(row.scan_status),
    createdAt: String(row.created_at),
  };
}

function mapStatusHistoryRow(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    ticketId: String(row.ticket_id),
    changedBy: (row.changed_by as string | null) ?? null,
    previousStatus: (row.previous_status as string | null) ?? null,
    newStatus: (row.new_status as string | null) ?? null,
    previousPriority: (row.previous_priority as string | null) ?? null,
    newPriority: (row.new_priority as string | null) ?? null,
    previousAssignedAdminId: (row.previous_assigned_admin_id as string | null) ?? null,
    newAssignedAdminId: (row.new_assigned_admin_id as string | null) ?? null,
    note: (row.note as string | null) ?? null,
    createdAt: String(row.created_at),
  };
}

/**
 * Customer & Administrative Support Ticketing Service.
 * Enforces internal-note isolation, private attachment access, diagnostic redaction, and status history.
 */
export const supportService = {
  async createPublicTicket(input: {
    name: string;
    email: string;
    subject?: string;
    category?: string;
    message: string;
  }) {
    const admin = createSupabaseAdminClient();
    const ticketNumber = makeTicketNumber();
    const nowIso = new Date().toISOString();
    const isSafety = input.category === 'safety_fault' || input.category === 'hardware';

    const { data: ticket, error } = await admin
      .from('support_tickets')
      .insert({
        ticket_number: ticketNumber,
        user_id: null,
        requester_name: input.name.trim(),
        requester_email: input.email.trim().toLowerCase(),
        subject: (input.subject?.trim() || 'Public Contact Request').slice(0, 200),
        category: input.category ?? 'general',
        priority: isSafety ? 'high' : 'normal',
        status: isSafety ? 'escalated' : 'submitted',
        escalated_safety: input.category === 'safety_fault',
        unread_by_admin: true,
        created_at: nowIso,
        updated_at: nowIso,
      })
      .select('*')
      .single();

    if (error || !ticket) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to create support ticket.');
    }

    await admin.from('support_ticket_messages').insert({
      ticket_id: ticket.id,
      author_user_id: null,
      author_role: 'user',
      is_internal_note: false,
      message: input.message.trim(),
      created_at: nowIso,
    });

    await admin.from('support_ticket_status_history').insert({
      ticket_id: ticket.id,
      changed_by: null,
      previous_status: null,
      new_status: String(ticket.status),
      new_priority: String(ticket.priority),
      note: 'Public support contact request submitted.',
      created_at: nowIso,
    });

    return mapTicketRow(ticket as Record<string, unknown>);
  },

  async getDeviceDiagnostics(auth: AuthenticatedUserContext, deviceId: string) {
    const { data: dev, error } = await auth.supabase
      .from('devices')
      .select(
        'id, device_identifier, device_name, device_model, firmware_version, connection_status, connection_type, relay_state, safety_lock_active, last_seen_at'
      )
      .eq('id', deviceId)
      .eq('owner_id', auth.userId)
      .is('deleted_at', null)
      .maybeSingle();

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to build device diagnostic report.');
    }
    if (!dev) {
      throw new ApiError(404, 'NOT_FOUND', 'Device not found for your account.');
    }

    const admin = createSupabaseAdminClient();
    const [faultRes, cmdRes, telRes] = await Promise.all([
      admin
        .from('device_faults')
        .select('fault_code, severity, status, detected_at')
        .eq('device_id', deviceId)
        .eq('owner_id', auth.userId)
        .order('detected_at', { ascending: false })
        .limit(10),
      admin
        .from('device_commands')
        .select('command_type, command_status, failure_reason, issued_at')
        .eq('device_id', deviceId)
        .eq('owner_id', auth.userId)
        .in('command_status', ['FAILED', 'EXPIRED', 'TIMED_OUT'])
        .order('issued_at', { ascending: false })
        .limit(10),
      admin
        .from('device_telemetry')
        .select('voltage, current, battery_percentage, reported_at')
        .eq('device_id', deviceId)
        .order('reported_at', { ascending: false })
        .limit(5),
    ]);

    const telemetryRows = telRes.data ?? [];
    const hasRecentElectricalTelemetry = telemetryRows.some(
      (t) => t.voltage !== null || t.current !== null
    );
    const hasRecentBatteryTelemetry = telemetryRows.some(
      (t) => t.battery_percentage !== null
    );

    return {
      generatedAt: new Date().toISOString(),
      deviceId: String(dev.id),
      publicDeviceId: String(dev.device_identifier),
      deviceName: String(dev.device_name),
      hardwareModel: String(dev.device_model ?? 'SMART_SWITCH_V1'),
      firmwareVersion: (dev.firmware_version as string | null) ?? null,
      connectionStatus: String(dev.connection_status ?? 'offline'),
      connectionType: (dev.connection_type as string | null) ?? null,
      lastSeenAt: (dev.last_seen_at as string | null) ?? null,
      relayState: String(dev.relay_state ?? 'UNKNOWN'),
      safetyLocked: Boolean(dev.safety_lock_active),
      recentFaults: (faultRes.data ?? []).map((f) => ({
        code: String(f.fault_code),
        severity: String(f.severity),
        status: String(f.status),
        detectedAt: String(f.detected_at),
      })),
      recentCommandFailures: (cmdRes.data ?? []).map((c) => ({
        commandType: String(c.command_type),
        status: String(c.command_status),
        reason: (c.failure_reason as string | null) ?? null,
        issuedAt: String(c.issued_at),
      })),
      telemetryAvailability: {
        hasRecentElectricalTelemetry,
        hasRecentBatteryTelemetry,
        lastTelemetryAt: telemetryRows[0]?.reported_at ? String(telemetryRows[0].reported_at) : null,
      },
      appVersion: '1.0.0',
      redactionNotice:
        'Passwords, OTPs, authentication tokens, API keys, and Wi-Fi credentials are strictly excluded from this diagnostic bundle.',
    };
  },

  async listUserTickets(auth: AuthenticatedUserContext, query?: Record<string, unknown>) {
    let q = auth.supabase
      .from('support_tickets')
      .select('*')
      .eq('user_id', auth.userId)
      .order('updated_at', { ascending: false })
      .limit(100);

    if (typeof query?.status === 'string' && query.status.trim()) {
      q = q.eq('status', query.status.trim());
    }

    const { data, error } = await q;
    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to list support tickets.');
    }

    let items = (data ?? []).map((row) => mapTicketRow(row as Record<string, unknown>));
    const search = typeof query?.q === 'string' ? query.q.trim().toLowerCase() : '';
    if (search) {
      items = items.filter(
        (t) =>
          t.ticketNumber.toLowerCase().includes(search) ||
          t.subject.toLowerCase().includes(search) ||
          t.category.toLowerCase().includes(search)
      );
    }

    return items;
  },

  async createUserTicket(
    auth: AuthenticatedUserContext,
    input: {
      subject: string;
      category?: string;
      priority?: 'low' | 'normal' | 'high' | 'critical';
      deviceId?: string | null;
      sessionId?: string | null;
      message: string;
      diagnosticReport?: Record<string, unknown> | null;
    }
  ) {
    const admin = createSupabaseAdminClient();
    if (input.deviceId) {
      const { data: dev } = await auth.supabase
        .from('devices')
        .select('id')
        .eq('id', input.deviceId)
        .eq('owner_id', auth.userId)
        .maybeSingle();
      if (!dev) {
        throw new ApiError(403, 'FORBIDDEN', 'You can only attach your own registered devices.');
      }
    }

    if (input.sessionId) {
      const { data: sess } = await auth.supabase
        .from('charging_sessions')
        .select('id')
        .eq('id', input.sessionId)
        .eq('owner_id', auth.userId)
        .maybeSingle();
      if (!sess) {
        throw new ApiError(403, 'FORBIDDEN', 'You can only link charging sessions owned by your account.');
      }
    }

    const { data: prof } = await auth.supabase
      .from('profiles')
      .select('full_name, email')
      .eq('id', auth.userId)
      .maybeSingle();

    const nowIso = new Date().toISOString();
    const isSafety = input.category === 'safety_fault' || input.priority === 'critical';
    const sanitizedDiag = input.diagnosticReport ? redactDiagnosticObject(input.diagnosticReport) : null;

    const { data: ticket, error } = await admin
      .from('support_tickets')
      .insert({
        ticket_number: makeTicketNumber(),
        user_id: auth.userId,
        requester_name: String(prof?.full_name ?? auth.email ?? 'SMART SWITCH User'),
        requester_email: String(prof?.email ?? auth.email ?? 'user@smartswitch.internal'),
        device_id: input.deviceId ?? null,
        session_id: input.sessionId ?? null,
        subject: input.subject.trim(),
        category: input.category ?? 'general',
        priority: isSafety ? 'critical' : (input.priority ?? 'normal'),
        status: isSafety ? 'escalated' : 'submitted',
        escalated_safety: isSafety,
        diagnostic_report: sanitizedDiag,
        unread_by_user: false,
        unread_by_admin: true,
        created_at: nowIso,
        updated_at: nowIso,
      })
      .select('*')
      .single();

    if (error || !ticket) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to create support request.');
    }

    await admin.from('support_ticket_messages').insert({
      ticket_id: ticket.id,
      author_user_id: auth.userId,
      author_role: 'user',
      is_internal_note: false,
      message: input.message.trim(),
      created_at: nowIso,
    });

    await admin.from('support_ticket_status_history').insert({
      ticket_id: ticket.id,
      changed_by: auth.userId,
      previous_status: null,
      new_status: String(ticket.status),
      new_priority: String(ticket.priority),
      note: isSafety ? 'Safety complaint submitted and automatically escalated.' : 'Ticket submitted by account owner.',
      created_at: nowIso,
    });

    await notificationDispatcherService
      .dispatch({
        userId: auth.userId,
        deviceId: input.deviceId ?? null,
        eventType: isSafety ? 'support_ticket_escalated' : 'support_ticket_submitted',
        sourceEventId: `ticket_created_${ticket.id}`,
        message: isSafety
          ? `Safety ticket ${ticket.ticket_number} submitted & escalated. Unplug energized hardware immediately if unsafe.`
          : `Support ticket ${ticket.ticket_number} has been logged and queued for review.`,
      })
      .catch(() => undefined);

    return mapTicketRow(ticket as Record<string, unknown>);
  },

  async getUserTicketDetail(auth: AuthenticatedUserContext, ticketId: string) {
    const { data: ticket, error } = await auth.supabase
      .from('support_tickets')
      .select('*')
      .eq('id', ticketId)
      .eq('user_id', auth.userId)
      .maybeSingle();

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to load support ticket.');
    }
    if (!ticket) {
      throw new ApiError(404, 'NOT_FOUND', 'Support ticket not found.');
    }

    // Strict defense-in-depth alongside RLS: never expose internal admin notes to ordinary users
    const [{ data: messages, error: msgErr }, { data: attachments }, { data: history }] = await Promise.all([
      auth.supabase
        .from('support_ticket_messages')
        .select('*')
        .eq('ticket_id', ticketId)
        .eq('is_internal_note', false)
        .order('created_at', { ascending: true }),
      auth.supabase
        .from('support_attachments')
        .select('*')
        .eq('ticket_id', ticketId)
        .order('created_at', { ascending: true }),
      auth.supabase
        .from('support_ticket_status_history')
        .select('*')
        .eq('ticket_id', ticketId)
        .order('created_at', { ascending: true }),
    ]);

    if (msgErr) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to load support messages.');
    }

    try {
      const admin = createSupabaseAdminClient();
      await admin.from('support_tickets').update({ unread_by_user: false }).eq('id', ticketId);
    } catch {
      // Optional unread indicator clear
    }

    return {
      ticket: mapTicketRow(ticket as Record<string, unknown>),
      messages: (messages ?? []).map((m) => mapMessageRow(m as Record<string, unknown>)),
      attachments: (attachments ?? []).map((a) => mapAttachmentRow(a as Record<string, unknown>)),
      statusHistory: (history ?? []).map((h) => mapStatusHistoryRow(h as Record<string, unknown>)),
    };
  },

  async addUserReply(auth: AuthenticatedUserContext, ticketId: string, message: string) {
    const { data: ticket } = await auth.supabase
      .from('support_tickets')
      .select('id, status')
      .eq('id', ticketId)
      .eq('user_id', auth.userId)
      .maybeSingle();

    if (!ticket) {
      throw new ApiError(404, 'NOT_FOUND', 'Support ticket not found.');
    }

    const admin = createSupabaseAdminClient();
    const nowIso = new Date().toISOString();
    const { data: created, error } = await admin
      .from('support_ticket_messages')
      .insert({
        ticket_id: ticketId,
        author_user_id: auth.userId,
        author_role: 'user',
        is_internal_note: false,
        message: message.trim(),
        created_at: nowIso,
      })
      .select('id')
      .single();

    if (error || !created) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to post reply.');
    }

    await admin
      .from('support_tickets')
      .update({
        status: ticket.status === 'waiting_user' ? 'in_progress' : ticket.status,
        unread_by_admin: true,
        updated_at: nowIso,
      })
      .eq('id', ticketId);

    return { id: String(created.id) };
  },

  async uploadAttachment(
    auth: AuthenticatedUserContext,
    ticketId: string,
    input: { fileName: string; mimeType: string; contentBase64: string; messageId?: string | null }
  ) {
    if (!ALLOWED_MIME_TYPES.has(input.mimeType)) {
      throw new ApiError(400, 'INVALID_ATTACHMENT_TYPE', 'Supported attachment formats: PNG, JPEG, PDF, JSON, TXT.');
    }

    const { data: ticket } = await auth.supabase
      .from('support_tickets')
      .select('id, user_id')
      .eq('id', ticketId)
      .eq('user_id', auth.userId)
      .maybeSingle();

    if (!ticket) {
      throw new ApiError(404, 'NOT_FOUND', 'Support ticket not found or unauthorized.');
    }

    const base64Clean = input.contentBase64.replace(/^data:[^;]+;base64,/, '');
    const buf = Buffer.from(base64Clean, 'base64');
    const validationErr = validateAttachmentBytes(input.mimeType, buf);
    if (validationErr) {
      throw new ApiError(400, 'INVALID_ATTACHMENT', validationErr);
    }

    const admin = createSupabaseAdminClient();
    const safeName = input.fileName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120) || 'attachment.bin';
    const storagePath = `${auth.userId}/${ticketId}/${Date.now()}_${safeName}`;
    const sha256 = crypto.createHash('sha256').update(buf).digest('hex');

    const { error: uploadErr } = await admin.storage
      .from('support-attachments')
      .upload(storagePath, buf, { contentType: input.mimeType, upsert: false });

    if (uploadErr) {
      throw new ApiError(500, 'STORAGE_ERROR', `Unable to upload private attachment: ${uploadErr.message}`);
    }

    const { data: row, error: dbErr } = await admin
      .from('support_attachments')
      .insert({
        ticket_id: ticketId,
        message_id: input.messageId ?? null,
        uploaded_by: auth.userId,
        file_name: safeName,
        mime_type: input.mimeType,
        size_bytes: buf.length,
        storage_path: storagePath,
        sha256_hex: sha256,
        scan_status: 'validated',
      })
      .select('*')
      .single();

    if (dbErr || !row) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Attachment uploaded but metadata registration failed.');
    }

    return mapAttachmentRow(row as Record<string, unknown>);
  },

  async getAttachmentSignedUrl(
    actor: { userId: string; isAdmin: boolean },
    ticketId: string,
    attachmentId: string
  ) {
    const admin = createSupabaseAdminClient();
    const { data: ticket } = await admin
      .from('support_tickets')
      .select('id, user_id')
      .eq('id', ticketId)
      .maybeSingle();

    if (!ticket) {
      throw new ApiError(404, 'NOT_FOUND', 'Support ticket not found.');
    }
    if (!actor.isAdmin && ticket.user_id !== actor.userId) {
      throw new ApiError(403, 'FORBIDDEN', 'You do not have access to this private support attachment.');
    }

    const { data: att } = await admin
      .from('support_attachments')
      .select('id, storage_path')
      .eq('id', attachmentId)
      .eq('ticket_id', ticketId)
      .maybeSingle();

    if (!att) {
      throw new ApiError(404, 'NOT_FOUND', 'Support attachment not found.');
    }

    const { data: signed, error } = await admin.storage
      .from('support-attachments')
      .createSignedUrl(String(att.storage_path), 900);

    if (error || !signed?.signedUrl) {
      throw new ApiError(500, 'STORAGE_ERROR', 'Unable to generate private signed download URL.');
    }

    return { url: signed.signedUrl, expiresInSeconds: 900 };
  },

  async submitFeedback(
    auth: AuthenticatedUserContext,
    ticketId: string,
    input: { rating: number; comment?: string; resolutionConfirmed?: boolean }
  ) {
    const { data: ticket } = await auth.supabase
      .from('support_tickets')
      .select('*')
      .eq('id', ticketId)
      .eq('user_id', auth.userId)
      .maybeSingle();

    if (!ticket) {
      throw new ApiError(404, 'NOT_FOUND', 'Support ticket not found.');
    }

    const admin = createSupabaseAdminClient();
    const nowIso = new Date().toISOString();
    // Rating and confirmation NEVER automatically mark an unresolved ticket as resolved!
    const { data: updated, error } = await admin
      .from('support_tickets')
      .update({
        satisfaction_rating: input.rating,
        satisfaction_comment: input.comment?.trim() || null,
        resolution_confirmed: input.resolutionConfirmed ?? null,
        feedback_submitted_at: nowIso,
        updated_at: nowIso,
      })
      .eq('id', ticketId)
      .select('*')
      .single();

    if (error || !updated) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to save support feedback.');
    }

    return mapTicketRow(updated as Record<string, unknown>);
  },

  async reopenTicket(auth: AuthenticatedUserContext, ticketId: string, reason: string) {
    const { data: ticket } = await auth.supabase
      .from('support_tickets')
      .select('*')
      .eq('id', ticketId)
      .eq('user_id', auth.userId)
      .maybeSingle();

    if (!ticket) {
      throw new ApiError(404, 'NOT_FOUND', 'Support ticket not found.');
    }

    const admin = createSupabaseAdminClient();
    const nowIso = new Date().toISOString();
    const prevStatus = String(ticket.status);

    const { data: updated, error } = await admin
      .from('support_tickets')
      .update({
        status: 'open',
        unread_by_admin: true,
        updated_at: nowIso,
      })
      .eq('id', ticketId)
      .select('*')
      .single();

    if (error || !updated) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to reopen support ticket.');
    }

    await admin.from('support_ticket_messages').insert({
      ticket_id: ticketId,
      author_user_id: auth.userId,
      author_role: 'user',
      is_internal_note: false,
      message: `[Reopened by user]: ${reason.trim()}`,
      created_at: nowIso,
    });

    await admin.from('support_ticket_status_history').insert({
      ticket_id: ticketId,
      changed_by: auth.userId,
      previous_status: prevStatus,
      new_status: 'open',
      note: `Ticket reopened by requester: ${reason.trim()}`,
      created_at: nowIso,
    });

    return mapTicketRow(updated as Record<string, unknown>);
  },

  async adminListTickets(query: Record<string, unknown>) {
    const admin = createSupabaseAdminClient();
    const { page, limit, from, to } = parsePagination(query);
    const search = typeof query.q === 'string' ? query.q.trim().toLowerCase() : '';

    let q = admin
      .from('support_tickets')
      .select('*', { count: 'exact' })
      .order('escalated_safety', { ascending: false })
      .order('updated_at', { ascending: false });

    if (typeof query.status === 'string' && query.status.trim()) q = q.eq('status', query.status.trim());
    if (typeof query.priority === 'string' && query.priority.trim()) q = q.eq('priority', query.priority.trim());

    const { data, count, error } = await q.range(from, to);
    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to list platform support tickets.');
    }

    let rows = (data ?? []) as Array<Record<string, unknown>>;
    if (search) {
      rows = rows.filter(
        (r) =>
          String(r.ticket_number).toLowerCase().includes(search) ||
          String(r.subject).toLowerCase().includes(search) ||
          String(r.requester_email).toLowerCase().includes(search) ||
          String(r.requester_name).toLowerCase().includes(search)
      );
    }

    const adminIds = Array.from(
      new Set(rows.map((r) => r.assigned_admin_id).filter((v): v is string => typeof v === 'string'))
    );
    const adminEmailMap = new Map<string, string>();
    if (adminIds.length > 0) {
      const { data: profs } = await admin.from('profiles').select('id, email').in('id', adminIds);
      for (const p of profs ?? []) {
        if (p.email) adminEmailMap.set(String(p.id), String(p.email));
      }
    }

    return {
      items: rows.map((r) =>
        mapTicketRow(r, {
          assignedAdminEmail: r.assigned_admin_id ? adminEmailMap.get(String(r.assigned_admin_id)) ?? null : null,
        })
      ),
      page,
      limit,
      total: count ?? null,
    };
  },

  async adminGetTicketDetail(ticketId: string) {
    const admin = createSupabaseAdminClient();
    const { data: ticket, error } = await admin
      .from('support_tickets')
      .select('*')
      .eq('id', ticketId)
      .maybeSingle();

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to load support ticket.');
    }
    if (!ticket) {
      throw new ApiError(404, 'NOT_FOUND', 'Support ticket not found.');
    }

    let deviceName: string | null = null;
    if (ticket.device_id) {
      const { data: dev } = await admin
        .from('devices')
        .select('device_name')
        .eq('id', ticket.device_id)
        .maybeSingle();
      deviceName = (dev?.device_name as string | null) ?? null;
    }

    const [{ data: messages }, { data: attachments }, { data: history }] = await Promise.all([
      admin.from('support_ticket_messages').select('*').eq('ticket_id', ticketId).order('created_at', { ascending: true }),
      admin.from('support_attachments').select('*').eq('ticket_id', ticketId).order('created_at', { ascending: true }),
      admin.from('support_ticket_status_history').select('*').eq('ticket_id', ticketId).order('created_at', { ascending: true }),
    ]);

    try {
      await admin.from('support_tickets').update({ unread_by_admin: false }).eq('id', ticketId);
    } catch {
      // Optional
    }

    return {
      ticket: mapTicketRow(ticket as Record<string, unknown>, { deviceName }),
      messages: (messages ?? []).map((m) => mapMessageRow(m as Record<string, unknown>)),
      attachments: (attachments ?? []).map((a) => mapAttachmentRow(a as Record<string, unknown>)),
      statusHistory: (history ?? []).map((h) => mapStatusHistoryRow(h as Record<string, unknown>)),
    };
  },

  async adminUpdateTicket(
    adminCtx: AdminAuthContext,
    ticketId: string,
    patch: {
      status?: string;
      priority?: string;
      assignedAdminId?: string | null;
      escalatedSafety?: boolean;
      reason?: string;
    }
  ) {
    const admin = createSupabaseAdminClient();
    const { data: existing } = await admin
      .from('support_tickets')
      .select('*')
      .eq('id', ticketId)
      .maybeSingle();
    if (!existing) {
      throw new ApiError(404, 'NOT_FOUND', 'Support ticket not found.');
    }

    const nowIso = new Date().toISOString();
    const updates: Record<string, unknown> = { updated_at: nowIso };
    if (patch.status !== undefined) updates.status = patch.status;
    if (patch.priority !== undefined) updates.priority = patch.priority;
    if (patch.assignedAdminId !== undefined) updates.assigned_admin_id = patch.assignedAdminId;
    if (patch.escalatedSafety !== undefined) {
      updates.escalated_safety = patch.escalatedSafety;
      if (patch.escalatedSafety && patch.priority === undefined) {
        updates.priority = 'critical';
        updates.status = 'escalated';
      }
    }

    const { data: updated, error } = await admin
      .from('support_tickets')
      .update(updates)
      .eq('id', ticketId)
      .select('*')
      .single();

    if (error || !updated) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to update support ticket.');
    }

    await admin.from('support_ticket_status_history').insert({
      ticket_id: ticketId,
      changed_by: adminCtx.userId,
      previous_status: String(existing.status),
      new_status: String(updated.status),
      previous_priority: String(existing.priority),
      new_priority: String(updated.priority),
      previous_assigned_admin_id: (existing.assigned_admin_id as string | null) ?? null,
      new_assigned_admin_id: (updated.assigned_admin_id as string | null) ?? null,
      note: patch.reason ?? null,
      created_at: nowIso,
    });

    await recordAdminAudit({
      actorUserId: adminCtx.userId,
      action: patch.escalatedSafety ? 'ADMIN_SUPPORT_SAFETY_ESCALATED' : 'ADMIN_SUPPORT_TICKET_UPDATED',
      resourceType: 'support_ticket',
      resourceId: ticketId,
      result: 'success',
      reason: patch.reason ?? null,
      metadata: {
        ticketNumber: updated.ticket_number,
        status: updated.status,
        priority: updated.priority,
        escalatedSafety: updated.escalated_safety,
      },
    });

    if (updated.user_id) {
      let eventType:
        | 'support_ticket_assigned'
        | 'support_ticket_escalated'
        | 'support_ticket_resolved'
        | 'support_ticket_closed'
        | null = null;
      if (patch.escalatedSafety) eventType = 'support_ticket_escalated';
      else if (patch.status === 'resolved') eventType = 'support_ticket_resolved';
      else if (patch.status === 'closed') eventType = 'support_ticket_closed';
      else if (patch.assignedAdminId !== undefined) eventType = 'support_ticket_assigned';

      if (eventType) {
        await notificationDispatcherService
          .dispatch({
            userId: String(updated.user_id),
            deviceId: (updated.device_id as string | null) ?? null,
            eventType,
            sourceEventId: `support_${eventType}_${ticketId}_${Date.now()}`,
            message: `Support ticket ${updated.ticket_number} updated to status: ${updated.status}.`,
          })
          .catch(() => undefined);
      }
    }

    return mapTicketRow(updated as Record<string, unknown>);
  },

  async adminAddMessage(
    adminCtx: AdminAuthContext,
    ticketId: string,
    input: { message: string; isInternalNote: boolean }
  ) {
    const admin = createSupabaseAdminClient();
    const { data: ticket } = await admin
      .from('support_tickets')
      .select('id, ticket_number, user_id, device_id')
      .eq('id', ticketId)
      .maybeSingle();

    if (!ticket) {
      throw new ApiError(404, 'NOT_FOUND', 'Support ticket not found.');
    }

    const nowIso = new Date().toISOString();
    const { data: created, error } = await admin
      .from('support_ticket_messages')
      .insert({
        ticket_id: ticketId,
        author_user_id: adminCtx.userId,
        author_role: 'admin',
        is_internal_note: Boolean(input.isInternalNote),
        message: input.message.trim(),
        created_at: nowIso,
      })
      .select('id')
      .single();

    if (error || !created) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to save support message.');
    }

    if (!input.isInternalNote) {
      await admin
        .from('support_tickets')
        .update({
          status: 'waiting_user',
          unread_by_user: true,
          updated_at: nowIso,
        })
        .eq('id', ticketId);
    } else {
      await admin.from('support_tickets').update({ updated_at: nowIso }).eq('id', ticketId);
    }

    await recordAdminAudit({
      actorUserId: adminCtx.userId,
      action: input.isInternalNote ? 'ADMIN_SUPPORT_INTERNAL_NOTE_ADDED' : 'ADMIN_SUPPORT_REPLY_SENT',
      resourceType: 'support_ticket',
      resourceId: ticketId,
      result: 'success',
      metadata: { ticketNumber: ticket.ticket_number, isInternalNote: Boolean(input.isInternalNote) },
    });

    // Strict rule: internal notes NEVER trigger user notifications or emails
    if (!input.isInternalNote && ticket.user_id) {
      await notificationDispatcherService
        .dispatch({
          userId: String(ticket.user_id),
          deviceId: (ticket.device_id as string | null) ?? null,
          eventType: 'support_ticket_replied',
          sourceEventId: `support_reply_${created.id}`,
          message: `Engineering support posted a public reply on ticket ${ticket.ticket_number}.`,
        })
        .catch(() => undefined);
    }

    return { id: String(created.id) };
  },
};
