/** @jsxImportSource hono/jsx */
import type { Hono } from 'hono';
import { type Env, type C, pageCtx, str, createSession, destroySession, flash } from '../context.js';
import { Layout, AuthLayout, Csrf, Field, roleLabel } from '../ui.js';
import { verifyPassword } from '../../services/passwords.js';
import { registerPublic, peekVerification, activatePublic, requestPasswordReset, peekReset, resetPassword, PASSWORD_MIN } from '../../services/publicAccounts.js';
import { audit } from '../../services/audit.js';
import { AppError } from '../../db/index.js';
import { config } from '../../config.js';

const failures = new Map<string, { n: number; until: number }>();

function safeNext(n: string | undefined) {
  return n && n.startsWith('/') && !n.startsWith('//') ? n : null;
}

export function isLoopback(c: any): boolean {
  const addr: string | undefined = c.env?.incoming?.socket?.remoteAddress;
  if (!addr) return config.appEnv === 'test' || config.sandbox;
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

/** Had kadar ringkas bagi pendaftaran dan set semula (setiap e-mel, setiap jam). */
const sendLimits = new Map<string, { n: number; since: number }>();
function limitSend(key: string) {
  const now = Date.now(); const r = sendLimits.get(key);
  if (!r || now - r.since > 3600_000) { sendLimits.set(key, { n: 1, since: now }); return; }
  if (r.n >= 5) throw new AppError(429, 'Terlalu banyak permintaan untuk e-mel ini. Cuba lagi selepas satu jam.');
  r.n++;
}

const maskEmail = (e: string) => { const [a, b] = e.split('@'); return b ? `${a.slice(0, 1)}***@${b}` : '***'; };

const OutboxHint = ({ c }: { c: C }) => pageCtx(c).outbox && (config.devLogin && isLoopback(c))
  ? <div class="flash flash-info" role="note">ℹ Mod setempat: e-mel tidak dihantar ke luar. Buka <a href="/dev/peti-keluar">peti keluar setempat</a> untuk melihat pautan.</div>
  : null;

/** Halaman log masuk — skrin pertama aplikasi. */
export function loginPage(c: C) {
  const ctx = pageCtx(c);
  const next = safeNext(c.req.query('seterusnya')) ?? '';
  return c.html(
    <AuthLayout ctx={ctx} title="Log masuk">
      <h2>Log masuk</h2>
      <form method="post" action="/log-masuk" class="form">
        <Csrf ctx={ctx} />
        <input type="hidden" name="seterusnya" value={next} />
        <Field label="Nama pengguna (e-mel)" name="email" type="email" required />
        <Field label="Kata laluan" name="password" type="password" required />
        <button class="btn btn-primary btn-block" type="submit">Log masuk</button>
      </form>
      <p class="small"><a href="/lupa-kata-laluan">Lupa kata laluan?</a></p>
      <div class="auth-sep">
        <p><strong>Pengguna kerajaan kali pertama:</strong> daftar melalui pautan jemputan dalam e-mel daripada MPC. Hanya penerima e-mel jemputan boleh mendaftar akaun kerajaan.</p>
        <p><strong>Orang awam:</strong> boleh mendaftar untuk melihat indeks output, input dan produktiviti bagi peringkat nasional dan 10 fungsi.</p>
        <a class="btn btn-block" href="/daftar">Daftar akaun awam</a>
      </div>
      {config.sandbox ? <div class="flash flash-info">ℹ Prototaip dalam pelayar. Akaun contoh: <strong>pentadbir@mpc.local</strong> / <strong>pentadbir-demo</strong> (MPC, pentadbir super) · <strong>pelulus@mpc.local</strong> / <strong>pelulus-demo</strong> · <strong>jabatan@demo.local</strong> / <strong>jabatan-demo-1234</strong> (pentadbir Agensi Demo Utara) · <strong>awam@demo.local</strong> / <strong>awam-demo-1234</strong> (orang awam). Jangan gunakan kata laluan sebenar.</div> : null}
      {ctx.devLogin && isLoopback(c) ? <p class="small"><a href="/dev/akaun">Akses demo mengikut peranan (satu klik) →</a></p> : null}
      {config.demoLinkOnLogin ? <p class="small muted">Data rekaan tanpa log masuk: <a href="/demo">ruang demonstrasi Agensi XYZ</a></p> : null}
    </AuthLayout>,
  );
}

export function mountAuth(app: Hono<Env>) {
  app.get('/log-masuk', (c) => c.get('user') && !c.req.query('seterusnya') ? c.redirect('/dashboard') : loginPage(c));

  app.post('/log-masuk', async (c) => {
    const db = c.get('db');
    const email = str(c, 'email').toLowerCase();
    const password = str(c, 'password');
    const f = failures.get(email);
    if (f && f.until > Date.now()) throw new AppError(429, 'Terlalu banyak cubaan. Cuba lagi selepas 15 minit.');
    const u = await db.one(`SELECT * FROM users WHERE lower(email) = $1 AND is_active`, [email]);
    if (!u || !(await verifyPassword(password, u.password_hash))) {
      const n = (f?.n ?? 0) + 1;
      failures.set(email, { n, until: n >= 5 ? Date.now() + 15 * 60_000 : 0 });
      await audit(db, { id: null, label: email }, 'log_masuk.gagal');
      flash(c, 'ralat', 'E-mel atau kata laluan tidak sah, atau akaun belum diaktifkan melalui pautan e-mel.');
      return c.redirect('/log-masuk');
    }
    failures.delete(email);
    await createSession(c, u.id);
    await audit(db, { id: u.id, label: u.email }, 'log_masuk.berjaya');
    const next = safeNext(str(c, 'seterusnya'));
    return c.redirect(next ?? '/dashboard');
  });

  // ---------------- Pendaftaran orang awam ----------------
  app.get('/daftar', (c) => {
    const ctx = pageCtx(c);
    return c.html(
      <AuthLayout ctx={ctx} title="Daftar akaun awam">
        <h2>Daftar akaun awam</h2>
        <div class="rawnote">Akaun awam boleh melihat <strong>indeks output, input dan produktiviti</strong> bagi <strong>nasional dan 10 fungsi</strong> sahaja.</div>
        <form method="post" action="/daftar" class="form">
          <Csrf ctx={ctx} />
          <Field label="Nama" name="name" required />
          <Field label="E-mel" name="email" type="email" required />
          <Field label={`Kata laluan (sekurang-kurangnya ${PASSWORD_MIN} aksara)`} name="password" type="password" required />
          <Field label="Sahkan kata laluan" name="confirm" type="password" required />
          <label class="check"><input type="checkbox" name="consent" value="ya" required /> <span>Saya bersetuju dengan Notis Privasi MyProduktiviti: nama dan e-mel digunakan untuk mengurus akaun sahaja.</span></label>
          <button class="btn btn-primary btn-block" type="submit">Hantar e-mel pengesahan</button>
        </form>
        <p class="small"><a href="/log-masuk">Kembali ke log masuk</a></p>
      </AuthLayout>,
    );
  });
  app.post('/daftar', async (c) => {
    const email = str(c, 'email').toLowerCase();
    limitSend(`daftar:${email}`);
    await registerPublic(c.get('db'), { name: str(c, 'name'), email, password: str(c, 'password'), confirm: str(c, 'confirm'), consent: str(c, 'consent') === 'ya' });
    return c.redirect(`/daftar/semak-emel?e=${encodeURIComponent(maskEmail(email))}`);
  });
  app.get('/daftar/semak-emel', (c) => {
    const ctx = pageCtx(c);
    return c.html(
      <AuthLayout ctx={ctx} title="Semak e-mel anda">
        <h2>Semak e-mel anda</h2>
        <p>Jika pendaftaran boleh diteruskan, pautan pengesahan telah dihantar ke <strong>{c.req.query('e') ?? 'e-mel anda'}</strong>. Akaun hanya aktif selepas anda klik pautan itu.</p>
        <ul class="small">
          <li>Pautan sah selama 24 jam dan sekali guna.</li>
          <li>Tiada e-mel? Semak folder spam, atau daftar semula untuk menerima pautan baharu.</li>
        </ul>
        <OutboxHint c={c} />
        <a class="btn btn-block" href="/log-masuk">Kembali ke log masuk</a>
      </AuthLayout>,
    );
  });
  app.get('/daftar/sahkan/:token', async (c) => {
    const ctx = pageCtx(c);
    const token = c.req.param('token') ?? '';
    const row = await peekVerification(c.get('db'), token);
    return c.html(
      <AuthLayout ctx={ctx} title="Aktifkan akaun awam">
        <h2>Aktifkan akaun awam</h2>
        <dl class="auth-facts"><dt>Nama</dt><dd>{row.name}</dd><dt>E-mel</dt><dd>{row.email}</dd><dt>Akses</dt><dd>Nasional dan 10 fungsi</dd></dl>
        <form method="post" action={`/daftar/sahkan/${token}`}><Csrf ctx={ctx} /><button class="btn btn-primary btn-block" type="submit">Aktifkan dan log masuk</button></form>
      </AuthLayout>,
    );
  });
  app.post('/daftar/sahkan/:token', async (c) => {
    const userId = await activatePublic(c.get('db'), c.req.param('token') ?? '');
    await createSession(c, userId);
    flash(c, 'ok', 'Akaun awam anda telah diaktifkan.');
    return c.redirect('/dashboard');
  });

  // ---------------- Lupa / set semula kata laluan ----------------
  app.get('/lupa-kata-laluan', (c) => {
    const ctx = pageCtx(c);
    return c.html(
      <AuthLayout ctx={ctx} title="Lupa kata laluan">
        <h2>Set semula kata laluan</h2>
        <form method="post" action="/lupa-kata-laluan" class="form">
          <Csrf ctx={ctx} />
          <Field label="E-mel berdaftar" name="email" type="email" required />
          <button class="btn btn-primary btn-block" type="submit">Hantar pautan set semula</button>
        </form>
        <p class="small"><a href="/log-masuk">Kembali ke log masuk</a></p>
      </AuthLayout>,
    );
  });
  app.post('/lupa-kata-laluan', async (c) => {
    const email = str(c, 'email').toLowerCase();
    limitSend(`set:${email}`);
    await requestPasswordReset(c.get('db'), email);
    const ctx = pageCtx(c);
    return c.html(
      <AuthLayout ctx={ctx} title="Semak e-mel anda">
        <h2>Semak e-mel anda</h2>
        <p>Jika <strong>{maskEmail(email)}</strong> berdaftar dan aktif, pautan set semula telah dihantar. Pautan sah selama 60 minit dan sekali guna.</p>
        <OutboxHint c={c} />
        <a class="btn btn-block" href="/log-masuk">Kembali ke log masuk</a>
      </AuthLayout>,
    );
  });
  app.get('/set-semula/:token', async (c) => {
    const ctx = pageCtx(c);
    const token = c.req.param('token') ?? '';
    const row = await peekReset(c.get('db'), token);
    return c.html(
      <AuthLayout ctx={ctx} title="Kata laluan baharu">
        <h2>Kata laluan baharu</h2>
        <p class="small">Akaun: <strong>{row.email}</strong></p>
        <form method="post" action={`/set-semula/${token}`} class="form">
          <Csrf ctx={ctx} />
          <Field label={`Kata laluan baharu (sekurang-kurangnya ${PASSWORD_MIN} aksara)`} name="password" type="password" required />
          <Field label="Sahkan kata laluan" name="confirm" type="password" required />
          <button class="btn btn-primary btn-block" type="submit">Simpan kata laluan</button>
        </form>
      </AuthLayout>,
    );
  });
  app.post('/set-semula/:token', async (c) => {
    await resetPassword(c.get('db'), c.req.param('token') ?? '', str(c, 'password'), str(c, 'confirm'));
    flash(c, 'ok', 'Kata laluan telah dikemas kini. Sila log masuk.');
    return c.redirect('/log-masuk');
  });

  app.post('/log-keluar', async (c) => {
    await destroySession(c);
    flash(c, 'info', 'Anda telah log keluar.');
    return c.redirect('/log-masuk');
  });

  // Akses demo mengikut peranan: hanya pembangunan setempat, hanya dari alamat loopback.
  app.get('/dev/akaun', async (c) => {
    if (!config.devLogin || !isLoopback(c)) return c.notFound();
    const ctx = pageCtx(c);
    const users = await c.get('db').query(`SELECT u.id, u.email, u.name, u.role, string_agg(o.name, ', ') AS orgs FROM users u LEFT JOIN memberships m ON m.user_id = u.id AND m.is_active LEFT JOIN organisations o ON o.id = m.org_id WHERE u.is_active GROUP BY u.id ORDER BY u.role, u.email`);
    return c.html(
      <Layout ctx={ctx} title="Akses demo mengikut peranan">
        <h1>Akses demo mengikut peranan</h1>
        <div class="flash flash-info">ℹ Mekanisme pembangunan setempat sahaja: dihidupkan oleh DEV_LOGIN=true dan hanya menerima permintaan dari komputer ini (loopback). Dimatikan secara lalai dalam produksi.</div>
        <div class="tbl-wrap"><table>
          <thead><tr><th>Peranan</th><th>E-mel</th><th>Agensi</th><th></th></tr></thead>
          <tbody>{users.map((u: any) => <tr><td>{roleLabel(u.role)}</td><td>{u.email}</td><td>{u.orgs ?? '—'}</td><td>
            <form method="post" action="/dev/akaun" class="inline"><Csrf ctx={ctx} /><input type="hidden" name="user_id" value={u.id} /><button class="btn btn-sm" type="submit">Masuk sebagai {roleLabel(u.role)}</button></form>
          </td></tr>)}</tbody>
        </table></div>
        <p class="muted">Pelawat demonstrasi tidak memerlukan akaun: <a href="/demo">buka demonstrasi</a>. Pegawai agensi baharu diwujudkan melalui aliran jemputan (<a href="/mpc/jemputan">Jemput agensi</a>).</p>
      </Layout>,
    );
  });
  app.post('/dev/akaun', async (c) => {
    if (!config.devLogin || !isLoopback(c)) return c.notFound();
    const u = await c.get('db').one(`SELECT * FROM users WHERE id = $1 AND is_active`, [str(c, 'user_id')]);
    if (!u) throw new AppError(404, 'Akaun tidak dijumpai.');
    await createSession(c, u.id);
    await audit(c.get('db'), { id: u.id, label: u.email }, 'log_masuk.dev');
    return c.redirect('/dashboard');
  });
}
