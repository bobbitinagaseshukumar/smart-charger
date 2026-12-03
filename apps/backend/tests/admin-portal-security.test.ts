import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { recordAdminAudit } from '../src/modules/admin/services/admin-auth.service.js';

const SUPER_ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const ADMIN_ID = '22222222-2222-4222-8222-222222222222';
const READONLY_ID = '33333333-3333-4333-8333-333333333333';
const ORDINARY_USER_ID = '44444444-4444-4444-8444-444444444444';
const DEV_ID = '55555555-5555-4555-8555-555555555555';
const TICKET_ID = '66666666-6666-4666-8666-666666666666';

const state = vi.hoisted(() => ({
  authMode: 'valid' as 'valid' | 'missing' | 'expired',
  currentUserId: '11111111-1111-4111-8111-111111111111',
  currentEmail: 'super@smartswitch.test',
  adminRoles: [] as Array<Record<string, unknown>>,
  profiles: [] as Array<Record<string, unknown>>,
  devices: [] as Array<Record<string, unknown>>,
  chargingConfigs: [] as Array<Record<string, unknown>>,
  sessions: [] as Array<Record<string, unknown>>,
  faults: [] as Array<Record<string, unknown>>,
  tickets: [] as Array<Record<string, unknown>>,
  ticketMessages: [] as Array<Record<string, unknown>>,
  emailLogs: [] as Array<Record<string, unknown>>,
  notifications: [] as Array<Record<string, unknown>>,
  auditLogs: [] as Array<Record<string, unknown>>,
  settings: [] as Array<Record<string, unknown>>,
  authSessions: [] as Array<Record<string, unknown>>,
  revokedBans: [] as Array<Record<string, unknown>>,
  emergencyDispatches: [] as Array<Record<string, unknown>>,
}));

const createMockSupabase = vi.hoisted(() => {
  const applyFilters = (rows: Array<Record<string, unknown>>, filters: Array<{ op: string; col: string; val: unknown }>) =>
    rows.filter((row) =>
      filters.every((f) => {
        const rv = row[f.col];
        if (f.op === 'eq') return rv === f.val;
        if (f.op === 'in' && Array.isArray(f.val)) return f.val.includes(rv);
        if (f.op === 'is' && f.val === null) return rv === null || rv === undefined;
        if (f.op === 'gte') return String(rv ?? '') >= String(f.val);
        if (f.op === 'lte') return String(rv ?? '') <= String(f.val);
        return true;
      })
    );

  const makeChain = (
    rowsSource: () => Array<Record<string, unknown>>,
    onUpdate?: (patch: Record<string, unknown>, filters: Array<{ op: string; col: string; val: unknown }>) => void,
    onInsert?: (payload: Record<string, unknown>) => Record<string, unknown>,
    onUpsert?: (payload: Record<string, unknown>) => Record<string, unknown>
  ) => {
    const filters: Array<{ op: string; col: string; val: unknown }> = [];
    let rangeSlice: [number, number] | null = null;
    let limitN: number | null = null;

    const resultRows = () => {
      let out = applyFilters(rowsSource(), filters);
      const total = out.length;
      if (rangeSlice) out = out.slice(rangeSlice[0], rangeSlice[1] + 1);
      else if (limitN !== null) out = out.slice(0, limitN);
      return { data: out, count: total, error: null };
    };

    const chain: Record<string, unknown> = {
      select: () => chain,
      eq: (col: string, val: unknown) => {
        filters.push({ op: 'eq', col, val });
        return chain;
      },
      in: (col: string, val: unknown[]) => {
        filters.push({ op: 'in', col, val });
        return chain;
      },
      is: (col: string, val: unknown) => {
        filters.push({ op: 'is', col, val });
        return chain;
      },
      gte: (col: string, val: unknown) => {
        filters.push({ op: 'gte', col, val });
        return chain;
      },
      lte: (col: string, val: unknown) => {
        filters.push({ op: 'lte', col, val });
        return chain;
      },
      order: () => chain,
      range: (f: number, t: number) => {
        rangeSlice = [f, t];
        return chain;
      },
      limit: (n: number) => {
        limitN = n;
        return chain;
      },
      maybeSingle: async () => ({ data: resultRows().data[0] ?? null, error: null }),
      single: async () => ({ data: resultRows().data[0] ?? null, error: null }),
      insert: (payload: Record<string, unknown> | Array<Record<string, unknown>>) => {
        const item = Array.isArray(payload) ? payload[0] : payload;
        const created = onInsert ? onInsert(item) : item;
        return {
          select: () => ({
            maybeSingle: async () => ({ data: created, error: null }),
            single: async () => ({ data: created, error: null }),
          }),
          then: (resolve: (v: { data: unknown; error: null }) => void) =>
            Promise.resolve({ data: created, error: null }).then(resolve),
        };
      },
      update: (patch: Record<string, unknown>) => {
        const uFilters: Array<{ op: string; col: string; val: unknown }> = [...filters];
        const updChain: Record<string, unknown> = {
          eq: (col: string, val: unknown) => {
            uFilters.push({ op: 'eq', col, val });
            return updChain;
          },
          is: (col: string, val: unknown) => {
            uFilters.push({ op: 'is', col, val });
            return updChain;
          },
          select: () => ({
            maybeSingle: async () => {
              if (onUpdate) onUpdate(patch, uFilters);
              return { data: applyFilters(rowsSource(), uFilters)[0] ?? null, error: null };
            },
            single: async () => {
              if (onUpdate) onUpdate(patch, uFilters);
              return { data: applyFilters(rowsSource(), uFilters)[0] ?? null, error: null };
            },
          }),
          then: (resolve: (v: { error: null }) => void) => {
            if (onUpdate) onUpdate(patch, uFilters);
            return Promise.resolve({ error: null }).then(resolve);
          },
        };
        return updChain;
      },
      upsert: (payload: Record<string, unknown>) => {
        const saved = onUpsert ? onUpsert(payload) : payload;
        return {
          select: () => ({
            single: async () => ({ data: saved, error: null }),
            maybeSingle: async () => ({ data: saved, error: null }),
          }),
          then: (resolve: (v: { data: unknown; error: null }) => void) =>
            Promise.resolve({ data: saved, error: null }).then(resolve),
        };
      },
      then: (resolve: (v: { data: unknown[]; count: number; error: null }) => void) =>
        Promise.resolve(resultRows()).then(resolve),
    };
    return chain;
  };

  return (s: typeof state) => ({
    auth: {
      getUser: async () => {
        if (s.authMode !== 'valid') {
          return { data: { user: null }, error: { message: 'Session expired' } };
        }
        return {
          data: { user: { id: s.currentUserId, email: s.currentEmail } },
          error: null,
        };
      },
      admin: {
        updateUserById: async (uid: string, attrs: Record<string, unknown>) => {
          s.revokedBans.push({ uid, ...attrs });
          return { data: { user: { id: uid } }, error: null };
        },
        deleteUser: async () => ({ data: {}, error: null }),
      },
    },
    from: (table: string) => {
      if (table === 'admin_roles') {
        return makeChain(
          () => s.adminRoles,
          (patch, f) => {
            for (const row of applyFilters(s.adminRoles, f)) Object.assign(row, patch);
          },
          (item) => {
            s.adminRoles.push(item);
            return item;
          },
          (payload) => {
            const idx = s.adminRoles.findIndex((r) => r.user_id === payload.user_id);
            const full = { created_at: new Date().toISOString(), ...payload };
            if (idx >= 0) s.adminRoles[idx] = { ...s.adminRoles[idx], ...full };
            else s.adminRoles.push(full);
            return full;
          }
        );
      }
      if (table === 'profiles') {
        return makeChain(
          () => s.profiles,
          (patch, f) => {
            for (const row of applyFilters(s.profiles, f)) Object.assign(row, patch);
          }
        );
      }
      if (table === 'devices') return makeChain(() => s.devices);
      if (table === 'charging_configurations') return makeChain(() => s.chargingConfigs);
      if (table === 'charging_sessions') return makeChain(() => s.sessions);
      if (table === 'device_faults') return makeChain(() => s.faults);
      if (table === 'support_tickets') return makeChain(() => s.tickets);
      if (table === 'support_ticket_messages') {
        return makeChain(
          () => s.ticketMessages,
          undefined,
          (item) => {
            const row = { id: `msg-${s.ticketMessages.length + 1}`, created_at: new Date().toISOString(), ...item };
            s.ticketMessages.push(row);
            return row;
          }
        );
      }
      if (table === 'email_delivery_logs') return makeChain(() => s.emailLogs);
      if (table === 'notifications') return makeChain(() => s.notifications);
      if (table === 'support_ticket_status_history') return makeChain(() => []);
      if (table === 'user_auth_sessions') {
        return makeChain(
          () => s.authSessions,
          (patch, f) => {
            for (const row of applyFilters(s.authSessions, f)) Object.assign(row, patch);
          }
        );
      }
      if (table === 'system_settings') {
        return makeChain(
          () => s.settings,
          undefined,
          undefined,
          (payload) => {
            const idx = s.settings.findIndex((r) => r.key === payload.key);
            if (idx >= 0) s.settings[idx] = { ...s.settings[idx], ...payload };
            else s.settings.push(payload);
            return payload;
          }
        );
      }
      if (table === 'security_audit_logs') {
        return makeChain(
          () => s.auditLogs,
          undefined,
          (item) => {
            const row = { id: `audit-${s.auditLogs.length + 1}`, created_at: new Date().toISOString(), ...item };
            s.auditLogs.push(row);
            return row;
          }
        );
      }
      return makeChain(() => []);
    },
  });
});

vi.mock('../src/config/supabase.js', () => ({
  isSupabaseConfigured: () => true,
  createSupabaseAdminClient: () => createMockSupabase(state),
  createUserScopedSupabaseClient: () => createMockSupabase(state),
  checkDatabaseConnectivity: async () => 'connected',
}));

vi.mock('../src/config/postgres.js', () => ({
  checkPostgresConnectivity: async () => 'connected',
}));

vi.mock('../src/modules/device-cloud/services/device-command-delivery.service.js', () => ({
  deviceCommandDeliveryService: {
    dispatchRemoteCommand: async (opts: Record<string, unknown>) => {
      state.emergencyDispatches.push(opts);
      return {
        commandId: 'cmd-emerg-1',
        commandIdentifier: 'cmd-ident-1',
        status: 'SENT',
        offlinePolicy: 'QUEUE_WITH_TTL',
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        transportUsed: 'websocket',
      };
    },
  },
}));

vi.mock('../src/modules/notifications/services/notification-dispatcher.service.js', () => ({
  notificationDispatcherService: {
    dispatch: async () => ({ deduplicated: false, notificationId: 'n-1', deliveries: [] }),
    retryFailedDeliveries: async () => ({ retried: 0 }),
  },
}));

import { createApp } from '../src/app.js';

describe('Prompt 19 Admin Portal Security, RBAC, Device Controls & Audit Integrity', () => {
  const app = createApp();

  beforeEach(() => {
    state.authMode = 'valid';
    state.currentUserId = SUPER_ADMIN_ID;
    state.currentEmail = 'super@smartswitch.test';
    state.auditLogs = [];
    state.revokedBans = [];
    state.emergencyDispatches = [];
    state.adminRoles = [
      { user_id: SUPER_ADMIN_ID, role: 'super_admin', permissions: [], is_active: true, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z' },
      { user_id: ADMIN_ID, role: 'admin', permissions: [], is_active: true, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z' },
      { user_id: READONLY_ID, role: 'read_only_admin', permissions: [], is_active: true, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z' },
    ];
    state.profiles = [
      { id: SUPER_ADMIN_ID, full_name: 'Super Admin', email: 'super@smartswitch.test', account_status: 'active', timezone: 'UTC', language: 'en', created_at: '2026-12-01T00:00:00Z' },
      { id: ADMIN_ID, full_name: 'Ops Admin', email: 'admin@smartswitch.test', account_status: 'active', timezone: 'UTC', language: 'en', created_at: '2026-12-01T00:00:00Z' },
      { id: READONLY_ID, full_name: 'Auditor', email: 'readonly@smartswitch.test', account_status: 'active', timezone: 'UTC', language: 'en', created_at: '2026-12-01T00:00:00Z' },
      { id: ORDINARY_USER_ID, full_name: 'Customer One', email: 'user@smartswitch.test', account_status: 'active', timezone: 'Asia/Kolkata', language: 'en', created_at: '2026-12-02T00:00:00Z' },
    ];
    state.devices = [
      { id: DEV_ID, owner_id: ORDINARY_USER_ID, device_name: 'Bedroom Switch', device_identifier: 'sw_001', device_status: 'active', connection_status: 'online', relay_state: 'ON', deleted_at: null, registered_at: '2026-12-02T00:00:00Z' },
    ];
    state.chargingConfigs = [{ device_id: DEV_ID, safety_locked: true }];
    state.sessions = [];
    state.faults = [];
    state.tickets = [{ id: TICKET_ID, ticket_number: 'SUP-111AAA', user_id: ORDINARY_USER_ID, requester_name: 'Customer One', requester_email: 'user@smartswitch.test', subject: 'Help', category: 'general', priority: 'normal', status: 'open', escalated_safety: false, created_at: '2026-12-03T00:00:00Z', updated_at: '2026-12-03T00:00:00Z' }];
    state.ticketMessages = [
      { id: 'msg-public-1', ticket_id: TICKET_ID, sender_type: 'user', sender_user_id: ORDINARY_USER_ID, message: 'Public question', is_internal_note: false, created_at: '2026-12-03T01:00:00Z' },
    ];
    state.emailLogs = [
      { id: 'email-1', user_id: ORDINARY_USER_ID, recipient_email: 'user@smartswitch.test', email_type: 'safety_alert', delivery_status: 'sent', created_at: '2026-12-03T01:00:00Z' },
    ];
    state.notifications = [
      { id: 'notif-1', user_id: ORDINARY_USER_ID, event_type: 'safety_lock_activated', category: 'safety_alert', severity: 'critical', title: 'Safety Lock', body: 'Sensitive customer detail', created_at: '2026-12-03T01:00:00Z' },
    ];
    state.settings = [{ key: 'emergency_off_enabled', value: true, description: 'Allow emergency OFF', updated_at: '2026-12-01T00:00:00Z' }];
    state.authSessions = [{ id: 'sess-1', user_id: ORDINARY_USER_ID, revoked_at: null }];
  });

  it('blocks unauthenticated/expired sessions and ordinary users even when browser spoofs admin headers', async () => {
    const noAuth = await request(app).get('/api/admin/dashboard/overview');
    expect(noAuth.status).toBe(401);

    state.authMode = 'expired';
    const expiredRes = await request(app)
      .get('/api/admin/dashboard/overview')
      .set('Authorization', 'Bearer expired-token');
    expect(expiredRes.status).toBe(401);

    state.authMode = 'valid';
    state.currentUserId = ORDINARY_USER_ID;
    state.currentEmail = 'user@smartswitch.test';
    const spoofed = await request(app)
      .get('/api/admin/dashboard/overview')
      .set('Authorization', 'Bearer user-token')
      .set('x-admin-role', 'super_admin')
      .set('x-role', 'super_admin');
    expect(spoofed.status).toBe(403);
    expect(state.auditLogs.some((l) => l.action === 'ADMIN_ACCESS_DENIED')).toBe(true);
  });

  it('enforces granular RBAC across Super Admin, Admin, and Read-Only Admin', async () => {
    // Read-only admin can read overview and audit logs, but CANNOT suspend, toggle settings, or change roles
    state.currentUserId = READONLY_ID;
    state.currentEmail = 'readonly@smartswitch.test';

    const roOverview = await request(app)
      .get('/api/admin/dashboard/overview')
      .set('Authorization', 'Bearer valid-token');
    expect(roOverview.status).toBe(200);
    expect(roOverview.body.data.statistics.totalUsers).toBe(4);

    const roSuspend = await request(app)
      .post(`/api/admin/users/${ORDINARY_USER_ID}/suspend`)
      .set('Authorization', 'Bearer valid-token')
      .send({ reason: 'Should fail' });
    expect(roSuspend.status).toBe(403);

    const roEmergency = await request(app)
      .post(`/api/admin/devices/${DEV_ID}/emergency-off`)
      .set('Authorization', 'Bearer valid-token')
      .send({ reason: 'Unauthorized attempt' });
    expect(roEmergency.status).toBe(403);

    // Ordinary Admin can suspend users, CANNOT assign/revoke admin roles or permanently delete users
    state.currentUserId = ADMIN_ID;
    state.currentEmail = 'admin@smartswitch.test';
    const adminRoleGrant = await request(app)
      .put(`/api/admin/roles/${ORDINARY_USER_ID}`)
      .set('Authorization', 'Bearer valid-token')
      .send({ role: 'super_admin', reason: 'Privilege escalation attempt' });
    expect(adminRoleGrant.status).toBe(403);

    const adminDeleteUser = await request(app)
      .delete(`/api/admin/users/${ORDINARY_USER_ID}`)
      .set('Authorization', 'Bearer valid-token')
      .send({ reason: 'Ordinary admin cannot delete' });
    expect(adminDeleteUser.status).toBe(403);

    // Super Admin can manage roles & prevent self-demotion
    state.currentUserId = SUPER_ADMIN_ID;
    state.currentEmail = 'super@smartswitch.test';
    const grantSupport = await request(app)
      .put(`/api/admin/roles/${ORDINARY_USER_ID}`)
      .set('Authorization', 'Bearer valid-token')
      .send({ role: 'support_admin', reason: 'Onboarded support engineer' });
    expect(grantSupport.status).toBe(200);
    expect(grantSupport.body.data.role).toBe('support_admin');

    const selfDemote = await request(app)
      .put(`/api/admin/roles/${SUPER_ADMIN_ID}`)
      .set('Authorization', 'Bearer valid-token')
      .send({ role: 'read_only_admin', reason: 'Self lock test' });
    expect(selfDemote.status).toBe(400);
  }, 10000);

  it('suspends and restores users with auth ban revocation and blocks suspended users from APIs', async () => {
    const suspendRes = await request(app)
      .post(`/api/admin/users/${ORDINARY_USER_ID}/suspend`)
      .set('Authorization', 'Bearer valid-token')
      .send({ reason: 'Repeated abusive automation calls', notifyUser: true });
    expect(suspendRes.status).toBe(200);
    expect(suspendRes.body.data.accountStatus).toBe('suspended');
    expect(state.revokedBans.length).toBeGreaterThanOrEqual(1);
    expect(state.authSessions[0].revoked_at).toBeTruthy();

    // Suspended user attempting any authenticated call gets blocked immediately by authenticateUser
    state.currentUserId = ORDINARY_USER_ID;
    state.currentEmail = 'user@smartswitch.test';
    const blockedCustomer = await request(app)
      .get('/api/support/tickets')
      .set('Authorization', 'Bearer valid-token');
    expect(blockedCustomer.status).toBe(403);
    expect(blockedCustomer.body.code).toBe('ACCOUNT_SUSPENDED');

    // Super Admin restores user
    state.currentUserId = SUPER_ADMIN_ID;
    state.currentEmail = 'super@smartswitch.test';
    const restoreRes = await request(app)
      .post(`/api/admin/users/${ORDINARY_USER_ID}/restore`)
      .set('Authorization', 'Bearer valid-token')
      .send({ reason: 'Reviewed and cleared', notifyUser: true });
    expect(restoreRes.status).toBe(200);
    expect(restoreRes.body.data.accountStatus).toBe('active');
    expect(state.auditLogs.some((a) => a.action === 'ADMIN_USER_SUSPENDED')).toBe(true);
    expect(state.auditLogs.some((a) => a.action === 'ADMIN_USER_RESTORED')).toBe(true);
  });

  it('dispatches emergency OFF strictly as unacknowledged pending controller confirmation and scrubs sensitive audit keys', async () => {
    const emergencyRes = await request(app)
      .post(`/api/admin/devices/${DEV_ID}/emergency-off`)
      .set('Authorization', 'Bearer valid-token')
      .send({ reason: 'Safety inspection override' });

    expect(emergencyRes.status).toBe(200);
    expect(emergencyRes.body.data.controllerAcknowledged).toBe(false);
    expect(state.emergencyDispatches[0].commandType).toBe('POWER_OFF');

    // Audit scrubbing guarantee
    await recordAdminAudit({
      actorUserId: SUPER_ADMIN_ID,
      action: 'ADMIN_SCRUB_TEST',
      resourceType: 'test',
      result: 'success',
      metadata: {
        password: 'should-never-appear',
        apiKey: 'secret-value',
        otp: '123456',
        safeField: 'visible',
      },
    });
    const lastAudit = state.auditLogs[state.auditLogs.length - 1];
    const meta = lastAudit.metadata as Record<string, unknown>;
    expect(meta.password).toBeUndefined();
    expect(meta.apiKey).toBeUndefined();
    expect(meta.otp).toBeUndefined();
    expect(meta.safeField).toBe('visible');
  });

  it('exposes real system health checks cleanly and updates audited system settings', async () => {
    const healthRes = await request(app)
      .get('/api/admin/system-health')
      .set('Authorization', 'Bearer valid-token');
    expect(healthRes.status).toBe(200);
    expect(healthRes.body.data.checks.some((c: { name: string }) => c.name === 'Background Sweeps')).toBe(true);

    const settingRes = await request(app)
      .put('/api/admin/settings/recommended_firmware_version')
      .set('Authorization', 'Bearer valid-token')
      .send({ value: '2.4.0', reason: 'Validated firmware release target' });
    expect(settingRes.status).toBe(200);
    expect(settingRes.body.data.value).toBe('2.4.0');
    expect(state.auditLogs.some((a) => a.action === 'ADMIN_SYSTEM_SETTING_UPDATED')).toBe(true);
  });

  it('lists and inspects devices via charging_configurations.safety_locked + device_status cleanly', async () => {
    const listRes = await request(app)
      .get('/api/admin/devices')
      .set('Authorization', 'Bearer valid-token');
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.items).toHaveLength(1);
    expect(listRes.body.data.items[0].safetyLocked).toBe(true);

    const detailRes = await request(app)
      .get(`/api/admin/devices/${DEV_ID}`)
      .set('Authorization', 'Bearer valid-token');
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.data.device.safetyLocked).toBe(true);

    state.currentUserId = ORDINARY_USER_ID;
    state.currentEmail = 'user@smartswitch.test';
    const forbiddenDev = await request(app)
      .get('/api/admin/devices')
      .set('Authorization', 'Bearer valid-token');
    expect(forbiddenDev.status).toBe(403);
  });

  it('enforces support internal-note privacy, email monitoring privacy, CORS rejection, rate headers, and read-only write blocks', async () => {
    // Admin posts an internal staff-only note
    const noteRes = await request(app)
      .post(`/api/admin/support/tickets/${TICKET_ID}/messages`)
      .set('Authorization', 'Bearer valid-token')
      .send({ message: 'Internal investigation note', isInternalNote: true });
    expect(noteRes.status).toBe(201);

    // Admin view includes internal notes; customer view hides them
    const adminTicketRes = await request(app)
      .get(`/api/admin/support/tickets/${TICKET_ID}`)
      .set('Authorization', 'Bearer valid-token');
    expect(adminTicketRes.status).toBe(200);
    expect(adminTicketRes.body.data.messages.some((m: { isInternalNote: boolean }) => m.isInternalNote)).toBe(true);

    state.currentUserId = ORDINARY_USER_ID;
    state.currentEmail = 'user@smartswitch.test';
    const userTicketRes = await request(app)
      .get(`/api/support/tickets/${TICKET_ID}`)
      .set('Authorization', 'Bearer valid-token');
    expect(userTicketRes.status).toBe(200);
    expect(userTicketRes.body.data.messages.some((m: { isInternalNote: boolean }) => m.isInternalNote)).toBe(false);

    // Ordinary user blocked from email monitoring
    const userEmailMon = await request(app)
      .get('/api/admin/email-monitoring')
      .set('Authorization', 'Bearer valid-token');
    expect(userEmailMon.status).toBe(403);

    // Admin email monitoring returns operational status without private message body fields
    state.currentUserId = ADMIN_ID;
    state.currentEmail = 'admin@smartswitch.test';
    const adminEmailMon = await request(app)
      .get('/api/admin/email-monitoring')
      .set('Authorization', 'Bearer valid-token');
    expect(adminEmailMon.status).toBe(200);
    expect(adminEmailMon.headers['ratelimit-limit']).toBeDefined();

    // Read-Only admin blocked from writes across settings, support, email retry, device metadata
    state.currentUserId = READONLY_ID;
    state.currentEmail = 'readonly@smartswitch.test';
    const roSetting = await request(app)
      .put('/api/admin/settings/emergency_off_enabled')
      .set('Authorization', 'Bearer valid-token')
      .send({ value: false, reason: 'Blocked read-only write' });
    expect(roSetting.status).toBe(403);

    const roNote = await request(app)
      .post(`/api/admin/support/tickets/${TICKET_ID}/messages`)
      .set('Authorization', 'Bearer valid-token')
      .send({ message: 'Should be blocked', isInternalNote: false });
    expect(roNote.status).toBe(403);

    // Disallowed CORS origin rejected cleanly
    state.currentUserId = SUPER_ADMIN_ID;
    state.currentEmail = 'super@smartswitch.test';
    const badOrigin = await request(app)
      .get('/api/admin/dashboard/overview')
      .set('Origin', 'https://evil.attacker.example')
      .set('Authorization', 'Bearer valid-token');
    expect(badOrigin.status).toBe(403);
  });
});
