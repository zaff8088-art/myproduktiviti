// Pembantu ujian: pangkalan data ujian bersih + klien HTTP dengan kuki dan token CSRF.
import { createDb, setDb, type Db } from '../src/db/index.js';
import { migrate } from '../src/db/migrate.js';
import { seedAll } from '../src/seed/index.js';
import { createApp } from '../src/web/app.js';

export async function freshDb(): Promise<Db> {
  if (process.env.TEST_DB === 'pg') {
    const db = await createDb({ url: process.env.TEST_DATABASE_URL ?? 'postgres://myprod:myprod@localhost/myproduktiviti_test' });
    await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    await migrate(db);
    return db;
  }
  const db = await createDb({ pgliteDir: null });
  await migrate(db);
  return db;
}

export async function setup() {
  const db = await freshDb();
  setDb(db);
  await seedAll(db);
  const app = createApp(db);
  return { db, app };
}

type App = ReturnType<typeof createApp>;
export class Client {
  jar = new Map<string, string>();
  constructor(private app: App) {}
  private cookie() { return [...this.jar].map(([k, v]) => `${k}=${v}`).join('; '); }
  private store(res: Response) {
    for (const sc of res.headers.getSetCookie()) {
      const kv = sc.split(';')[0]; const i = kv.indexOf('=');
      const k = kv.slice(0, i).trim(); const v = kv.slice(i + 1).trim();
      if (!v || /max-age=0/i.test(sc) || /expires=thu, 01 jan 1970/i.test(sc)) this.jar.delete(k); else this.jar.set(k, v);
    }
  }
  async get(path: string) {
    const res = await this.app.request(path, { headers: { cookie: this.cookie() } });
    this.store(res);
    return { status: res.status, text: await res.text(), location: res.headers.get('location'), headers: res.headers };
  }
  async post(path: string, data: Record<string, string | string[]> | FormData, opts: { json?: boolean } = {}) {
    if (!this.jar.get('mp_csrf')) await this.get('/');
    const headers: Record<string, string> = { cookie: this.cookie() };
    let body: any;
    if (data instanceof FormData) { data.set('_csrf', this.jar.get('mp_csrf')!); body = data; }
    else if (opts.json) { headers['content-type'] = 'application/json'; headers['x-csrf'] = this.jar.get('mp_csrf')!; body = JSON.stringify(data); }
    else {
      const p = new URLSearchParams();
      for (const [k, v] of Object.entries(data)) (Array.isArray(v) ? v : [v]).forEach((x) => p.append(k, x));
      p.set('_csrf', this.jar.get('mp_csrf')!);
      headers['content-type'] = 'application/x-www-form-urlencoded'; body = p.toString();
    }
    const res = await this.app.request(path, { method: 'POST', body, headers });
    this.store(res);
    return { status: res.status, text: await res.text(), location: res.headers.get('location') };
  }
  /** Log masuk melalui mekanisme pembangunan setempat (loopback) mengikut e-mel. */
  async devLogin(db: Db, email: string) {
    const u = await db.one(`SELECT id FROM users WHERE lower(email) = lower($1)`, [email]);
    await this.get('/');
    const r = await this.post('/dev/akaun', { user_id: u.id });
    if (r.status !== 302) throw new Error(`log masuk dev gagal: ${r.status}`);
  }
}

export async function lastMail(db: Db, to: string, kind: string) {
  return db.one<{ body_text: string }>(`SELECT body_text FROM email_outbox WHERE lower(to_email) = lower($1) AND kind = $2 ORDER BY created_at DESC, id DESC LIMIT 1`, [to, kind]);
}
export const tokenFrom = (text: string) => text.match(/\/jemputan\/([A-Za-z0-9_-]{20,})/)![1];
export const otpFrom = (text: string) => text.match(/Kod pengesahan anda: (\d{6})/)![1];

export async function onboard(app: App, db: Db, admin: Client, orgName: string, email: string) {
  const r = await admin.post('/mpc/jemputan', { org_name: orgName, coordinator_name: `Penyelaras ${orgName}`, email });
  if (r.status !== 302) throw new Error(`jemputan gagal ${r.status}: ${r.text.slice(0, 300)}`);
  const token = tokenFrom((await lastMail(db, email, 'jemputan'))!.body_text);
  const u = new Client(app);
  await u.get(`/jemputan/${token}`);
  await u.post(`/jemputan/${token}/kod`, { email });
  const otp = otpFrom((await lastMail(db, email, 'kod_pengesahan'))!.body_text);
  const acc = await u.post(`/jemputan/${token}/terima`, { email, otp, name: `Pegawai ${orgName}`, password: 'kata-laluan-kukuh-123' });
  const org = await db.one(`SELECT * FROM organisations WHERE name = $1 AND space = 'rasmi'`, [orgName]);
  return { u, token, acc, org };
}
