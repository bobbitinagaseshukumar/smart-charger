import { Pool, type QueryResult, type QueryResultRow } from 'pg';
import { getEnv } from './env.js';

let pool: Pool | null = null;

export function isPostgresConfigured(): boolean {
  const url = getEnv().DATABASE_URL.trim();
  return Boolean(url && !url.includes('[YOUR-DATABASE-PASSWORD]'));
}

/**
 * Returns a shared PostgreSQL connection pool compatible with Supabase Transaction Pooler
 * (port 6543) and Session Pooler / Direct PostgreSQL (port 5432).
 */
export function getPostgresPool(): Pool | null {
  if (!isPostgresConfigured()) return null;
  if (pool) return pool;

  const env = getEnv();
  const isLocalhost =
    env.DATABASE_URL.includes('localhost') || env.DATABASE_URL.includes('127.0.0.1');
  const caCert = env.PG_CA_CERT_PEM.trim().replace(/\\n/g, '\n');

  pool = new Pool({
    connectionString: env.DATABASE_URL,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    ssl: isLocalhost
      ? false
      : {
          ...(caCert ? { ca: caCert } : {}),
          rejectUnauthorized: env.PG_SSL_REJECT_UNAUTHORIZED === 'true',
        },
  });

  return pool;
}

export async function queryPostgres<T extends QueryResultRow = QueryResultRow>(
  sql: string,
  params: unknown[] = []
): Promise<QueryResult<T>> {
  const activePool = getPostgresPool();
  if (!activePool) {
    throw new Error('DATABASE_URL is not configured or still contains placeholder password.');
  }
  return activePool.query<T>(sql, params);
}

export async function checkPostgresConnectivity(): Promise<'connected' | 'unconfigured' | 'error'> {
  const activePool = getPostgresPool();
  if (!activePool) return 'unconfigured';
  try {
    await activePool.query('SELECT 1 AS ok');
    return 'connected';
  } catch {
    return 'error';
  }
}

export async function closePostgresPool(): Promise<void> {
  if (pool) {
    await pool.end();
    pool = null;
  }
}
