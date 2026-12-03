import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  from: vi.fn(),
}));

vi.mock('../src/config/supabase.js', () => ({
  isSupabaseConfigured: () => true,
  checkDatabaseConnectivity: vi.fn(async () => 'connected'),
  createUserScopedSupabaseClient: () => ({
    auth: { getUser: mocks.getUser, signOut: vi.fn(async () => ({ error: null })) },
    from: mocks.from,
  }),
  createSupabaseAdminClient: () => ({
    from: mocks.from,
    auth: { admin: { deleteUser: vi.fn(async () => ({ error: null })) } },
  }),
}));

vi.mock('../src/config/postgres.js', () => ({
  isPostgresConfigured: () => true,
  checkPostgresConnectivity: vi.fn(async () => 'connected'),
}));

import { createApp } from '../src/app.js';

describe('Health & Authentication Endpoints', () => {
  const app = createApp();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('GET /api/health returns service status without exposing secrets', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.status).toBe('ok');
    expect(res.body.data.database).toBe('connected');
    expect(JSON.stringify(res.body)).not.toContain('SUPABASE_SERVICE_ROLE_KEY');
  });

  it('rejects unauthenticated requests to /api/auth/me with 401', async () => {
    const res = await request(app).get('/api/auth/me');
    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
    expect(res.body.code).toBe('UNAUTHORIZED');
  });

  it('rejects invalid Bearer token with 401 INVALID_TOKEN', async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: { message: 'bad jwt' } });
    const res = await request(app)
      .get('/api/auth/me')
      .set('Authorization', 'Bearer bad-token');
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('INVALID_TOKEN');
  });

  it('retrieves authenticated profile from /api/users/me', async () => {
    mocks.getUser.mockResolvedValue({
      data: { user: { id: 'user-1', email: 'alice@example.com' } },
      error: null,
    });
    mocks.from.mockReturnValue({
      select: () => ({
        eq: () => ({
          single: async () => ({
            data: { id: 'user-1', full_name: 'Alice', email: 'alice@example.com' },
            error: null,
          }),
        }),
      }),
    });

    const res = await request(app)
      .get('/api/users/me')
      .set('Authorization', 'Bearer valid-jwt');

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.id).toBe('user-1');
  });
});
