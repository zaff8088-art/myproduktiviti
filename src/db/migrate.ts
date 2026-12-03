// Pelaksana migrasi berversi: setiap fail migrations/NNN_*.sql dijalankan sekali dalam transaksi.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Db } from './index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
export const MIGRATIONS_DIR = path.resolve(here, '../../migrations');

export async function migrate(db: Db, log = false): Promise<string[]> {
  await db.query(`CREATE TABLE IF NOT EXISTS schema_migrations (version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`);
  const files = fs.readdirSync(MIGRATIONS_DIR).filter((f) => /^\d{3}_.+\.sql$/.test(f)).sort();
  const applied: string[] = [];
  for (const f of files) {
    const version = f.replace(/\.sql$/, '');
    await db.tx(async (t) => {
      if (t.kind === 'pg') await t.query('SELECT pg_advisory_xact_lock(4242001)');
      const done = await t.one(`SELECT 1 AS x FROM schema_migrations WHERE version = $1`, [version]);
      if (done) return;
      const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, f), 'utf8');
      await execMulti(t, sql);
      await t.query(`INSERT INTO schema_migrations(version) VALUES ($1)`, [version]);
      applied.push(version);
      if (log) console.log(`[migrasi] ${version} dijalankan`);
    });
  }
  return applied;
}

/** Jalankan SQL berbilang pernyataan. pg menyokong secara terus; PGlite melalui exec. */
async function execMulti(db: Db, sql: string) {
  const anyDb = db as any;
  if (db.kind === 'pglite' && anyDb.txh) { await anyDb.txh.exec(sql); return; }
  await db.query(sql);
}
