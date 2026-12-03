import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  existingNotification: null as { id: string; created_at: string } | null,
  insertedNotifications: [] as Array<Record<string, unknown>>,
  deliveryAttempts: [] as Array<Record<string, unknown>>,
  failedAttemptRows: [] as Array<Record<string, unknown>>,
  updatedAttempts: [] as Array<{ id: string; patch: Record<string, unknown> }>,
  pushEnabled: 'false',
  pushFetchFail: false,
  brevoApiKey: '',
  brevoSenderEmail: '',
  prefs: {
    user_id: 'user-1',
    charging_events: true,
    automation_events: true,
    device_connectivity: true,
    safety_warnings: true,
    fault_notifications: true,
    push_enabled: true,
    email_alerts_enabled: false,
    in_app_enabled: true,
    channel_matrix: {},
  },
  emittedEvents: [] as Array<Record<string, unknown>>,
}));

vi.mock('../../../config/env.js', () => ({
  getEnv: () => ({
    EXPO_PUSH_ENABLED: state.pushEnabled,
    EXPO_ACCESS_TOKEN: '',
    BREVO_API_KEY: state.brevoApiKey,
    BREVO_SENDER_EMAIL: state.brevoSenderEmail,
    BREVO_SENDER_NAME: 'SMART SWITCH',
    BREVO_WEBHOOK_SECRET: '',
    APP_WEB_URL: 'https://app.smartswitch.example.com',
    SUPPORT_EMAIL: 'support@smartswitch.example.com',
    ADMIN_USER_EMAILS: '',
    EMAIL_ALERT_COOLDOWN_SECONDS: 900,
    EMAIL_MAX_RETRIES: 3,
    EMAIL_ALERT_WEBHOOK_URL: '',
  }),
}));

vi.mock('../../../config/logger.js', () => ({
  logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() },
}));

vi.mock('../../../integrations/websocket/websocket.server.js', () => ({
  websocketGateway: {
    emitToUser: (userId: string, event: Record<string, unknown>) => {
      state.emittedEvents.push({ userId, ...event });
    },
  },
}));

vi.mock('../../../config/supabase.js', () => ({
  createSupabaseAdminClient: () => ({
    from: (table: string) => {
      if (table === 'notifications') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: state.existingNotification }),
            }),
          }),
          insert: (row: Record<string, unknown>) => {
            const created = { id: `notif-${state.insertedNotifications.length + 1}`, created_at: '2026-12-03T12:00:00.000Z', ...row };
            state.insertedNotifications.push(created);
            return {
              select: () => ({
                single: async () => ({ data: created, error: null }),
              }),
            };
          },
        };
      }
      if (table === 'notification_preferences') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: state.prefs }),
            }),
          }),
        };
      }
      if (table === 'push_device_tokens') {
        return {
          select: () => ({
            eq: () => ({
              eq: async () => ({ data: [{ id: 'tok-1', token: 'ExponentPushToken[test123456789012]' }] }),
            }),
          }),
        };
      }
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { email: 'user@example.com', full_name: 'Test User' },
              }),
            }),
          }),
        };
      }
      if (table === 'notification_delivery_attempts') {
        return {
          insert: async (row: Record<string, unknown>) => {
            state.deliveryAttempts.push(row);
            return { error: null };
          },
          select: () => ({
            eq: () => ({
              lte: () => ({
                limit: async () => ({ data: state.failedAttemptRows }),
              }),
            }),
          }),
          update: (patch: Record<string, unknown>) => ({
            eq: async (_col: string, id: string) => {
              state.updatedAttempts.push({ id, patch });
              return { error: null };
            },
          }),
        };
      }
      return {};
    },
  }),
}));

import {
  buildDefaultPreferences,
  resolveEnabledChannelsForEvent,
} from '../services/notification-preference.service.js';
import { notificationDispatcherService } from '../services/notification-dispatcher.service.js';
import { moduleNotificationService } from '../services/notification.service.js';
import type { AuthenticatedUserContext } from '../../../types/express.js';

describe('Notifications Module (Simulated Channel & DB Fixtures)', () => {
  beforeEach(() => {
    state.existingNotification = null;
    state.insertedNotifications = [];
    state.deliveryAttempts = [];
    state.failedAttemptRows = [];
    state.updatedAttempts = [];
    state.emittedEvents = [];
    state.pushEnabled = 'false';
    state.brevoApiKey = '';
    state.brevoSenderEmail = '';
    state.prefs.email_alerts_enabled = false;
    vi.restoreAllMocks();
  });

  it('creates an inbox notification, emits in-app WebSocket event, and suppresses duplicate sourceEventId', async () => {
    const first = await notificationDispatcherService.dispatch({
      userId: 'user-1',
      deviceId: 'dev-1',
      deviceName: 'Desk Switch',
      eventType: 'charging_started',
      sourceEventId: 'evt_100',
    });

    expect(first.deduplicated).toBe(false);
    expect(state.insertedNotifications).toHaveLength(1);
    expect(state.emittedEvents).toHaveLength(1);
    expect(state.deliveryAttempts.some((d) => d.channel === 'in_app' && d.status === 'SENT')).toBe(true);

    // Simulate second retry of the same event hitting unique idempotency lookup
    state.existingNotification = { id: 'notif-1', created_at: '2026-12-03T12:00:00.000Z' };
    const duplicate = await notificationDispatcherService.dispatch({
      userId: 'user-1',
      deviceId: 'dev-1',
      eventType: 'charging_started',
      sourceEventId: 'evt_100',
    });

    expect(duplicate.deduplicated).toBe(true);
    expect(state.insertedNotifications).toHaveLength(1);
  });

  it('respects user category and channel preferences without suppressing other categories', () => {
    const prefs = buildDefaultPreferences('user-1');
    prefs.charging_events = false;
    prefs.email_alerts_enabled = true;

    expect(resolveEnabledChannelsForEvent(prefs, 'CHARGING', 'info')).toEqual([]);
    expect(resolveEnabledChannelsForEvent(prefs, 'SAFETY_FAULT', 'critical')).toEqual([
      'in_app',
      'push',
      'email',
    ]);
  });

  it('preserves notification record on push provider failure and supports retry exhaustion', async () => {
    state.pushEnabled = 'true';
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false, status: 503 }))
    );

    const out = await notificationDispatcherService.dispatch({
      userId: 'user-1',
      deviceId: 'dev-1',
      eventType: 'controller_fault',
      sourceEventId: 'evt_fault_1',
    });

    expect(out.notificationId).toBe('notif-1');
    const pushAttempt = state.deliveryAttempts.find((d) => d.channel === 'push');
    expect(pushAttempt?.status).toBe('FAILED');

    // Retry reaches max_attempts (3) and transitions cleanly to RETRY_EXHAUSTED
    state.failedAttemptRows = [
      {
        id: 'att-1',
        notification_id: 'notif-1',
        channel: 'push',
        attempt_count: 2,
        max_attempts: 3,
        notifications: {
          user_id: 'user-1',
          device_id: 'dev-1',
          title: 'Controller Fault Detected',
          message: 'Fault',
          category: 'SAFETY_FAULT',
          severity: 'critical',
          deep_link: 'smartswitch://app/faults',
          created_at: '2026-12-03T12:00:00.000Z',
        },
      },
    ];

    const retryRes = await notificationDispatcherService.retryFailedDeliveries();
    expect(retryRes.retried).toBe(1);
    expect(state.updatedAttempts[0].patch.status).toBe('RETRY_EXHAUSTED');
  });

  it('updates read/unread state cleanly for notification owners', async () => {
    const updatedRow = { id: 'notif-9', is_read: true, read_at: '2026-12-03T12:05:00.000Z' };
    const auth = {
      userId: 'user-1',
      supabase: {
        from: () => ({
          update: () => ({
            eq: () => ({
              eq: () => ({
                select: () => ({
                  maybeSingle: async () => ({ data: updatedRow, error: null }),
                }),
              }),
            }),
          }),
        }),
      },
    } as unknown as AuthenticatedUserContext;

    const marked = await moduleNotificationService.markRead(auth, 'notif-9');
    expect(marked.is_read).toBe(true);
  });

  it('sends critical alert emails via Brevo Transactional API v3 when BREVO_API_KEY and sender are configured', async () => {
    state.brevoApiKey = 'test-brevo-key';
    state.brevoSenderEmail = 'alerts@smartswitch.example.com';
    state.prefs.email_alerts_enabled = true;

    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 201,
      json: async () => ({ messageId: '<brevo-msg-123@smtp-relay.mailin.fr>' }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    const out = await notificationDispatcherService.dispatch({
      userId: 'user-1',
      deviceId: 'dev-1',
      eventType: 'controller_fault',
      sourceEventId: 'evt_brevo_1',
    });

    const emailAttempt = out.deliveries.find((d) => d.channel === 'email');
    expect(emailAttempt?.status).toBe('ACCEPTED_BY_BREVO');
    expect(emailAttempt?.providerMessageId).toBe('<brevo-msg-123@smtp-relay.mailin.fr>');
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.brevo.com/v3/smtp/email',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ 'api-key': 'test-brevo-key' }),
      })
    );
  });
});
