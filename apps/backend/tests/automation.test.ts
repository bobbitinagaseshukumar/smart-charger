import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  userFrom: vi.fn(),
}));

vi.mock('../src/config/supabase.js', () => ({
  isSupabaseConfigured: () => true,
  checkDatabaseConnectivity: vi.fn(async () => 'connected'),
  createUserScopedSupabaseClient: () => ({
    auth: { getUser: mocks.getUser },
    from: mocks.userFrom,
  }),
  createSupabaseAdminClient: () => ({}),
}));

import { createApp } from '../src/app.js';

const DEVICE_UUID = '11111111-1111-4111-8111-111111111111';

describe('Automation Rules & Schedule Validation', () => {
  const app = createApp();

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getUser.mockResolvedValue({
      data: { user: { id: 'user-1', email: 'alice@example.com' } },
      error: null,
    });
  });

  it('creates valid automation rule for owned device', async () => {
    mocks.userFrom.mockImplementation((table: string) => {
      if (table === 'devices') {
        return {
          select: () => ({
            eq: () => ({
              is: () => ({
                maybeSingle: async () => ({
                  data: { id: DEVICE_UUID, owner_id: 'user-1' },
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      return {
        insert: () => ({
          select: () => ({
            single: async () => ({
              data: { id: 'rule-1', rule_name: 'Stop at 85%', enabled: true },
              error: null,
            }),
          }),
        }),
      };
    });

    const res = await request(app)
      .post(`/api/devices/${DEVICE_UUID}/automation`)
      .set('Authorization', 'Bearer jwt')
      .send({
        rule_name: 'Stop at 85%',
        rule_type: 'battery_threshold',
        trigger_condition: { stop_percentage: 85 },
        action: { command: 'POWER_OFF' },
      });

    expect(res.status).toBe(201);
    expect(res.body.data.rule_name).toBe('Stop at 85%');
  });

  it('rejects schedule with identical start and end times', async () => {
    mocks.userFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          is: () => ({
            maybeSingle: async () => ({
              data: { id: DEVICE_UUID, owner_id: 'user-1' },
              error: null,
            }),
          }),
        }),
      }),
    });

    const res = await request(app)
      .post(`/api/devices/${DEVICE_UUID}/schedules`)
      .set('Authorization', 'Bearer jwt')
      .send({
        schedule_name: 'Bad Window',
        start_time: '22:00',
        end_time: '22:00',
        repeat_days: [1, 2],
      });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
  });
});
