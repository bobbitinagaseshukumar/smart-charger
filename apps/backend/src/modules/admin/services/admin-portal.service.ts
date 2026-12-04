import {
  createSupabaseAdminClient,
  checkDatabaseConnectivity,
  isSupabaseConfigured,
} from '../../../config/supabase.js';
import { checkPostgresConnectivity } from '../../../config/postgres.js';
import { getEnv } from '../../../config/env.js';
import { websocketGateway } from '../../../integrations/websocket/websocket.server.js';
import { mqttClientManager } from '../../../integrations/mqtt/mqtt.client.js';
import { authService } from '../../../services/auth.service.js';
import { ApiError } from '../../../utils/ApiError.js';
import { parsePagination } from '../../../utils/pagination.js';
import { getBackgroundJobSnapshots } from '../../../utils/jobHealthTracker.js';
import { brevoEmailService } from '../../notifications/services/brevo-email.service.js';
import { notificationDispatcherService } from '../../notifications/services/notification-dispatcher.service.js';
import type { AdminAuthContext } from '../../../types/express.js';
import { recordAdminAudit, resolveAdminContext } from './admin-auth.service.js';

export const adminPortalService = {
  async loginAdmin(
    input: { email: string; password: string },
    clientMeta?: { userAgent?: string | null; approximateLocation?: string | null }
  ) {
    let session: Awaited<ReturnType<typeof authService.authenticatePasswordCredentials>>;
    try {
      session = await authService.authenticatePasswordCredentials(input);
    } catch (err) {
      await recordAdminAudit({
        actorUserId: null,
        action: 'ADMIN_LOGIN_FAILED',
        resourceType: 'admin_auth',
        resourceId: input.email.toLowerCase(),
        result: 'failure',
        reason: err instanceof Error ? err.message : 'Invalid credentials',
        metadata: { email: input.email.toLowerCase() },
      });
      throw err;
    }

    const adminCtx = await resolveAdminContext({
      userId: session.user.id,
      email: session.user.email,
      accessToken: session.accessToken,
      supabase: createSupabaseAdminClient(),
    });

    if (!adminCtx) {
      await recordAdminAudit({
        actorUserId: session.user.id,
        action: 'ADMIN_LOGIN_DENIED',
        resourceType: 'admin_auth',
        resourceId: session.user.id,
        result: 'denied',
        reason: 'Authenticated account does not hold an active administrative role.',
        metadata: { email: session.user.email },
      });
      throw new ApiError(403, 'FORBIDDEN', 'This account is not authorized to access the SMART SWITCH Admin Portal.');
    }

    await recordAdminAudit({
      actorUserId: adminCtx.userId,
      action: 'ADMIN_LOGIN_SUCCEEDED',
      resourceType: 'admin_auth',
      resourceId: adminCtx.userId,
      result: 'success',
      metadata: { role: adminCtx.role, source: adminCtx.source },
    });

    return {
      ...session,
      admin: {
        userId: adminCtx.userId,
        email: adminCtx.email,
        fullName: session.user.fullName,
        role: adminCtx.role,
        roleLabel: adminCtx.roleLabel,
        permissions: adminCtx.permissions,
        source: adminCtx.source,
      },
    };
  },

  async getSystemHealth() {
    const nowIso = new Date().toISOString();
    const env = getEnv();
    const admin = createSupabaseAdminClient();

    const dbCheckStart = Date.now();
    const [dbStatus, pgStatus, brevoHealth] = await Promise.all([
      checkDatabaseConnectivity(),
      checkPostgresConnectivity(),
      brevoEmailService.verifySenderConfiguration().catch(() => ({
        configured: Boolean(env.BREVO_API_KEY?.trim()),
        senderEmail: env.BREVO_SENDER_EMAIL || 'unconfigured',
        senderVerified: null,
      })),
    ]);
    const dbLatencyMs = Date.now() - dbCheckStart;
    const wsMetrics = websocketGateway.getMetrics();
    const mqttConfigured = mqttClientManager.isConfigured();
    const mqttConnected = mqttClientManager.isConnected();
    const jobs = getBackgroundJobSnapshots();

    const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const [failedEmailRes, activeFaultsRes, auditFailuresRes] = await Promise.all([
      admin
        .from('notification_delivery_attempts')
        .select('id, status, error_message, created_at')
        .in('status', ['FAILED', 'RETRY_EXHAUSTED', 'BOUNCED', 'REJECTED'])
        .gte('created_at', since24h)
        .order('created_at', { ascending: false })
        .limit(10),
      admin
        .from('device_faults')
        .select('id, fault_code, description, detected_at')
        .eq('status', 'ACTIVE')
        .order('detected_at', { ascending: false })
        .limit(10),
      admin
        .from('security_audit_logs')
        .select('id, action, resource_type, created_at')
        .in('result', ['failure', 'denied'])
        .order('created_at', { ascending: false })
        .limit(10),
    ]);

    const failedEmails24h = (failedEmailRes.data ?? []).length;
    const activeFaults = (activeFaultsRes.data ?? []).length;
    const recentFailures = [
      ...(activeFaultsRes.data ?? []).map((f) => ({
        id: String(f.id),
        source: 'fault' as const,
        title: `Hardware Fault: ${String(f.fault_code)}`,
        detail: String(f.description ?? 'Active controller fault'),
        occurredAt: String(f.detected_at),
      })),
      ...(failedEmailRes.data ?? []).map((e) => ({
        id: String(e.id),
        source: 'email_delivery' as const,
        title: `Email ${String(e.status)}`,
        detail: String(e.error_message ?? 'Provider delivery error'),
        occurredAt: String(e.created_at),
      })),
      ...(auditFailuresRes.data ?? []).map((a) => ({
        id: String(a.id),
        source: 'audit' as const,
        title: String(a.action),
        detail: `Denied or failed action on ${String(a.resource_type)}`,
        occurredAt: String(a.created_at),
      })),
    ]
      .sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime())
      .slice(0, 15);

    const dbHealthy = dbStatus === 'connected';
    const checks = [
      {
        name: 'Backend API',
        status: 'healthy' as const,
        detail: `Node ${process.version} • ${env.NODE_ENV}`,
        checkedAt: nowIso,
      },
      {
        name: 'Supabase REST / Database',
        status: dbHealthy ? ('healthy' as const) : ('degraded' as const),
        detail: dbHealthy ? `Connected (${dbLatencyMs} ms probe)` : `Connectivity status: ${dbStatus}`,
        checkedAt: nowIso,
      },
      {
        name: 'PostgreSQL Direct Pool',
        status:
          pgStatus === 'connected'
            ? ('healthy' as const)
            : pgStatus === 'unconfigured'
              ? ('unavailable' as const)
              : ('degraded' as const),
        detail: `Pool status: ${pgStatus}`,
        checkedAt: nowIso,
      },
      {
        name: 'Supabase Auth Service',
        status: isSupabaseConfigured() ? ('healthy' as const) : ('unavailable' as const),
        detail: isSupabaseConfigured() ? 'JWKS/Auth client active' : 'Supabase credentials missing',
        checkedAt: nowIso,
      },
      {
        name: 'Brevo Email Service',
        status: !brevoHealth.configured
          ? ('unavailable' as const)
          : brevoHealth.senderVerified === false
            ? ('degraded' as const)
            : ('healthy' as const),
        detail: brevoHealth.configured
          ? `Sender verified: ${brevoHealth.senderVerified === null ? 'unknown' : String(brevoHealth.senderVerified)}`
          : 'BREVO_API_KEY not configured',
        checkedAt: nowIso,
      },
      {
        name: 'Device Communication (WS + MQTT)',
        status: !mqttConfigured && wsMetrics.connectedDevices === 0 ? ('healthy' as const) : mqttConfigured && !mqttConnected ? ('degraded' as const) : ('healthy' as const),
        detail: `WS devices: ${wsMetrics.connectedDevices}, MQTT: ${mqttConfigured ? (mqttConnected ? 'connected' : 'disconnected') : 'not configured'}`,
        checkedAt: nowIso,
      },
      {
        name: 'Background Sweeps',
        status: jobs.some((j) => j.lastOutcome === 'error')
          ? ('degraded' as const)
          : jobs.every((j) => j.lastOutcome === 'ok')
            ? ('healthy' as const)
            : ('unavailable' as const),
        detail: jobs
          .map((j) => `${j.name}: ${j.lastOutcome}`)
          .join(' | '),
        checkedAt: nowIso,
      },
    ];

    const overallStatus = checks.some((c) => c.status === 'degraded') ? ('degraded' as const) : ('healthy' as const);

    return {
      checkedAt: nowIso,
      overallStatus,
      checks,
      metrics: {
        wsConnectedDevices: wsMetrics.connectedDevices,
        wsConnectedUsers: wsMetrics.connectedUsers,
        mqttConfigured,
        mqttConnected,
        brevoConfigured: brevoHealth.configured,
        brevoSenderVerified: brevoHealth.senderVerified,
        failedEmails24h,
        activeFaults,
        backgroundSweeps: jobs,
      },
      recentFailures,
    };
  },

  async getDashboardOverview() {
    const admin = createSupabaseAdminClient();
    const nowIso = new Date().toISOString();
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

    const [profilesRes, devicesRes, sessionsRes, faultsRes, ticketsRes, health] = await Promise.all([
      admin.from('profiles').select('id, account_status, created_at').limit(2000),
      admin.from('devices').select('id, connection_status, deleted_at').is('deleted_at', null).limit(2000),
      admin.from('charging_sessions').select('id, session_status, started_at').gte('started_at', sevenDaysAgo).limit(2000),
      admin.from('device_faults').select('id, status, detected_at').limit(2000),
      admin.from('support_tickets').select('id, status, escalated_safety').limit(2000),
      this.getSystemHealth(),
    ]);

    const profiles = profilesRes.data ?? [];
    const devices = devicesRes.data ?? [];
    const sessions = sessionsRes.data ?? [];
    const faults = faultsRes.data ?? [];
    const tickets = ticketsRes.data ?? [];

    const checkByName = (name: string) =>
      health.checks.find((c) => c.name === name) ?? {
        name,
        status: 'unavailable' as const,
        detail: 'Check unavailable',
        checkedAt: nowIso,
      };

    // Build honest 7-day trend buckets from recorded rows
    const trendBuckets = new Map<string, { date: string; sessions: number; newUsers: number; faults: number }>();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86400_000).toISOString().slice(0, 10);
      trendBuckets.set(d, { date: d, sessions: 0, newUsers: 0, faults: 0 });
    }
    for (const s of sessions) {
      const day = String(s.started_at).slice(0, 10);
      const b = trendBuckets.get(day);
      if (b) b.sessions += 1;
    }
    for (const p of profiles) {
      const day = String(p.created_at).slice(0, 10);
      const b = trendBuckets.get(day);
      if (b) b.newUsers += 1;
    }
    for (const f of faults) {
      const day = String(f.detected_at).slice(0, 10);
      const b = trendBuckets.get(day);
      if (b) b.faults += 1;
    }

    return {
      generatedAt: nowIso,
      statistics: {
        totalUsers: profiles.length,
        activeUsers: profiles.filter((p) => p.account_status === 'active').length,
        suspendedUsers: profiles.filter((p) => p.account_status === 'suspended').length,
        newRegistrations7d: profiles.filter((p) => String(p.created_at) >= sevenDaysAgo).length,
        totalDevices: devices.length,
        onlineDevices: devices.filter((d) => d.connection_status === 'online').length,
        offlineDevices: devices.filter((d) => d.connection_status !== 'online').length,
        activeChargingSessions: sessions.filter((s) => s.session_status === 'active').length,
        completedChargingSessions: sessions.filter((s) => s.session_status === 'completed').length,
        reportedDeviceFaults: faults.length,
        activeDeviceFaults: faults.filter((f) => f.status === 'ACTIVE').length,
        openSupportTickets: tickets.filter((t) => t.status !== 'resolved' && t.status !== 'closed').length,
        escalatedSupportTickets: tickets.filter((t) => Boolean(t.escalated_safety) && t.status !== 'closed').length,
      },
      systemStatus: {
        backendApi: checkByName('Backend API'),
        database: checkByName('Supabase REST / Database'),
        supabaseAuth: checkByName('Supabase Auth Service'),
        emailService: checkByName('Brevo Email Service'),
        deviceComms: checkByName('Device Communication (WS + MQTT)'),
        backgroundJobs: checkByName('Background Sweeps'),
      },
      recentTrends: Array.from(trendBuckets.values()),
    };
  },

  async listUsers(query: Record<string, unknown>) {
    const admin = createSupabaseAdminClient();
    const { page, limit, from, to } = parsePagination(query);
    const search = typeof query.q === 'string' ? query.q.trim().toLowerCase() : '';

    let q = admin
      .from('profiles')
      .select('id, full_name, email, account_status, last_login_at, created_at, suspended_at, suspension_reason', {
        count: 'exact',
      })
      .order('created_at', { ascending: false });

    if (typeof query.status === 'string' && query.status.trim()) {
      q = q.eq('account_status', query.status.trim());
    }
    if (typeof query.from === 'string' && query.from.trim()) {
      q = q.gte('created_at', query.from.trim());
    }
    if (typeof query.to === 'string' && query.to.trim()) {
      q = q.lte('created_at', query.to.trim());
    }

    const { data, count, error } = await q.range(from, to);
    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to list registered user accounts.');
    }

    let users = (data ?? []) as Array<Record<string, unknown>>;
    if (search) {
      users = users.filter(
        (u) =>
          String(u.id).toLowerCase().includes(search) ||
          String(u.email ?? '').toLowerCase().includes(search) ||
          String(u.full_name ?? '').toLowerCase().includes(search)
      );
    }

    const userIds = users.map((u) => String(u.id));
    const deviceCountMap = new Map<string, number>();
    const openTicketMap = new Map<string, number>();
    if (userIds.length > 0) {
      const [devRes, tickRes] = await Promise.all([
        admin.from('devices').select('owner_id').in('owner_id', userIds).is('deleted_at', null),
        admin.from('support_tickets').select('user_id, status').in('user_id', userIds),
      ]);
      for (const d of devRes.data ?? []) {
        const oid = String(d.owner_id);
        deviceCountMap.set(oid, (deviceCountMap.get(oid) ?? 0) + 1);
      }
      for (const t of tickRes.data ?? []) {
        if (t.status !== 'resolved' && t.status !== 'closed' && t.user_id) {
          const uid = String(t.user_id);
          openTicketMap.set(uid, (openTicketMap.get(uid) ?? 0) + 1);
        }
      }
    }

    return {
      items: users.map((u) => ({
        id: String(u.id),
        fullName: String(u.full_name ?? 'SMART SWITCH User'),
        email: (u.email as string | null) ?? null,
        accountStatus: String(u.account_status ?? 'active'),
        deviceCount: deviceCountMap.get(String(u.id)) ?? 0,
        openSupportTickets: openTicketMap.get(String(u.id)) ?? 0,
        lastLoginAt: (u.last_login_at as string | null) ?? null,
        createdAt: String(u.created_at),
        suspendedAt: (u.suspended_at as string | null) ?? null,
        suspensionReason: (u.suspension_reason as string | null) ?? null,
      })),
      page,
      limit,
      total: count ?? null,
    };
  },

  async getUserDetail(userId: string) {
    const admin = createSupabaseAdminClient();
    const { data: userRow, error } = await admin
      .from('profiles')
      .select(
        'id, full_name, email, phone_number, timezone, language, account_status, last_login_at, created_at, suspended_at, suspended_by, suspension_reason'
      )
      .eq('id', userId)
      .maybeSingle();

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to inspect user profile.');
    }
    if (!userRow) {
      throw new ApiError(404, 'NOT_FOUND', 'User profile not found.');
    }

    const [devRes, actRes, tickRes] = await Promise.all([
      admin
        .from('devices')
        .select('id, device_name, device_identifier, connection_status, relay_state, firmware_version, last_seen_at')
        .eq('owner_id', userId)
        .is('deleted_at', null),
      admin
        .from('security_audit_logs')
        .select('id, action, resource_type, result, created_at')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(20),
      admin
        .from('support_tickets')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(20),
    ]);

    const devices = devRes.data ?? [];
    const tickets = tickRes.data ?? [];

    return {
      user: {
        id: String(userRow.id),
        fullName: String(userRow.full_name),
        email: (userRow.email as string | null) ?? null,
        accountStatus: String(userRow.account_status),
        deviceCount: devices.length,
        openSupportTickets: tickets.filter((t) => t.status !== 'resolved' && t.status !== 'closed').length,
        lastLoginAt: (userRow.last_login_at as string | null) ?? null,
        createdAt: String(userRow.created_at),
        suspendedAt: (userRow.suspended_at as string | null) ?? null,
        suspensionReason: (userRow.suspension_reason as string | null) ?? null,
        phoneNumber: (userRow.phone_number as string | null) ?? null,
        timezone: String(userRow.timezone ?? 'UTC'),
        language: String(userRow.language ?? 'en'),
        suspendedBy: (userRow.suspended_by as string | null) ?? null,
      },
      devices: devices.map((d) => ({
        id: String(d.id),
        name: String(d.device_name),
        publicDeviceId: String(d.device_identifier),
        connectionStatus: String(d.connection_status ?? 'offline'),
        relayState: String(d.relay_state ?? 'UNKNOWN'),
        firmwareVersion: (d.firmware_version as string | null) ?? null,
        lastSeenAt: (d.last_seen_at as string | null) ?? null,
      })),
      recentActivity: (actRes.data ?? []).map((a) => ({
        id: String(a.id),
        action: String(a.action),
        resourceType: String(a.resource_type),
        result: String(a.result),
        createdAt: String(a.created_at),
      })),
      supportHistory: tickets.map((t) => ({
        id: String(t.id),
        ticketNumber: String(t.ticket_number),
        userId: (t.user_id as string | null) ?? null,
        requesterName: String(t.requester_name),
        requesterEmail: String(t.requester_email),
        deviceId: (t.device_id as string | null) ?? null,
        subject: String(t.subject),
        category: String(t.category),
        priority: t.priority as 'low' | 'normal' | 'high' | 'critical',
        status: t.status as 'open' | 'in_progress' | 'waiting_user' | 'escalated' | 'resolved' | 'closed',
        assignedAdminId: (t.assigned_admin_id as string | null) ?? null,
        escalatedSafety: Boolean(t.escalated_safety),
        createdAt: String(t.created_at),
        updatedAt: String(t.updated_at),
      })),
    };
  },

  async suspendUser(
    adminCtx: AdminAuthContext,
    targetUserId: string,
    input: { reason: string; notifyUser?: boolean }
  ) {
    if (targetUserId === adminCtx.userId) {
      throw new ApiError(400, 'INVALID_OPERATION', 'Administrators cannot suspend their own active session.');
    }

    const admin = createSupabaseAdminClient();
    const { data: target } = await admin
      .from('profiles')
      .select('id, email, account_status')
      .eq('id', targetUserId)
      .maybeSingle();

    if (!target) {
      throw new ApiError(404, 'NOT_FOUND', 'Target user account not found.');
    }

    const nowIso = new Date().toISOString();
    const { error } = await admin
      .from('profiles')
      .update({
        account_status: 'suspended',
        suspended_at: nowIso,
        suspended_by: adminCtx.userId,
        suspension_reason: input.reason.trim(),
        updated_at: nowIso,
      })
      .eq('id', targetUserId);

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Failed updating user suspension state.');
    }

    try {
      await admin.auth.admin.updateUserById(targetUserId, { ban_duration: '876000h' });
      await admin
        .from('user_auth_sessions')
        .update({ revoked_at: nowIso })
        .eq('user_id', targetUserId)
        .is('revoked_at', null);
    } catch {
      // Continue safely if running under mock Supabase without auth.admin
    }

    await recordAdminAudit({
      actorUserId: adminCtx.userId,
      action: 'ADMIN_USER_SUSPENDED',
      resourceType: 'user_account',
      resourceId: targetUserId,
      result: 'success',
      reason: input.reason.trim(),
      metadata: { targetEmail: target.email },
    });

    if (input.notifyUser !== false) {
      await notificationDispatcherService
        .dispatch({
          userId: targetUserId,
          eventType: 'device_health_report',
          sourceEventId: `account_suspended_${targetUserId}_${Date.now()}`,
          message: `Your SMART SWITCH account access was suspended by an administrator. Reason: ${input.reason.trim()}`,
        })
        .catch(() => undefined);
    }

    return { userId: targetUserId, accountStatus: 'suspended' };
  },

  async restoreUser(
    adminCtx: AdminAuthContext,
    targetUserId: string,
    input: { reason: string; notifyUser?: boolean }
  ) {
    const admin = createSupabaseAdminClient();
    const { data: target } = await admin
      .from('profiles')
      .select('id, email, account_status')
      .eq('id', targetUserId)
      .maybeSingle();

    if (!target) {
      throw new ApiError(404, 'NOT_FOUND', 'Target user account not found.');
    }

    const nowIso = new Date().toISOString();
    const { error } = await admin
      .from('profiles')
      .update({
        account_status: 'active',
        suspended_at: null,
        suspended_by: null,
        suspension_reason: null,
        updated_at: nowIso,
      })
      .eq('id', targetUserId);

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Failed restoring user account.');
    }

    try {
      await admin.auth.admin.updateUserById(targetUserId, { ban_duration: 'none' });
    } catch {
      // Optional in mock runtime
    }

    await recordAdminAudit({
      actorUserId: adminCtx.userId,
      action: 'ADMIN_USER_RESTORED',
      resourceType: 'user_account',
      resourceId: targetUserId,
      result: 'success',
      reason: input.reason.trim(),
      metadata: { targetEmail: target.email },
    });

    if (input.notifyUser !== false) {
      await notificationDispatcherService
        .dispatch({
          userId: targetUserId,
          eventType: 'device_health_report',
          sourceEventId: `account_restored_${targetUserId}_${Date.now()}`,
          message: `Your SMART SWITCH account access has been restored by an administrator.`,
        })
        .catch(() => undefined);
    }

    return { userId: targetUserId, accountStatus: 'active' };
  },
};
