import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';

const state = vi.hoisted(() => ({
  brevoApiKey: 'test-brevo-key',
  brevoSenderEmail: 'alerts@smartswitch.example.com',
  brevoWebhookSecret: 'webhook-test-secret-123',
  adminEmails: 'admin@example.com',
  authUserEmail: 'user@example.com',
  authUserId: 'user-1',
  cooldownRow: null as { cooldown_key: string; last_sent_at: string; suppressed_count: number } | null,
  webhookSeen: false,
  webhookEvents: [] as Array<Record<string, unknown>>,
  deliveryAttempts: [] as Array<Record<string, unknown>>,
  updatedAttempts: [] as Array<Record<string, unknown>>,
  insertedNotifications: [] as Array<Record<string, unknown>>,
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
    informational_emails: true,
    warning_emails: true,
    account_security_emails: true,
    daily_summary_enabled: false,
    monthly_summary_enabled: true,
    device_preferences: {},
    channel_matrix: {},
  } as Record<string, unknown>,
}));

vi.mock('../../../config/env.js', () => ({
  getEnv: () => ({
    NODE_ENV: 'production',
    PORT: 4000,
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_ANON_KEY: 'anon',
    SUPABASE_SERVICE_ROLE_KEY: 'srv',
    DATABASE_URL: '',
    PG_SSL_REJECT_UNAUTHORIZED: 'false',
    CORS_ALLOWED_ORIGINS: 'http://localhost:5173',
    DEVICE_COMMAND_HMAC_SECRET: 'hmac-test',
    MQTT_BROKER_URL: '',
    MQTT_USERNAME: '',
    MQTT_PASSWORD: '',
    MQTT_CLIENT_ID_PREFIX: 'smart-switch',
    RATE_LIMIT_WINDOW_MS: 900000,
    RATE_LIMIT_MAX_REQUESTS: 200,
    AUTH_RATE_LIMIT_MAX: 30,
    EXPO_PUSH_ENABLED: 'false',
    EXPO_ACCESS_TOKEN: '',
    FIREBASE_PROJECT_ID: 'example-firebase',
    BREVO_API_KEY: state.brevoApiKey,
    BREVO_SENDER_EMAIL: state.brevoSenderEmail,
    BREVO_SENDER_NAME: 'SMART SWITCH',
    BREVO_WEBHOOK_SECRET: state.brevoWebhookSecret,
    APP_WEB_URL: 'https://app.smartswitch.example.com',
    SUPPORT_EMAIL: 'support@smartswitch.example.com',
    ADMIN_USER_EMAILS: state.adminEmails,
    EMAIL_ALERT_COOLDOWN_SECONDS: 900,
    EMAIL_MAX_RETRIES: 3,
    EMAIL_ALERT_WEBHOOK_URL: '',
    TELEMETRY_RETENTION_DAYS: 90,
  }),
  resetEnvCacheForTests: vi.fn(),
}));



vi.mock('../../../integrations/websocket/websocket.server.js', () => ({
  websocketGateway: {
    emitToUser: vi.fn(),
    getMetrics: () => ({ clientSockets: 0, deviceSockets: 0 }),
  },
}));

vi.mock('../../../config/postgres.js', () => ({
  isPostgresConfigured: () => true,
  checkPostgresConnectivity: vi.fn(async () => 'connected'),
}));

vi.mock('../../../config/supabase.js', () => ({
  isSupabaseConfigured: () => true,
  checkDatabaseConnectivity: vi.fn(async () => 'connected'),
  createUserScopedSupabaseClient: () => ({
    auth: {
      getUser: async () => ({
        data: { user: { id: state.authUserId, email: state.authUserEmail } },
        error: null,
      }),
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          order: () => ({
            range: async () => ({ data: state.deliveryAttempts, count: state.deliveryAttempts.length, error: null }),
          }),
          maybeSingle: async () => ({ data: state.prefs, error: null }),
        }),
      }),
    }),
  }),
  createSupabaseAdminClient: () => ({
    from: (table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  id: state.authUserId,
                  email: state.authUserEmail,
                  full_name: 'Seshu Kumar',
                  timezone: 'Asia/Kolkata',
                },
              }),
            }),
          }),
        };
      }
      if (table === 'devices') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  device_name: 'Living Room <Switch & Desk>',
                  device_identifier: 'SW-DEV-001',
                },
              }),
            }),
          }),
        };
      }
      if (table === 'notifications') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: null }),
            }),
          }),
          insert: (row: Record<string, unknown>) => {
            const created = { id: `notif-${state.insertedNotifications.length + 1}`, created_at: new Date().toISOString(), ...row };
            state.insertedNotifications.push(created);
            return { select: () => ({ single: async () => ({ data: created, error: null }) }) };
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
      if (table === 'notification_cooldown_state') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: state.cooldownRow }),
            }),
          }),
          update: (patch: Record<string, unknown>) => ({
            eq: async () => {
              if (state.cooldownRow) {
                state.cooldownRow = { ...state.cooldownRow, ...(patch as Partial<typeof state.cooldownRow>) };
              }
              return { error: null };
            },
          }),
          upsert: async (row: { cooldown_key: string; last_sent_at: string; suppressed_count: number }) => {
            state.cooldownRow = row;
            return { error: null };
          },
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
              order: () => ({
                limit: async () => ({ data: state.deliveryAttempts, error: null }),
              }),
            }),
          }),
          update: (patch: Record<string, unknown>) => ({
            eq: async (_col: string, id: string) => {
              state.updatedAttempts.push({ id, ...patch });
              return { error: null };
            },
          }),
        };
      }
      if (table === 'email_webhook_events') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: state.webhookSeen ? { id: 'wh-1' } : null }),
            }),
          }),
          insert: (row: Record<string, unknown>) => {
            state.webhookEvents.push(row);
            state.webhookSeen = true;
            return { select: () => ({ single: async () => ({ data: { id: 'wh-1' }, error: null }) }) };
          },
        };
      }
      return {};
    },
  }),
}));

import { EMAIL_EVENTS_CATALOG } from '../domain/email-events.catalog.js';
import type { NotificationEventType } from '../domain/notification.enums.js';
import { emailLayoutService } from '../services/email-layout.service.js';
import { brevoEmailService } from '../services/brevo-email.service.js';
import { resolveEnabledChannelsForEvent } from '../services/notification-preference.service.js';
import { notificationDispatcherService } from '../services/notification-dispatcher.service.js';
import { emailCooldownService } from '../services/email-cooldown.service.js';
import { createApp } from '../../../app.js';

describe('Complete Brevo Professional Email Notification System', () => {
  const app = createApp();

  beforeEach(() => {
    state.brevoApiKey = 'test-brevo-key';
    state.brevoSenderEmail = 'alerts@smartswitch.example.com';
    state.brevoWebhookSecret = 'webhook-test-secret-123';
    state.authUserEmail = 'user@example.com';
    state.cooldownRow = null;
    state.webhookSeen = false;
    state.webhookEvents = [];
    state.deliveryAttempts = [];
    state.updatedAttempts = [];
    state.insertedNotifications = [];
    state.prefs = {
      user_id: 'user-1',
      charging_events: true,
      automation_events: true,
      device_connectivity: true,
      safety_warnings: true,
      fault_notifications: true,
      push_enabled: true,
      email_alerts_enabled: false,
      in_app_enabled: true,
      informational_emails: true,
      warning_emails: true,
      account_security_emails: true,
      daily_summary_enabled: false,
      monthly_summary_enabled: true,
      device_preferences: {},
      channel_matrix: {},
    };
    vi.restoreAllMocks();
  });

  it('renders every single template across categories A-F with responsive HTML, plain-text fallback, and XSS escaping', () => {
    const allEvents = Object.keys(EMAIL_EVENTS_CATALOG) as NotificationEventType[];
    expect(allEvents.length).toBeGreaterThanOrEqual(75);

    const longUnsafeName =
      '<script>alert(1)</script> Living Room Master Charger Switch & High-Load Outlet Controller Unit #001 With Very Long Name';

    for (const eventType of allEvents) {
      const rendered = emailLayoutService.renderEmail({
        eventType,
        recipientEmail: 'seshu@example.com',
        userName: 'Seshu <Admin>',
        timezone: 'Asia/Kolkata',
        deviceId: 'dev-1',
        deviceName: longUnsafeName,
        deviceIdentifier: 'SW-8821',
        occurredAtIso: '2026-12-03T12:30:00.000Z',
        metadata: {
          batteryPercentage: eventType === 'charging_started' ? null : 82,
          chargingMode: 'Automatic',
          reason: 'Verified test condition',
          temperatureC: eventType.includes('temp') ? 86.4 : undefined,
          voltageV: 231.5,
          currentA: 1.85,
        },
      });

      expect(rendered.subject).toContain('Smart Switch |');
      expect(rendered.htmlContent).toContain('SMART SWITCH');
      expect(rendered.htmlContent).toContain('prefers-color-scheme: dark');
      expect(rendered.htmlContent).not.toContain('<script>');
      expect(rendered.htmlContent).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
      expect(rendered.htmlContent).toContain('(Asia/Kolkata)');
      expect(rendered.htmlContent).toContain('Manage Email Preferences');
      expect(rendered.textContent).toContain('SMART SWITCH');
      expect(rendered.textContent).toContain('Recommended Action:');

      if (eventType === 'charging_started') {
        expect(rendered.htmlContent).toContain('Unavailable (not reported)');
      }
    }
  });

  it('rejects malformed recipient emails without calling Brevo and distinguishes ACCEPTED_BY_BREVO from DELIVERED', async () => {
    const fetchSpy = vi.fn(async () => ({
      ok: true,
      status: 201,
      json: async () => ({ messageId: '<msg-accept-1@brevo>' }),
    }));
    vi.stubGlobal('fetch', fetchSpy);

    const invalidRes = await brevoEmailService.sendEmail({
      toEmail: 'not-an-email',
      subject: 'Test',
      htmlContent: '<p>Hi</p>',
      textContent: 'Hi',
    });
    expect(invalidRes.status).toBe('REJECTED');
    expect(invalidRes.retryable).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();

    const okRes = await brevoEmailService.sendEmail({
      toEmail: 'valid@example.com',
      toName: 'Valid User',
      subject: 'Test',
      htmlContent: '<p>Hi</p>',
      textContent: 'Hi',
      idempotencyKey: 'idem-1',
    });
    expect(okRes.status).toBe('ACCEPTED_BY_BREVO');
    expect(okRes.providerMessageId).toBe('<msg-accept-1@brevo>');
  });

  it('never lets user preferences or cooldown silence mandatory CRITICAL safety alerts, while cooling down repeated warnings', async () => {
    const lockedPrefs = {
      ...(state.prefs as Record<string, unknown>),
      email_alerts_enabled: false,
      safety_warnings: false,
      fault_notifications: false,
      warning_emails: false,
      device_preferences: { 'dev-1': { email_enabled: false, warning_emails: false } },
    } as never;

    const critChannels = resolveEnabledChannelsForEvent(lockedPrefs, 'SAFETY_FAULT', 'critical', {
      priority: 'CRITICAL',
      mandatory: true,
      deviceId: 'dev-1',
    });
    expect(critChannels).toContain('email');

    // Warning cooldown: 1st warning allowed, 2nd within window suppressed, CRITICAL never cooled down
    const w1 = await emailCooldownService.evaluateAndTrack({
      userId: 'user-1',
      eventType: 'device_offline',
      deviceId: 'dev-1',
      cooldownSeconds: 900,
      mandatory: false,
      nowMs: 1_700_000_000_000,
    });
    expect(w1.allowed).toBe(true);

    const w2 = await emailCooldownService.evaluateAndTrack({
      userId: 'user-1',
      eventType: 'device_offline',
      deviceId: 'dev-1',
      cooldownSeconds: 900,
      mandatory: false,
      nowMs: 1_700_000_060_000,
    });
    expect(w2.allowed).toBe(false);
    expect(w2.suppressedCountSinceLastSent).toBe(1);

    const critCooldown = await emailCooldownService.evaluateAndTrack({
      userId: 'user-1',
      eventType: 'overtemperature_detected',
      deviceId: 'dev-1',
      cooldownSeconds: 0,
      mandatory: true,
      nowMs: 1_700_000_060_000,
    });
    expect(critCooldown.allowed).toBe(true);
  });

  it('handles Brevo webhook authentication, status mapping to DELIVERED/BOUNCED, and duplicate suppression', async () => {
    const unauth = await request(app).post('/api/webhooks/brevo').send({
      event: 'delivered',
      'message-id': '<msg-1@brevo>',
    });
    expect(unauth.status).toBe(401);

    const first = await request(app)
      .post('/api/webhooks/brevo')
      .set('x-brevo-webhook-token', 'webhook-test-secret-123')
      .send({
        id: 'evt-brevo-wh-100',
        event: 'delivered',
        email: 'user@example.com',
        'message-id': '<msg-1@brevo>',
        ts_event: 1796295000,
      });

    expect(first.status).toBe(200);
    expect(first.body.data.results[0].mappedStatus).toBe('DELIVERED');
    expect(state.updatedAttempts[0].status).toBe('DELIVERED');

    // Duplicate webhook replay ignored
    const dup = await request(app)
      .post('/api/webhooks/brevo')
      .set('x-brevo-webhook-token', 'webhook-test-secret-123')
      .send({
        id: 'evt-brevo-wh-100',
        event: 'delivered',
        email: 'user@example.com',
        'message-id': '<msg-1@brevo>',
      });
    expect(dup.status).toBe(200);
    expect(dup.body.data.results[0].deduplicated).toBe(true);
  });

  it('enforces admin-only authorization on email monitoring and executes real test email via Brevo', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (String(url).includes('/v3/senders')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              senders: [{ email: 'alerts@smartswitch.example.com', name: 'SMART SWITCH', active: true }],
            }),
          };
        }
        return {
          ok: true,
          status: 201,
          json: async () => ({ messageId: '<test-msg-99@brevo>' }),
        };
      })
    );

    // Authenticated user sends test email
    const testRes = await request(app)
      .post('/api/notifications/test-email')
      .set('Authorization', 'Bearer valid-token');
    expect(testRes.status).toBe(200);
    expect(testRes.body.data.acceptedByBrevo).toBe(true);
    expect(testRes.body.data.providerMessageId).toBe('<test-msg-99@brevo>');

    // Non-admin blocked from admin monitoring
    state.authUserEmail = 'regular@example.com';
    const forbidden = await request(app)
      .get('/api/admin/email-monitoring')
      .set('Authorization', 'Bearer valid-token');
    expect(forbidden.status).toBe(403);

    // Admin allowed
    state.authUserEmail = 'admin@example.com';
    const allowed = await request(app)
      .get('/api/admin/email-monitoring')
      .set('Authorization', 'Bearer valid-token');
    expect(allowed.status).toBe(200);
    expect(allowed.body.data.metrics.totalAttempted).toBeGreaterThanOrEqual(1);
    expect(allowed.body.data.brevoStatus.senderVerified).toBe(true);
  });

  it('records temporary Brevo 503 failure for retry and does not fabricate success', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: false,
        status: 503,
        json: async () => ({ message: 'Service temporarily unavailable' }),
      }))
    );

    const out = await notificationDispatcherService.dispatch({
      userId: 'user-1',
      deviceId: 'dev-1',
      deviceName: 'Bedroom Charger',
      eventType: 'short_circuit_protection_activated',
      sourceEventId: 'sc_fault_1',
    });

    const emailAttempt = out.deliveries.find((d) => d.channel === 'email');
    expect(emailAttempt?.status).toBe('FAILED');
    expect(emailAttempt?.retryable).toBe(true);
    const emailAttemptRow = state.deliveryAttempts.find((d) => d.channel === 'email');
    expect(emailAttemptRow?.next_retry_at).toBeTruthy();
  });
});
