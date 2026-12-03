/** @jsxImportSource hono/jsx */
// Pengurusan akses data mentah oleh MPC (pentadbir super): beri / tarik balik akses pentadbir bagi jabatan tertentu.
import type { Hono } from 'hono';
import { type Env, pageCtx, requireRole, str, actor, flash } from '../context.js';
import { Layout, Csrf, Section, Empty, Badge, Crumbs, roleLabel } from '../ui.js';
import { grantRawAccess, revokeRawAccess } from '../../services/access.js';
import { dt } from '../format.js';

export function mountAkses(app: Hono<Env>) {
  app.get('/mpc/akses', async (c) => {
    requireRole(c, 'mpc_admin');
    const db = c.get('db');
    const ctx = pageCtx(c);
    const grants = await db.query(`SELECT g.id, g.granted_at, g.note, u.name, u.email, u.role, o.name AS org_name, o.space, gb.email AS granted_by_email
      FROM data_access_grants g JOIN users u ON u.id = g.user_id JOIN organisations o ON o.id = g.org_id LEFT JOIN users gb ON gb.id = g.granted_by
      WHERE g.revoked_at IS NULL ORDER BY o.name, u.email`);
    const admins = await db.query(`SELECT u.name, u.email, o.name AS org_name, o.space FROM memberships m JOIN users u ON u.id = m.user_id JOIN organisations o ON o.id = m.org_id
      WHERE m.is_active AND m.role = 'penyelaras' AND u.is_active ORDER BY o.space DESC, o.name`);
    const users = await db.query(`SELECT id, name, email, role FROM users WHERE is_active AND role = 'agency_officer' ORDER BY email`);
    const orgs = await db.query(`SELECT id, name, code, space FROM organisations WHERE space IN ('rasmi','demo') ORDER BY space DESC, name`);
    return c.html(
      <Layout ctx={ctx} title="Akses data mentah">
        <Crumbs items={[['Ruang MPC', '/mpc'], ['Akses data mentah', null]]} />
        <h1>Akses data mentah</h1>
        <p class="lead">Data mentah (kuantiti, kewangan mengikut kod objek, CFC dan jejak pengiraan) boleh diakses oleh MPC, pentadbir jabatan bagi jabatan sendiri, dan pentadbir yang diberi akses di sini — terhad kepada jabatan yang ditetapkan.</p>
        <Section title="Beri akses kepada pentadbir" id="beri">
          {!users.length ? <Empty>Tiada akaun pegawai agensi aktif. Akaun kerajaan diwujudkan melalui jemputan.</Empty> : (
            <form method="post" action="/mpc/akses" class="form grid2">
              <Csrf ctx={ctx} />
              <div class="field"><label for="f-user">Pentadbir (akaun kerajaan)</label>
                <select id="f-user" name="user_id" required>{users.map((u: any) => <option value={u.id}>{u.name} — {u.email}</option>)}</select></div>
              <div class="field"><label for="f-org">Jabatan</label>
                <select id="f-org" name="org_id" required>{orgs.map((o: any) => <option value={o.id}>{o.name} ({o.code}){o.space === 'demo' ? ' — demo' : ''}</option>)}</select></div>
              <div class="field"><label for="f-note">Catatan / justifikasi</label><input id="f-note" name="note" placeholder="Contoh: pegawai kewangan yang dilantik untuk semakan" /></div>
              <div class="field"><button class="btn btn-primary" type="submit">Beri akses</button></div>
            </form>
          )}
        </Section>
        <Section title="Akses yang diberikan oleh MPC" id="geran">
          {!grants.length ? <Empty>Tiada akses tambahan diberikan.</Empty> : <div class="tbl-wrap"><table>
            <thead><tr><th>Pentadbir</th><th>Jabatan</th><th>Diberi oleh</th><th>Tarikh</th><th>Catatan</th><th></th></tr></thead>
            <tbody>{grants.map((g: any) => <tr>
              <td>{g.name}<div class="muted small">{g.email} · {roleLabel(g.role)}</div></td>
              <td>{g.org_name}{g.space === 'demo' ? <> <Badge tone="demo">demo</Badge></> : null}</td>
              <td class="small">{g.granted_by_email ?? '—'}</td><td class="small">{dt(g.granted_at)}</td><td class="small">{g.note || '—'}</td>
              <td><form method="post" action={`/mpc/akses/${g.id}/tarik-balik`} class="inline"><Csrf ctx={ctx} /><button class="btn btn-sm btn-danger" type="submit">Tarik balik</button></form></td>
            </tr>)}</tbody>
          </table></div>}
        </Section>
        <Section title="Pentadbir jabatan (penyelaras) — akses jabatan sendiri" id="pentadbir">
          {!admins.length ? <Empty>Tiada pentadbir jabatan.</Empty> : <div class="tbl-wrap"><table>
            <thead><tr><th>Pentadbir</th><th>Jabatan</th></tr></thead>
            <tbody>{admins.map((a: any) => <tr><td>{a.name}<div class="muted small">{a.email}</div></td><td>{a.org_name}{a.space === 'demo' ? <> <Badge tone="demo">demo</Badge></> : null}</td></tr>)}</tbody>
          </table></div>}
          <p class="muted small">Pentadbir jabatan diwujudkan apabila penyelaras agensi menerima jemputan MPC.</p>
        </Section>
      </Layout>,
    );
  });
  app.post('/mpc/akses', async (c) => {
    requireRole(c, 'mpc_admin');
    await grantRawAccess(c.get('db'), actor(c), str(c, 'user_id'), str(c, 'org_id'), str(c, 'note'));
    flash(c, 'ok', 'Akses data mentah diberikan untuk jabatan yang dipilih sahaja.');
    return c.redirect('/mpc/akses');
  });
  app.post('/mpc/akses/:id/tarik-balik', async (c) => {
    requireRole(c, 'mpc_admin');
    await revokeRawAccess(c.get('db'), actor(c), c.req.param('id') ?? '');
    flash(c, 'ok', 'Akses data mentah ditarik balik.');
    return c.redirect('/mpc/akses');
  });
}
