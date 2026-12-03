import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resetEnvCacheForTests } from '../src/config/env.js';
import { checkPostgresConnectivity, isPostgresConfigured } from '../src/config/postgres.js';

describe('PostgreSQL Pooler Configuration Guardrails', () => {
  beforeEach(() => {
    resetEnvCacheForTests();
  });

  afterEach(() => {
    delete process.env.DATABASE_URL;
    resetEnvCacheForTests();
  });

  it('treats empty or placeholder [YOUR-DATABASE-PASSWORD] URL as unconfigured safely', async () => {
    process.env.DATABASE_URL = '';
    expect(isPostgresConfigured()).toBe(false);
    expect(await checkPostgresConnectivity()).toBe('unconfigured');

    resetEnvCacheForTests();
    process.env.DATABASE_URL =
      'postgresql://postgres.example-project-ref:[YOUR-DATABASE-PASSWORD]@aws-1-ap-southeast-1.pooler.supabase.com:6543/postgres';
    expect(isPostgresConfigured()).toBe(false);
    expect(await checkPostgresConnectivity()).toBe('unconfigured');
  });

  it('recognizes a populated Supabase pooler URL as configured', () => {
    process.env.DATABASE_URL =
      'postgresql://postgres.example-project-ref:example-secret-pw@aws-1-ap-southeast-1.pooler.supabase.com:6543/postgres';
    expect(isPostgresConfigured()).toBe(true);
  });
});
