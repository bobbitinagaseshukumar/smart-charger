import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { Client } from 'pg';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '../..');
const migrationsDir = path.join(repoRoot, 'supabase', 'migrations');
const seedFile = path.join(repoRoot, 'supabase', 'seed.sql');

// Load local backend .env if present (never committed to git)
dotenv.config({ path: path.join(repoRoot, 'apps', 'backend', '.env') });
dotenv.config({ path: path.join(repoRoot, '.env') });

function resolveMigrationConnectionString() {
  const raw = (process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL || '').trim();
  if (!raw || raw.includes('[YOUR-DATABASE-PASSWORD]')) {
    throw new Error(
      'Set DATABASE_URL (with your real password replacing [YOUR-DATABASE-PASSWORD]) in apps/backend/.env or environment variables before running migrations.'
    );
  }
  // Supabase Transaction Pooler (:6543) does not support DDL session locking; switch to Session Pooler (:5432) for migrations.
  return raw.replace(':6543/', ':5432/');
}

async function main() {
  const withSeed = process.argv.includes('--with-seed');
  const connString = resolveMigrationConnectionString();
  const isLocal = connString.includes('localhost') || connString.includes('127.0.0.1');

  const client = new Client({
    connectionString: connString,
    ssl: isLocal ? false : { rejectUnauthorized: false },
  });

  await client.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS public._smart_switch_migrations (
        filename TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
    `);

    const files = fs
      .readdirSync(migrationsDir)
      .filter((f) => /^\d+_.*\.sql$/i.test(f))
      .sort();

    for (const file of files) {
      const existing = await client.query(
        'SELECT 1 FROM public._smart_switch_migrations WHERE filename = $1',
        [file]
      );
      if (existing.rowCount && existing.rowCount > 0) {
        console.log(`SKIP (already applied): ${file}`);
        continue;
      }

      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
      console.log(`APPLYING: ${file}`);
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query(
          'INSERT INTO public._smart_switch_migrations (filename) VALUES ($1)',
          [file]
        );
        await client.query('COMMIT');
        console.log(`OK: ${file}`);
      } catch (err) {
        await client.query('ROLLBACK');
        throw new Error(`Migration failed in ${file}: ${err instanceof Error ? err.message : err}`);
      }
    }

    if (withSeed && fs.existsSync(seedFile)) {
      console.log('APPLYING: supabase/seed.sql');
      await client.query(fs.readFileSync(seedFile, 'utf8'));
      console.log('OK: supabase/seed.sql');
    }

    console.log('All Supabase PostgreSQL migrations completed cleanly.');
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
