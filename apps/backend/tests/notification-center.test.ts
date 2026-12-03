import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const DEV_ID = '22222222-2222-4222-8222-222222222222';
const NOTIF_CRIT = '33333333-3333-4333-8333-333333333333';
const NOTIF_INFO = '44444444-4444-4444-8444-444444444444';
const FAULT_ID = '55555555-5555-4555-8555-555555555555';

const state = vi.hoisted(() => ({
  emittedEvents: [] as Array<Record<string, unknown>>,
  auditInserts: [] as Array<Record<string, unknown>>,
  notifications: [] as Array<Record<string, unknown>>,
  faults: [] as Array<Record<string, unknown>>,
  deliveries: [] as Array<Record<string, unknown>>,
}));

const createMockSupabase = vi.hoisted(() => {
  return (s: typeof state) => {
    const devRow = {
      id: DEV_ID,
      owner_id: USER_ID,
      device_name: 'Bedroom Switch',
      device_identifier: 'sw_bed_17',
      relay_state: 'OFF',
      connection_status: 'online',
      firmware_version: '2.2.0',
      last_seen_at: '2026-12-03T12:00:00.000Z',
    };

    return {
      auth: {
        getUser: async () => ({
          data: { user: { id: USER_ID, email: 'notif@example.com' } },
          error: null,
        }),
      },
      from: (table: string) => {
        if (table === 'devices') {
          const chain: Record<string, unknown> = {
            select: () => chain,
            eq: () => chain,
            is: () => chain,
            maybeSingle: async () => ({ data: devRow, error: null }),
            then: (resolve: (val: { data: unknown[]; error: null }) => void) =>
              Promise.resolve({ data: [devRow], error: null }).then(resolve),
          };
          return chain;
        }
        if (table === 'notifications') {
          let rows = [...s.notifications];
          let countMode = false;
          let singleIdFilter: string | null = null;
          let unreadOnly = false;
          let sevFilter: string | null = null;
          const chain: Record<string, unknown> = {
            select: (_cols: string, opts?: { count?: string; head?: boolean }) => {
              if (opts?.count === 'exact') countMode = true;
              return chain;
            },
            eq: (col: string, val: unknown) => {
              if (col === 'id') singleIdFilter = String(val);
              if (col === 'is_read' && val === false) unreadOnly = true;
              if (col === 'severity') sevFilter = String(val);
              return chain;
            },
            in: (col: string, vals: unknown[]) => {
              if (col === 'id') rows = rows.filter((r) => vals.includes(r.id));
              if (col === 'category') rows = rows.filter((r) => vals.includes(r.category));
              if (col === 'notification_type') {
                rows = rows.filter((r) => vals.includes(r.notification_type));
              }
              return chain;
            },
            or: () => {
              rows = rows.filter((r) => r.severity === 'critical' || r.priority === 'CRITICAL');
              return chain;
            },
            gte: () => chain,
            lte: () => chain,
            order: () => chain,
            range: () => chain,
            maybeSingle: async () => ({
              data: s.notifications.find((n) => n.id === singleIdFilter) ?? null,
              error: null,
            }),
            update: (patch: Record<string, unknown>) => ({
              eq: (col: string, val: unknown) => {
                const targetId = col === 'id' ? String(val) : null;
                return {
                  eq: () => ({
                    select: () => ({
                      maybeSingle: async () => {
                        const idx = s.notifications.findIndex((n) => n.id === targetId);
                        if (idx === -1) return { data: null, error: null };
                        s.notifications[idx] = { ...s.notifications[idx], ...patch };
                        return { data: s.notifications[idx], error: null };
                      },
                    }),
                    then: (resolve: (v: { error: null }) => void) => {
                      s.notifications = s.notifications.map((n) => ({ ...n, ...patch }));
                      return Promise.resolve({ error: null }).then(resolve);
                    },
                  }),
                };
              },
            }),
            delete: () => ({
              eq: (col: string, val: unknown) => {
                if (col === 'id') {
                  return {
                    eq: () => ({
                      select: () => ({
                        maybeSingle: async () => {
                          const found = s.notifications.find((n) => n.id === val);
                          s.notifications = s.notifications.filter((n) => n.id !== val);
                          return { data: found ?? null, error: null };
                        },
                      }),
                    }),
                  };
                }
                return {
                  in: (_c: string, ids: string[]) => ({
                    select: async () => {
                      const removed = s.notifications.filter((n) => ids.includes(String(n.id)));
                      s.notifications = s.notifications.filter((n) => !ids.includes(String(n.id)));
                      return { data: removed, error: null };
                    },
                  }),
                };
              },
            }),
            then: (resolve: (v: { data: unknown[]; count: number; error: null }) => void) => {
              let out = rows;
              if (unreadOnly) out = out.filter((r) => !r.is_read);
              if (sevFilter) out = out.filter((r) => r.severity === sevFilter);
              return Promise.resolve({
                data: out,
                count: countMode ? out.length : out.length,
                error: null,
              }).then(resolve);
            },
          };
          return chain;
        }
        if (table === 'device_faults') {
          let singleIdFilter: string | null = null;
          const chain: Record<string, unknown> = {
            select: () => chain,
            eq: (col: string, val: unknown) => {
              if (col === 'id') singleIdFilter = String(val);
              return chain;
            },
            order: () => chain,
            limit: () => chain,
            then: (resolve: (v: { data: unknown[]; error: null }) => void) =>
              Promise.resolve({ data: s.faults, error: null }).then(resolve),
            update: (patch: Record<string, unknown>) => ({
              eq: (_col: string, idVal: unknown) => ({
                eq: () => ({
                  select: () => ({
                    maybeSingle: async () => {
                      const idx = s.faults.findIndex((f) => f.id === idVal || f.id === singleIdFilter);
                      if (idx === -1) return { data: null, error: null };
                      s.faults[idx] = { ...s.faults[idx], ...patch };
                      return { data: s.faults[idx], error: null };
                    },
                  }),
                }),
              }),
            }),
          };
          return chain;
        }
        if (table === 'charging_configurations') {
          const chain: Record<string, unknown> = {
            select: () => chain,
            eq: () => chain,
            then: (resolve: (v: { data: unknown[]; error: null }) => void) =>
              Promise.resolve({
                data: [
                  {
                    device_id: DEV_ID,
                    safety_locked: true,
                    safety_lock_reason: 'Overcurrent protection engaged',
                  },
                ],
                error: null,
              }).then(resolve),
          };
          return chain;
        }
        if (table === 'notification_delivery_attempts') {
          const chain: Record<string, unknown> = {
            select: () => chain,
            eq: () => chain,
            in: () => chain,
            gte: () => chain,
            lte: () => chain,
            order: () => chain,
            range: () => chain,
            then: (resolve: (v: { data: unknown[]; count: number; error: null }) => void) =>
              Promise.resolve({
                data: s.deliveries,
                count: s.deliveries.length,
                error: null,
              }).then(resolve),
          };
          return chain;
        }
        if (table === 'security_audit_logs') {
          return {
            insert: async (row: Record<string, unknown>) => {
              s.auditInserts.push(row);
              return { error: null };
            },
          };
        }
        const emptyChain: Record<string, unknown> = {
          select: () => emptyChain,
          eq: () => emptyChain,
          order: () => emptyChain,
          limit: () => emptyChain,
          maybeSingle: async () => ({ data: null, error: null }),
          then: (resolve: (v: { data: unknown[]; error: null }) => void) =>
            Promise.resolve({ data: [], error: null }).then(resolve),
        };
        return emptyChain;
      },
    };
  };
});

vi.mock('../src/config/supabase.js', () => ({
  isSupabaseConfigured: () => true,
  createSupabaseAdminClient: () => createMockSupabase(state),
  createSupabaseUserClient: () => createMockSupabase(state),
}));

vi.mock('../src/middleware/authenticate.js', () => ({
  authenticateUser: (req: { auth?: unknown }, _res: unknown, next: () => void) => {
    req.auth = {
      userId: USER_ID,
      email: 'notif@example.com',
      role: 'user',
      supabase: createMockSupabase(state),
    };
    next();
  },
}));

vi.mock('../src/integrations/websocket/websocket.server.js', () => ({
  websocketGateway: {
    attach: vi.fn(),
    emitToUser: (userId: string, event: Record<string, unknown>) => {
      state.emittedEvents.push({ userId, ...event });
    },
    sendToDevice: vi.fn(() => false),
  },
}));

import { createApp } from '../src/app.js';

describe('Prompt 17 Notification Center, Critical Alerts & Audit System', () => {
  const app = createApp();

  beforeEach(() => {
    state.emittedEvents = [];
    state.auditInserts = [];
    state.notifications = [
      {
        id: NOTIF_CRIT,
        user_id: USER_ID,
        device_id: DEV_ID,
        notification_type: 'overcurrent_detected',
        category: 'SAFETY_FAULT',
        severity: 'critical',
        priority: 'CRITICAL',
        title: 'Overcurrent Protection Activated',
        message: 'Output power shut off after overcurrent spike.',
        is_read: false,
        read_at: null,
        created_at: '2026-12-03T12:10:00.000Z',
        metadata: {},
      },
      {
        id: NOTIF_INFO,
        user_id: USER_ID,
        device_id: DEV_ID,
        notification_type: 'charging_started',
        category: 'CHARGING',
        severity: 'info',
        priority: 'INFO',
        title: 'Charging Started',
        message: 'Switch relay confirmed ON.',
        is_read: false,
        read_at: null,
        created_at: '2026-12-03T12:00:00.000Z',
        metadata: {},
      },
    ];
    state.faults = [
      {
        id: FAULT_ID,
        device_id: DEV_ID,
        owner_id: USER_ID,
        fault_code: 'E_OVERCURRENT',
        category: 'overcurrent',
        severity: 'critical',
        source: 'hardware',
        description: 'Measured current exceeded hardware fuse rating.',
        charging_disabled: true,
        safety_lock_activated: true,
        status: 'ACTIVE',
        detected_at: '2026-12-03T12:09:50.000Z',
        latest_occurrence_at: '2026-12-03T12:10:00.000Z',
        occurrence_count: 2,
        recovered_at: null,
        acknowledged_at: null,
        acknowledged_by: null,
      },
    ];
    state.deliveries = [
      {
        id: 'att-1',
        notification_id: NOTIF_CRIT,
        channel: 'email',
        status: 'ACCEPTED_BY_BREVO',
        attempt_count: 1,
        provider_message_id: '<brevo-1@smtp>',
        provider_name: 'brevo',
        error_message: null,
        metadata: { deviceId: DEV_ID },
        created_at: '2026-12-03T12:10:01.000Z',
        notifications: {
          notification_type: 'overcurrent_detected',
          title: 'Overcurrent Protection Activated',
          device_id: DEV_ID,
          is_read: false,
        },
      },
    ];
  });

  it('lists normalized notifications, filters by CRITICAL, and searches by device name', async () => {
    const listRes = await request(app)
      .get('/api/notifications?filter=CRITICAL&search=Bedroom')
      .set('Authorization', 'Bearer token');
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.items).toHaveLength(1);
    expect(listRes.body.data.items[0].deviceName).toBe('Bedroom Switch');
    expect(listRes.body.data.items[0].priority).toBe('CRITICAL');
    expect(listRes.body.data.unreadCount).toBe(2);
    expect(listRes.body.data.criticalUnreadCount).toBe(1);
  });

  it('supports markRead, markUnread, detail bundle, bulkDelete, and emits realtime sync events', async () => {
    const detailRes = await request(app)
      .get(`/api/notifications/${NOTIF_CRIT}`)
      .set('Authorization', 'Bearer token');
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.data.device.publicDeviceId).toBe('sw_bed_17');
    expect(detailRes.body.data.recommendedAction.route).toBe('/app/alerts');
    expect(detailRes.body.data.deliveryAttempts[0].status).toBe('ACCEPTED_BY_BREVO');

    const readRes = await request(app)
      .patch(`/api/notifications/${NOTIF_INFO}/read`)
      .set('Authorization', 'Bearer token');
    expect(readRes.status).toBe(200);
    expect(readRes.body.data.isRead).toBe(true);
    expect(state.emittedEvents.some((e) => e.type === 'notification.read')).toBe(true);

    const unreadRes = await request(app)
      .patch(`/api/notifications/${NOTIF_INFO}/unread`)
      .set('Authorization', 'Bearer token');
    expect(unreadRes.status).toBe(200);
    expect(unreadRes.body.data.isRead).toBe(false);
    expect(state.emittedEvents.some((e) => e.type === 'notification.updated')).toBe(true);

    const bulkRes = await request(app)
      .post('/api/notifications/bulk-delete')
      .set('Authorization', 'Bearer token')
      .send({ ids: [NOTIF_INFO] });
    expect(bulkRes.status).toBe(200);
    expect(bulkRes.body.data.deletedCount).toBe(1);
    expect(state.notifications).toHaveLength(1);
  });

  it('acknowledges critical alerts without clearing ACTIVE status or safety locks and serves delivery history', async () => {
    const ackRes = await request(app)
      .post(`/api/notifications/critical-alerts/${FAULT_ID}/acknowledge`)
      .set('Authorization', 'Bearer token');
    expect(ackRes.status).toBe(200);
    expect(ackRes.body.data.acknowledgedAt).toBeTruthy();
    expect(ackRes.body.data.status).toBe('ACTIVE');
    expect(ackRes.body.data.safetyLockActivated).toBe(true);
    expect(ackRes.body.data.chargingDisabled).toBe(true);
    expect(state.auditInserts[0].action).toBe('CRITICAL_ALERT_ACKNOWLEDGED');
    expect(state.emittedEvents.some((e) => e.type === 'critical_alert.updated')).toBe(true);

    const histRes = await request(app)
      .get('/api/notifications/history?channel=email')
      .set('Authorization', 'Bearer token');
    expect(histRes.status).toBe(200);
    expect(histRes.body.data.items[0].channel).toBe('email');
    expect(histRes.body.data.items[0].deliveryStatus).toBe('ACCEPTED_BY_BREVO');
  });
});
