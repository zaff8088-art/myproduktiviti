/** @jsxImportSource hono/jsx */
import type { Hono } from 'hono';
import { type Env, pageCtx, str, requireRole, flash, actor, createSession } from '../context.js';
import { Layout, Csrf, Field, Badge, Section, Empty, statusTone } from '../ui.js';
import { createInvitation, reissueInvitation, cancelInvitation, findInvitation, sendOtp, acceptInvitation } from '../../services/invitations.js';
import { dt } from '../format.js';
import { config } from '../../config.js';

const INV_LABEL: Record<string, string> = { aktif: 'Aktif', diterima: 'Diterima', dibatalkan: 'Dibatalkan', diganti: 'Diganti', luput: 'Luput' };
const mask = (e: string) => e.replace(/^(.)(.*)(.@.*)$/, (_m, a, b, c) => a + '*'.repeat(Math.min(b.length, 6)) + c);

export function mountInvitations(app: Hono<Env>) {
  app.get('/mpc/jemputan', async (c) => {
    requireRole(c, 'mpc_admin');
    const ctx = pageCtx(c);
    const db = c.get('db');
    await db.query(`UPDATE invitations SET status = 'luput' WHERE status = 'aktif' AND expires_at < now()`);
    const rows = await db.query(`SELECT i.*, o.code, o.profile_status, (SELECT count(*)::int FROM memberships m WHERE m.org_id = i.org_id AND m.is_active) AS members,
      (i.created_at = (SELECT max(created_at) FROM invitations x WHERE x.org_id = i.org_id)) AS is_latest
      FROM invitations i JOIN organisations o ON o.id = i.org_id ORDER BY o.name, i.created_at DESC`);
    return c.html(
      <Layout ctx={ctx} title="Jemputan agensi">
        <h1>Jemputan agensi</h1>
        <Section title="Jemput agensi" id="jemput">
          <form method="post" action="/mpc/jemputan" class="form grid2">
            <Csrf ctx={ctx} />
            <Field label="Nama organisasi" name="org_name" required />
            <Field label="Kod organisasi (pilihan)" name="org_code" hint="Dijana daripada nama jika kosong." />
            <Field label="Nama penyelaras" name="coordinator_name" required />
            <Field label="E-mel rasmi penyelaras" name="email" type="email" required />
            <Field label="E-mel rasmi agensi (makluman)" name="agency_email" type="email" hint="Salinan makluman pautan dihantar ke peti rasmi agensi." />
            <div class="field"><span class="hint">Tempoh luput: {config.inviteTtlHours} jam (INVITE_TTL_HOURS). E-mel: {config.emailAdapter === 'setempat' ? 'peti keluar setempat — tidak dihantar ke luar' : 'SMTP'}.</span></div>
            <div><button class="btn btn-primary" type="submit">Jemput agensi</button></div>
          </form>
        </Section>
        <Section title="Senarai jemputan" id="senarai">
          {!rows.length ? <Empty>Belum ada jemputan.</Empty> : <div class="tbl-wrap"><table>
            <thead><tr><th>Organisasi</th><th>Penyelaras</th><th>Status</th><th>Dicipta</th><th>Luput</th><th>Tindakan</th></tr></thead>
            <tbody>{rows.map((r: any) => <tr class={r.is_latest ? '' : 'row-empty'}>
              <td>{r.org_name}<div class="muted small">{r.code} · profil: {r.profile_status}</div></td>
              <td>{r.coordinator_name}<div class="muted small">{r.email}</div></td>
              <td><Badge tone={statusTone(r.status)}>{INV_LABEL[r.status]}</Badge>{r.status_reason ? <div class="muted small">{r.status_reason}</div> : null}</td>
              <td>{dt(r.created_at)}</td><td>{dt(r.expires_at)}</td>
              <td>{r.is_latest ? <div class="actions">
                {r.status !== 'diterima' ? <form method="post" action={`/mpc/jemputan/${r.id}/hantar-semula`} class="inline"><Csrf ctx={ctx} /><button class="btn btn-sm" type="submit">Hantar semula</button></form> : null}
                {r.status === 'aktif' ? <form method="post" action={`/mpc/jemputan/${r.id}/batal`} class="inline"><Csrf ctx={ctx} /><input type="hidden" name="reason" value="Dibatalkan oleh MPC" /><button class="btn btn-sm btn-danger" type="submit">Batal</button></form> : null}
                <details><summary>Tukar penyelaras</summary>
                  <form method="post" action={`/mpc/jemputan/${r.id}/tukar`} class="form"><Csrf ctx={ctx} />
                    <Field label="Nama penyelaras baharu" name="coordinator_name" required /><Field label="E-mel baharu" name="email" type="email" required />
                    <button class="btn btn-sm" type="submit">Hantar jemputan baharu</button></form>
                </details>
              </div> : <span class="muted small">Rekod terdahulu</span>}</td>
            </tr>)}</tbody>
          </table></div>}
        </Section>
      </Layout>,
    );
  });

  app.post('/mpc/jemputan', async (c) => {
    requireRole(c, 'mpc_admin');
    const r = await createInvitation(c.get('db'), actor(c), { orgName: str(c, 'org_name'), orgCode: str(c, 'org_code'), coordinatorName: str(c, 'coordinator_name'), email: str(c, 'email'), agencyEmail: str(c, 'agency_email') || undefined });
    flash(c, 'ok', `Jemputan dihantar kepada ${r.row.email}${config.emailAdapter === 'setempat' ? ' (peti keluar setempat)' : ''}.`);
    return c.redirect('/mpc/jemputan');
  });
  app.post('/mpc/jemputan/:id/hantar-semula', async (c) => {
    requireRole(c, 'mpc_admin');
    await reissueInvitation(c.get('db'), actor(c), c.req.param('id'));
    flash(c, 'ok', 'Jemputan dihantar semula. Pautan terdahulu telah dinyahaktifkan.');
    return c.redirect('/mpc/jemputan');
  });
  app.post('/mpc/jemputan/:id/tukar', async (c) => {
    requireRole(c, 'mpc_admin');
    await reissueInvitation(c.get('db'), actor(c), c.req.param('id'), { coordinatorName: str(c, 'coordinator_name'), email: str(c, 'email') });
    flash(c, 'ok', 'Jemputan baharu dihantar kepada penyelaras baharu. Pautan terdahulu telah dinyahaktifkan.');
    return c.redirect('/mpc/jemputan');
  });
  app.post('/mpc/jemputan/:id/batal', async (c) => {
    requireRole(c, 'mpc_admin');
    await cancelInvitation(c.get('db'), actor(c), c.req.param('id'), str(c, 'reason'));
    flash(c, 'ok', 'Jemputan dibatalkan.');
    return c.redirect('/mpc/jemputan');
  });

  // ---------- Penerima: pratonton (GET tidak menggunakan token) ----------
  app.get('/jemputan/:token', async (c) => {
    const ctx = pageCtx(c);
    const token = c.req.param('token');
    const { inv, problem } = await findInvitation(c.get('db'), token);
    const step = c.req.query('langkah');
    return c.html(
      <Layout ctx={ctx} title="Jemputan MyProduktiviti">
        <div class="narrow">
          <h1>Jemputan MyProduktiviti</h1>
          {problem || !inv ? <div class="flash flash-ralat" role="alert">✕ {problem ?? 'Pautan tidak sah.'}</div> : <>
            <p>Anda dijemput sebagai penyelaras bagi <strong>{inv.org_name}</strong>. Jemputan ditujukan kepada <strong>{mask(inv.email)}</strong> dan tamat pada {dt(inv.expires_at)}.</p>
            <p class="muted small">Membuka halaman ini tidak menggunakan jemputan.</p>
            {step !== 'kod' ? (
              <form method="post" action={`/jemputan/${token}/kod`} class="card form">
                <Csrf ctx={ctx} />
                <h2>Langkah 1: Sahkan identiti</h2>
                <Field label="E-mel rasmi anda" name="email" type="email" required hint="Mesti sama dengan e-mel penerima jemputan. Kod pengesahan akan dihantar ke e-mel ini." />
                <button class="btn" type="submit">Hantar kod pengesahan</button>
              </form>
            ) : (
              <form method="post" action={`/jemputan/${token}/terima`} class="card form">
                <Csrf ctx={ctx} />
                <h2>Langkah 2: Terima jemputan</h2>
                <Field label="E-mel rasmi anda" name="email" type="email" required value={c.req.query('e') ?? ''} />
                <Field label="Kod pengesahan (6 digit)" name="otp" required hint="Semak e-mel anda." />
                <Field label="Nama penuh" name="name" required value={inv.coordinator_name} />
                <Field label="Kata laluan baharu" name="password" type="password" required hint="Sekurang-kurangnya 10 aksara." />
                <button class="btn btn-primary" type="submit">Terima jemputan</button>
              </form>
            )}
          </>}
        </div>
      </Layout>,
    );
  });
  app.post('/jemputan/:token/kod', async (c) => {
    const token = c.req.param('token');
    const email = str(c, 'email');
    await sendOtp(c.get('db'), token, email);
    flash(c, 'ok', `Kod pengesahan dihantar ke ${mask(email)}${config.emailAdapter === 'setempat' ? ' (peti keluar setempat)' : ''}.`);
    return c.redirect(`/jemputan/${token}?langkah=kod&e=${encodeURIComponent(email)}`);
  });
  app.post('/jemputan/:token/terima', async (c) => {
    const token = c.req.param('token');
    const r = await acceptInvitation(c.get('db'), token, { email: str(c, 'email'), otp: str(c, 'otp'), name: str(c, 'name'), password: str(c, 'password') });
    await createSession(c, r.user.id);
    flash(c, 'ok', 'Jemputan diterima. Selamat datang ke MyProduktiviti.');
    return c.redirect('/agensi');
  });
}
