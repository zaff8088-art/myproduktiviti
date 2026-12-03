/** @jsxImportSource hono/jsx */
import { Hono } from 'hono';
import fs from 'node:fs';
import path from 'node:path';
import type { Db } from '../db/index.js';
import { AppError, translateDbError } from '../db/index.js';
import { type Env, sessionMiddleware, csrfMiddleware, pageCtx } from './context.js';
import { Layout } from './ui.js';
import { mountDashboard, DEMO_SCOPE, CLINIC_SCOPE, OFFICIAL_SCOPE, DRAFT_SCOPE } from './routes/dashboard.js';
import { mountAuth, loginPage } from './routes/auth.js';
import { mountPrestasi } from './routes/prestasi.js';
import { mountMetodologi } from './routes/metodologi.js';
import { mountAkses } from './routes/akses.js';
import { mountPekerjaKualiti } from './routes/pekerja-kualiti.js';
import { mountKatalog } from './routes/katalog.js';
import { mountInvitations } from './routes/invite.js';
import { mountAgency } from './routes/agency.js';
import { mountFinance } from './routes/finance.js';
import { mountAssets } from './routes/assets.js';
import { mountMpc } from './routes/mpc.js';
import { mountDev } from './routes/dev.js';
import { mountApi } from './routes/api.js';
import { config } from '../config.js';

const MIME: Record<string, string> = { '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.js': 'text/javascript; charset=utf-8', '.csv': 'text/csv; charset=utf-8', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };

export function createApp(db: Db) {
  const app = new Hono<Env>();

  app.use('*', async (c, next) => {
    c.set('db', db);
    await next();
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('X-Frame-Options', 'DENY');
    c.header('Referrer-Policy', 'no-referrer');
    c.header('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; form-action 'self'; frame-ancestors 'none'");
    if (!c.res.headers.get('Cache-Control')) c.header('Cache-Control', 'no-store');
  });

  // Fail statik awam (CSS, logo jika dibekalkan, templat import)
  app.get('/static/*', (c) => {
    const rel = c.req.path.replace(/^\/static\//, '');
    const base = rel.startsWith('templat/') ? path.resolve('templates') : path.resolve('public');
    const file = path.resolve(base, rel.replace(/^templat\//, ''));
    if (!file.startsWith(base) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return c.notFound();
    c.header('Content-Type', MIME[path.extname(file)] ?? 'application/octet-stream');
    c.header('Cache-Control', 'public, max-age=300');
    return c.body(new Uint8Array(fs.readFileSync(file)));
  });
  app.get('/healthz', async (c) => { await db.query('SELECT 1'); return c.json({ ok: true }); });

  app.use('*', sessionMiddleware());
  app.use('*', csrfMiddleware());

  // Skrin pertama: log masuk. Pengguna yang sudah log masuk terus ke dashboard prestasi.
  app.get('/', (c) => (c.get('user') ? c.redirect('/dashboard') : loginPage(c)));

  mountDashboard(app, DEMO_SCOPE);
  mountDashboard(app, CLINIC_SCOPE);
  mountAuth(app);
  mountInvitations(app);
  mountDashboard(app, OFFICIAL_SCOPE);
  mountDashboard(app, DRAFT_SCOPE);
  mountAgency(app);
  mountFinance(app);
  mountAssets(app);
  mountMpc(app);
  mountApi(app);
  mountPrestasi(app);
  mountMetodologi(app);
  mountAkses(app);
  mountPekerjaKualiti(app);
  mountKatalog(app);
  if (config.emailAdapter === 'setempat' || config.devLogin) mountDev(app);

  app.notFound((c) => c.html(<Layout ctx={pageCtx(c)} title="Tidak dijumpai"><h1>Halaman tidak dijumpai</h1><p><a href="/">Kembali ke laman utama</a></p></Layout>, 404));

  app.onError((err, c) => {
    const e = err instanceof AppError ? err : translateDbError(err);
    if (e.status >= 500) console.error('[ralat]', err);
    if (c.req.path.startsWith('/api/')) return c.json({ ralat: e.message, kod: e.code }, e.status as any);
    if (e.status === 401 && c.req.method === 'GET') return c.redirect(`/log-masuk?seterusnya=${encodeURIComponent(c.req.path)}`);
    let ctx; try { ctx = pageCtx(c as any); } catch { ctx = { user: null, csrf: '', path: c.req.path, flash: null, devLogin: false, outbox: false }; }
    const back = c.req.header('referer');
    return c.html(
      <Layout ctx={ctx} title="Ralat">
        <h1>{e.status === 403 || e.status === 404 ? 'Tidak dapat dipaparkan' : e.status === 409 ? 'Tindakan tidak dibenarkan' : 'Ralat'}</h1>
        <div class="flash flash-ralat" role="alert">✕ {e.message}</div>
        <p>{back ? <a href={back}>← Kembali</a> : <a href="/">Laman utama</a>}</p>
      </Layout>, e.status as any,
    );
  });
  return app;
}
