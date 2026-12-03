import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const USER_1 = '11111111-1111-4111-8111-111111111111';
const USER_2 = '22222222-2222-4222-8222-222222222222';
const ADMIN_ID = '33333333-3333-4333-8333-333333333333';
const DEV_1 = '44444444-4444-4444-8444-444444444444';

const state = vi.hoisted(() => ({
  currentUserId: '11111111-1111-4111-8111-111111111111',
  currentEmail: 'user1@smartswitch.test',
  tickets: [] as Array<Record<string, unknown>>,
  messages: [] as Array<Record<string, unknown>>,
  history: [] as Array<Record<string, unknown>>,
  attachments: [] as Array<Record<string, unknown>>,
  feedbacks: [] as Array<Record<string, unknown>>,
  notificationsDispatched: [] as Array<Record<string, unknown>>,
  articles: [
    {
      id: 'art-1',
      slug: 'bluetooth-connection-guide',
      category_key: 'bluetooth',
      category_label: 'Bluetooth Connection',
      title: 'Pairing via Bluetooth Low Energy',
      summary: 'Resolve BLE scanning and permission issues.',
      steps: ['Turn on Bluetooth', 'Move within 2 meters'],
      warnings: ['Do not open device housing'],
      related_slugs: ['wifi-connection-setup'],
      is_popular: true,
      view_count: 5,
      updated_at: '2026-12-03T10:00:00.000Z',
    },
    {
      id: 'art-2',
      slug: 'wifi-connection-setup',
      category_key: 'wifi',
      category_label: 'Wi-Fi Connection',
      title: 'Connecting to 2.4 GHz Wi-Fi',
      summary: 'Provision home Wi-Fi securely.',
      steps: ['Select 2.4 GHz SSID'],
      warnings: [],
      related_slugs: [],
      is_popular: true,
      view_count: 2,
      updated_at: '2026-12-03T10:00:00.000Z',
    },
  ],
  faqs: [
    {
      id: 'faq-1',
      slug: 'why-bluetooth-pairing-failing',
      category_key: 'bluetooth',
      question: 'Why is Bluetooth pairing failing?',
      answer: 'Enable OS Bluetooth & Nearby Devices permissions.',
      related_article_slug: 'bluetooth-connection-guide',
      sort_order: 1,
      updated_at: '2026-12-03T10:00:00.000Z',
    },
  ],
}));

const createMockSupabase = vi.hoisted(() => {
  const applyFilters = (rows: Array<Record<string, unknown>>, filters: Array<{ op: string; col: string; val: unknown }>) =>
    rows.filter((row) =>
      filters.every((f) => {
        const rv = row[f.col];
        if (f.op === 'eq') return rv === f.val;
        if (f.op === 'in' && Array.isArray(f.val)) return f.val.includes(rv);
        if (f.op === 'is' && f.val === null) return rv === null || rv === undefined;
        return true;
      })
    );

  const makeChain = (
    rowsSource: () => Array<Record<string, unknown>>,
    onUpdate?: (patch: Record<string, unknown>, filters: Array<{ op: string; col: string; val: unknown }>) => void,
    onInsert?: (payload: Record<string, unknown>) => Record<string, unknown>
  ) => {
    const filters: Array<{ op: string; col: string; val: unknown }> = [];
    const getRows = () => ({ data: applyFilters(rowsSource(), filters), count: rowsSource().length, error: null });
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
      order: () => chain,
      range: () => chain,
      limit: () => chain,
      maybeSingle: async () => ({ data: getRows().data[0] ?? null, error: null }),
      single: async () => ({ data: getRows().data[0] ?? null, error: null }),
      insert: (payload: Record<string, unknown>) => {
        const created = onInsert ? onInsert(payload) : payload;
        return {
          select: () => ({
            single: async () => ({ data: created, error: null }),
            maybeSingle: async () => ({ data: created, error: null }),
          }),
          then: (resolve: (v: { data: unknown; error: null }) => void) =>
            Promise.resolve({ data: created, error: null }).then(resolve),
        };
      },
      update: (patch: Record<string, unknown>) => {
        const uFilters = [...filters];
        const uChain: Record<string, unknown> = {
          eq: (col: string, val: unknown) => {
            uFilters.push({ op: 'eq', col, val });
            return uChain;
          },
          select: () => ({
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
        return uChain;
      },
      then: (resolve: (v: { data: unknown[]; count: number; error: null }) => void) =>
        Promise.resolve(getRows()).then(resolve),
    };
    return chain;
  };

  return (s: typeof state) => ({
    storage: {
      from: () => ({
        upload: async () => ({ data: { path: 'ok' }, error: null }),
        createSignedUrl: async (path: string) => ({
          data: { signedUrl: `https://signed.example.local/${encodeURIComponent(path)}?token=private` },
          error: null,
        }),
      }),
    },
    from: (table: string) => {
      if (table === 'admin_roles') {
        return makeChain(() => [{ user_id: ADMIN_ID, role: 'support_admin', permissions: [], is_active: true }]);
      }
      if (table === 'profiles') {
        return makeChain(() => [
          { id: USER_1, full_name: 'Alice', email: 'user1@smartswitch.test', account_status: 'active' },
          { id: USER_2, full_name: 'Bob', email: 'user2@smartswitch.test', account_status: 'active' },
          { id: ADMIN_ID, full_name: 'Support Agent', email: 'support@smartswitch.test', account_status: 'active' },
        ]);
      }
      if (table === 'devices') {
        return makeChain(() => [
          {
            id: DEV_1,
            owner_id: USER_1,
            device_identifier: 'sw_alice_01',
            device_name: 'Alice Desk Charger',
            device_model: 'SMART_SWITCH_V2',
            firmware_version: '2.3.0',
            connection_status: 'online',
            connection_type: 'wifi',
            relay_state: 'OFF',
            safety_lock_active: true,
            last_seen_at: '2026-12-03T12:00:00Z',
            deleted_at: null,
          },
        ]);
      }
      if (table === 'device_faults') {
        return makeChain(() => [
          { device_id: DEV_1, owner_id: USER_1, fault_code: 'E_OVERTEMP', severity: 'critical', status: 'ACTIVE', detected_at: '2026-12-03T11:55:00Z' },
        ]);
      }
      if (table === 'device_commands' || table === 'device_telemetry' || table === 'charging_sessions' || table === 'security_audit_logs') {
        return makeChain(() => []);
      }
      if (table === 'help_articles') return makeChain(() => s.articles);
      if (table === 'help_faqs') return makeChain(() => s.faqs);
      if (table === 'help_article_feedback') {
        return makeChain(
          () => s.feedbacks,
          undefined,
          (p) => {
            s.feedbacks.push(p);
            return p;
          }
        );
      }
      if (table === 'support_tickets') {
        return makeChain(
          () => s.tickets,
          (patch, f) => {
            for (const row of applyFilters(s.tickets, f)) {
              Object.assign(row, patch);
            }
          },
          (p) => {
            const id = `00000000-0000-4000-8000-0000000000${s.tickets.length + 10}`;
            const row = { id, ...p };
            s.tickets.push(row);
            return row;
          }
        );
      }
      if (table === 'support_ticket_messages') {
        return makeChain(
          () => s.messages,
          undefined,
          (p) => {
            const row = { id: `msg-${s.messages.length + 1}`, ...p };
            s.messages.push(row);
            return row;
          }
        );
      }
      if (table === 'support_ticket_status_history') {
        return makeChain(
          () => s.history,
          undefined,
          (p) => {
            const row = { id: `hist-${s.history.length + 1}`, ...p };
            s.history.push(row);
            return row;
          }
        );
      }
      if (table === 'support_attachments') {
        return makeChain(
          () => s.attachments,
          undefined,
          (p) => {
            const row = { id: `00000000-0000-4000-9000-0000000000${s.attachments.length + 10}`, created_at: new Date().toISOString(), ...p };
            s.attachments.push(row);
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
}));

vi.mock('../src/middleware/authenticate.js', () => ({
  authenticateUser: (req: { auth?: unknown }, _res: unknown, next: () => void) => {
    req.auth = {
      userId: state.currentUserId,
      email: state.currentEmail,
      role: 'user',
      supabase: createMockSupabase(state),
    };
    next();
  },
}));

vi.mock('../src/modules/notifications/services/notification-dispatcher.service.js', () => ({
  notificationDispatcherService: {
    dispatch: async (payload: Record<string, unknown>) => {
      state.notificationsDispatched.push(payload);
      return { deduplicated: false, notificationId: 'n-1', deliveries: [] };
    },
  },
}));

import { createApp } from '../src/app.js';

describe('Prompt 20 Help Center, Diagnostics, Private Attachments, Internal Notes & Ticket Lifecycle', () => {
  const app = createApp();

  beforeEach(() => {
    state.currentUserId = USER_1;
    state.currentEmail = 'user1@smartswitch.test';
    state.tickets = [];
    state.messages = [];
    state.history = [];
    state.attachments = [];
    state.feedbacks = [];
    state.notificationsDispatched = [];
  });

  it('retrieves Help Center articles, performs keyword search, returns FAQs, and records helpfulness feedback', async () => {
    const res = await request(app).get('/api/help?q=bluetooth');
    expect(res.status).toBe(200);
    expect(res.body.data.articles).toHaveLength(1);
    expect(res.body.data.articles[0].slug).toBe('bluetooth-connection-guide');
    expect(res.body.data.faqs).toHaveLength(1);

    const artRes = await request(app).get('/api/help/articles/bluetooth-connection-guide');
    expect(artRes.status).toBe(200);
    expect(artRes.body.data.related).toHaveLength(1);

    const fbRes = await request(app)
      .post('/api/help/articles/bluetooth-connection-guide/feedback')
      .send({ helpful: true });
    expect(fbRes.status).toBe(201);
    expect(state.feedbacks).toHaveLength(1);
  });

  it('creates safety-escalated ticket with redacted diagnostics and dispatches email notification', async () => {
    const diagRes = await request(app).get(`/api/support/diagnostics/${DEV_1}`);
    expect(diagRes.status).toBe(200);
    expect(diagRes.body.data.publicDeviceId).toBe('sw_alice_01');
    expect(diagRes.body.data.recentFaults).toHaveLength(1);

    const ticketRes = await request(app)
      .post('/api/support/tickets')
      .send({
        subject: 'Charger got hot during overnight run',
        category: 'safety_fault',
        deviceId: DEV_1,
        message: 'Switch shut down cleanly with overtemperature code.',
        diagnosticReport: { ...diagRes.body.data, wifiPassword: 'leak-password' },
      });

    expect(ticketRes.status).toBe(201);
    expect(ticketRes.body.data.ticketNumber).toMatch(/^SUP-/);
    expect(ticketRes.body.data.status).toBe('escalated');
    expect(ticketRes.body.data.priority).toBe('critical');
    expect(ticketRes.body.data.diagnosticReport.wifiPassword).toBe('[REDACTED]');
    expect(state.notificationsDispatched.some((n) => n.eventType === 'support_ticket_escalated')).toBe(true);
  });

  it('validates attachments (magic bytes & credential rejection), isolates tickets/URLs, and hides internal notes from users', async () => {
    const tRes = await request(app).post('/api/support/tickets').send({
      subject: 'App attachment check',
      category: 'pairing',
      message: 'Testing secure attachments.',
    });
    const ticketId = tRes.body.data.id as string;

    // 1. Reject invalid PNG signature
    const badPng = await request(app)
      .post(`/api/support/tickets/${ticketId}/attachments`)
      .send({
        fileName: 'fake.png',
        mimeType: 'image/png',
        contentBase64: Buffer.from('not-a-real-png').toString('base64'),
      });
    expect(badPng.status).toBe(400);

    // 2. Reject secret/password pattern in text diagnostic upload
    const leakTxt = await request(app)
      .post(`/api/support/tickets/${ticketId}/attachments`)
      .send({
        fileName: 'creds.txt',
        mimeType: 'text/plain',
        contentBase64: Buffer.from('wifi password=MyHomeWifi123').toString('base64'),
      });
    expect(leakTxt.status).toBe(400);

    // 3. Accept valid PNG signature
    const validPngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01]);
    const okPng = await request(app)
      .post(`/api/support/tickets/${ticketId}/attachments`)
      .send({
        fileName: 'screen.png',
        mimeType: 'image/png',
        contentBase64: validPngBytes.toString('base64'),
      });
    expect(okPng.status).toBe(201);
    const attId = okPng.body.data.id as string;

    // 4. Owner gets private signed URL; another user gets 403
    const ownerSigned = await request(app).get(`/api/support/tickets/${ticketId}/attachments/${attId}/url`);
    expect(ownerSigned.status).toBe(200);
    expect(ownerSigned.body.data.url).toContain('https://signed.example.local/');

    state.currentUserId = USER_2;
    state.currentEmail = 'user2@smartswitch.test';
    const otherSigned = await request(app).get(`/api/support/tickets/${ticketId}/attachments/${attId}/url`);
    expect(otherSigned.status).toBe(403);
    const otherDetail = await request(app).get(`/api/support/tickets/${ticketId}`);
    expect(otherDetail.status).toBe(404);

    // 5. Admin adds internal note + public reply
    state.currentUserId = ADMIN_ID;
    state.currentEmail = 'support@smartswitch.test';
    const notifBeforeInternal = state.notificationsDispatched.length;
    await request(app)
      .post(`/api/admin/support/tickets/${ticketId}/messages`)
      .send({ message: 'Internal engineering note: check firmware batch 4', isInternalNote: true });
    // Internal notes MUST NOT notify user or send email
    expect(state.notificationsDispatched.length).toBe(notifBeforeInternal);

    await request(app)
      .post(`/api/admin/support/tickets/${ticketId}/messages`)
      .send({ message: 'Hello! Please confirm LED color when plugging in.', isInternalNote: false });
    expect(state.notificationsDispatched.some((n) => n.eventType === 'support_ticket_replied')).toBe(true);

    // 6. Owner fetches ticket detail: public reply visible, internal note strictly hidden!
    state.currentUserId = USER_1;
    state.currentEmail = 'user1@smartswitch.test';
    const userDetail = await request(app).get(`/api/support/tickets/${ticketId}`);
    expect(userDetail.status).toBe(200);
    const bodyTexts = userDetail.body.data.messages.map((m: { message: string }) => m.message);
    expect(bodyTexts).toContain('Hello! Please confirm LED color when plugging in.');
    expect(bodyTexts.some((t: string) => t.includes('firmware batch 4'))).toBe(false);

    // 7. Rating does NOT auto-mark ticket resolved; reopen sets status back to open
    const feedback = await request(app)
      .post(`/api/support/tickets/${ticketId}/feedback`)
      .send({ rating: 4, resolutionConfirmed: false });
    expect(feedback.status).toBe(200);
    expect(feedback.body.data.status).toBe('waiting_user');

    const reopen = await request(app)
      .post(`/api/support/tickets/${ticketId}/reopen`)
      .send({ reason: 'LED blinked red twice' });
    expect(reopen.status).toBe(200);
    expect(reopen.body.data.status).toBe('open');
  });
});
