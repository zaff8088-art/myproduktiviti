/** @jsxImportSource hono/jsx */
// Peti keluar e-mel setempat (pembangunan/demo). E-mel di sini TIDAK dihantar ke luar.
import type { Hono } from 'hono';
import { type Env, pageCtx, requireRole } from '../context.js';
import { Layout, Empty } from '../ui.js';
import { config } from '../../config.js';
import { dt } from '../format.js';
import { isLoopback } from './auth.js';
import { AppError } from '../../db/index.js';

/** Jadikan pautan aplikasi dalam e-mel boleh diklik (laluan relatif; membuka pratonton, tidak menggunakan token). */
function linkify(text: string) {
  const base = config.baseUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`${base}(/[^\\s]+)`, 'g');
  const out: any[] = []; let last = 0; let m: RegExpExecArray | null;
  while ((m = re.exec(text))) { out.push(text.slice(last, m.index)); out.push(<a href={m[1]}>{m[0]}</a>); last = m.index + m[0].length; }
  out.push(text.slice(last));
  return out;
}

export function mountDev(app: Hono<Env>) {
  app.get('/dev/peti-keluar', async (c) => {
    if (config.emailAdapter !== 'setempat') return c.notFound();
    // MPC boleh melihat; dalam pembangunan setempat, penerima jemputan (tanpa akaun) boleh membaca dari komputer yang sama.
    const u = c.get('user');
    if (!(u && u.role !== 'agency_officer') && !(config.devLogin && isLoopback(c))) throw new AppError(403, 'Peti keluar setempat hanya untuk MPC atau pembangunan setempat.');
    const to = c.req.query('kepada');
    const rows = await c.get('db').query(`SELECT * FROM email_outbox ${to ? 'WHERE lower(to_email) = lower($1)' : ''} ORDER BY created_at DESC LIMIT 100`, to ? [to] : []);
    return c.html(
      <Layout ctx={pageCtx(c)} title="Peti keluar setempat">
        <h1>Peti keluar e-mel setempat</h1>
        <div class="flash flash-info" role="note">ℹ Adapter e-mel pembangunan: mesej disimpan dalam pangkalan data dan <strong>tidak dihantar ke luar</strong>. Dalam produksi, tetapkan EMAIL_ADAPTER=smtp dan SMTP_URL. Membuka pautan jemputan di sini tidak menggunakan token.</div>
        {!rows.length ? <Empty>Peti keluar kosong.</Empty> : rows.map((m: any) => (
          <article class="card mail">
            <h2 class="mail-subject">{m.subject}</h2>
            <p class="small muted">Kepada: {m.to_email} · {dt(m.created_at)} · {m.kind} · {m.delivery_status}</p>
            <pre class="mail-body">{linkify(m.body_text)}</pre>
          </article>
        ))}
      </Layout>,
    );
  });
  void requireRole;
}
