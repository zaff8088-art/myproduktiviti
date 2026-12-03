/** @jsxImportSource hono/jsx */
// Ruang agensi: bilangan pekerja (input buruh langsung) dan data kualiti setiap output (diisi oleh pentadbir agensi).
import type { Hono } from 'hono';
import { type Env, type C, pageCtx, body, requireRole, requireOrgAccess, currentAgencyId, flash, actor } from '../context.js';
import { Layout, Csrf, Section, Empty, Crumbs, Badge } from '../ui.js';
import { AppError } from '../../db/index.js';
import { audit } from '../../services/audit.js';
import { config } from '../../config.js';
import { num } from '../format.js';

const YEARS = () => { const out: number[] = []; for (let y = config.firstYear; y <= config.reportingYearMax; y++) out.push(y); return out; };
const NUM_RE = /^\d+(\.\d+)?$/;
const v = (c: C, k: string) => { const x = body(c)[k]; return typeof x === 'string' ? x.trim() : ''; };
/** Medan yang tiada dalam borang tidak disentuh; medan yang dihantar kosong bermaksud padam. */
const has = (c: C, k: string) => Object.prototype.hasOwnProperty.call(body(c), k);

async function lockedSet(c: C, orgId: string) {
  const rows = await c.get('db').query<{ function_id: string; year: number }>(`SELECT function_id, year FROM annual_approvals WHERE org_id = $1 AND status = 'diluluskan'`, [orgId]);
  return new Set(rows.map((r) => `${r.function_id}|${r.year}`));
}
function isCoordinator(c: C, orgId: string) {
  const u = c.get('user');
  return !!u && u.orgs.some((o) => o.id === orgId && o.role === 'penyelaras');
}

export function mountPekerjaKualiti(app: Hono<Env>) {
  // ---------------- Bilangan pekerja ----------------
  app.get('/agensi/pekerja', async (c) => {
    const orgId = currentAgencyId(c);
    const org = await requireOrgAccess(c, orgId, 'baca');
    const db = c.get('db');
    const fns = await db.query(`SELECT id, name, cofog_code, approved_posts FROM agency_functions WHERE org_id = $1 ORDER BY sort_order, created_at`, [orgId]);
    const rows = await db.query(`SELECT function_id, year, headcount, source FROM workforce WHERE org_id = $1`, [orgId]);
    const val = new Map(rows.map((r: any) => [`${r.function_id}|${r.year}`, r]));
    const locked = await lockedSet(c, orgId);
    const ys = YEARS();
    const ctx = pageCtx(c);
    return c.html(
      <Layout ctx={ctx} title="Bilangan pekerja">
        <Crumbs items={[['Ruang agensi', '/agensi'], ['Bilangan pekerja', null]]} />
        <h1>Bilangan pekerja mengikut fungsi</h1>
        <p class="lead">{org.name}</p>
        <div class="flash flash-info" role="note">ℹ Input buruh diukur secara langsung melalui <strong>bilangan pekerja setara sepenuh masa</strong> (tiada data jam bekerja). Isi bilangan pekerja yang <strong>diisi</strong> (bukan jawatan diluluskan) bagi setiap fungsi; jika pekerja berkongsi beberapa fungsi, agihkan mengikut anggaran masa. Tahun tanpa data akan dideflasi menggunakan deflator upah.</div>
        {!fns.length ? <Empty>Belum ada fungsi. <a href="/agensi/profil">Tambah fungsi</a>.</Empty> : (
          <form method="post" action="/agensi/pekerja" class="form">
            <Csrf ctx={ctx} />
            <div class="tbl-wrap"><table>
              <caption>Bilangan pekerja (setara sepenuh masa) — tahun yang diluluskan MPC dikunci</caption>
              <thead><tr><th scope="col">Fungsi</th>{ys.map((y) => <th scope="col" class="n">{y}</th>)}</tr></thead>
              <tbody>{fns.map((f: any) => (
                <tr>
                  <th scope="row">{f.name}{f.approved_posts != null ? <div class="small muted">Perjawatan diluluskan 2024 (buku Anggaran): {num(String(f.approved_posts))} — isi perjawatan diisi, bukan diluluskan</div> : null}</th>
                  {ys.map((y) => {
                    const r: any = val.get(`${f.id}|${y}`);
                    const lk = locked.has(`${f.id}|${y}`);
                    return <td class="n">{lk
                      ? <span>{r ? num(r.headcount) : '—'} <Badge tone="lock">Dikunci</Badge></span>
                      : <input name={`h_${f.id}_${y}`} value={r ? String(Number(r.headcount)) : ''} inputmode="decimal" aria-label={`Bilangan pekerja ${f.name} ${y}`} class="input-num" />}</td>;
                  })}
                </tr>
              ))}</tbody>
            </table></div>
            <div class="field"><label for="f-source">Sumber data</label><input id="f-source" name="source" value={(rows[0] as any)?.source ?? ''} placeholder="Contoh: HRMIS — pengisian jawatan pada 31 Disember" /></div>
            <button class="btn btn-primary" type="submit">Simpan bilangan pekerja</button>
          </form>
        )}
      </Layout>,
    );
  });

  app.post('/agensi/pekerja', async (c) => {
    requireRole(c, 'agency_officer');
    const orgId = currentAgencyId(c);
    await requireOrgAccess(c, orgId, 'tulis');
    const db = c.get('db');
    const fns = await db.query<{ id: string }>(`SELECT id FROM agency_functions WHERE org_id = $1`, [orgId]);
    const locked = await lockedSet(c, orgId);
    const source = v(c, 'source');
    let changed = 0;
    await db.tx(async (t) => {
      for (const f of fns) for (const y of YEARS()) {
        if (locked.has(`${f.id}|${y}`) || !has(c, `h_${f.id}_${y}`)) continue;
        const raw = v(c, `h_${f.id}_${y}`).replace(/,/g, '');
        const cur = await t.one<{ headcount: string }>(`SELECT headcount FROM workforce WHERE function_id = $1 AND year = $2`, [f.id, y]);
        if (!raw) { if (cur) { await t.query(`DELETE FROM workforce WHERE function_id = $1 AND year = $2`, [f.id, y]); changed++; } continue; }
        if (!NUM_RE.test(raw)) throw new AppError(400, `Bilangan pekerja tidak sah (${y}): “${raw}”. Gunakan nombor, contoh 12 atau 12.5.`);
        if (cur && Number(cur.headcount) === Number(raw)) { await t.query(`UPDATE workforce SET source = $3 WHERE function_id = $1 AND year = $2 AND source <> $3`, [f.id, y, source]); continue; }
        await t.query(`INSERT INTO workforce(org_id, function_id, year, headcount, source, created_by) VALUES ($1,$2,$3,$4,$5,$6)
          ON CONFLICT (function_id, year) DO UPDATE SET headcount = EXCLUDED.headcount, source = EXCLUDED.source, created_by = EXCLUDED.created_by, updated_at = now()`, [orgId, f.id, y, raw, source, c.get('user')!.id]);
        changed++;
      }
      await audit(t, actor(c), 'pekerja.simpan', { orgId, detail: { berubah: changed } });
    });
    flash(c, 'ok', changed ? `Bilangan pekerja disimpan (${changed} perubahan).` : 'Tiada perubahan.');
    return c.redirect('/agensi/pekerja');
  });

  // ---------------- Data kualiti setiap output ----------------
  app.get('/agensi/kualiti', async (c) => {
    const orgId = currentAgencyId(c);
    const org = await requireOrgAccess(c, orgId, 'baca');
    const db = c.get('db');
    const coord = isCoordinator(c, orgId);
    const outs = await db.query(`SELECT o.id, o.function_id, f.name AS fn_name, d.name, d.unit, d.measure_role, d.measure_type
      FROM outputs o JOIN agency_functions f ON f.id = o.function_id
      JOIN LATERAL (SELECT * FROM output_definitions x WHERE x.output_id = o.id AND x.status <> 'ditolak' ORDER BY x.version_no DESC LIMIT 1) d ON true
      WHERE o.org_id = $1 ORDER BY f.sort_order, o.sort_order`, [orgId]);
    const inds = new Map((await db.query(`SELECT * FROM quality_indicators WHERE org_id = $1`, [orgId])).map((r: any) => [r.output_id, r]));
    const vals = new Map((await db.query(`SELECT output_id, year, value FROM quality_values WHERE org_id = $1`, [orgId])).map((r: any) => [`${r.output_id}|${r.year}`, r.value]));
    const locked = await lockedSet(c, orgId);
    const ys = YEARS();
    const ctx = pageCtx(c);
    return c.html(
      <Layout ctx={ctx} title="Data kualiti output">
        <Crumbs items={[['Ruang agensi', '/agensi'], ['Data kualiti output', null]]} />
        <h1>Data kualiti setiap output</h1>
        <p class="lead">{org.name}</p>
        <div class="flash flash-info" role="note">ℹ Isi satu penunjuk kualiti bagi setiap output (contoh: % kes diselesaikan dalam tempoh piagam, kadar kepuasan pelanggan, kadar ralat). <strong>Jika tidak diisi, output itu tidak dilaraskan kualiti.</strong> Faktor kualiti = nilai tahun semasa ÷ tahun sebelumnya (disongsangkan jika nilai rendah lebih baik). Gunakan definisi penunjuk yang sama setiap tahun.</div>
        {!coord ? <div class="flash flash-info" role="note">ℹ Hanya pentadbir agensi (penyelaras) boleh mengisi atau mengubah data kualiti. Anda boleh melihat sahaja.</div> : null}
        {!outs.length ? <Empty>Belum ada output. Tambah output melalui halaman fungsi.</Empty> : outs.map((o: any) => {
          const ind: any = inds.get(o.id);
          return (
            <Section title={o.name} id={`q-${o.id}`} actions={ind ? <Badge tone="ok">Ada data kualiti</Badge> : <Badge tone="neutral">Tiada pelarasan kualiti</Badge>}>
              <p class="muted small">{o.fn_name} · unit output: {o.unit}{o.measure_role === 'sokongan' ? ' · ukuran sokongan (tidak masuk indeks)' : ''}</p>
              <form method="post" action={`/agensi/kualiti/${o.id}`} class="form">
                <Csrf ctx={ctx} />
                <div class="grid2">
                  <div class="field"><label for={`n-${o.id}`}>Penunjuk kualiti</label><input id={`n-${o.id}`} name="name" value={ind?.name ?? ''} disabled={!coord} placeholder="Contoh: Kes diselesaikan dalam tempoh piagam" /></div>
                  <div class="field"><label for={`u-${o.id}`}>Unit penunjuk</label><input id={`u-${o.id}`} name="unit" value={ind?.unit ?? ''} disabled={!coord} placeholder="%, minit, skor 1–5" /></div>
                  <div class="field"><label for={`d-${o.id}`}>Arah</label>
                    <select id={`d-${o.id}`} name="direction" disabled={!coord}>
                      <option value="tinggi_lebih_baik" selected={(ind?.direction ?? 'tinggi_lebih_baik') === 'tinggi_lebih_baik'}>Nilai tinggi lebih baik</option>
                      <option value="rendah_lebih_baik" selected={ind?.direction === 'rendah_lebih_baik'}>Nilai rendah lebih baik</option>
                    </select></div>
                  <div class="field"><label for={`s-${o.id}`}>Sumber data</label><input id={`s-${o.id}`} name="source" value={ind?.source ?? ''} disabled={!coord} placeholder="Contoh: Sistem aduan / kaji selidik tahunan" /></div>
                </div>
                <div class="tbl-wrap"><table>
                  <thead><tr>{ys.map((y) => <th scope="col" class="n">{y}</th>)}</tr></thead>
                  <tbody><tr>{ys.map((y) => {
                    const lk = locked.has(`${o.function_id}|${y}`);
                    const cur = vals.get(`${o.id}|${y}`);
                    return <td class="n">{lk || !coord
                      ? <span>{cur ? num(cur) : '—'}{lk ? <> <Badge tone="lock">Dikunci</Badge></> : null}</span>
                      : <input name={`v_${y}`} value={cur ? String(Number(cur)) : ''} inputmode="decimal" aria-label={`Nilai kualiti ${y}`} class="input-num" />}</td>;
                  })}</tr></tbody>
                </table></div>
                {coord ? <button class="btn btn-primary btn-sm" type="submit">Simpan data kualiti</button> : null}
              </form>
            </Section>
          );
        })}
      </Layout>,
    );
  });

  app.post('/agensi/kualiti/:outputId', async (c) => {
    requireRole(c, 'agency_officer');
    const orgId = currentAgencyId(c);
    await requireOrgAccess(c, orgId, 'tulis');
    if (!isCoordinator(c, orgId)) throw new AppError(403, 'Data kualiti hanya boleh diisi oleh pentadbir agensi (penyelaras).');
    const db = c.get('db');
    const outputId = c.req.param('outputId') ?? '';
    const out = await db.one<{ id: string; function_id: string }>(`SELECT id, function_id FROM outputs WHERE id = $1 AND org_id = $2`, [outputId, orgId]);
    if (!out) throw new AppError(404, 'Output tidak dijumpai.');
    const locked = await lockedSet(c, orgId);
    const name = v(c, 'name'); const unit = v(c, 'unit'); const source = v(c, 'source');
    const direction = v(c, 'direction') === 'rendah_lebih_baik' ? 'rendah_lebih_baik' : 'tinggi_lebih_baik';
    const values: [number, string][] = YEARS().map((y) => [y, v(c, `v_${y}`).replace(/,/g, '')] as [number, string]).filter(([y]) => !locked.has(`${out.function_id}|${y}`) && has(c, `v_${y}`));
    for (const [y, raw] of values) if (raw && (!NUM_RE.test(raw) || Number(raw) <= 0)) throw new AppError(400, `Nilai kualiti ${y} tidak sah: “${raw}”. Gunakan nombor lebih besar daripada sifar.`);
    if (!name && values.some(([, raw]) => raw)) throw new AppError(400, 'Sila namakan penunjuk kualiti sebelum mengisi nilai.');
    await db.tx(async (t) => {
      const existing = await t.one<{ direction: string }>(`SELECT direction FROM quality_indicators WHERE output_id = $1`, [outputId]);
      const anyLocked = YEARS().some((y) => locked.has(`${out.function_id}|${y}`));
      if (existing && anyLocked && existing.direction !== direction) throw new AppError(409, 'Arah penunjuk tidak boleh diubah selepas data tahunan diluluskan MPC.');
      if (!name) {
        for (const [y] of values) await t.query(`DELETE FROM quality_values WHERE output_id = $1 AND year = $2`, [outputId, y]);
        const left = await t.one<{ n: number }>(`SELECT count(*)::int AS n FROM quality_values WHERE output_id = $1`, [outputId]);
        if (!left?.n) await t.query(`DELETE FROM quality_indicators WHERE output_id = $1`, [outputId]);
      } else {
        await t.query(`INSERT INTO quality_indicators(org_id, output_id, name, unit, direction, source, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7)
          ON CONFLICT (output_id) DO UPDATE SET name = EXCLUDED.name, unit = EXCLUDED.unit, direction = EXCLUDED.direction, source = EXCLUDED.source, updated_at = now()`, [orgId, outputId, name, unit, direction, source, c.get('user')!.id]);
        for (const [y, raw] of values) {
          if (!raw) { await t.query(`DELETE FROM quality_values WHERE output_id = $1 AND year = $2`, [outputId, y]); continue; }
          await t.query(`INSERT INTO quality_values(org_id, output_id, year, value, source, created_by) VALUES ($1,$2,$3,$4,$5,$6)
            ON CONFLICT (output_id, year) DO UPDATE SET value = EXCLUDED.value, source = EXCLUDED.source, updated_at = now()`, [orgId, outputId, y, raw, source, c.get('user')!.id]);
        }
      }
      await audit(t, actor(c), 'kualiti.simpan', { orgId, entityType: 'output', entityId: outputId, detail: { penunjuk: name || null } });
    });
    flash(c, 'ok', name ? 'Data kualiti disimpan.' : 'Data kualiti dipadam — output ini tidak dilaraskan kualiti.');
    return c.redirect(`/agensi/kualiti#q-${outputId}`);
  });
}
