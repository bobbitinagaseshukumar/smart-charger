import request from 'supertest';
import { WebSocket } from 'ws';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  authUserId: 'user-a',
  authUserEmail: 'alice@example.com',
  pushTokens: [] as Array<Record<string, unknown>>,
  notifications: [] as Array<Record<string, unknown>>,
  deliveryAttempts: [] as Array<Record<string, unknown>>,
  preferences: new Map<string, Record<string, unknown>>(),
  commands: [] as Array<Record<string, unknown>>,
  activeSession: null as Record<string, unknown> | null,
  faults: [] as Array<Record<string, unknown>>,
  brevoStatus: 201,
}));

vi.mock('../src/config/env.js', () => ({
  getEnv: () => ({
    NODE_ENV: 'test',
    PORT: 4000,
    FRONTEND_URL: 'https://app.smartswitch.example.com',
    APP_WEB_URL: 'https://app.smartswitch.example.com',
    CORS_ALLOWED_ORIGINS: 'https://app.smartswitch.example.com',
    SUPPORT_EMAIL: 'support@smartswitch.example.com',
    DEVICE_COMMAND_HMAC_SECRET: 'test-hmac-secret-32-chars-minimum-length!!',
    RATE_LIMIT_WINDOW_MS: 900000,
    RATE_LIMIT_MAX_REQUESTS: 500,
    AUTH_RATE_LIMIT_MAX: 100,
    EXPO_PUSH_ENABLED: 'false',
    EXPO_ACCESS_TOKEN: '',
    BREVO_API_KEY: 'synthetic-brevo-test-key-not-real',
    BREVO_SENDER_EMAIL: 'alerts@smartswitch.example.com',
    BREVO_SENDER_NAME: 'SMART SWITCH',
    EMAIL_ALERT_COOLDOWN_SECONDS: 900,
    EMAIL_MAX_RETRIES: 3,
    ADMIN_USER_EMAILS: '',
    FIREBASE_PROJECT_ID: '',
    FIREBASE_CLIENT_EMAIL: '',
    FIREBASE_PRIVATE_KEY: '',
  }),
}));

vi.mock('../src/config/supabase.js', () => {
  const handlePushTokensTable = (isUserScoped: boolean) => ({
    select: () => ({
      eq: (col1: string, val1: unknown) => ({
        eq: (col2: string, val2: unknown) => ({
          neq: (col3: string, val3: unknown) => ({
            limit: () => ({
              maybeSingle: async () => {
                const hit = state.pushTokens.find(
                  (t) =>
                    t[col1] === val1 &&
                    t[col2] === val2 &&
                    t[col3] !== val3
                );
                return { data: hit ?? null, error: null };
              },
            }),
          }),
        }),
        limit: () => ({
          maybeSingle: async () => {
            const hit = state.pushTokens.find((t) => t[col1] === val1);
            return { data: hit ?? null, error: null };
          },
        }),
      }),
    }),
    upsert: (row: Record<string, unknown>) => ({
      select: () => ({
        single: async () => {
          const existingIdx = state.pushTokens.findIndex(
            (t) => t.user_id === row.user_id && t.token === row.token
          );
          if (existingIdx >= 0) {
            state.pushTokens[existingIdx] = {
              ...state.pushTokens[existingIdx],
              ...row,
            };
            return { data: state.pushTokens[existingIdx], error: null };
          }
          const created = { id: `tok-${state.pushTokens.length + 1}`, ...row };
          state.pushTokens.push(created);
          return { data: created, error: null };
        },
      }),
    }),
    update: (patch: Record<string, unknown>) => {
      const filters: Array<[string, unknown, 'eq' | 'neq']> = [];
      const applyUpdate = () => {
        for (let i = 0; i < state.pushTokens.length; i++) {
          const row = state.pushTokens[i];
          const match = filters.every(([c, v, op]) =>
            op === 'eq' ? row[c] === v : row[c] !== v
          );
          if (match) {
            state.pushTokens[i] = { ...row, ...patch };
          }
        }
        return Promise.resolve({ error: null });
      };
      const chain: Record<string, unknown> = {
        eq: (c: string, v: unknown) => {
          filters.push([c, v, 'eq']);
          return chain;
        },
        neq: (c: string, v: unknown) => {
          filters.push([c, v, 'neq']);
          return applyUpdate();
        },
        then: (resolve: (v: unknown) => void) => applyUpdate().then(resolve),
      };
      if (isUserScoped) {
        // user-scoped revoke resolves directly when awaited after .eq chain
        return chain;
      }
      return chain;
    },
  });

  const sharedFrom = (table: string, isUserScoped: boolean) => {
    if (table === 'push_device_tokens') return handlePushTokensTable(isUserScoped);
    if (table === 'notifications') {
      return {
        select: (cols?: string, opts?: { count?: string; head?: boolean }) => {
          const filters: Array<[string, unknown, 'eq']> = [];
          const runSelect = async () => {
            const matched = state.notifications.filter((n) =>
              filters.every(([c, v]) => n[c] === v)
            );
            if (opts?.head) return { data: null, count: matched.length, error: null };
            return { data: matched, count: matched.length, error: null };
          };
          const chain: Record<string, unknown> = {
            eq: (c: string, v: unknown) => {
              filters.push([c, v, 'eq']);
              return chain;
            },
            order: () => chain,
            range: () => runSelect(),
            maybeSingle: async () => {
              const matched = state.notifications.filter((n) =>
                filters.every(([c, v]) => n[c] === v)
              );
              return { data: matched[0] ?? null, error: null };
            },
          };
          void cols;
          return chain;
        },
        insert: (row: Record<string, unknown>) => ({
          select: () => ({
            single: async () => {
              const dup = state.notifications.find(
                (n) => n.idempotency_key && n.idempotency_key === row.idempotency_key
              );
              if (dup) return { data: null, error: { message: 'duplicate' } };
              const created = {
                id: `notif-${state.notifications.length + 1}`,
                created_at: new Date().toISOString(),
                is_read: false,
                ...row,
              };
              state.notifications.push(created);
              return { data: created, error: null };
            },
          }),
        }),
        update: (patch: Record<string, unknown>) => {
          const filters: Array<[string, unknown]> = [];
          const chain: Record<string, unknown> = {
            eq: (c: string, v: unknown) => {
              filters.push([c, v]);
              return chain;
            },
            select: () => ({
              maybeSingle: async () => {
                const idx = state.notifications.findIndex((n) =>
                  filters.every(([c, v]) => n[c] === v)
                );
                if (idx < 0) return { data: null, error: null };
                state.notifications[idx] = { ...state.notifications[idx], ...patch };
                return { data: state.notifications[idx], error: null };
              },
              then: (resolve: (val: unknown) => void) => {
                const updated: Array<Record<string, unknown>> = [];
                for (let i = 0; i < state.notifications.length; i++) {
                  if (filters.every(([c, v]) => state.notifications[i][c] === v)) {
                    state.notifications[i] = { ...state.notifications[i], ...patch };
                    updated.push(state.notifications[i]);
                  }
                }
                return Promise.resolve({ data: updated, error: null }).then(resolve);
              },
            }),
          };
          return chain;
        },
      };
    }
    if (table === 'notification_preferences') {
      return {
        select: () => ({
          eq: (_c: string, uid: string) => ({
            maybeSingle: async () => ({
              data: state.preferences.get(uid) ?? null,
              error: null,
            }),
          }),
        }),
        upsert: (row: Record<string, unknown>) => ({
          select: () => ({
            single: async () => {
              state.preferences.set(String(row.user_id), row);
              return { data: row, error: null };
            },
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
      };
    }
    if (table === 'email_cooldown_buckets') {
      return {
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
        upsert: async () => ({ error: null }),
      };
    }
    if (table === 'profiles') {
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: { id: state.authUserId, email: state.authUserEmail, full_name: 'Alice', account_status: 'active' },
              error: null,
            }),
          }),
        }),
      };
    }
    if (table === 'devices') {
      return {
        select: () => ({
          eq: () => ({
            is: () => ({
              maybeSingle: async () => ({
                data: { id: '11111111-1111-4111-8111-111111111111', owner_id: 'user-a', device_name: 'Desk USB Charger', device_identifier: 'sw_01' },
                error: null,
              }),
            }),
            in: async () => ({ data: [], error: null }),
          }),
          in: async () => ({
            data: [{ id: '11111111-1111-4111-8111-111111111111', device_name: 'Desk USB Charger', device_identifier: 'sw_01' }],
            error: null,
          }),
        }),
        update: () => ({ eq: async () => ({ error: null }) }),
      };
    }
    if (table === 'device_commands') {
      return {
        select: () => ({
          eq: (_c: string, identifier: string) => ({
            maybeSingle: async () => ({
              data: state.commands.find((c) => c.command_identifier === identifier) ?? null,
              error: null,
            }),
          }),
        }),
        update: (patch: Record<string, unknown>) => ({
          eq: async (_c: string, id: string) => {
            const idx = state.commands.findIndex((c) => c.id === id);
            if (idx >= 0) state.commands[idx] = { ...state.commands[idx], ...patch };
            return { error: null };
          },
        }),
      };
    }
    if (table === 'charging_sessions') {
      return {
        select: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: state.activeSession, error: null }),
              order: () => ({
                limit: () => ({
                  maybeSingle: async () => ({ data: state.activeSession, error: null }),
                }),
              }),
            }),
          }),
        }),
        insert: (row: Record<string, unknown>) => ({
          select: () => ({
            single: async () => {
              state.activeSession = { id: 'sess-1', ...row };
              return { data: state.activeSession, error: null };
            },
          }),
        }),
        update: (patch: Record<string, unknown>) => ({
          eq: async () => {
            if (state.activeSession) {
              state.activeSession = { ...state.activeSession, ...patch };
            }
            return { error: null };
          },
        }),
      };
    }
    if (table === 'device_faults') {
      return {
        select: () => ({
          eq: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: null, error: null }),
              }),
            }),
          }),
        }),
        insert: (row: Record<string, unknown>) => ({
          select: () => ({
            single: async () => {
              const created = { id: `fault-${state.faults.length + 1}`, ...row };
              state.faults.push(created);
              return { data: created, error: null };
            },
          }),
        }),
      };
    }
    return {
      insert: async () => ({ error: null }),
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
    };
  };

  return {
    isSupabaseConfigured: () => true,
    checkDatabaseConnectivity: vi.fn(async () => 'connected'),
    createUserScopedSupabaseClient: () => ({
      auth: {
        getUser: async () => ({
          data: { user: { id: state.authUserId, email: state.authUserEmail } },
          error: null,
        }),
      },
      from: (table: string) => sharedFrom(table, true),
    }),
    createSupabaseAdminClient: () => ({
      from: (table: string) => sharedFrom(table, false),
    }),
  };
});

import { createApp } from '../src/app.js';
import { deviceCommandDeliveryService } from '../src/modules/device-cloud/services/device-command-delivery.service.js';
import { faultMonitorService } from '../src/modules/monitoring/services/fault-monitor.service.js';
import { notificationDispatcherService } from '../src/modules/notifications/services/notification-dispatcher.service.js';
import { resolveEnabledChannelsForEvent, buildDefaultPreferences } from '../src/modules/notifications/services/notification-preference.service.js';
import { websocketGateway } from '../src/integrations/websocket/websocket.server.js';

const DEVICE_ID = '11111111-1111-4111-8111-111111111111';
const NOTIF_UUID = '33333333-3333-4333-8333-333333333333';

describe('Prompt 05 — Push Token Security, Confirmed Charging Alerts, Safety & Preferences', () => {
  const app = createApp();

  beforeEach(() => {
    state.authUserId = 'user-a';
    state.authUserEmail = 'alice@example.com';
    state.pushTokens = [];
    state.notifications = [];
    state.deliveryAttempts = [];
    state.preferences.clear();
    state.commands = [];
    state.activeSession = null;
    state.faults = [];
    state.brevoStatus = 201;

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: state.brevoStatus < 400,
        status: state.brevoStatus,
        json: async () =>
          state.brevoStatus < 400
            ? { messageId: 'brevo-msg-1' }
            : { message: 'Temporary Brevo outage' },
      }))
    );
  });

  it('enforces auth, validation, multiple installations, and cross-user push-token ownership isolation', async () => {
    // Unauthenticated rejected
    const unauth = await request(app)
      .post('/api/notifications/push-tokens')
      .send({ token: 'ExponentPushToken[test_user_a_phone_123456]', platform: 'android' });
    expect(unauth.status).toBe(401);

    // Invalid token rejected
    const badToken = await request(app)
      .post('/api/notifications/push-tokens')
      .set('Authorization', 'Bearer tok-a')
      .send({ token: 'bad token with spaces', platform: 'android' });
    expect(badToken.status).toBe(400);

    // User A registers two installations (Phone & Tablet)
    const regPhone = await request(app)
      .post('/api/notifications/push-tokens')
      .set('Authorization', 'Bearer tok-a')
      .send({
        token: 'ExponentPushToken[test_user_a_phone_123456]',
        platform: 'android',
        installationId: 'install-phone-a',
      });
    expect(regPhone.status).toBe(201);

    const regTablet = await request(app)
      .post('/api/notifications/push-tokens')
      .set('Authorization', 'Bearer tok-a')
      .send({
        token: 'ExponentPushToken[test_user_a_tablet_654321]',
        platform: 'ios',
        installationId: 'install-tablet-b',
      });
    expect(regTablet.status).toBe(201);
    expect(state.pushTokens.filter((t) => t.active === true)).toHaveLength(2);

    // Duplicate registration keeps active count at 2 (no duplicate records)
    await request(app)
      .post('/api/notifications/push-tokens')
      .set('Authorization', 'Bearer tok-a')
      .send({
        token: 'ExponentPushToken[test_user_a_phone_123456]',
        platform: 'android',
        installationId: 'install-phone-a',
      });
    expect(state.pushTokens.filter((t) => t.active === true)).toHaveLength(2);

    // Token rotation on Phone A deactivates old phone token while keeping Tablet B active
    await request(app)
      .post('/api/notifications/push-tokens')
      .set('Authorization', 'Bearer tok-a')
      .send({
        token: 'ExponentPushToken[test_user_a_phone_rotated_99]',
        platform: 'android',
        installationId: 'install-phone-a',
      });
    expect(
      state.pushTokens.find((t) => t.token === 'ExponentPushToken[test_user_a_phone_123456]')?.active
    ).toBe(false);
    expect(
      state.pushTokens.find((t) => t.token === 'ExponentPushToken[test_user_a_tablet_654321]')?.active
    ).toBe(true);

    // User B cannot register or delete User A's active token
    state.authUserId = 'user-b';
    const hijackAttempt = await request(app)
      .post('/api/notifications/push-tokens')
      .set('Authorization', 'Bearer tok-b')
      .send({
        token: 'ExponentPushToken[test_user_a_tablet_654321]',
        platform: 'ios',
        installationId: 'install-attacker',
      });
    expect(hijackAttempt.status).toBe(403);

    const deleteAttempt = await request(app)
      .delete('/api/notifications/push-tokens')
      .set('Authorization', 'Bearer tok-b')
      .send({ token: 'ExponentPushToken[test_user_a_tablet_654321]' });
    expect(deleteAttempt.status).toBe(403);
  });

  it('dispatches charging start/stop/threshold notifications only upon confirmed EXECUTED hardware ACK and alerts on failure/timeout', async () => {
    const cmdOn = {
      id: 'cmd-1',
      device_id: DEVICE_ID,
      owner_id: 'user-a',
      command_identifier: 'cmd_sched_on_1',
      command_type: 'POWER_ON',
      command_status: 'SENT',
      command_payload: { mode: 'SCHEDULE', scheduleId: 'sched-1' },
      expires_at: new Date(Date.now() + 60_000).toISOString(),
    };
    state.commands.push(cmdOn);

    // Confirmed hardware execution of scheduled ON
    await deviceCommandDeliveryService.handleCommandAcknowledgement({
      commandIdentifier: 'cmd_sched_on_1',
      status: 'EXECUTED',
      relayState: 'ON',
    });
    expect(state.notifications.some((n) => n.notification_type === 'scheduled_charging_started')).toBe(
      true
    );

    // Confirmed OFF for AUTO_THRESHOLD target_reached
    state.commands.push({
      id: 'cmd-2',
      device_id: DEVICE_ID,
      owner_id: 'user-a',
      command_identifier: 'cmd_auto_stop_2',
      command_type: 'POWER_OFF',
      command_status: 'SENT',
      command_payload: { winning_rule: 'AUTO_THRESHOLD', mode: 'AUTO_SOC' },
      expires_at: new Date(Date.now() + 60_000).toISOString(),
    });
    await deviceCommandDeliveryService.handleCommandAcknowledgement({
      commandIdentifier: 'cmd_auto_stop_2',
      status: 'EXECUTED',
      relayState: 'OFF',
    });
    expect(state.notifications.some((n) => n.notification_type === 'target_reached')).toBe(true);

    // Hardware FAILED ACK triggers charging_command_failed
    state.commands.push({
      id: 'cmd-3',
      device_id: DEVICE_ID,
      owner_id: 'user-a',
      command_identifier: 'cmd_fail_3',
      command_type: 'POWER_ON',
      command_status: 'SENT',
      command_payload: {},
      expires_at: new Date(Date.now() + 60_000).toISOString(),
    });
    await deviceCommandDeliveryService.handleCommandAcknowledgement({
      commandIdentifier: 'cmd_fail_3',
      status: 'FAILED',
      errorMessage: 'Relay driver open-circuit error',
    });
    expect(state.notifications.some((n) => n.notification_type === 'charging_command_failed')).toBe(
      true
    );

    // Timed-out ACK dispatches charging_command_unacknowledged
    state.commands.push({
      id: 'cmd-4',
      device_id: DEVICE_ID,
      owner_id: 'user-a',
      command_identifier: 'cmd_expired_4',
      command_type: 'POWER_ON',
      command_status: 'SENT',
      command_payload: {},
      expires_at: new Date(Date.now() - 10_000).toISOString(),
    });
    const expRes = await deviceCommandDeliveryService.handleCommandAcknowledgement({
      commandIdentifier: 'cmd_expired_4',
      status: 'ACKNOWLEDGED',
    });
    expect(expRes.status).toBe('EXPIRED');
    expect(
      state.notifications.some((n) => n.notification_type === 'charging_command_unacknowledged')
    ).toBe(true);
  });

  it('prevents silencing critical hardware safety warnings, deduplicates identical events, handles Brevo failure, and scopes WebSocket events to owner', async () => {
    const disabledPrefs = {
      ...buildDefaultPreferences('user-a'),
      fault_notifications: false,
      safety_warnings: false,
      push_enabled: false,
      email_alerts_enabled: false,
      in_app_enabled: false,
    };
    state.preferences.set('user-a', disabledPrefs);

    const resolvedChannels = resolveEnabledChannelsForEvent(
      disabledPrefs,
      'SAFETY_FAULT',
      'critical'
    );
    expect(resolvedChannels).toEqual(['in_app', 'push', 'email']);

    const ownerSocket = { readyState: WebSocket.OPEN, send: vi.fn() } as unknown as WebSocket;
    const otherSocket = { readyState: WebSocket.OPEN, send: vi.fn() } as unknown as WebSocket;
    const userSocketsMap = (
      websocketGateway as unknown as { userSockets: Map<string, Set<WebSocket>> }
    ).userSockets;
    userSocketsMap.set('user-a', new Set([ownerSocket]));
    userSocketsMap.set('user-b', new Set([otherSocket]));

    try {
      // Simulate Brevo outage during critical fault notification
      state.brevoStatus = 503;

      const faultRes = await faultMonitorService.reportFault({
        deviceId: DEVICE_ID,
        ownerId: 'user-a',
        deviceName: 'Desk USB Charger',
        faultCode: 'OVERVOLTAGE_TRIP',
        category: 'overvoltage',
        severity: 'critical',
        source: 'hardware',
        description: 'Output exceeded 24.5V safe hardware limit.',
        chargingDisabled: true,
        safetyLockActivated: false,
        sourceEventId: 'ev-ov-1',
      });
      expect(faultRes.deduplicated).toBe(false);
      expect(state.notifications.some((n) => n.notification_type === 'overvoltage_detected')).toBe(
        true
      );
      expect(
        state.deliveryAttempts.some((d) => d.channel === 'email' && d.status === 'FAILED')
      ).toBe(true);

      // WebSocket only reached owner A, never user B
      expect(
        (ownerSocket.send as unknown as ReturnType<typeof vi.fn>)
      ).toHaveBeenCalled();
      expect(
        (otherSocket.send as unknown as ReturnType<typeof vi.fn>)
      ).not.toHaveBeenCalled();

      // Duplicate dispatch with same sourceEventId is suppressed
      const dup = await notificationDispatcherService.dispatch({
        userId: 'user-a',
        deviceId: DEVICE_ID,
        eventType: 'overvoltage_detected',
        sourceEventId: 'fault_fault-1',
      });
      expect(dup.deduplicated).toBe(true);
    } finally {
      userSocketsMap.delete('user-a');
      userSocketsMap.delete('user-b');
    }
  });

  it('persists notification preferences and updates read/unread states via REST API', async () => {
    const putRes = await request(app)
      .put('/api/notifications/preferences')
      .set('Authorization', 'Bearer tok-a')
      .send({
        pushEnabled: true,
        emailAlertsEnabled: true,
        chargingUpdatesEnabled: false,
        automationUpdatesEnabled: true,
        deviceConnectivityEnabled: false,
        warningEmails: true,
      });
    expect(putRes.status).toBe(200);

    const getRes = await request(app)
      .get('/api/notifications/preferences')
      .set('Authorization', 'Bearer tok-a');
    expect(getRes.status).toBe(200);
    expect(getRes.body.data.emailAlertsEnabled).toBe(true);
    expect(getRes.body.data.chargingUpdatesEnabled).toBe(false);
    expect(getRes.body.data.automationUpdatesEnabled).toBe(true);
    expect(getRes.body.data.deviceConnectivityEnabled).toBe(false);

    // Seed notification and verify markRead + markAllRead
    state.notifications.push({
      id: NOTIF_UUID,
      user_id: 'user-a',
      title: 'Charging Completed',
      message: 'Device reached 85%.',
      category: 'CHARGING',
      severity: 'info',
      is_read: false,
      created_at: new Date().toISOString(),
    });

    const readRes = await request(app)
      .patch(`/api/notifications/${NOTIF_UUID}/read`)
      .set('Authorization', 'Bearer tok-a');
    expect(readRes.status).toBe(200);
    expect(state.notifications[0].is_read).toBe(true);

    const allRes = await request(app)
      .post('/api/notifications/read-all')
      .set('Authorization', 'Bearer tok-a');
    expect(allRes.status).toBe(200);
  });
});
