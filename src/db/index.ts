// Lapisan pangkalan data: PostgreSQL sebenar (pg) atau PGlite (PostgreSQL WASM) untuk pembangunan setempat.
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { PGlite } from '@electric-sql/pglite';
import { config } from '../config.js';

export interface Db {
  query<T = any>(sql: string, params?: unknown[]): Promise<T[]>;
  one<T = any>(sql: string, params?: unknown[]): Promise<T | undefined>;
  tx<T>(fn: (db: Db) => Promise<T>): Promise<T>;
  close(): Promise<void>;
  readonly kind: 'pg' | 'pglite';
  readonly inTx: boolean;
}

pg.types.setTypeParser(20, (v) => Number(v)); // bigint -> number (kiraan sahaja)

class PgDb implements Db {
  readonly kind = 'pg' as const;
  constructor(private pool: pg.Pool | null, private client: pg.PoolClient | null = null) {}
  get inTx() { return this.client !== null; }
  async query<T>(sql: string, params: unknown[] = []): Promise<T[]> {
    const r = await (this.client ?? this.pool!).query(sql, params as any[]);
    return r.rows as T[];
  }
  async one<T>(sql: string, params: unknown[] = []) { return (await this.query<T>(sql, params))[0]; }
  async tx<T>(fn: (db: Db) => Promise<T>): Promise<T> {
    if (this.client) return fn(this); // transaksi bersarang dikongsi
    const client = await this.pool!.connect();
    try {
      await client.query('BEGIN');
      const r = await fn(new PgDb(null, client));
      await client.query('COMMIT');
      return r;
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      client.release();
    }
  }
  async close() { await this.pool?.end(); }
}

// PGlite: satu sambungan; transaksi disirikan melalui baris gilir.
class PgliteDb implements Db {
  readonly kind = 'pglite' as const;
  private queue: Promise<unknown> = Promise.resolve();
  constructor(private pgl: PGlite, private txh: any = null) {}
  get inTx() { return this.txh !== null; }
  async query<T>(sql: string, params: unknown[] = []): Promise<T[]> {
    if (this.txh) return (await this.txh.query(sql, params)).rows as T[];
    // Elakkan pertembungan dengan transaksi yang sedang berjalan
    const run = this.queue.then(() => this.pgl.query(sql, params));
    this.queue = run.catch(() => {});
    return ((await run) as any).rows as T[];
  }
  async one<T>(sql: string, params: unknown[] = []) { return (await this.query<T>(sql, params))[0]; }
  async tx<T>(fn: (db: Db) => Promise<T>): Promise<T> {
    if (this.txh) return fn(this);
    const run = this.queue.then(() => this.pgl.transaction(async (t) => fn(new PgliteDb(this.pgl, t))));
    this.queue = run.catch(() => {});
    return run as Promise<T>;
  }
  async close() { await this.pgl.close(); }
}

/** Balut contoh PGlite sedia ada (digunakan oleh mod pelayar). */
export function wrapPglite(pgl: PGlite): Db { return new PgliteDb(pgl); }

export async function createDb(opts: { url?: string; pgliteDir?: string | null } = {}): Promise<Db> {
  // pgliteDir === null memaksa PGlite dalam memori (ujian), walaupun DATABASE_URL ditetapkan
  const url = opts.pgliteDir === null ? undefined : (opts.url ?? config.databaseUrl);
  if (url) {
    const pool = new pg.Pool({ connectionString: url, max: 10 });
    pool.on('error', (e) => console.error('[db] ralat kumpulan sambungan:', e.message));
    return new PgDb(pool);
  }
  // pgliteDir === null => dalam memori (ujian)
  let dir: string | undefined = undefined;
  if (opts.pgliteDir !== null) {
    dir = opts.pgliteDir ?? path.join(config.dataDir, 'pg');
    fs.mkdirSync(dir, { recursive: true });
  }
  const pgl = dir ? new PGlite(dir) : new PGlite();
  await pgl.waitReady;
  return new PgliteDb(pgl);
}

let _db: Db | null = null;
export async function getDb(): Promise<Db> {
  if (!_db) _db = await createDb();
  return _db;
}
export function setDb(db: Db) { _db = db; }

export class AppError extends Error {
  constructor(public status: number, message: string, public code = 'RALAT') { super(message); }
}

/** Tukar ralat pangkalan data (trigger kunci, kekangan) kepada mesej pengguna. */
export function translateDbError(e: any): AppError {
  const msg = String(e?.message ?? e);
  if (msg.includes('REKOD_DIKUNCI')) return new AppError(409, 'Rekod ini telah diluluskan MPC dan dikunci. Gunakan “Mohon pindaan”.', 'DIKUNCI');
  if (msg.includes('SKOP_DIKUNCI')) return new AppError(409, 'Data tahunan bagi fungsi dan tahun ini telah diluluskan MPC dan dikunci. Gunakan “Mohon pindaan”.', 'DIKUNCI');
  if (e?.code === '23505') return new AppError(409, 'Rekod pendua dikesan — rekod yang sama sudah wujud.', 'PENDUA');
  if (e?.code === '23514') return new AppError(400, 'Nilai tidak memenuhi kekangan data.', 'KEKANGAN');
  if (e instanceof AppError) return e;
  return new AppError(500, msg, 'RALAT_DB');
}
