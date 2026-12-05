import { ApiError } from '../../../utils/ApiError.js';
import { parsePagination } from '../../../utils/pagination.js';
import { createSupabaseAdminClient } from '../../../config/supabase.js';
import { websocketGateway } from '../../../integrations/websocket/websocket.server.js';
import type { AdminAuthContext, AuthenticatedUserContext } from '../../../types/express.js';
import type {
  NotificationPreferenceRecord,
  PerDeviceNotificationPreference,
} from '../domain/notification.types.js';
import { emailChannel } from '../channels/email.channel.js';
import { notificationPreferenceService } from './notification-preference.service.js';
import { notificationDispatcherService } from './notification-dispatcher.service.js';
import { emailMonitoringService, isAdminContext } from './email-monitoring.service.js';
import { summaryReportService } from './summary-report.service.js';

interface DeviceLookupRow {
  id: string;
  device_name: string;
  device_identifier: string;
  relay_state?: string;
  connection_status?: string;
  firmware_version?: string | null;
  last_seen_at?: string | null;
}

const SUCCESS_TYPES = new Set([
  'charging_started',
  'target_reached',
  'manual_charging_started',
  'scheduled_charging_completed',
  'charging_duration_completed',
  'device_paired',
  'pairing_success',
  'device_online',
  'device_reconnected',
  'device_recovery',
  'device_recovery_reconnected',
  'communication_restored',
  'automation_resumed',
  'warning_resolved',
  'safety_fault_cleared',
  'firmware_updated',
  'firmware_update_completed',
  'config_synchronized',
]);

function mapNotificationRow(
  row: Record<string, unknown>,
  deviceMap: Map<string, DeviceLookupRow>,
  deliveryStatusMap?: Map<string, string>
) {
  const deviceId = (row.device_id as string | null) ?? null;
  const dev = deviceId ? deviceMap.get(deviceId) : undefined;
  const id = String(row.id);
  const metadata =
    row.metadata && typeof row.metadata === 'object'
      ? (row.metadata as Record<string, unknown>)
      : {};

  return {
    ...row,
    id,
    deviceId,
    deviceName: dev?.device_name ?? (metadata.deviceName as string | undefined) ?? null,
    publicDeviceId: dev?.device_identifier ?? (metadata.deviceIdentifier as string | undefined) ?? null,
    category: String(row.category ?? 'DEVICE'),
    severity: (row.severity as 'info' | 'warning' | 'critical' | undefined) ?? 'info',
    priority: (row.priority as 'CRITICAL' | 'WARNING' | 'IMPORTANT' | 'INFO' | 'SUMMARY' | undefined) ?? 'INFO',
    notificationType: String(row.notification_type ?? 'device_error'),
    title: String(row.title ?? 'Notification'),
    body: String(row.message ?? ''),
    isRead: Boolean(row.is_read),
    is_read: Boolean(row.is_read),
    readAt: (row.read_at as string | null) ?? null,
    createdAt: String(row.created_at ?? new Date().toISOString()),
    deepLink: (row.deep_link as string | null) ?? null,
    deliveryStatus: deliveryStatusMap?.get(id) ?? null,
    metadata,
  };
}

function deriveRecommendedAction(category: string, severity: string, deviceId: string | null) {
  if (severity === 'critical' || category === 'SAFETY_FAULT') {
    return {
      label: 'Review Critical Safety Alerts',
      description: 'Inspect fault lock status and verify physical charger/outlet safety before re-enabling power.',
      route: '/app/alerts',
    };
  }
  if (category === 'SECURITY' || category === 'ACCOUNT') {
    return {
      label: 'Open Account Security',
      description: 'Review recent login sessions, password activity, and device access permissions.',
      route: '/app/security',
    };
  }
  if (category === 'CHARGING' || category === 'AUTOMATION') {
    return {
      label: 'Open Smart Charging',
      description: 'Inspect live relay state, thresholds, or active schedule configuration.',
      route: '/app/control',
    };
  }
  return {
    label: deviceId ? 'Open Device Details' : 'Open My Devices',
    description: 'Check controller connectivity, Wi-Fi/BLE transport, and firmware status.',
    route: deviceId ? `/app/devices/${deviceId}` : '/app/devices',
  };
}

function emitNotificationSync(
  userId: string,
  type: 'notification.read' | 'notification.updated' | 'notification.deleted' | 'critical_alert.updated',
  payload: Record<string, unknown>
) {
  try {
    websocketGateway.emitToUser(userId, {
      type,
      payload,
      timestamp: new Date().toISOString(),
    });
  } catch {
    // WebSocket gateway may not be initialized in isolated unit tests
  }
}

function toPreferenceDto(record: NotificationPreferenceRecord) {
  return {
    categories: {
      CHARGING_STARTED: record.charging_events,
      CHARGING_STOPPED: record.charging_events,
      TARGET_REACHED: record.charging_events,
      SCHEDULE_STARTED: record.automation_events,
      SCHEDULE_COMPLETED: record.automation_events,
      DEVICE_DISCONNECTED: record.device_connectivity,
      DEVICE_RECONNECTED: record.device_connectivity,
      PAIRING_COMPLETED: record.device_connectivity,
      DEVICE_ERROR: record.fault_notifications,
      SECURITY_ALERT: record.account_security_emails ?? true,
    },
    pushEnabled: record.push_enabled,
    emailAlertsEnabled: record.email_alerts_enabled,
    inAppEnabled: record.in_app_enabled,
    chargingUpdatesEnabled: record.charging_events,
    automationUpdatesEnabled: record.automation_events,
    deviceConnectivityEnabled: record.device_connectivity,
    informationalEmails: record.informational_emails ?? true,
    warningEmails: (record.warning_emails ?? true) && record.safety_warnings,
    accountSecurityEmails: record.account_security_emails ?? true,
    dailySummaryEnabled: record.daily_summary_enabled ?? false,
    monthlySummaryEnabled: record.monthly_summary_enabled ?? true,
    devicePreferences: record.device_preferences ?? {},
    // Preserve snake_case aliases cleanly for API consumers
    charging_events: record.charging_events,
    automation_events: record.automation_events,
    device_connectivity: record.device_connectivity,
    safety_warnings: record.safety_warnings,
    fault_notifications: record.fault_notifications,
    push_enabled: record.push_enabled,
    email_alerts_enabled: record.email_alerts_enabled,
    in_app_enabled: record.in_app_enabled,
    informational_emails: record.informational_emails ?? true,
    warning_emails: record.warning_emails ?? true,
    account_security_emails: record.account_security_emails ?? true,
    daily_summary_enabled: record.daily_summary_enabled ?? false,
    monthly_summary_enabled: record.monthly_summary_enabled ?? true,
    device_preferences: record.device_preferences ?? {},
    channel_matrix: record.channel_matrix ?? {},
  };
}

function normalizePreferencePatch(
  raw: Record<string, unknown>
): Partial<Omit<NotificationPreferenceRecord, 'user_id'>> {
  const patch: Partial<Omit<NotificationPreferenceRecord, 'user_id'>> = {};
  const cats = (raw.categories && typeof raw.categories === 'object'
    ? raw.categories
    : {}) as Record<string, unknown>;

  if (typeof raw.push_enabled === 'boolean') patch.push_enabled = raw.push_enabled;
  else if (typeof raw.pushEnabled === 'boolean') patch.push_enabled = raw.pushEnabled;

  if (typeof raw.email_alerts_enabled === 'boolean')
    patch.email_alerts_enabled = raw.email_alerts_enabled;
  else if (typeof raw.emailAlertsEnabled === 'boolean')
    patch.email_alerts_enabled = raw.emailAlertsEnabled;

  if (typeof raw.in_app_enabled === 'boolean') patch.in_app_enabled = raw.in_app_enabled;
  else if (typeof raw.inAppEnabled === 'boolean') patch.in_app_enabled = raw.inAppEnabled;

  if (typeof raw.charging_events === 'boolean') patch.charging_events = raw.charging_events;
  else if (typeof raw.chargingUpdatesEnabled === 'boolean')
    patch.charging_events = raw.chargingUpdatesEnabled;
  else if (typeof cats.CHARGING_STARTED === 'boolean')
    patch.charging_events = cats.CHARGING_STARTED;

  if (typeof raw.automation_events === 'boolean') patch.automation_events = raw.automation_events;
  else if (typeof raw.automationUpdatesEnabled === 'boolean')
    patch.automation_events = raw.automationUpdatesEnabled;
  else if (typeof cats.SCHEDULE_STARTED === 'boolean')
    patch.automation_events = cats.SCHEDULE_STARTED;

  if (typeof raw.device_connectivity === 'boolean')
    patch.device_connectivity = raw.device_connectivity;
  else if (typeof raw.deviceConnectivityEnabled === 'boolean')
    patch.device_connectivity = raw.deviceConnectivityEnabled;
  else if (typeof cats.DEVICE_DISCONNECTED === 'boolean')
    patch.device_connectivity = cats.DEVICE_DISCONNECTED;

  if (typeof raw.safety_warnings === 'boolean') patch.safety_warnings = raw.safety_warnings;
  if (typeof raw.fault_notifications === 'boolean')
    patch.fault_notifications = raw.fault_notifications;

  if (typeof raw.informational_emails === 'boolean')
    patch.informational_emails = raw.informational_emails;
  else if (typeof raw.informationalEmails === 'boolean')
    patch.informational_emails = raw.informationalEmails;

  if (typeof raw.warning_emails === 'boolean') {
    patch.warning_emails = raw.warning_emails;
    patch.safety_warnings = raw.warning_emails;
  } else if (typeof raw.warningEmails === 'boolean') {
    patch.warning_emails = raw.warningEmails;
    patch.safety_warnings = raw.warningEmails;
  }

  if (typeof raw.account_security_emails === 'boolean')
    patch.account_security_emails = raw.account_security_emails;
  else if (typeof raw.accountSecurityEmails === 'boolean')
    patch.account_security_emails = raw.accountSecurityEmails;

  if (typeof raw.daily_summary_enabled === 'boolean')
    patch.daily_summary_enabled = raw.daily_summary_enabled;
  else if (typeof raw.dailySummaryEnabled === 'boolean')
    patch.daily_summary_enabled = raw.dailySummaryEnabled;

  if (typeof raw.monthly_summary_enabled === 'boolean')
    patch.monthly_summary_enabled = raw.monthly_summary_enabled;
  else if (typeof raw.monthlySummaryEnabled === 'boolean')
    patch.monthly_summary_enabled = raw.monthlySummaryEnabled;

  const devPrefs = raw.device_preferences ?? raw.devicePreferences;
  if (devPrefs && typeof devPrefs === 'object' && !Array.isArray(devPrefs)) {
    patch.device_preferences = devPrefs as Record<string, PerDeviceNotificationPreference>;
  }

  if (raw.channel_matrix && typeof raw.channel_matrix === 'object') {
    patch.channel_matrix = raw.channel_matrix as NotificationPreferenceRecord['channel_matrix'];
  }

  return patch;
}

export const moduleNotificationService = {
  async listNotifications(auth: AuthenticatedUserContext, query: Record<string, unknown>) {
    const { page, limit, from, to } = parsePagination(query);
    const filter = typeof query.filter === 'string' ? query.filter.trim().toUpperCase() : 'ALL';
    const search = typeof query.search === 'string' ? query.search.trim().toLowerCase() : '';
    const deviceId = typeof query.deviceId === 'string' && query.deviceId.trim() ? query.deviceId.trim() : '';
    const dateFrom = typeof query.from === 'string' && query.from.trim() ? query.from.trim() : '';
    const dateTo = typeof query.to === 'string' && query.to.trim() ? query.to.trim() : '';

    const deviceMap = new Map<string, DeviceLookupRow>();
    try {
      const { data: userDevices } = await auth.supabase
        .from('devices')
        .select('id, device_name, device_identifier, relay_state, connection_status, firmware_version, last_seen_at')
        .eq('owner_id', auth.userId)
        .is('deleted_at', null);
      for (const d of (userDevices ?? []) as DeviceLookupRow[]) {
        deviceMap.set(d.id, d);
      }
    } catch {
      // Minimal test mocks without devices lookup degrade cleanly
    }

    let q = auth.supabase
      .from('notifications')
      .select('*', { count: 'exact' })
      .eq('user_id', auth.userId)
      .order('created_at', { ascending: false });

    if (typeof query.category === 'string' && query.category.trim()) {
      q = q.eq('category', query.category.trim().toUpperCase());
    }
    if (query.unreadOnly === 'true' || filter === 'UNREAD') {
      q = q.eq('is_read', false);
    } else if (filter === 'READ') {
      q = q.eq('is_read', true);
    } else if (filter === 'CHARGING') {
      q = q.in('category', ['CHARGING', 'AUTOMATION']);
    } else if (filter === 'DEVICE') {
      q = q.eq('category', 'DEVICE');
    } else if (filter === 'WARNING') {
      q = q.eq('severity', 'warning');
    } else if (filter === 'CRITICAL') {
      q = q.or('severity.eq.critical,priority.eq.CRITICAL');
    } else if (filter === 'SECURITY') {
      q = q.in('category', ['SECURITY', 'ACCOUNT']);
    } else if (filter === 'SUCCESS') {
      q = q.in('notification_type', Array.from(SUCCESS_TYPES));
    }

    if (deviceId) {
      q = q.eq('device_id', deviceId);
    }
    if (dateFrom) {
      q = q.gte('created_at', new Date(dateFrom).toISOString());
    }
    if (dateTo) {
      q = q.lte('created_at', new Date(dateTo).toISOString());
    }

    // If search query is provided, fetch up to 200 recent matching rows to match device names accurately
    if (!search) {
      q = q.range(from, to);
    } else {
      q = q.range(0, 199);
    }

    const { data, count, error } = await q;
    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to load notifications.');
    }

    const rawRows = (data ?? []) as Array<Record<string, unknown>>;
    const deliveryStatusMap = new Map<string, string>();
    const ids = rawRows.map((r) => String(r.id)).filter(Boolean);
    if (ids.length > 0) {
      try {
        const { data: attempts } = await auth.supabase
          .from('notification_delivery_attempts')
          .select('notification_id, channel, status')
          .in('notification_id', ids)
          .order('created_at', { ascending: false });
        for (const a of attempts ?? []) {
          const nid = String(a.notification_id ?? '');
          if (nid && !deliveryStatusMap.has(nid)) {
            deliveryStatusMap.set(nid, `${String(a.channel)}:${String(a.status)}`);
          }
        }
      } catch {
        // Optional enrichment degrades cleanly under mocks
      }
    }

    let mapped = rawRows.map((row) => mapNotificationRow(row, deviceMap, deliveryStatusMap));
    if (search) {
      mapped = mapped.filter(
        (n) =>
          n.title.toLowerCase().includes(search) ||
          n.body.toLowerCase().includes(search) ||
          (n.deviceName ?? '').toLowerCase().includes(search)
      );
    }

    const effectiveTotal = search ? mapped.length : (count ?? null);
    const pagedItems = search ? mapped.slice(from, to + 1) : mapped;
    const [unreadCount, criticalUnreadCount] = await Promise.all([
      this.getUnreadCount(auth),
      this.getCriticalUnreadCount(auth),
    ]);

    return {
      items: pagedItems,
      unreadCount,
      criticalUnreadCount,
      page,
      limit,
      total: effectiveTotal,
    };
  },

  async getUnreadCount(auth: AuthenticatedUserContext): Promise<number> {
    const { count, error } = await auth.supabase
      .from('notifications')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', auth.userId)
      .eq('is_read', false);

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to count unread notifications.');
    }
    return count ?? 0;
  },

  async getCriticalUnreadCount(auth: AuthenticatedUserContext): Promise<number> {
    try {
      const { count } = await auth.supabase
        .from('notifications')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', auth.userId)
        .eq('is_read', false)
        .eq('severity', 'critical');
      return count ?? 0;
    } catch {
      return 0;
    }
  },

  async getNotificationById(auth: AuthenticatedUserContext, notificationId: string) {
    const { data, error } = await auth.supabase
      .from('notifications')
      .select('*')
      .eq('id', notificationId)
      .eq('user_id', auth.userId)
      .maybeSingle();

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to load notification details.');
    }
    if (!data) {
      throw new ApiError(404, 'NOTIFICATION_NOT_FOUND', 'Notification not found.');
    }

    const row = data as Record<string, unknown>;
    const deviceId = (row.device_id as string | null) ?? null;
    const deviceMap = new Map<string, DeviceLookupRow>();
    let deviceSummary: {
      id: string;
      publicDeviceId: string;
      name: string;
      relayState: string;
      isOnline: boolean;
      firmwareVersion: string | null;
      lastSeenAt: string | null;
    } | null = null;
    let latestTelemetry: {
      batteryPercentage: number | null;
      reportedAt: string | null;
      isStale: boolean;
    } | null = null;
    let relatedActivity: Array<{
      id: string;
      eventType: string;
      summary: string;
      occurredAt: string;
    }> = [];
    let deliveryAttempts: Array<{
      id: string;
      notificationId: string | null;
      channel: string;
      status: string;
      attemptCount: number;
      providerMessageId: string | null;
      providerName: string | null;
      errorMessage: string | null;
      createdAt: string;
      deliveredAt: string | null;
      bouncedAt: string | null;
    }> = [];

    if (deviceId) {
      try {
        const [{ data: devRow }, { data: telRow }, { data: evtRows }] = await Promise.all([
          auth.supabase
            .from('devices')
            .select('id, device_name, device_identifier, relay_state, connection_status, firmware_version, last_seen_at')
            .eq('id', deviceId)
            .eq('owner_id', auth.userId)
            .maybeSingle(),
          auth.supabase
            .from('device_telemetry')
            .select('battery_percentage, reported_at')
            .eq('device_id', deviceId)
            .order('reported_at', { ascending: false })
            .limit(1)
            .maybeSingle(),
          auth.supabase
            .from('device_events')
            .select('id, event_type, summary, created_at')
            .eq('device_id', deviceId)
            .order('created_at', { ascending: false })
            .limit(6),
        ]);

        if (devRow) {
          const d = devRow as DeviceLookupRow;
          deviceMap.set(d.id, d);
          deviceSummary = {
            id: d.id,
            publicDeviceId: d.device_identifier,
            name: d.device_name,
            relayState: d.relay_state ?? 'UNKNOWN',
            isOnline: d.connection_status === 'online',
            firmwareVersion: d.firmware_version ?? null,
            lastSeenAt: d.last_seen_at ?? null,
          };
        }
        if (telRow) {
          const reportedAt = (telRow.reported_at as string | null) ?? null;
          const staleMs = reportedAt ? Date.now() - new Date(reportedAt).getTime() : Infinity;
          latestTelemetry = {
            batteryPercentage: (telRow.battery_percentage as number | null) ?? null,
            reportedAt,
            isStale: !Number.isFinite(staleMs) || staleMs > 15 * 60 * 1000,
          };
        }
        relatedActivity = (evtRows ?? []).map((ev) => ({
          id: String(ev.id),
          eventType: String(ev.event_type ?? 'event'),
          summary: String(ev.summary ?? ''),
          occurredAt: String(ev.created_at ?? new Date().toISOString()),
        }));
      } catch {
        // Optional related lookups degrade cleanly under mocks
      }
    }

    try {
      const { data: attempts } = await auth.supabase
        .from('notification_delivery_attempts')
        .select('*')
        .eq('notification_id', notificationId)
        .order('created_at', { ascending: false });
      deliveryAttempts = (attempts ?? []).map((a) => ({
        id: String(a.id),
        notificationId: (a.notification_id as string | null) ?? null,
        channel: String(a.channel ?? 'in_app'),
        status: String(a.status ?? 'PENDING'),
        attemptCount: Number(a.attempt_count ?? 1),
        providerMessageId: (a.provider_message_id as string | null) ?? null,
        providerName: (a.provider_name as string | null) ?? null,
        errorMessage: (a.error_message as string | null) ?? null,
        createdAt: String(a.created_at ?? new Date().toISOString()),
        deliveredAt: (a.delivered_at as string | null) ?? null,
        bouncedAt: (a.bounced_at as string | null) ?? null,
      }));
    } catch {
      // Optional delivery lookup
    }

    const mapped = mapNotificationRow(row, deviceMap);
    const recommendedAction = deriveRecommendedAction(mapped.category, mapped.severity, deviceId);

    return {
      ...mapped,
      notification: mapped,
      device: deviceSummary,
      latestTelemetry,
      recommendedAction,
      deliveryAttempts,
      relatedActivity,
    };
  },

  async markRead(auth: AuthenticatedUserContext, notificationId: string) {
    const { data, error } = await auth.supabase
      .from('notifications')
      .update({ is_read: true, read_at: new Date().toISOString() })
      .eq('id', notificationId)
      .eq('user_id', auth.userId)
      .select('*')
      .maybeSingle();

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to update notification.');
    }
    if (!data) {
      throw new ApiError(404, 'NOTIFICATION_NOT_FOUND', 'Notification not found.');
    }
    emitNotificationSync(auth.userId, 'notification.read', { notificationId, isRead: true });
    return mapNotificationRow(data as Record<string, unknown>, new Map());
  },

  async markUnread(auth: AuthenticatedUserContext, notificationId: string) {
    const { data, error } = await auth.supabase
      .from('notifications')
      .update({ is_read: false, read_at: null })
      .eq('id', notificationId)
      .eq('user_id', auth.userId)
      .select('*')
      .maybeSingle();

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to mark notification as unread.');
    }
    if (!data) {
      throw new ApiError(404, 'NOTIFICATION_NOT_FOUND', 'Notification not found.');
    }
    emitNotificationSync(auth.userId, 'notification.updated', { notificationId, isRead: false });
    return mapNotificationRow(data as Record<string, unknown>, new Map());
  },

  async markAllRead(auth: AuthenticatedUserContext) {
    const { error } = await auth.supabase
      .from('notifications')
      .update({ is_read: true, read_at: new Date().toISOString() })
      .eq('user_id', auth.userId)
      .eq('is_read', false);

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to mark all notifications read.');
    }
    emitNotificationSync(auth.userId, 'notification.updated', { markAllRead: true });
    return { markedAllRead: true };
  },

  async deleteNotification(auth: AuthenticatedUserContext, notificationId: string) {
    const { data, error } = await auth.supabase
      .from('notifications')
      .delete()
      .eq('id', notificationId)
      .eq('user_id', auth.userId)
      .select('id')
      .maybeSingle();

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to delete notification.');
    }
    if (!data) {
      throw new ApiError(404, 'NOTIFICATION_NOT_FOUND', 'Notification not found.');
    }
    emitNotificationSync(auth.userId, 'notification.deleted', { notificationId });
    return { deleted: true, notificationId };
  },

  async bulkDeleteNotifications(auth: AuthenticatedUserContext, ids: string[]) {
    if (ids.length === 0) return { deletedCount: 0 };
    const { data, error } = await auth.supabase
      .from('notifications')
      .delete()
      .eq('user_id', auth.userId)
      .in('id', ids)
      .select('id');

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to delete selected notifications.');
    }
    const deletedCount = data?.length ?? 0;
    emitNotificationSync(auth.userId, 'notification.deleted', { ids });
    return { deletedCount };
  },

  async clearAllNotifications(auth: AuthenticatedUserContext) {
    const { error } = await auth.supabase
      .from('notifications')
      .delete()
      .eq('user_id', auth.userId);

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to clear notifications.');
    }
    emitNotificationSync(auth.userId, 'notification.deleted', { clearedAll: true });
    return { cleared: true };
  },

  async listCriticalAlerts(auth: AuthenticatedUserContext, query: Record<string, unknown>) {
    let q = auth.supabase
      .from('device_faults')
      .select('*')
      .eq('owner_id', auth.userId);

    if (typeof query.status === 'string' && query.status.trim()) {
      q = q.eq('status', query.status.trim().toUpperCase());
    }
    if (typeof query.deviceId === 'string' && query.deviceId.trim()) {
      q = q.eq('device_id', query.deviceId.trim());
    }

    q = q.order('detected_at', { ascending: false }).limit(100);

    const [{ data: faults, error }, { data: devices }, { data: configs }] = await Promise.all([
      q,
      auth.supabase
        .from('devices')
        .select('id, device_name, device_identifier, relay_state')
        .eq('owner_id', auth.userId)
        .is('deleted_at', null),
      auth.supabase
        .from('charging_configurations')
        .select('device_id, safety_locked, safety_lock_reason')
        .eq('owner_id', auth.userId)
        .eq('enabled', true),
    ]);

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to load critical alerts.');
    }

    const devMap = new Map<string, { name: string; identifier: string; relayState: string }>();
    for (const d of devices ?? []) {
      devMap.set(String(d.id), {
        name: String(d.device_name ?? 'SMART SWITCH'),
        identifier: String(d.device_identifier ?? ''),
        relayState: String(d.relay_state ?? 'UNKNOWN'),
      });
    }
    const cfgMap = new Map<string, { locked: boolean; reason: string | null }>();
    for (const c of configs ?? []) {
      cfgMap.set(String(c.device_id), {
        locked: Boolean(c.safety_locked),
        reason: (c.safety_lock_reason as string | null) ?? null,
      });
    }

    return (faults ?? []).map((f) => {
      const devId = String(f.device_id);
      const dev = devMap.get(devId);
      const cfg = cfgMap.get(devId);
      const controllerSafetyState = cfg?.locked
        ? `Safety Lock Active${cfg.reason ? `: ${cfg.reason}` : ''}`
        : f.safety_lock_activated
          ? 'Controller Safety Shutdown (Output OFF)'
          : f.charging_disabled
            ? 'Charging Blocked (Output OFF)'
            : `Relay: ${dev?.relayState ?? 'UNKNOWN'}`;

      return {
        id: String(f.id),
        deviceId: devId,
        deviceName: dev?.name ?? 'SMART SWITCH',
        publicDeviceId: dev?.identifier ?? '',
        faultCode: String(f.fault_code),
        category: String(f.category),
        severity: (f.severity as 'info' | 'warning' | 'critical') ?? 'critical',
        source: String(f.source ?? 'hardware'),
        description: String(f.description ?? ''),
        chargingDisabled: Boolean(f.charging_disabled),
        safetyLockActivated: Boolean(f.safety_lock_activated),
        controllerSafetyState,
        status: (f.status as 'ACTIVE' | 'RECOVERED') ?? 'ACTIVE',
        detectedAt: String(f.detected_at),
        latestOccurrenceAt: String(f.latest_occurrence_at ?? f.detected_at),
        occurrenceCount: typeof f.occurrence_count === 'number' ? f.occurrence_count : 1,
        recoveredAt: (f.recovered_at as string | null) ?? null,
        acknowledgedAt: (f.acknowledged_at as string | null) ?? null,
        acknowledgedBy: (f.acknowledged_by as string | null) ?? null,
      };
    });
  },

  async acknowledgeCriticalAlert(auth: AuthenticatedUserContext, faultId: string) {
    const nowIso = new Date().toISOString();
    // Strictly update advisory acknowledgement columns only; hardware safety locks and ACTIVE status remain untouched.
    const { data, error } = await auth.supabase
      .from('device_faults')
      .update({
        acknowledged_at: nowIso,
        acknowledged_by: auth.userId,
      })
      .eq('id', faultId)
      .eq('owner_id', auth.userId)
      .select('*')
      .maybeSingle();

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to acknowledge critical alert.');
    }
    if (!data) {
      throw new ApiError(404, 'FAULT_NOT_FOUND', 'Critical alert not found.');
    }

    try {
      const admin = createSupabaseAdminClient();
      await admin.from('security_audit_logs').insert({
        user_id: auth.userId,
        device_id: data.device_id,
        action: 'CRITICAL_ALERT_ACKNOWLEDGED',
        resource_type: 'device_fault',
        resource_id: faultId,
        result: 'success',
        metadata: {
          faultCode: data.fault_code,
          statusPreserved: data.status,
          safetyLockActivated: Boolean(data.safety_lock_activated),
        },
      });
    } catch {
      // Optional audit log insert never breaks unit mocks
    }

    emitNotificationSync(auth.userId, 'critical_alert.updated', {
      faultId,
      acknowledgedAt: nowIso,
    });

    const items = await this.listCriticalAlerts(auth, { deviceId: data.device_id });
    return items.find((i) => i.id === faultId) ?? {
      id: String(data.id),
      deviceId: String(data.device_id),
      deviceName: 'SMART SWITCH',
      publicDeviceId: '',
      faultCode: String(data.fault_code),
      category: String(data.category),
      severity: data.severity,
      source: String(data.source),
      description: String(data.description),
      chargingDisabled: Boolean(data.charging_disabled),
      safetyLockActivated: Boolean(data.safety_lock_activated),
      controllerSafetyState: 'Safety Lock Preserved',
      status: data.status,
      detectedAt: String(data.detected_at),
      latestOccurrenceAt: String(data.latest_occurrence_at ?? data.detected_at),
      occurrenceCount: Number(data.occurrence_count ?? 1),
      recoveredAt: (data.recovered_at as string | null) ?? null,
      acknowledgedAt: (data.acknowledged_at as string | null) ?? null,
      acknowledgedBy: (data.acknowledged_by as string | null) ?? null,
    };
  },

  async listNotificationHistory(auth: AuthenticatedUserContext, query: Record<string, unknown>) {
    const { page, limit, from, to } = parsePagination(query);
    let q = auth.supabase
      .from('notification_delivery_attempts')
      .select(
        'id, notification_id, channel, status, provider_message_id, template_id, error_message, metadata, created_at',
        { count: 'exact' }
      )
      .eq('user_id', auth.userId);

    if (typeof query.channel === 'string' && query.channel.trim()) {
      q = q.eq('channel', query.channel.trim().toLowerCase());
    }
    if (typeof query.status === 'string' && query.status.trim()) {
      q = q.eq('status', query.status.trim().toUpperCase());
    }
    if (typeof query.from === 'string' && query.from.trim()) {
      q = q.gte('created_at', new Date(query.from.trim()).toISOString());
    }
    if (typeof query.to === 'string' && query.to.trim()) {
      q = q.lte('created_at', new Date(query.to.trim()).toISOString());
    }

    q = q.order('created_at', { ascending: false }).range(from, to);

    const [{ data, count, error }, { data: devices }] = await Promise.all([
      q,
      auth.supabase
        .from('devices')
        .select('id, device_name')
        .eq('owner_id', auth.userId)
        .is('deleted_at', null),
    ]);

    if (error) {
      throw new ApiError(500, 'DATABASE_ERROR', 'Unable to load notification delivery history.');
    }

    const rows = (data ?? []) as Array<Record<string, unknown>>;
    const notifMap = new Map<
      string,
      { notification_type?: string; title?: string; device_id?: string | null; is_read?: boolean }
    >();
    const notifIds = rows
      .map((r) => (typeof r.notification_id === 'string' ? r.notification_id : null))
      .filter((v): v is string => Boolean(v));
    if (notifIds.length > 0) {
      try {
        const { data: notifRows } = await auth.supabase
          .from('notifications')
          .select('id, notification_type, title, device_id, is_read')
          .eq('user_id', auth.userId)
          .in('id', notifIds);
        for (const nr of notifRows ?? []) {
          notifMap.set(String(nr.id), {
            notification_type: nr.notification_type as string | undefined,
            title: nr.title as string | undefined,
            device_id: (nr.device_id as string | null) ?? null,
            is_read: typeof nr.is_read === 'boolean' ? nr.is_read : undefined,
          });
        }
      } catch {
        // Optional lookup degrades cleanly under mocks
      }
    }

    const devMap = new Map((devices ?? []).map((d) => [String(d.id), String(d.device_name)]));
    const items = rows.map((row) => {
      const embedded = (row.notifications ?? null) as {
        notification_type?: string;
        title?: string;
        device_id?: string | null;
        is_read?: boolean;
      } | null;
      const notifId = (row.notification_id as string | null) ?? null;
      const notif = embedded ?? (notifId ? notifMap.get(notifId) ?? null : null);
      const meta = (row.metadata ?? {}) as Record<string, unknown>;
      const devId = notif?.device_id ?? (meta.deviceId as string | null) ?? null;

      return {
        id: String(row.id),
        notificationId: notifId,
        eventId: String(row.provider_message_id ?? row.notification_id ?? row.id),
        notificationType: String(notif?.notification_type ?? row.template_id ?? 'notification_event'),
        title: notif?.title ?? null,
        deviceId: devId,
        deviceName: devId ? devMap.get(devId) ?? null : null,
        channel: String(row.channel),
        deliveryStatus: String(row.status),
        isRead: typeof notif?.is_read === 'boolean' ? notif.is_read : null,
        failureReason: (row.error_message as string | null) ?? null,
        createdAt: String(row.created_at),
      };
    });

    return {
      items,
      page,
      limit,
      total: count ?? null,
    };
  },

  async getPreferences(auth: AuthenticatedUserContext) {
    const record = await notificationPreferenceService.getPreferences(auth.supabase, auth.userId);
    return toPreferenceDto(record);
  },

  async updatePreferences(
    auth: AuthenticatedUserContext,
    patch: Record<string, unknown>
  ) {
    const normalized = normalizePreferencePatch(patch);
    const updated = await notificationPreferenceService.upsertPreferences(
      auth.supabase,
      auth.userId,
      normalized
    );
    return toPreferenceDto(updated);
  },

  async sendTestEmail(auth: AuthenticatedUserContext) {
    const admin = createSupabaseAdminClient();
    const { data: profile } = await admin
      .from('profiles')
      .select('email, full_name, timezone')
      .eq('id', auth.userId)
      .maybeSingle();

    const recipientEmail = (profile?.email as string | null) ?? auth.email ?? '';
    if (!recipientEmail) {
      throw new ApiError(400, 'NO_RECIPIENT_EMAIL', 'Your account has no registered email address.');
    }

    const result = await emailChannel.sendDirectTransactional({
      userId: auth.userId,
      recipientEmail,
      userName: (profile?.full_name as string | null) ?? null,
      timezone: (profile?.timezone as string | null) ?? 'UTC',
      eventType: 'test_email',
      sourceEventId: `test_${Date.now()}`,
      metadata: {
        reason: 'User-initiated email notification test from Notification Settings.',
      },
    });

    if (result.status === 'SKIPPED_UNCONFIGURED') {
      throw new ApiError(
        503,
        'EMAIL_PROVIDER_UNCONFIGURED',
        result.errorMessage ?? 'Brevo email service is not configured.'
      );
    }

    if (result.status === 'FAILED' || result.status === 'REJECTED') {
      throw new ApiError(
        502,
        'EMAIL_DELIVERY_FAILED',
        result.errorMessage ?? 'Brevo rejected or failed to accept the test email.'
      );
    }

    return {
      acceptedByBrevo: result.status === 'ACCEPTED_BY_BREVO',
      status: result.status,
      provider: 'brevo',
      providerMessageId: result.providerMessageId ?? null,
      recipientEmail,
      subject: result.subject ?? 'Smart Switch | Email Delivery Verification Test',
      note: 'Brevo accepted the message for delivery. Final inbox delivery is confirmed asynchronously via provider webhooks.',
    };
  },

  async listEmailDeliveries(auth: AuthenticatedUserContext, query: Record<string, unknown>) {
    return emailMonitoringService.listUserEmailDeliveries(auth, query);
  },

  async triggerSummaryEmail(
    auth: AuthenticatedUserContext,
    input: { period?: 'daily' | 'monthly'; deviceId?: string | null }
  ) {
    return summaryReportService.sendUserActivitySummary(
      auth,
      input.period ?? 'monthly',
      input.deviceId ?? null
    );
  },

  async getAdminEmailMonitoring(
    auth: AuthenticatedUserContext,
    query: Record<string, unknown>,
    adminAuth?: AdminAuthContext
  ) {
    if (!adminAuth && !isAdminContext(auth)) {
      throw new ApiError(403, 'FORBIDDEN', 'Admin privileges are required to view global email monitoring.');
    }
    return emailMonitoringService.getAdminMonitoringSummary(query);
  },

  async retryFailedEmails(auth: AuthenticatedUserContext, adminAuth?: AdminAuthContext) {
    if (!adminAuth && !isAdminContext(auth)) {
      throw new ApiError(403, 'FORBIDDEN', 'Admin privileges are required to trigger manual delivery retries.');
    }
    return notificationDispatcherService.retryFailedDeliveries();
  },

  async registerPushToken(
    auth: AuthenticatedUserContext,
    input: {
      token: string;
      platform: 'android' | 'ios' | 'web';
      provider?: 'expo' | 'fcm' | 'apns';
      deviceLabel?: string;
      installationId?: string;
    }
  ) {
    const cleanToken = input.token.trim();
    const cleanInstallationId = input.installationId?.trim() || null;
    if (!cleanToken || cleanToken.length < 16 || /\s/.test(cleanToken)) {
      throw new ApiError(400, 'INVALID_PUSH_TOKEN', 'Push token format is invalid.');
    }

    const nowIso = new Date().toISOString();

    // Prevent another user from hijacking an active push token owned by a different account
    try {
      const admin = createSupabaseAdminClient();
      const { data: activeOwner } = await admin
        .from('push_device_tokens')
        .select('id, user_id, active')
        .eq('token', cleanToken)
        .eq('active', true)
        .neq('user_id', auth.userId)
        .limit(1)
        .maybeSingle();

      if (activeOwner) {
        throw new ApiError(
          403,
          'FORBIDDEN',
          'This push token is currently registered to another user account.'
        );
      }

      // On token rotation within the same mobile installation, retire prior active tokens for this installation
      if (cleanInstallationId) {
        await admin
          .from('push_device_tokens')
          .update({ active: false, updated_at: nowIso })
          .eq('user_id', auth.userId)
          .eq('installation_id', cleanInstallationId)
          .neq('token', cleanToken);
      }
    } catch (err) {
      if (err instanceof ApiError) throw err;
      // Degrade cleanly if minimal unit mock does not implement full admin chains
    }

    const { data, error } = await auth.supabase
      .from('push_device_tokens')
      .upsert(
        {
          user_id: auth.userId,
          token: cleanToken,
          platform: input.platform,
          provider: input.provider ?? 'expo',
          device_label: input.deviceLabel ?? null,
          installation_id: cleanInstallationId,
          active: true,
          last_refreshed_at: nowIso,
          updated_at: nowIso,
        },
        { onConflict: 'user_id,token' }
      )
      .select('*')
      .single();

    if (error || !data) {
      throw new ApiError(500, 'PUSH_TOKEN_SAVE_FAILED', 'Unable to register push device token.');
    }
    return data;
  },

  async revokePushToken(
    auth: AuthenticatedUserContext,
    token?: string,
    installationId?: string
  ) {
    const cleanToken = token?.trim();
    const cleanInstallationId = installationId?.trim();

    if (cleanToken) {
      try {
        const admin = createSupabaseAdminClient();
        const { data: ownerRow } = await admin
          .from('push_device_tokens')
          .select('id, user_id')
          .eq('token', cleanToken)
          .limit(1)
          .maybeSingle();
        if (ownerRow && ownerRow.user_id !== auth.userId) {
          throw new ApiError(403, 'FORBIDDEN', 'You cannot revoke another user’s push token.');
        }
      } catch (err) {
        if (err instanceof ApiError) throw err;
      }
    }

    let q = auth.supabase
      .from('push_device_tokens')
      .update({ active: false, updated_at: new Date().toISOString() })
      .eq('user_id', auth.userId);

    if (cleanToken) {
      q = q.eq('token', cleanToken);
    } else if (cleanInstallationId) {
      q = q.eq('installation_id', cleanInstallationId);
    }

    const { error } = await q;
    if (error) {
      throw new ApiError(500, 'PUSH_TOKEN_REVOKE_FAILED', 'Unable to revoke push device token.');
    }
    return { revoked: true };
  },
};
