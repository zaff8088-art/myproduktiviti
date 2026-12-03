/** @jsxImportSource hono/jsx */
import type { Hono } from 'hono';
import { type Env, pageCtx, str, body, requireOrgAccess, currentAgencyId, flash, actor } from '../context.js';
import { Layout, Csrf, Field, Select, Badge, Section, Empty, Crumbs } from '../ui.js';
import { createAssetGroup, addMovement, saveAssetAllocations, addCfcRecord } from '../../services/assets.js';
import { ASSET_CLASSES } from '../../seed/reference.js';
import { qtyProfile, computeGroupCfc } from '../../engine/cfc.js';
import { buildContext } from '../../services/measures.js';
import { makeDeflatorLookup } from '../../engine/measure.js';
import { rm, num, CFC_METHOD_LABEL } from '../format.js';
import { config } from '../../config.js';

const yearsList = () => { const o: number[] = []; for (let y = config.firstYear; y <= config.reportingYearMax; y++) o.push(y); return o; };
const MV_LABEL: Record<string, string> = { tambah: 'Penambahan', lupus: 'Pelupusan', pindah_masuk: 'Pindahan masuk', pindah_keluar: 'Pindahan keluar' };

export function mountAssets(app: Hono<Env>) {
  app.get('/agensi/aset', async (c) => {
    const orgId = currentAgencyId(c); const db = c.get('db');
    const org = await requireOrgAccess(c, orgId, 'baca');
    const year = Number(c.req.query('tahun')) || config.baseYear;
    const fns = await db.query(`SELECT id, name FROM agency_functions WHERE org_id = $1 ORDER BY sort_order`, [orgId]);
    const outs = await db.query(`SELECT id, name, function_id FROM outputs WHERE org_id = $1 ORDER BY code`, [orgId]);
    const groups = await db.query(`SELECT * FROM asset_groups WHERE org_id = $1 AND is_current ORDER BY created_at`, [orgId]);
    const mvs = await db.query(`SELECT * FROM asset_movements WHERE org_id = $1 ORDER BY year, month`, [orgId]);
    const aas = await db.query(`SELECT * FROM asset_allocations WHERE org_id = $1`, [orgId]);
    const cfcr = await db.query(`SELECT * FROM cfc_records WHERE org_id = $1`, [orgId]);
    const ectx = await buildContext(db, org, [config.baseYear, year]);
    const defl = makeDeflatorLookup(ectx);
    const ctx = pageCtx(c);
    return c.html(
      <Layout ctx={ctx} title="Aset dan CFC">
        <Crumbs items={[['Ruang agensi', '/agensi'], ['Aset & CFC', null]]} />
        <h1>Kod 30000 — Aset dan CFC ({year})</h1>
        <p class="muted">Masukkan bilangan mengikut Buku Daftar Aset Agensi (individu atau kumpulan aset setara). Susut nilai buku ≠ CFC. Harga pemerolehan penuh tidak dijumlahkan sebagai input bersama CFC. Kadar CFC: {org.cfc_rate_version_id}.</p>
        <form method="get" action="/agensi/aset" class="yearpicker"><label for="tahun">Tahun</label><select id="tahun" name="tahun">{yearsList().map((y) => <option value={String(y)} selected={y === year}>{y}</option>)}</select><button class="btn btn-sm" type="submit">Papar</button></form>
        <Section title="Kumpulan aset" id="kumpulan">
          {!groups.length ? <Empty>Belum ada aset.</Empty> : groups.map((g: any) => {
            const gm = mvs.filter((m: any) => m.asset_group_id === g.id);
            const ga = aas.filter((a: any) => a.asset_group_id === g.id && a.year === year);
            const eg = { id: g.id, orgId, functionId: g.scope_function_id, ptjCode: g.ptj_code, votCode: g.vot_code, objectCode: g.object_code, assetClass: g.asset_class, description: g.description, unit: g.unit, openingQty: g.opening_qty, acquisitionYear: g.acquisition_year, replacementCostPerUnit: g.replacement_cost_per_unit, revaluationYear: g.revaluation_year, usefulLifeYears: g.useful_life_years, landValue: g.land_value, priceBasis: g.price_basis, sourceRef: g.source_ref, fictional: g.fictional_codes, movements: gm.map((m: any) => ({ year: m.year, month: m.month, kind: m.kind, qty: m.qty })), allocations: aas.filter((a: any) => a.asset_group_id === g.id).map((a: any) => ({ year: a.year, outputId: a.output_id, qty: a.qty })) };
            const prof = qtyProfile(eg as any, year);
            const cfc = computeGroupCfc(eg as any, year, ectx.cfcRates, cfcr.map((r: any) => ({ id: r.id, orgId, functionId: r.scope_function_id, assetGroupId: r.asset_group_id, year: r.year, amount: r.amount, priceBasis: r.price_basis, source: r.source })), (y, cat) => defl('cfc', cat, y)?.idx ?? null, config.baseYear);
            const fOuts = outs.filter((o: any) => o.function_id === g.scope_function_id);
            const fnName = fns.find((f: any) => f.id === g.scope_function_id)?.name ?? 'Rentas fungsi';
            const locked = !!g.locked_approval_id;
            return (
              <article class="card asset">
                <h3>{g.description} <Badge>{ASSET_CLASSES.find(([k]) => k === g.asset_class)?.[1]}</Badge> {locked ? <Badge tone="lock">Dikunci</Badge> : null}</h3>
                <p class="small muted">{fnName} · PTJ {g.ptj_code || '—'} · Vot {g.vot_code || '—'} · kod objek {g.object_code ?? '—'}{g.fictional_codes ? ' · kod rekaan' : ''} · {g.source_ref}</p>
                <div class="kpis">
                  <div class="kpi"><div class="kpi-label">Stok pembukaan 1 Jan 2022</div><div class="kpi-value">{num(g.opening_qty)} {g.unit}</div></div>
                  <div class="kpi"><div class="kpi-label">{year}: awal → akhir tahun</div><div class="kpi-value">{num(prof.startQty.toString())} → {num(prof.endQty.toString())}</div><div class="kpi-sub">{num(prof.qtyMonths.toString())} unit-bulan</div></div>
                  <div class="kpi"><div class="kpi-label">CFC {year} (harga semasa)</div><div class="kpi-value">{cfc.status === 'lengkap' ? rm(cfc.nominal.toString()) : '—'}</div><div class="kpi-sub">{CFC_METHOD_LABEL[cfc.method]}{cfc.annualRatePerUnit ? ` · kadar ${rm(cfc.annualRatePerUnit.toString())}/${g.unit}/tahun` : ''}</div></div>
                  <div class="kpi"><div class="kpi-label">CFC harga asas · gunasama</div><div class="kpi-value">{cfc.base ? rm(cfc.base.toString()) : '—'}</div><div class="kpi-sub">Gunasama {rm(cfc.shared.toString())}</div></div>
                </div>
                {cfc.note ? <p class="small"><Badge tone="warn">{cfc.note}</Badge></p> : null}
                {gm.length ? <p class="small">Pergerakan: {gm.map((m: any) => `${m.year}-${String(m.month).padStart(2, '0')} ${MV_LABEL[m.kind]} ${num(m.qty)}`).join(' · ')}</p> : null}
                {!['tanah', 'kewangan'].includes(g.asset_class) && fOuts.length ? <form method="post" action={`/agensi/aset/${g.id}/agihan`} class="form inline-grid">
                  <Csrf ctx={ctx} /><input type="hidden" name="year" value={String(year)} />
                  <span class="small">Bilangan khusus mengikut output ({year}); baki menjadi gunasama:</span>
                  {fOuts.map((o: any) => <div class="field"><label for={`aa-${g.id}-${o.id}`}>{o.name}</label><input id={`aa-${g.id}-${o.id}`} name={`q_${o.id}`} value={ga.find((a: any) => a.output_id === o.id)?.qty ?? ''} inputmode="decimal" /></div>)}
                  <button class="btn btn-sm" type="submit">Simpan agihan bilangan</button>
                </form> : null}
                <details><summary>Tambah pergerakan / CFC tersedia</summary>
                  <form method="post" action={`/agensi/aset/${g.id}/pergerakan`} class="form grid3"><Csrf ctx={ctx} />
                    <Select label="Tahun" name="year" value={String(year)} options={yearsList().map((y) => [String(y), String(y)])} />
                    <Select label="Bulan" name="month" options={Array.from({ length: 12 }, (_, i) => [String(i + 1), String(i + 1)])} />
                    <Select label="Jenis" name="kind" options={Object.entries(MV_LABEL) as [string, string][]} />
                    <Field label="Bilangan / keluasan" name="qty" required /><Field label="Catatan" name="note" />
                    <div><button class="btn btn-sm" type="submit">Tambah pergerakan</button></div>
                  </form>
                  <form method="post" action={`/agensi/aset/${g.id}/cfc`} class="form grid3"><Csrf ctx={ctx} />
                    <Select label="Tahun" name="year" value={String(year)} options={yearsList().map((y) => [String(y), String(y)])} />
                    <Field label="Amaun CFC (RM)" name="amount" required /><Select label="Asas harga" name="price_basis" options={[['semasa', 'Harga semasa'], ['tetap', 'Harga tetap (tahun asas)']]} />
                    <Field label="Sumber CFC" name="source" required /><div><button class="btn btn-sm" type="submit">Rekod CFC tersedia</button></div>
                  </form>
                </details>
              </article>
            );
          })}
        </Section>
        <Section title="Tambah kumpulan aset" id="tambah">
          <form method="post" action="/agensi/aset" class="form grid3">
            <Csrf ctx={ctx} />
            <Select label="Skop fungsi" name="function_id" options={[['', 'Rentas fungsi'], ...fns.map((f: any) => [f.id, f.name] as [string, string])]} />
            <Select label="Kelas aset" name="asset_class" options={ASSET_CLASSES} required />
            <Field label="Keterangan kumpulan setara" name="description" required />
            <Field label="Kod PTJ" name="ptj_code" /><Field label="Vot" name="vot_code" /><Field label="Kod objek (30000)" name="object_code" value="35000" />
            <Select label="Unit" name="unit" options={[['unit', 'Bilangan unit'], ['m2', 'Keluasan lantai (m²) — bangunan']]} />
            <Field label="Stok pembukaan 1 Jan 2022 (termasuk aset lama yang masih digunakan)" name="opening_qty" required />
            <Field label="Bilangan bangunan" name="building_count" />
            <Field label="Tahun perolehan" name="acquisition_year" /><Field label="Kos perolehan seunit (RM)" name="acquisition_cost_per_unit" />
            <Field label="Kos penggantian / penilaian semula seunit (RM)" name="replacement_cost_per_unit" hint="Jika kosong, kadar rujukan MPC mengikut kelas dan tahun digunakan." />
            <Field label="Tahun penilaian semula" name="revaluation_year" /><Field label="Hayat guna (tahun)" name="useful_life_years" />
            <Field label="Nilai tanah (RM, diasingkan; tiada CFC)" name="land_value" />
            <Select label="Asas harga kos penggantian" name="price_basis" options={[['semasa', 'Harga semasa tahun penilaian'], ['tetap', 'Harga tetap tahun asas']]} />
            <Field label="Rujukan Buku Daftar Aset" name="source_ref" />
            <div><button class="btn btn-primary" type="submit">Tambah kumpulan aset</button></div>
          </form>
        </Section>
      </Layout>,
    );
  });
  app.post('/agensi/aset', async (c) => {
    const orgId = currentAgencyId(c); await requireOrgAccess(c, orgId, 'tulis');
    const f = Object.fromEntries(Object.entries(body(c)).map(([k, v]) => [k, String(v).trim()]));
    await createAssetGroup(c.get('db'), actor(c), orgId, f);
    flash(c, 'ok', 'Kumpulan aset ditambah.');
    return c.redirect('/agensi/aset');
  });
  app.post('/agensi/aset/:id/pergerakan', async (c) => {
    const orgId = currentAgencyId(c); await requireOrgAccess(c, orgId, 'tulis');
    await addMovement(c.get('db'), actor(c), orgId, c.req.param('id'), Object.fromEntries(Object.entries(body(c)).map(([k, v]) => [k, String(v).trim()])));
    flash(c, 'ok', 'Pergerakan aset direkod.');
    return c.redirect(`/agensi/aset?tahun=${str(c, 'year')}`);
  });
  app.post('/agensi/aset/:id/agihan', async (c) => {
    const orgId = currentAgencyId(c); await requireOrgAccess(c, orgId, 'tulis');
    const b = body(c);
    await saveAssetAllocations(c.get('db'), actor(c), orgId, c.req.param('id'), Number(str(c, 'year')), Object.keys(b).filter((k) => k.startsWith('q_')).map((k) => ({ outputId: k.slice(2), qty: String(b[k]).trim() })));
    flash(c, 'ok', 'Agihan bilangan disimpan; baki menjadi gunasama.');
    return c.redirect(`/agensi/aset?tahun=${str(c, 'year')}`);
  });
  app.post('/agensi/aset/:id/cfc', async (c) => {
    const orgId = currentAgencyId(c); await requireOrgAccess(c, orgId, 'tulis');
    await addCfcRecord(c.get('db'), actor(c), orgId, c.req.param('id'), Object.fromEntries(Object.entries(body(c)).map(([k, v]) => [k, String(v).trim()])));
    flash(c, 'ok', 'CFC tersedia direkod.');
    return c.redirect(`/agensi/aset?tahun=${str(c, 'year')}`);
  });
}
