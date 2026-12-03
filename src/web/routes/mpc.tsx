/** @jsxImportSource hono/jsx */
// Ruang MPC: semakan (definisi, data tahunan, pindaan), akses agensi, rujukan berversi, log audit, tetap semula demo.
import type { Hono } from 'hono';
import { type Env, pageCtx, str, requireRole, flash, actor } from '../context.js';
import { Layout, Csrf, Field, Badge, Section, Empty, Crumbs, statusTone, roleLabel } from '../ui.js';
import { AppError } from '../../db/index.js';
import { transitionDefinition } from '../../services/definitions.js';
import { decideAnnual, decideAmendment, buildSnapshotPayload } from '../../services/approvals.js';
import { audit } from '../../services/audit.js';
import { resetSpace, seedDataset, seedDemoData } from '../../seed/index.js';
import { buildClinicDataset } from '../../seed/datasets.js';
import { ATKINSON_CRITERIA } from '../../seed/reference.js';
import { STATUS_TEXT } from '../../engine/measure.js';
import { dt, rm, idx, num, pct, DEF_STATUS_LABEL, ATK_STATUS_LABEL, MEASURE_LABEL, VALUE_STATUS_LABEL } from '../format.js';
import { d } from '../../engine/decimal.js';
import { loadCatalogue, catalogueSummary, KATALOG } from '../../seed/katalog.js';
import { inviteExistingOrg } from '../../services/invitations.js';

export function mountMpc(app: Hono<Env>) {
  app.get('/mpc', async (c) => {
    const u = requireRole(c, 'mpc_admin', 'mpc_approver');
    const db = c.get('db');
    const defs = await db.query(`SELECT d.*, o.name AS org_name FROM output_definitions d JOIN organisations o ON o.id = d.org_id WHERE d.status = 'semakan_mpc' AND o.space = 'rasmi' ORDER BY d.created_at`);
    const ann = await db.query(`SELECT a.*, o.name AS org_name, f.name AS fn_name FROM annual_approvals a JOIN organisations o ON o.id = a.org_id JOIN agency_functions f ON f.id = a.function_id WHERE a.status = 'semakan_mpc' AND o.space = 'rasmi' ORDER BY a.submitted_at`);
    const am = await db.query(`SELECT a.*, o.name AS org_name, f.name AS fn_name FROM amendments a JOIN organisations o ON o.id = a.org_id JOIN agency_functions f ON f.id = a.function_id WHERE a.status = 'menunggu' AND o.space = 'rasmi' ORDER BY a.requested_at`);
    const orgs = await db.one<{ n: number }>(`SELECT count(*)::int AS n FROM organisations WHERE space = 'rasmi'`);
    return c.html(
      <Layout ctx={pageCtx(c)} title="Ruang MPC">
        <h1>Ruang MPC</h1>
        <p class="muted">{roleLabel(u.role)} · {orgs?.n ?? 0} agensi dalam ruang rasmi</p>
        <nav class="subnav" aria-label="Ruang MPC"><ul>
          {u.role === 'mpc_admin' ? <li><a href="/mpc/jemputan">Jemputan agensi</a></li> : null}
          <li><a href="/mpc/agensi">Agensi & akses</a></li><li><a href="/mpc/rujukan">Rujukan berversi</a></li><li><a href="/laporan">Laporan rasmi</a></li><li><a href="/mpc/audit">Log audit</a></li>
        </ul></nav>
        <Section title={`Definisi output menunggu semakan (${defs.length})`} id="definisi">
          {!defs.length ? <Empty>Tiada definisi menunggu.</Empty> : <ul class="list">{defs.map((x: any) => <li><a href={`/mpc/semakan/definisi/${x.id}`}>{x.org_name}: {x.name} (v{x.version_no})</a> <Badge tone="info">Semakan MPC</Badge></li>)}</ul>}
        </Section>
        <Section title={`Data tahunan menunggu kelulusan (${ann.length})`} id="tahunan">
          {!ann.length ? <Empty>Tiada data tahunan menunggu.</Empty> : <ul class="list">{ann.map((x: any) => <li><a href={`/mpc/semakan/tahunan/${x.id}`}>{x.org_name}: {x.fn_name} · {x.year}</a> <span class="muted small">dihantar {dt(x.submitted_at)}</span></li>)}</ul>}
        </Section>
        <Section title={`Permohonan pindaan (${am.length})`} id="pindaan">
          {!am.length ? <Empty>Tiada permohonan pindaan.</Empty> : <ul class="list">{am.map((x: any) => <li><a href={`/mpc/semakan/pindaan/${x.id}`}>{x.org_name}: {x.fn_name} · {x.year} · {x.entity_type}</a> <span class="muted small">{x.reason}</span></li>)}</ul>}
        </Section>
        {u.role === 'mpc_admin' ? <Section title="Data demonstrasi" id="demo">
          <form method="post" action="/mpc/demo/tetap-semula" class="inline"><Csrf ctx={pageCtx(c)} /><button class="btn" type="submit">Tetap semula demo XYZ dan ruang ujian</button></form>
          <p class="small muted">Operasi ini hanya menyentuh organisasi dalam ruang demo dan ujian (dikuatkuasakan juga oleh trigger pangkalan data). Data rasmi tidak disentuh.</p>
        </Section> : null}
      </Layout>,
    );
  });

  // ---------------- Semakan definisi ----------------
  app.get('/mpc/semakan/definisi/:id', async (c) => {
    const u = requireRole(c, 'mpc_admin', 'mpc_approver');
    const db = c.get('db');
    const def = await db.one(`SELECT d.*, o.name AS org_name, o.space, f.name AS fn_name, f.description AS fn_desc, v.name AS verifier FROM output_definitions d JOIN organisations o ON o.id = d.org_id JOIN outputs ou ON ou.id = d.output_id JOIN agency_functions f ON f.id = ou.function_id LEFT JOIN users v ON v.id = d.agency_verified_by WHERE d.id = $1`, [c.req.param('id')]);
    if (!def || def.space !== 'rasmi') throw new AppError(404, 'Definisi tidak dijumpai.');
    const atk = await db.query(`SELECT a.*, v.name AS verifier FROM atkinson_assessments a LEFT JOIN users v ON v.id = a.verified_by WHERE definition_id = $1 ORDER BY criterion`, [def.id]);
    const files = await db.query(`SELECT * FROM evidence_files WHERE entity_type = 'definisi' AND entity_id = $1`, [def.id]);
    const sugg = await db.one(`SELECT s.* FROM ai_suggestions s JOIN outputs o ON o.ai_suggestion_id = s.id WHERE o.id = $1`, [def.output_id]);
    const ctx = pageCtx(c);
    return c.html(
      <Layout ctx={ctx} title="Semakan definisi">
        <Crumbs items={[['Ruang MPC', '/mpc'], ['Semakan definisi', null]]} />
        <h1>{def.name} <span class="muted">v{def.version_no}</span></h1>
        <p class="muted">{def.org_name} · {def.fn_name} · <Badge tone={statusTone(def.status)}>{DEF_STATUS_LABEL[def.status]}</Badge> · disahkan agensi oleh {def.verifier ?? '—'} {dt(def.agency_verified_at)}</p>
        <Section title="Definisi" id="def"><dl class="dl">
          <dt>Fungsi (penerangan agensi)</dt><dd>{def.fn_desc}</dd><dt>COFOG</dt><dd>{def.cofog_code}</dd><dt>Unit</dt><dd>{def.unit}</dd><dt>Penerima</dt><dd>{def.recipient}</dd>
          <dt>Titik siap</dt><dd>{def.completion_point}</dd><dt>Tempoh</dt><dd>{def.period}</dd><dt>Mengelakkan pendua</dt><dd>{def.dedup_method}</dd><dt>Sumber rekod</dt><dd>{def.record_source}</dd>
          <dt>Pemeriksaan kualiti</dt><dd>{def.quality_check}</dd><dt>Jenis / peranan</dt><dd>{MEASURE_LABEL[def.measure_type]} · {def.measure_role}</dd>
          <dt>Asal</dt><dd>{def.source === 'ai' ? `Cadangan AI (${sugg?.adapter === 'ujian' ? 'respons ujian' : sugg?.model ?? ''}) disemak agensi` : 'Manual'}</dd>
          {def.change_reason ? <><dt>Sebab perubahan versi</dt><dd>{def.change_reason}</dd></> : null}{def.comparability_note ? <><dt>Kebolehbandingan</dt><dd>{def.comparability_note}</dd></> : null}
        </dl></Section>
        <Section title="Penilaian Atkinson dan bukti" id="atk">
          <div class="tbl-wrap"><table><thead><tr><th>Kriteria</th><th>Status</th><th>Bukti</th><th>Ulasan</th><th>Disahkan</th></tr></thead>
            <tbody>{ATKINSON_CRITERIA.map(([n, t]) => { const a = atk.find((x: any) => x.criterion === n); return <tr><th scope="row">{n}. {t}</th><td>{a?.status ? <Badge tone={a.status === 'disokong' ? 'ok' : 'warn'}>{ATK_STATUS_LABEL[a.status]}</Badge> : <Badge tone="bad">Belum dinilai</Badge>}</td><td class="small">{a?.evidence}</td><td class="small">{a?.comment}</td><td class="small">{a?.verifier ?? '—'} {a?.verified_at ? dt(a.verified_at) : ''}</td></tr>; })}</tbody></table></div>
          {files.length ? <ul>{files.map((f: any) => <li><a href={`/fail/${f.id}`}>{f.filename}</a></li>)}</ul> : <p class="muted">Tiada fail bukti dimuat naik.</p>}
        </Section>
        {u.role === 'mpc_approver' && def.status === 'semakan_mpc' ? <Section title="Keputusan" id="keputusan">
          <form method="post" action={`/mpc/definisi/${def.id}/keputusan`} class="form"><Csrf ctx={ctx} />
            <Field label="Alasan / ulasan (wajib bagi kembali atau tolak)" name="reason" textarea />
            <div class="actions"><button class="btn btn-primary" name="keputusan" value="lulus" type="submit">Luluskan definisi (kunci versi)</button><button class="btn" name="keputusan" value="kembali" type="submit">Kembalikan untuk pindaan</button><button class="btn btn-danger" name="keputusan" value="tolak" type="submit">Tolak</button></div>
          </form></Section> : u.role !== 'mpc_approver' ? <p class="muted">Keputusan dibuat oleh Pelulus MPC.</p> : null}
      </Layout>,
    );
  });
  app.post('/mpc/definisi/:id/keputusan', async (c) => {
    requireRole(c, 'mpc_approver');
    const k = str(c, 'keputusan') as 'lulus' | 'kembali' | 'tolak';
    if (!['lulus', 'kembali', 'tolak'].includes(k)) throw new AppError(400, 'Keputusan tidak sah.');
    const def = await c.get('db').one(`SELECT d.id FROM output_definitions d JOIN organisations o ON o.id = d.org_id WHERE d.id = $1 AND o.space = 'rasmi'`, [c.req.param('id')]);
    if (!def) throw new AppError(404, 'Definisi tidak dijumpai.');
    await transitionDefinition(c.get('db'), actor(c), null, def.id, k, str(c, 'reason'));
    flash(c, 'ok', k === 'lulus' ? 'Definisi diluluskan dan versi dikunci. Borang kuantiti bagi tahun terbuka kekal boleh diisi.' : 'Keputusan direkodkan.');
    return c.redirect('/mpc');
  });

  // ---------------- Semakan data tahunan ----------------
  app.get('/mpc/semakan/tahunan/:id', async (c) => {
    const u = requireRole(c, 'mpc_admin', 'mpc_approver');
    const db = c.get('db');
    const a = await db.one(`SELECT a.*, o.name AS org_name, o.space, f.name AS fn_name, s.name AS submitter FROM annual_approvals a JOIN organisations o ON o.id = a.org_id JOIN agency_functions f ON f.id = a.function_id LEFT JOIN users s ON s.id = a.submitted_by WHERE a.id = $1`, [c.req.param('id')]);
    if (!a || a.space !== 'rasmi') throw new AppError(404, 'Permohonan tidak dijumpai.');
    const preview = await buildSnapshotPayload(db, a.org_id, a.function_id, a.year);
    const m = preview.measure; const y = m.years[a.year];
    const ctx = pageCtx(c);
    return c.html(
      <Layout ctx={ctx} title="Semakan data tahunan">
        <Crumbs items={[['Ruang MPC', '/mpc'], ['Semakan data tahunan', null]]} />
        <h1>{a.org_name}: {a.fn_name} · {a.year}</h1>
        <p class="muted">Dihantar oleh {a.submitter ?? '—'} pada {dt(a.submitted_at)} · <Badge tone={statusTone(a.status)}>{DEF_STATUS_LABEL[a.status] ?? a.status}</Badge></p>
        <div class="flash flash-info">ℹ Pratonton ini hanya menggunakan definisi yang diluluskan MPC. Apabila diluluskan, skop agensi, fungsi dan tahun dibekukan termasuk versi rekod sumber, kadar aset, agihan, wajaran, deflator dan hasil (petikan hasil rasmi dengan cincangan kandungan).</div>
        <div class="kpis">
          <div class="kpi"><div class="kpi-label">Status pengiraan</div><div class="kpi-value small">{STATUS_TEXT[y.status]}</div></div>
          <div class="kpi"><div class="kpi-label">Indeks output</div><div class="kpi-value">{idx(y.outputIndex)}</div></div>
          <div class="kpi"><div class="kpi-label">Indeks input</div><div class="kpi-value">{idx(y.inputIndex)}</div></div>
          <div class="kpi"><div class="kpi-label">Indeks produktiviti</div><div class="kpi-value">{idx(y.productivityIndex)}</div><div class="kpi-sub">Pertumbuhan {pct(y.productivityGrowth, true)}</div></div>
        </div>
        {y.notes.length ? <ul class="notes">{y.notes.map((n) => <li>ℹ {n.message}</li>)}</ul> : null}
        <Section title="Output dan kuantiti" id="out"><div class="tbl-wrap"><table><thead><tr><th>Output</th><th class="n">Kuantiti</th><th>Status</th><th class="n">Kos khusus</th><th class="n">Kos penuh</th><th>Dalam indeks</th></tr></thead>
          <tbody>{y.outputs.map((o) => { const def = m.outputs.find((x) => x.id === o.outputId)!; return <tr><th scope="row">{def.name} <span class="muted small">v{def.definitionVersion}</span></th><td class="n">{num(o.quantity)}</td><td>{VALUE_STATUS_LABEL[o.quantityStatus]}</td><td class="n">{rm(o.specificCost)}</td><td class="n">{rm(o.fullCost)}</td><td>{o.includedInIndex ? <Badge tone="ok">Ya</Badge> : <Badge tone="warn">{o.exclusionReason ?? 'Tidak'}</Badge>}</td></tr>; })}</tbody></table></div></Section>
        <Section title="Input" id="in"><dl class="dl">{(['buruh', 'bekalan', 'cfc'] as const).map((k) => <><dt>{k}</dt><dd>{rm(y.input.components[k].nominal)} semasa → {rm(y.input.components[k].base)} harga asas · {STATUS_TEXT[y.input.components[k].status]}</dd></>)}<dt>Jumlah</dt><dd>{rm(y.input.totalBase)}</dd><dt>Di luar input</dt><dd>{rm(y.input.excludedNominal)}</dd></dl></Section>
        {u.role === 'mpc_approver' && a.status === 'semakan_mpc' ? <Section title="Keputusan" id="keputusan">
          <form method="post" action={`/mpc/tahunan/${a.id}/keputusan`} class="form"><Csrf ctx={ctx} />
            <Field label="Alasan / ulasan" name="reason" textarea />
            <div class="actions"><button class="btn btn-primary" name="keputusan" value="diluluskan" type="submit">Luluskan dan kunci</button><button class="btn" name="keputusan" value="dikembalikan" type="submit">Kembalikan untuk pindaan</button><button class="btn btn-danger" name="keputusan" value="ditolak" type="submit">Tolak</button></div>
          </form></Section> : null}
      </Layout>,
    );
  });
  app.post('/mpc/tahunan/:id/keputusan', async (c) => {
    requireRole(c, 'mpc_approver');
    const k = str(c, 'keputusan') as any;
    if (!['diluluskan', 'dikembalikan', 'ditolak'].includes(k)) throw new AppError(400, 'Keputusan tidak sah.');
    const a = await c.get('db').one(`SELECT a.id FROM annual_approvals a JOIN organisations o ON o.id = a.org_id WHERE a.id = $1 AND o.space = 'rasmi'`, [c.req.param('id')]);
    if (!a) throw new AppError(404, 'Permohonan tidak dijumpai.');
    await decideAnnual(c.get('db'), actor(c), a.id, k, str(c, 'reason'));
    flash(c, 'ok', k === 'diluluskan' ? 'Data tahunan diluluskan MPC · Dikunci. Petikan hasil rasmi disimpan.' : 'Keputusan direkodkan.');
    return c.redirect('/mpc');
  });

  // ---------------- Semakan pindaan ----------------
  app.get('/mpc/semakan/pindaan/:id', async (c) => {
    const u = requireRole(c, 'mpc_admin', 'mpc_approver');
    const db = c.get('db');
    const a = await db.one(`SELECT a.*, o.name AS org_name, o.space, f.name AS fn_name, r.name AS requester FROM amendments a JOIN organisations o ON o.id = a.org_id JOIN agency_functions f ON f.id = a.function_id LEFT JOIN users r ON r.id = a.requested_by WHERE a.id = $1`, [c.req.param('id')]);
    if (!a || a.space !== 'rasmi') throw new AppError(404, 'Pindaan tidak dijumpai.');
    const cur = a.entity_type === 'kuantiti' ? await db.one(`SELECT * FROM quantities WHERE id = $1`, [a.entity_id]) : await db.one(`SELECT * FROM financial_records WHERE id = $1`, [a.entity_id]);
    const snap = await db.one(`SELECT version_no, content_hash, approved_at FROM result_snapshots WHERE id = $1`, [a.snapshot_id]);
    const ev = a.evidence_file_id ? await db.one(`SELECT * FROM evidence_files WHERE id = $1`, [a.evidence_file_id]) : null;
    const ctx = pageCtx(c);
    return c.html(
      <Layout ctx={ctx} title="Semakan pindaan">
        <Crumbs items={[['Ruang MPC', '/mpc'], ['Semakan pindaan', null]]} />
        <h1>Pindaan {a.entity_type}: {a.org_name} · {a.fn_name} · {a.year}</h1>
        <dl class="dl">
          <dt>Dipohon oleh</dt><dd>{a.requester} · {dt(a.requested_at)}</dd><dt>Sebab</dt><dd>{a.reason}</dd>
          <dt>Nilai asal (dikunci)</dt><dd>{a.entity_type === 'kuantiti' ? `${num(cur.value)} (${VALUE_STATUS_LABEL[cur.value_status]})` : rm(cur.amount)}</dd>
          <dt>Nilai dicadangkan</dt><dd>{a.entity_type === 'kuantiti' ? `${num(a.proposed.value)} (${VALUE_STATUS_LABEL[a.proposed.value_status]})` : rm(a.proposed.amount)}</dd>
          <dt>Petikan hasil semasa</dt><dd>versi {snap?.version_no} · {snap?.content_hash?.slice(0, 16)}… · diluluskan {dt(snap?.approved_at)}</dd>
          <dt>Bukti</dt><dd>{ev ? <a href={`/fail/${ev.id}`}>{ev.filename}</a> : '—'}</dd>
          <dt>Status</dt><dd><Badge tone={statusTone(a.status)}>{a.status}</Badge> {a.decision_reason ?? ''}</dd>
        </dl>
        <p class="small muted">Apabila diluluskan: versi baharu rekod diwujudkan; rekod asal, pelulus, masa kelulusan dan petikan hasil asal dikekalkan (status “digantikan”).</p>
        {u.role === 'mpc_approver' && a.status === 'menunggu' ? <form method="post" action={`/mpc/pindaan/${a.id}/keputusan`} class="form"><Csrf ctx={ctx} />
          <Field label="Alasan / ulasan" name="reason" textarea />
          <div class="actions"><button class="btn btn-primary" name="keputusan" value="diluluskan" type="submit">Luluskan pindaan</button><button class="btn btn-danger" name="keputusan" value="ditolak" type="submit">Tolak</button></div>
        </form> : null}
      </Layout>,
    );
  });
  app.post('/mpc/pindaan/:id/keputusan', async (c) => {
    requireRole(c, 'mpc_approver');
    const k = str(c, 'keputusan') as any;
    if (!['diluluskan', 'ditolak'].includes(k)) throw new AppError(400, 'Keputusan tidak sah.');
    const a = await c.get('db').one(`SELECT a.id FROM amendments a JOIN organisations o ON o.id = a.org_id WHERE a.id = $1 AND o.space = 'rasmi'`, [c.req.param('id')]);
    if (!a) throw new AppError(404, 'Pindaan tidak dijumpai.');
    await decideAmendment(c.get('db'), actor(c), a.id, k, str(c, 'reason'));
    flash(c, 'ok', k === 'diluluskan' ? 'Pindaan diluluskan. Versi baharu dan petikan hasil baharu diwujudkan; versi asal dikekalkan.' : 'Pindaan ditolak.');
    return c.redirect('/mpc');
  });

  // ---------------- Agensi dan akses ----------------
  app.get('/mpc/agensi', async (c) => {
    const u = requireRole(c, 'mpc_admin', 'mpc_approver');
    const db = c.get('db');
    const q = (c.req.query('q') ?? '').trim().toLowerCase();
    const rows = await db.query(`SELECT o.id, o.code, o.name, o.profile_status, o.vot_code, o.approved_posts, o.catalogue_source, o.deflator_version_id, o.cfc_rate_version_id,
        (SELECT count(*)::int FROM agency_functions f WHERE f.org_id = o.id) AS fns,
        (SELECT count(*)::int FROM output_definitions d WHERE d.org_id = o.id AND d.status = 'cadangan_sistem') AS cadangan,
        (SELECT count(*)::int FROM output_definitions d WHERE d.org_id = o.id AND d.status IN ('disahkan_agensi','semakan_mpc')) AS disahkan,
        (SELECT count(*)::int FROM output_definitions d WHERE d.org_id = o.id AND d.status = 'diluluskan') AS lulus,
        (SELECT status FROM invitations i WHERE i.org_id = o.id ORDER BY i.created_at DESC LIMIT 1) AS jemputan
      FROM organisations o WHERE o.space = 'rasmi' ORDER BY (o.vot_code IS NULL), NULLIF(regexp_replace(coalesce(o.vot_code,''), '[^0-9]', '', 'g'), '')::int NULLS LAST, o.name`);
    const mem = await db.query(`SELECT m.*, u.name, u.email FROM memberships m JOIN users u ON u.id = m.user_id JOIN organisations o ON o.id = m.org_id WHERE o.space = 'rasmi' ORDER BY m.created_at`);
    const ctx = pageCtx(c);
    const loaded = rows.some((o: any) => o.catalogue_source);
    const sum = catalogueSummary();
    const shown = q ? rows.filter((o: any) => `${o.name} ${o.code} ${o.vot_code ?? ''}`.toLowerCase().includes(q)) : rows;
    return c.html(
      <Layout ctx={ctx} title="Agensi dan akses">
        <Crumbs items={[['Ruang MPC', '/mpc'], ['Agensi & akses', null]]} />
        <h1>Agensi dan akses</h1>
        <Section title="Katalog agensi Kerajaan Persekutuan" id="katalog">
          <p>Sumber: <a href={KATALOG.url} target="_blank" rel="noopener noreferrer">{KATALOG.source}</a>. {sum.agencies} agensi (Maksud Bekalan), {sum.activities} aktiviti, {sum.functions} aktiviti perkhidmatan dicadangkan sebagai fungsi, {sum.candidates} calon output, {sum.kpis} KPI rujukan, {num(String(sum.posts))} perjawatan diluluskan 2024.</p>
          <p class="small muted">Tidak dimuatkan sebagai agensi: {sum.excludedVotes.join('; ')} (peruntukan pindahan). Aktiviti sokongan, program khusus dan pindahan direkod sebagai rujukan, bukan fungsi. Semua fungsi dan output ialah cadangan sistem: pentadbir agensi mengesahkan, MPC meluluskan.</p>
          {loaded ? <p><Badge tone="ok">Katalog telah dimuatkan</Badge></p>
            : u.role === 'mpc_admin' ? <form method="post" action="/mpc/agensi/katalog"><Csrf ctx={ctx} /><button class="btn btn-primary" type="submit">Muat katalog agensi ke ruang rasmi</button></form>
            : <p class="muted">Katalog belum dimuatkan (pentadbir MPC sahaja).</p>}
        </Section>
        <form method="get" action="/mpc/agensi" class="form inline"><Field label="Cari agensi" name="q" value={q} /><button class="btn" type="submit">Cari</button></form>
        {!shown.length ? <Empty>Belum ada agensi. Muat katalog atau <a href="/mpc/jemputan">jemput agensi</a>.</Empty> : <div class="tbl-wrap"><table>
          <thead><tr><th>Agensi</th><th>Profil</th><th>Fungsi</th><th>Definisi output</th><th>Perjawatan 2024</th><th>Pengguna / jemputan</th></tr></thead>
          <tbody>{shown.map((o: any) => {
            const ms = mem.filter((m: any) => m.org_id === o.id);
            const canInvite = u.role === 'mpc_admin' && !ms.some((m: any) => m.is_active) && o.jemputan !== 'aktif';
            return <tr><th scope="row">{o.name}<div class="small muted">{o.vot_code ? `${o.vot_code} · ` : ''}{o.code}{o.catalogue_source ? ' · pra-daftar (katalog)' : ''}</div></th>
              <td>{o.profile_status}</td><td>{o.fns}</td>
              <td class="small">{o.cadangan ? <div>{o.cadangan} cadangan sistem</div> : null}{o.disahkan ? <div>{o.disahkan} disahkan agensi / semakan MPC</div> : null}{o.lulus ? <div>{o.lulus} diluluskan</div> : null}{!o.cadangan && !o.disahkan && !o.lulus ? '—' : null}</td>
              <td class="num">{o.approved_posts != null ? num(String(o.approved_posts)) : '—'}</td>
              <td>{ms.map((m: any) => <div>{m.name} ({m.role}) <Badge tone={m.is_active ? 'ok' : 'neutral'}>{m.is_active ? 'Aktif' : 'Tidak aktif'}</Badge>
                {u.role === 'mpc_admin' && m.is_active ? <form method="post" action={`/mpc/akses/${m.id}/nyahaktif`} class="inline"><Csrf ctx={ctx} /><button class="btn btn-sm btn-ghost" type="submit">Tamatkan akses</button></form> : null}</div>)}
                {o.jemputan && !ms.length ? <div class="small">Jemputan: {o.jemputan} · <a href="/mpc/jemputan#senarai">urus</a></div> : null}
                {canInvite ? <details><summary>Jemput penyelaras</summary>
                  <form method="post" action={`/mpc/agensi/${o.id}/jemput`} class="form"><Csrf ctx={ctx} />
                    <Field label="Nama penyelaras" name="coordinator_name" required />
                    <Field label="E-mel penyelaras" name="email" type="email" required />
                    <Field label="E-mel rasmi agensi (makluman)" name="agency_email" type="email" />
                    <button class="btn btn-sm btn-primary" type="submit">Hantar jemputan</button></form></details> : null}</td></tr>;
          })}</tbody>
        </table></div>}
      </Layout>,
    );
  });
  app.post('/mpc/agensi/katalog', async (c) => {
    requireRole(c, 'mpc_admin');
    const r = await loadCatalogue(c.get('db'), actor(c));
    flash(c, 'ok', `Katalog dimuatkan: ${r.created} agensi baharu, ${r.functions} fungsi dan ${r.outputs} calon output (cadangan sistem).${r.skipped ? ` ${r.skipped} agensi sedia ada dilangkau.` : ''}`);
    return c.redirect('/mpc/agensi#katalog');
  });
  app.post('/mpc/agensi/:id/jemput', async (c) => {
    requireRole(c, 'mpc_admin');
    const r = await inviteExistingOrg(c.get('db'), actor(c), c.req.param('id'), { coordinatorName: str(c, 'coordinator_name'), email: str(c, 'email'), agencyEmail: str(c, 'agency_email') || undefined });
    flash(c, 'ok', `Jemputan dihantar kepada ${str(c, 'email')} bagi ${r.org.name}.`);
    return c.redirect('/mpc/agensi');
  });
  app.post('/mpc/akses/:id/nyahaktif', async (c) => {
    requireRole(c, 'mpc_admin');
    const m = await c.get('db').one(`UPDATE memberships SET is_active = false WHERE id = $1 RETURNING *`, [c.req.param('id')]);
    if (!m) throw new AppError(404, 'Akses tidak dijumpai.');
    await c.get('db').query(`DELETE FROM sessions WHERE user_id = $1 AND NOT EXISTS (SELECT 1 FROM memberships WHERE user_id = $1 AND is_active)`, [m.user_id]);
    await audit(c.get('db'), actor(c), 'akses.tamat', { orgId: m.org_id, entityType: 'membership', entityId: m.id });
    flash(c, 'ok', 'Akses ditamatkan.');
    return c.redirect('/mpc/agensi');
  });

  // ---------------- Rujukan berversi ----------------
  app.get('/mpc/rujukan', async (c) => {
    const u = requireRole(c, 'mpc_admin', 'mpc_approver');
    const db = c.get('db');
    const dv = await db.query(`SELECT v.*, (SELECT count(*)::int FROM deflators d WHERE d.version_id = v.id) AS n FROM deflator_versions v ORDER BY created_at`);
    const cv = await db.query(`SELECT v.*, (SELECT count(*)::int FROM cfc_rates d WHERE d.version_id = v.id) AS n FROM cfc_rate_versions v ORDER BY created_at`);
    const cof = await db.query(`SELECT * FROM cofog_versions`);
    const charts = await db.query(`SELECT c.*, (SELECT count(*)::int FROM object_codes o WHERE o.chart_version_id = c.id) AS n FROM chart_versions c`);
    const settings = await db.query(`SELECT * FROM app_settings WHERE key LIKE 'rasmi.%' ORDER BY key`);
    const fedx = await db.query(`SELECT * FROM federal_expenditure ORDER BY year`);
    const vots = await db.query(`SELECT * FROM vot_codes ORDER BY book_year DESC, (regexp_replace(code, '[^0-9]', '', 'g'))::int, code`);
    const ctx = pageCtx(c);
    return c.html(
      <Layout ctx={ctx} title="Rujukan berversi">
        <Crumbs items={[['Ruang MPC', '/mpc'], ['Rujukan berversi', null]]} />
        <h1>Rujukan metodologi berversi</h1>
        <p class="muted">Versi yang diterbitkan tidak boleh ditulis semula (dikuatkuasakan oleh trigger). Perubahan mewujudkan versi baharu; laporan rasmi terdahulu kekal menggunakan petikan hasil masing-masing.</p>
        <Section title="Tetapan lalai ruang rasmi" id="tetapan"><ul>{settings.map((s: any) => <li><code>{s.key}</code> = {s.value}</li>)}</ul></Section>
        <Section title="COFOG dan carta akaun" id="kod"><ul>{cof.map((x: any) => <li>{x.label} — {x.source}</li>)}{charts.map((x: any) => <li>{x.label} ({x.n} kod) — {x.note}</li>)}</ul></Section>
        <Section title="Perbelanjaan mengurus Kerajaan Persekutuan (penyebut liputan)" id="perbelanjaan">
          <div class="tbl-wrap"><table><thead><tr><th>Tahun</th><th class="n">RM juta</th><th>Status</th><th>Sumber</th></tr></thead>
            <tbody>{fedx.map((x: any) => <tr><td>{x.year}</td><td class="n">{Number(x.operating_rm_million).toLocaleString('ms-MY')}</td><td>{x.status}</td><td class="small">{x.source}</td></tr>)}</tbody></table></div>
        </Section>
        <Section title="Vot (Maksud Bekalan/Pembangunan)" id="vot">
          <div class="tbl-wrap"><table><thead><tr><th>Kod</th><th>Kementerian / Jabatan</th><th class="n">Bekalan (RM)</th><th class="n">Pembangunan (RM)</th></tr></thead>
            <tbody>{vots.map((x: any) => <tr><td class="mono">{x.code}</td><td>{x.name}</td><td class="n">{x.supply_rm == null ? '—' : Number(x.supply_rm).toLocaleString('ms-MY')}</td><td class="n">{x.development_rm == null ? '—' : Number(x.development_rm).toLocaleString('ms-MY')}</td></tr>)}</tbody></table></div>
          <p class="muted small">Sumber: buku Anggaran Perbelanjaan Persekutuan {vots[0]?.book_year ?? ''} (Kementerian Kewangan). Tanggungan (T) disenaraikan tanpa amaun.</p>
        </Section>
        <Section title="Versi deflator" id="deflator">
          <ul>{dv.map((v: any) => <li>{v.label} <code>{v.id}</code> · {v.n} nilai · <Badge tone={v.status === 'diterbitkan' ? 'ok' : 'warn'}>{v.status}</Badge>{v.is_illustrative ? <Badge tone="demo">Ilustrasi</Badge> : null}</li>)}</ul>
          {u.role === 'mpc_admin' ? <form method="post" action="/mpc/rujukan/deflator" class="form card"><Csrf ctx={ctx} /><h3>Terbitkan versi deflator baharu</h3>
            <Field label="ID versi" name="id" required placeholder="cth. DEFLATOR-2026-01" /><Field label="Label" name="label" required /><Field label="Sumber" name="source" required />
            <Field label="Nilai (satu baris: komponen,kategori,tahun,indeks)" name="rows" textarea required placeholder={'buruh,*,2022,100\nburuh,*,2023,104.2\nbekalan,*,2022,100\nbekalan,*,2023,103.1\ncfc,*,2022,100\ncfc,*,2023,102.5'} />
            <label class="check"><input type="checkbox" name="apply" value="ya" /> Jadikan lalai bagi ruang rasmi dan semua agensi rasmi</label>
            <button class="btn btn-primary" type="submit">Terbitkan</button></form> : null}
        </Section>
        <Section title="Versi kadar CFC" id="cfc">
          <ul>{cv.map((v: any) => <li>{v.label} <code>{v.id}</code> · {v.n} kadar · <Badge tone={v.status === 'diterbitkan' ? 'ok' : 'warn'}>{v.status}</Badge>{v.is_illustrative ? <Badge tone="demo">Ilustrasi</Badge> : null}</li>)}</ul>
          {u.role === 'mpc_admin' ? <form method="post" action="/mpc/rujukan/cfc" class="form card"><Csrf ctx={ctx} /><h3>Terbitkan versi kadar CFC baharu</h3>
            <Field label="ID versi" name="id" required /><Field label="Label" name="label" required /><Field label="Sumber" name="source" required />
            <Field label="Kadar (satu baris: kelas,tahun,unit,kos_penggantian_seunit,hayat_guna)" name="rows" textarea required placeholder={'ict,2022,unit,5000,5\nkenderaan,2022,unit,100000,10\nbangunan,2022,m2,3000,50'} />
            <label class="check"><input type="checkbox" name="apply" value="ya" /> Jadikan lalai bagi ruang rasmi dan semua agensi rasmi</label>
            <button class="btn btn-primary" type="submit">Terbitkan</button></form> : null}
        </Section>
      </Layout>,
    );
  });
  app.post('/mpc/rujukan/deflator', async (c) => {
    requireRole(c, 'mpc_admin');
    const id = str(c, 'id'); const rows = str(c, 'rows').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => l.split(',').map((x) => x.trim()));
    if (!/^[A-Z0-9-]{4,60}$/.test(id)) throw new AppError(400, 'ID versi mesti huruf besar, nombor atau sengkang.');
    await c.get('db').tx(async (t) => {
      await t.query(`INSERT INTO deflator_versions(id, label, base_year, status, source) VALUES ($1,$2,2022,'draf',$3)`, [id, str(c, 'label'), str(c, 'source')]);
      for (const r of rows) {
        if (r.length !== 4 || !['buruh', 'bekalan', 'cfc'].includes(r[0]) || !/^\d{4}$/.test(r[2]) || !(Number(r[3]) > 0)) throw new AppError(400, `Baris tidak sah: ${r.join(',')}`);
        await t.query(`INSERT INTO deflators(version_id, component, category, year, index_value, source) VALUES ($1,$2,$3,$4,$5,$6)`, [id, r[0], r[1] || '*', Number(r[2]), r[3], str(c, 'source')]);
      }
      await t.query(`UPDATE deflator_versions SET status = 'diterbitkan' WHERE id = $1`, [id]);
      if (str(c, 'apply') === 'ya') {
        await t.query(`INSERT INTO app_settings(key, value) VALUES ('rasmi.deflator_version', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, [id]);
        await t.query(`UPDATE organisations SET deflator_version_id = $1 WHERE space = 'rasmi'`, [id]);
      }
      await audit(t, actor(c), 'rujukan.deflator_terbit', { entityType: 'deflator_version', entityId: id, detail: { rows: rows.length, apply: str(c, 'apply') === 'ya' } });
    });
    flash(c, 'ok', `Versi deflator ${id} diterbitkan.`);
    return c.redirect('/mpc/rujukan');
  });
  app.post('/mpc/rujukan/cfc', async (c) => {
    requireRole(c, 'mpc_admin');
    const id = str(c, 'id'); const rows = str(c, 'rows').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => l.split(',').map((x) => x.trim()));
    if (!/^[A-Z0-9-]{4,60}$/.test(id)) throw new AppError(400, 'ID versi mesti huruf besar, nombor atau sengkang.');
    await c.get('db').tx(async (t) => {
      await t.query(`INSERT INTO cfc_rate_versions(id, label, status, source) VALUES ($1,$2,'draf',$3)`, [id, str(c, 'label'), str(c, 'source')]);
      for (const r of rows) {
        if (r.length !== 5 || !/^\d{4}$/.test(r[1]) || !['unit', 'm2'].includes(r[2]) || !(Number(r[3]) >= 0) || !(Number(r[4]) > 0)) throw new AppError(400, `Baris tidak sah: ${r.join(',')}`);
        await t.query(`INSERT INTO cfc_rates(version_id, asset_class, year, unit, replacement_cost_per_unit, useful_life_years, price_basis, source) VALUES ($1,$2,$3,$4,$5,$6,'semasa',$7)`, [id, r[0], Number(r[1]), r[2], r[3], r[4], str(c, 'source')]);
      }
      await t.query(`UPDATE cfc_rate_versions SET status = 'diterbitkan' WHERE id = $1`, [id]);
      if (str(c, 'apply') === 'ya') {
        await t.query(`INSERT INTO app_settings(key, value) VALUES ('rasmi.cfc_rate_version', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, [id]);
        await t.query(`UPDATE organisations SET cfc_rate_version_id = $1 WHERE space = 'rasmi'`, [id]);
      }
      await audit(t, actor(c), 'rujukan.cfc_terbit', { entityType: 'cfc_rate_version', entityId: id, detail: { rows: rows.length } });
    });
    flash(c, 'ok', `Versi kadar CFC ${id} diterbitkan.`);
    return c.redirect('/mpc/rujukan');
  });

  // ---------------- Log audit ----------------
  app.get('/mpc/audit', async (c) => {
    requireRole(c, 'mpc_admin', 'mpc_approver');
    const rows = await c.get('db').query(`SELECT a.*, o.name AS org_name FROM audit_log a LEFT JOIN organisations o ON o.id = a.org_id ORDER BY a.id DESC LIMIT 300`);
    return c.html(
      <Layout ctx={pageCtx(c)} title="Log audit">
        <Crumbs items={[['Ruang MPC', '/mpc'], ['Log audit', null]]} />
        <h1>Log audit (300 terkini)</h1>
        <p class="muted small">Log audit hanya boleh ditambah (dikuatkuasakan oleh trigger pangkalan data).</p>
        <div class="tbl-wrap"><table><thead><tr><th>Masa</th><th>Pelaku</th><th>Tindakan</th><th>Agensi</th><th>Entiti</th><th>Butiran</th></tr></thead>
          <tbody>{rows.map((r: any) => <tr><td class="small">{dt(r.at)}</td><td class="small">{r.actor_label}</td><td><code>{r.action}</code></td><td class="small">{r.org_name ?? '—'}{r.space ? ` (${r.space})` : ''}</td><td class="small">{r.entity_type} {r.entity_id?.slice(0, 8)}</td><td class="small mono">{JSON.stringify(r.detail).slice(0, 160)}</td></tr>)}</tbody></table></div>
      </Layout>,
    );
  });

  app.post('/mpc/demo/tetap-semula', async (c) => {
    requireRole(c, 'mpc_admin');
    const db = c.get('db');
    await resetSpace(db, 'demo'); await resetSpace(db, 'ujian');
    await seedDemoData(db);
    await seedDataset(db, buildClinicDataset(), { simulateApprovals: false });
    await audit(db, actor(c), 'demo.tetap_semula', { detail: { spaces: ['demo', 'ujian'] } });
    flash(c, 'ok', 'Data demo dan ruang ujian ditetapkan semula. Data rasmi tidak disentuh.');
    return c.redirect('/mpc');
  });
}
