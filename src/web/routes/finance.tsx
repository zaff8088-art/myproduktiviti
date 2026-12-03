/** @jsxImportSource hono/jsx */
import type { Hono } from 'hono';
import { type Env, type C, pageCtx, str, body, requireOrgAccess, currentAgencyId, flash, actor } from '../context.js';
import { Layout, Csrf, Field, Select, Badge, Section, Empty, Crumbs } from '../ui.js';
import { AppError } from '../../db/index.js';
import { upsertRecord, saveAllocations, bulkShared, deleteRecord, saveBases, type RecordInput } from '../../services/finance.js';
import { previewImport, remapImport, previewResults, commitImport, TARGET_FIELDS } from '../../services/imports.js';
import { rm, num, dt, FLAG_LABEL, BASIS_LABEL } from '../format.js';
import { config } from '../../config.js';
import { d } from '../../engine/decimal.js';

const yearsList = () => { const o: number[] = []; for (let y = config.firstYear; y <= config.reportingYearMax; y++) o.push(y); return o; };

function readRecord(c: C): RecordInput {
  return {
    year: Number(str(c, 'year')), ptjCode: str(c, 'ptj_code'), ptjName: str(c, 'ptj_name'), votCode: str(c, 'vot_code'), votName: str(c, 'vot_name'),
    programme: str(c, 'programme'), activity: str(c, 'activity'), objectCode: str(c, 'object_code') || undefined, sourceAccountCode: str(c, 'source_account_code') || undefined,
    functionId: str(c, 'function_id') || null, amountType: (str(c, 'amount_type') || 'sebenar') as any, amount: str(c, 'amount'), stockAdjustment: str(c, 'stock_adjustment') || undefined,
    labourCategory: str(c, 'labour_category') || undefined, labourHours: str(c, 'labour_hours') || undefined, description: str(c, 'description'), sourceRef: str(c, 'source_ref'),
    includeInInput: str(c, 'include_in_input') !== 'tidak', exclusionReason: str(c, 'exclusion_reason') || undefined,
  };
}

export function mountFinance(app: Hono<Env>) {
  app.get('/agensi/kewangan', async (c) => {
    const orgId = currentAgencyId(c); const db = c.get('db');
    const org = await requireOrgAccess(c, orgId, 'baca');
    const year = Number(c.req.query('tahun')) || config.baseYear;
    const fnFilter = c.req.query('fungsi') ?? '';
    const fns = await db.query(`SELECT id, name FROM agency_functions WHERE org_id = $1 ORDER BY sort_order, created_at`, [orgId]);
    const outs = await db.query(`SELECT id, code, name, function_id FROM outputs WHERE org_id = $1 ORDER BY sort_order, code`, [orgId]);
    const codes = await db.query(`SELECT code, level, parent_code, name, component, flags FROM object_codes WHERE chart_version_id = $1 ORDER BY code`, [org.chart_version_id]);
    const chart = await db.one<{ label: string }>(`SELECT label FROM chart_versions WHERE id = $1`, [org.chart_version_id]);
    const vots = await db.query<{ code: string; name: string }>(`SELECT code, name FROM vot_codes WHERE book_year = (SELECT max(book_year) FROM vot_codes) ORDER BY code`);
    const recs = await db.query(`SELECT r.*, (SELECT json_agg(json_build_object('output_id', a.output_id, 'mode', a.mode, 'amount', a.amount::text, 'percent', a.percent::text)) FROM cost_allocations a WHERE a.record_id = r.id) AS allocs
      FROM financial_records r WHERE r.org_id = $1 AND r.year = $2 AND r.is_current ${fnFilter ? "AND r.scope_function_id = $3" : ''} ORDER BY r.scope_function_id NULLS LAST, r.ptj_code, r.vot_code, r.programme, r.activity, r.object_code`, fnFilter ? [orgId, year, fnFilter] : [orgId, year]);
    const bases = await db.query(`SELECT * FROM allocation_bases WHERE org_id = $1 AND year = $2`, [orgId, year]);
    const codeMap = new Map(codes.map((x: any) => [x.code, x]));
    const ancestors = (code: string) => { const a: string[] = []; let p = codeMap.get(code)?.parent_code; while (p) { a.push(p); p = codeMap.get(p)?.parent_code; } return a; };
    const ctx = pageCtx(c);
    const ctxKey = (r: any) => [r.ptj_code, r.vot_code, r.programme, r.activity, r.scope_function_id ?? '-'].join('|');
    const hasChild = (r: any) => recs.some((x: any) => x.id !== r.id && ctxKey(x) === ctxKey(r) && ancestors(x.object_code).includes(r.object_code));
    const total = recs.filter((r: any) => r.amount_type === 'sebenar').reduce((s: any, r: any) => s.plus(d(r.amount)), d(0));
    return c.html(
      <Layout ctx={ctx} title="Data kewangan">
        <Crumbs items={[['Ruang agensi', '/agensi'], ['Kewangan', null]]} />
        <h1>Input mengikut Vot, kod objek dan output — {year}</h1>
        <p class="muted">Vot ialah kepala peruntukan; kod objek menerangkan jenis perbelanjaan; COFOG menerangkan tujuan fungsi. Ketiga-tiganya disimpan berasingan. Carta akaun: {chart?.label ?? org.chart_version_id}. Senarai Vot mengikut buku Anggaran Perbelanjaan Persekutuan.</p>
        <form method="get" action="/agensi/kewangan" class="yearpicker">
          <label for="tahun">Tahun</label><select id="tahun" name="tahun">{yearsList().map((y) => <option value={String(y)} selected={y === year}>{y}</option>)}</select>
          <label for="fungsi">Skop</label><select id="fungsi" name="fungsi"><option value="">Semua</option>{fns.map((f: any) => <option value={f.id} selected={f.id === fnFilter}>{f.name}</option>)}</select>
          <button class="btn btn-sm" type="submit">Papar</button>
          <a class="btn btn-sm" href="/agensi/import">Import CSV/XLSX</a>
        </form>
        <Section title={`Rekod kewangan (${recs.length}) · jumlah baris sebenar ${rm(total.toString())}`} id="rekod">
          {!recs.length ? <Empty>Tiada rekod bagi tahun ini.</Empty> : fns.concat([{ id: null, name: 'Rentas fungsi (peringkat agensi)' }]).map((f: any) => {
            const rows = recs.filter((r: any) => (r.scope_function_id ?? null) === f.id);
            if (!rows.length) return null;
            const fOuts = f.id ? outs.filter((o: any) => o.function_id === f.id) : [];
            return (
              <div class="fin-block">
                <h3>{f.name}</h3>
                <form method="post" action="/agensi/kewangan/pukal-gunasama" id={`bulk-${f.id ?? 'agensi'}`}><Csrf ctx={ctx} /><input type="hidden" name="back" value={`/agensi/kewangan?tahun=${year}`} /></form>
                <div class="tbl-wrap"><table class="fin">
                  <thead><tr><th scope="col"><span class="sr">Pilih</span></th><th>PTJ / Vot</th><th>Program / Aktiviti</th><th>Kod objek</th><th class="n">Amaun</th>
                    {fOuts.map((o: any) => <th class="n" scope="col">{o.name}<div class="small muted">{o.code}</div></th>)}
                    <th class="n">Baki gunasama</th><th>Mod</th><th></th></tr></thead>
                  <tbody>{rows.map((r: any) => {
                    const oc = codeMap.get(r.object_code); const lvl = oc?.level ?? 1; const locked = !!r.locked_approval_id; const parent = hasChild(r);
                    const allocs: any[] = r.allocs ?? []; const mode = allocs[0]?.mode ?? 'peratus';
                    const isTransfer = oc?.component === 'pemberian'; const isAsset = oc?.component === 'aset';
                    const fid = `rec-${r.id}`;
                    return (
                      <tr class={locked ? 'row-locked' : ''}>
                        <td>{!locked && f.id && !parent && !isTransfer && !isAsset ? <input type="checkbox" name="ids" value={r.id} form={`bulk-${f.id ?? 'agensi'}`} aria-label={`Pilih rekod ${r.object_code}`} /> : null}</td>
                        <td>{r.ptj_code}<div class="small muted">{r.vot_code}{r.fictional_codes ? ' · rekaan' : ''}</div></td>
                        <td>{r.programme}<div class="small muted">{r.activity}</div></td>
                        <td style={`padding-left:${0.5 + (lvl - 1) * 1.2}rem`}><span class="mono">{r.object_code}</span> <span class="small">{oc?.name}</span>
                          <div class="small">{parent ? <Badge tone="info">Jumlah kawalan (induk)</Badge> : null}{lvl === 1 && !parent ? <Badge tone="warn">Pecahan belum tersedia</Badge> : null}{r.amount_type === 'anggaran' ? <Badge>Anggaran peruntukan</Badge> : null}{(r.review_flags ?? []).map((x: string) => <Badge tone="warn">{FLAG_LABEL[x] ?? x}</Badge>)}{!r.include_in_input ? <Badge tone="neutral">Di luar input: {r.exclusion_reason}</Badge> : null}{locked ? <Badge tone="lock">Dikunci</Badge> : null}</div></td>
                        <td class="n">{rm(r.amount)}{d(r.stock_adjustment).isZero() ? null : <div class="small">pelarasan stok {rm(r.stock_adjustment)}</div>}</td>
                        {fOuts.map((o: any) => { const a = allocs.find((x) => x.output_id === o.id); const val = a ? (a.mode === 'rm' ? d(a.amount).toFixed(2) : d(a.percent).toDecimalPlaces(4).toString()) : '';
                          return <td class="n">{locked || parent || isTransfer || isAsset ? (a ? <>{rm(a.amount)}<div class="small muted">{d(a.percent).toFixed(2)}%</div></> : '—') :
                            <><input class="alloc" name={`o_${o.id}`} form={fid} value={val} inputmode="decimal" aria-label={`Agihan khusus ${o.name} bagi ${r.object_code}`} />{a ? <div class="small muted">{rm(a.amount)} · {d(a.percent).toFixed(2)}%</div> : null}</>}</td>; })}
                        <td class="n">{parent ? <span class="small muted">pecahan pada baris anak</span> : isTransfer ? <span class="small">Belum diagih {rm(r.unallocated_amount)}<div class="muted">tidak ditukar kepada gunasama</div></span> : <>{rm(r.shared_amount)}<div class="small muted">{d(r.amount).isZero() ? '' : d(r.shared_amount).div(d(r.amount)).times(100).toFixed(2) + '%'}</div></>}</td>
                        <td>{!locked && !parent && !isTransfer && !isAsset && f.id ? <select name="mode" form={fid} aria-label="Mod agihan"><option value="peratus" selected={mode === 'peratus'}>%</option><option value="rm" selected={mode === 'rm'}>RM</option></select> : null}</td>
                        <td>{!locked ? <div class="actions">
                          {!parent && !isTransfer && !isAsset && f.id ? <form method="post" action={`/agensi/kewangan/${r.id}/agihan`} id={fid} class="inline"><Csrf ctx={ctx} /><input type="hidden" name="row_version" value={String(r.row_version)} /><input type="hidden" name="back" value={`/agensi/kewangan?tahun=${year}`} /><button class="btn btn-sm" type="submit">Simpan agihan</button></form> : null}
                          <form method="post" action={`/agensi/kewangan/${r.id}/padam`} class="inline"><Csrf ctx={ctx} /><input type="hidden" name="back" value={`/agensi/kewangan?tahun=${year}`} /><button class="btn btn-sm btn-ghost" type="submit">Padam</button></form>
                        </div> : <a class="btn btn-sm" href={`#pindaan-${r.id}`}>Mohon pindaan</a>}</td>
                      </tr>
                    );
                  })}</tbody>
                </table></div>
                {f.id ? <button class="btn btn-sm" type="submit" form={`bulk-${f.id}`}>Tetapkan 100% gunasama bagi rekod dipilih</button> : <p class="small muted">Kos rentas fungsi dikira sekali dalam skop gabungan agensi dan tidak diagihkan kepada setiap fungsi.</p>}
              </div>
            );
          })}
          <p class="small muted">Baki gunasama direkod automatik tanpa pengesahan tambahan dan dikira semula apabila agihan berubah. Amaun melebihi jumlah atau peratus melebihi 100% dihalang. Jumlah selepas pembundaran sama dengan rekod kewangan hingga ke sen.</p>
        </Section>
        {recs.filter((r: any) => r.locked_approval_id).map((r: any) => (
          <form method="post" action="/agensi/pindaan" enctype="multipart/form-data" class="form card amend" id={`pindaan-${r.id}`}>
            <h3>Mohon pindaan: {r.object_code} · {r.ptj_code} · {rm(r.amount)}</h3>
            <Csrf ctx={ctx} /><input type="hidden" name="entity_type" value="kewangan" /><input type="hidden" name="entity_id" value={r.id} />
            <Field label="Amaun baharu (RM)" name="amount" value={d(r.amount).toFixed(2)} required /><Field label="Rujukan sumber" name="source_ref" value={r.source_ref} />
            <Field label="Sebab pindaan" name="reason" required textarea /><div class="field"><label for={`fp-${r.id}`}>Bukti</label><input id={`fp-${r.id}`} type="file" name="fail" /></div>
            <button class="btn btn-sm" type="submit">Mohon pindaan</button>
          </form>))}
        <Section title="Tambah rekod kewangan" id="tambah">
          <form method="post" action="/agensi/kewangan" class="form grid3">
            <Csrf ctx={ctx} />
            <Select label="Tahun" name="year" value={String(year)} options={yearsList().map((y) => [String(y), String(y)])} required />
            <Select label="Skop fungsi" name="function_id" options={[['', 'Rentas fungsi (peringkat agensi)'], ...fns.map((f: any) => [f.id, f.name] as [string, string])]} />
            <Select label="Jenis amaun" name="amount_type" options={[['sebenar', 'Perbelanjaan sebenar'], ['anggaran', 'Anggaran peruntukan']]} />
            <Field label="Kod PTJ" name="ptj_code" required /><Field label="Nama PTJ" name="ptj_name" />
            <div class="field"><label for="f-vot_code">Vot<span class="req" aria-hidden="true"> *</span></label><input id="f-vot_code" name="vot_code" required list="senarai-vot" aria-describedby="f-vot_code-h" /><datalist id="senarai-vot">{vots.map((x) => <option value={x.code}>{x.name}</option>)}</datalist><div class="hint" id="f-vot_code-h">Contoh B/P.42 Kementerian Kesihatan — mengikut buku Anggaran Perbelanjaan Persekutuan.</div></div>
            <Field label="Nama Vot" name="vot_name" />
            <Field label="Program" name="programme" /><Field label="Aktiviti" name="activity" />
            <Select label="Kod objek" name="object_code" options={[['', '— Pilih —'], ...codes.map((x: any) => [x.code, `${'  '.repeat(x.level - 1)}${x.code} ${x.name}`] as [string, string])]} hint="Objek Am (10000–50000) → Objek Sebagai (cth. 11000, 23000) mengikut Lampiran C buku Anggaran Perbelanjaan Persekutuan. Objek Am ialah baris induk." />
            <Field label="Kod akaun asal (carta lain, pilihan)" name="source_account_code" hint="Dipadankan melalui jadual padanan berversi jika kod objek kosong." />
            <Field label="Amaun (RM)" name="amount" required inputmode="decimal" />
            <Field label="Pelarasan stok (RM, bekalan)" name="stock_adjustment" hint="Stok awal − stok akhir; apabila pembelian berbeza daripada nilai bahan digunakan." />
            <Field label="Kategori buruh (10000)" name="labour_category" hint="Input buruh diukur melalui bilangan pekerja (menu Bilangan pekerja), bukan jam." />
            <Field label="Rujukan sumber" name="source_ref" /><Field label="Keterangan" name="description" />
            <div><button class="btn btn-primary" type="submit">Tambah rekod</button></div>
          </form>
        </Section>
        <Section title="Asas agihan baki gunasama (anggaran kos penuh — Lapisan B)" id="asas">
          <p class="small muted">Lapisan B hanya untuk analisis kos penuh dan wajaran; ia tidak menambah jumlah input. Keutamaan: penggunaan sumber (jam kerja, jam mesin, keluasan) → kuantiti × kos rujukan bebas → kekalkan baki gunasama.</p>
          {fns.map((f: any) => { const fOuts = outs.filter((o: any) => o.function_id === f.id); if (!fOuts.length) return null; const fb = bases.filter((b: any) => b.scope_function_id === f.id); const bt = fb[0]?.basis_type ?? 'jam_kerja';
            return <form method="post" action="/agensi/asas-agihan" class="form card">
              <h3>{f.name} — {year}</h3><Csrf ctx={ctx} /><input type="hidden" name="function_id" value={f.id} /><input type="hidden" name="year" value={String(year)} />
              <Select label="Jenis asas" name="basis_type" id={`bt-${f.id}`} value={bt} options={Object.entries(BASIS_LABEL) as [string, string][]} />
              <div class="grid3">{fOuts.map((o: any) => { const b = fb.find((x: any) => x.output_id === o.id); return <div class="field"><label for={`dv-${o.id}`}>{o.name}</label><input id={`dv-${o.id}`} name={`d_${o.id}`} value={b ? num(b.driver_value).replace(/,/g, '') : ''} inputmode="decimal" /><input name={`r_${o.id}`} value={b?.reference_cost ?? ''} placeholder="Kos rujukan seunit (jika kos rujukan)" aria-label={`Kos rujukan ${o.name}`} /></div>; })}</div>
              <Field label="Sumber asas agihan" name="source" value={fb[0]?.source ?? ''} required /><button class="btn btn-sm" type="submit">Simpan asas agihan</button>
            </form>; })}
        </Section>
      </Layout>,
    );
  });

  app.post('/agensi/kewangan', async (c) => {
    const orgId = currentAgencyId(c); await requireOrgAccess(c, orgId, 'tulis');
    const input = readRecord(c);
    await upsertRecord(c.get('db'), actor(c), orgId, input);
    flash(c, 'ok', 'Rekod kewangan disimpan. Agihkan kepada output jika khusus; baki menjadi gunasama secara automatik.');
    return c.redirect(`/agensi/kewangan?tahun=${input.year}`);
  });
  const back = (c: C) => { const b = str(c, 'back'); return b.startsWith('/agensi/') ? b : '/agensi/kewangan'; };
  app.post('/agensi/kewangan/:id/agihan', async (c) => {
    const orgId = currentAgencyId(c); await requireOrgAccess(c, orgId, 'tulis');
    const mode = (str(c, 'mode') === 'rm' ? 'rm' : 'peratus') as 'rm' | 'peratus';
    const allocs = Object.entries(body(c)).filter(([k]) => k.startsWith('o_')).map(([k, v]) => ({ outputId: k.slice(2), mode, value: String(v).trim() }));
    const res = await saveAllocations(c.get('db'), actor(c), orgId, c.req.param('id'), allocs, Number(str(c, 'row_version')));
    flash(c, 'ok', `Agihan disimpan. Kos khusus ${rm(res.specificTotal.toString())}; baki gunasama ${rm(res.shared.toString())} (${res.sharedPercent.toFixed(2)}%).`);
    return c.redirect(back(c));
  });
  app.post('/agensi/kewangan/pukal-gunasama', async (c) => {
    const orgId = currentAgencyId(c); await requireOrgAccess(c, orgId, 'tulis');
    const raw = body(c).ids; const ids = (Array.isArray(raw) ? raw : raw ? [raw] : []).map(String);
    if (!ids.length) throw new AppError(400, 'Pilih sekurang-kurangnya satu rekod.');
    const n = await bulkShared(c.get('db'), actor(c), orgId, ids);
    flash(c, 'ok', `${n} rekod ditetapkan 100% gunasama.`);
    return c.redirect(back(c));
  });
  app.post('/agensi/kewangan/:id/padam', async (c) => {
    const orgId = currentAgencyId(c); await requireOrgAccess(c, orgId, 'tulis');
    await deleteRecord(c.get('db'), actor(c), orgId, c.req.param('id'));
    flash(c, 'ok', 'Rekod dipadam.');
    return c.redirect(back(c));
  });
  app.post('/agensi/asas-agihan', async (c) => {
    const orgId = currentAgencyId(c); await requireOrgAccess(c, orgId, 'tulis');
    const b = body(c);
    const drivers = Object.keys(b).filter((k) => k.startsWith('d_')).map((k) => ({ outputId: k.slice(2), value: String(b[k]).trim(), refCost: String(b[`r_${k.slice(2)}`] ?? '').trim() || undefined }));
    await saveBases(c.get('db'), actor(c), orgId, str(c, 'function_id'), Number(str(c, 'year')), str(c, 'basis_type'), drivers, str(c, 'source'));
    flash(c, 'ok', 'Asas agihan disimpan.');
    return c.redirect(`/agensi/kewangan?tahun=${str(c, 'year')}#asas`);
  });

  // ---------------- Import ----------------
  app.get('/agensi/import', async (c) => {
    const orgId = currentAgencyId(c); await requireOrgAccess(c, orgId, 'baca');
    const hist = await c.get('db').query(`SELECT * FROM imports WHERE org_id = $1 ORDER BY created_at DESC LIMIT 20`, [orgId]);
    const ctx = pageCtx(c);
    return c.html(
      <Layout ctx={ctx} title="Import kewangan">
        <Crumbs items={[['Ruang agensi', '/agensi'], ['Kewangan', '/agensi/kewangan'], ['Import', null]]} />
        <h1>Import rekod kewangan (CSV/XLSX)</h1>
        <Section title="Muat naik fail" id="muat">
          <form method="post" action="/agensi/import" enctype="multipart/form-data" class="form">
            <Csrf ctx={ctx} />
            <div class="field"><label for="fail">Fail CSV atau XLSX</label><input id="fail" type="file" name="fail" accept=".csv,.xlsx" required /></div>
            <button class="btn btn-primary" type="submit">Pratonton</button>
          </form>
          <p>Templat: <a href="/agensi/import/templat.csv">templat agensi anda (CSV, dengan lajur agihan bagi setiap output)</a> · <a href="/static/templat/templat-kewangan.csv">templat umum</a> · <a href="/static/templat/contoh-sah.csv">contoh fail sah</a> · <a href="/static/templat/contoh-ralat.csv">contoh fail ralat</a></p>
          <p class="small muted">Lajur agihan: <code>agihan_KOD-OUTPUT</code> dalam peratus. Import semula fail yang sama tidak menambah rekod pendua (kunci rekod: tahun, PTJ, Vot, program, aktiviti, kod objek, fungsi, jenis amaun, rujukan sumber).</p>
        </Section>
        <Section title="Sejarah import" id="sejarah">
          {!hist.length ? <Empty>Belum ada import.</Empty> : <div class="tbl-wrap"><table><thead><tr><th>Fail</th><th>Status</th><th class="n">Baris</th><th class="n">Sah</th><th class="n">Ralat</th><th class="n">Baharu</th><th class="n">Dikemas kini</th><th class="n">Tidak berubah</th><th>Masa</th></tr></thead>
            <tbody>{hist.map((h: any) => <tr><th scope="row"><a href={`/agensi/import/${h.id}`}>{h.filename}</a></th><td><Badge tone={h.status === 'diimport' ? 'ok' : 'info'}>{h.status}</Badge></td><td class="n">{h.rows_total}</td><td class="n">{h.rows_ok}</td><td class="n">{h.rows_error}</td><td class="n">{h.rows_inserted}</td><td class="n">{h.rows_updated}</td><td class="n">{h.rows_unchanged}</td><td>{dt(h.created_at)}</td></tr>)}</tbody></table></div>}
        </Section>
      </Layout>,
    );
  });
  app.get('/agensi/import/templat.csv', async (c) => {
    const orgId = currentAgencyId(c); await requireOrgAccess(c, orgId, 'baca');
    const outs = await c.get('db').query(`SELECT o.code, f.name AS fn FROM outputs o JOIN agency_functions f ON f.id = o.function_id WHERE o.org_id = $1 ORDER BY o.code`, [orgId]);
    const fn = await c.get('db').one(`SELECT name FROM agency_functions WHERE org_id = $1 ORDER BY sort_order LIMIT 1`, [orgId]);
    const head = [...TARGET_FIELDS.map(([f]) => f), ...outs.map((o: any) => `agihan_${o.code}`)];
    const ex = ['2022', 'PTJ01', 'Nama PTJ', 'V01', 'Nama Vot', 'Program', 'Aktiviti', '11000', '', fn?.name ?? '', 'sebenar', '100000.00', '', '', '', 'GL-2022-001', 'Gaji', ...outs.map(() => '')];
    c.header('Content-Type', 'text/csv; charset=utf-8'); c.header('Content-Disposition', 'attachment; filename="templat-kewangan-agensi.csv"');
    return c.body('﻿' + head.join(',') + '\r\n' + ex.map((x) => /[",]/.test(x) ? `"${x}"` : x).join(',') + '\r\n');
  });
  app.post('/agensi/import', async (c) => {
    const orgId = currentAgencyId(c); await requireOrgAccess(c, orgId, 'tulis');
    const f = body(c).fail; const file = Array.isArray(f) ? f[0] : f;
    if (!file || typeof file === 'string') throw new AppError(400, 'Pilih fail CSV atau XLSX.');
    if (file.size > config.maxUploadBytes) throw new AppError(400, 'Fail melebihi had saiz.');
    const r = await previewImport(c.get('db'), actor(c), orgId, file.name, Buffer.from(await file.arrayBuffer()));
    return c.redirect(`/agensi/import/${r.imp.id}`);
  });
  app.get('/agensi/import/:id', async (c) => {
    const orgId = currentAgencyId(c); await requireOrgAccess(c, orgId, 'baca');
    const { imp, results } = await previewResults(c.get('db'), orgId, c.req.param('id'));
    const ctx = pageCtx(c);
    const headers: string[] = imp.parsed_rows?.headers ?? [];
    const recon: any[] = imp.reconciliation ?? [];
    return c.html(
      <Layout ctx={ctx} title="Pratonton import">
        <Crumbs items={[['Ruang agensi', '/agensi'], ['Import', '/agensi/import'], [imp.filename, null]]} />
        <h1>Import: {imp.filename}</h1>
        <div class="status-row"><Badge tone={imp.status === 'diimport' ? 'ok' : 'info'}>{imp.status === 'diimport' ? 'Diimport' : 'Pratonton'}</Badge> <span class="muted">{imp.rows_total} baris · {imp.rows_ok} sah · {imp.rows_error} ralat</span></div>
        {imp.status === 'diimport' ? <div class="flash flash-ok">✓ Diimport {dt(imp.completed_at)}: {imp.rows_inserted} baharu, {imp.rows_updated} dikemas kini, {imp.rows_unchanged} tidak berubah, {imp.rows_error} ralat.</div> : null}
        {imp.status === 'pratonton' ? <Section title="Pemetaan lajur" id="peta">
          <form method="post" action={`/agensi/import/${imp.id}/peta`} class="form grid3">
            <Csrf ctx={ctx} />
            {TARGET_FIELDS.map(([f, label, req]) => <Select label={`${label}${req ? ' *' : ''}`} name={`m_${f}`} value={imp.mapping[f] ?? ''} options={[['', '— tiada —'], ...headers.map((h) => [h, h] as [string, string])]} />)}
            {Object.entries(imp.mapping).filter(([k]) => k.startsWith('agihan:')).map(([k, h]) => <input type="hidden" name={`m_${k}`} value={String(h)} />)}
            <div><button class="btn" type="submit">Kemas kini pemetaan</button></div>
          </form>
        </Section> : null}
        {recon.length ? <Section title="Rekonsiliasi induk / anak" id="rekon"><div class="tbl-wrap"><table><thead><tr><th>Konteks</th><th>Induk</th><th class="n">Jumlah induk</th><th class="n">Jumlah anak</th><th class="n">Beza</th><th>Status</th></tr></thead>
          <tbody>{recon.map((x: any) => <tr><td class="small">{x.context}</td><td>{x.parent}</td><td class="n">{rm(x.parentAmount)}</td><td class="n">{rm(x.childrenAmount)}</td><td class="n">{rm(x.difference)}</td><td><Badge tone={x.status === 'sepadan' ? 'ok' : x.status === 'anak_melebihi_induk' ? 'bad' : 'warn'}>{x.status === 'sepadan' ? 'Sepadan' : x.status === 'anak_melebihi_induk' ? 'Anak melebihi induk' : 'Baki belum dipecahkan'}</Badge></td></tr>)}</tbody></table></div>
          <p class="small muted">Apabila induk dan anak wujud bersama, induk digunakan sebagai jumlah kawalan.</p></Section> : null}
        <Section title="Laporan baris" id="baris">
          {imp.status === 'pratonton' ? <div class="tbl-wrap"><table><thead><tr><th>Baris</th><th>Status</th><th>Tahun</th><th>PTJ/Vot</th><th>Kod objek</th><th class="n">Amaun</th><th>Ralat</th></tr></thead>
            <tbody>{results.map((r) => <tr class={r.status === 'ralat' ? 'row-err' : ''}><td>{r.line}</td><td><Badge tone={r.status === 'ok' ? 'ok' : 'bad'}>{r.status === 'ok' ? 'Sah' : 'Ralat'}</Badge></td><td>{r.input?.year}</td><td>{r.input?.ptjCode} / {r.input?.votCode}</td><td>{r.input?.objectCode ?? '—'}</td><td class="n">{r.input?.amount ? rm(r.input.amount) : '—'}</td><td class="small">{r.errors.join(' ')}</td></tr>)}</tbody></table></div>
            : <div>{(imp.error_report ?? []).length ? <ul>{imp.error_report.map((e: any) => <li>Baris {e.line}: {e.errors.join(' ')}</li>)}</ul> : <Empty>Tiada ralat.</Empty>}</div>}
        </Section>
        {imp.status === 'pratonton' ? <form method="post" action={`/agensi/import/${imp.id}/sahkan`}><Csrf ctx={ctx} /><button class="btn btn-primary" type="submit" disabled={!imp.rows_ok}>Sahkan import {imp.rows_ok} baris sah</button> <span class="muted small">Baris ralat tidak diimport. Seluruh import berjalan dalam satu transaksi.</span></form> : null}
      </Layout>,
    );
  });
  app.post('/agensi/import/:id/peta', async (c) => {
    const orgId = currentAgencyId(c); await requireOrgAccess(c, orgId, 'tulis');
    const b = body(c); const mapping: Record<string, string> = {};
    for (const [k, v] of Object.entries(b)) if (k.startsWith('m_') && String(v)) mapping[k.slice(2)] = String(v);
    await remapImport(c.get('db'), actor(c), orgId, c.req.param('id'), mapping);
    flash(c, 'ok', 'Pemetaan dikemas kini dan baris disemak semula.');
    return c.redirect(`/agensi/import/${c.req.param('id')}`);
  });
  app.post('/agensi/import/:id/sahkan', async (c) => {
    const orgId = currentAgencyId(c); await requireOrgAccess(c, orgId, 'tulis');
    const r = await commitImport(c.get('db'), actor(c), orgId, c.req.param('id'));
    flash(c, 'ok', `Import selesai: ${r.inserted} baharu, ${r.updated} dikemas kini, ${r.unchanged} tidak berubah, ${r.errors.length} ralat.`);
    return c.redirect(`/agensi/import/${c.req.param('id')}`);
  });
}
