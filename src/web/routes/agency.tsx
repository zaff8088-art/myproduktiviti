/** @jsxImportSource hono/jsx */
// Ruang agensi: profil, fungsi, cadangan AI, definisi output, Atkinson, kuantiti, penghantaran tahunan, laporan dan pindaan.
import type { Hono } from 'hono';
import { type Env, type C, pageCtx, str, body, requireRole, requireOrgAccess, currentAgencyId, flash, actor, isMpc } from '../context.js';
import { Layout, Csrf, Field, Select, Badge, Section, Empty, Crumbs, statusTone } from '../ui.js';
import { AppError } from '../../db/index.js';
import { audit } from '../../services/audit.js';
import { generateSuggestion } from '../../services/ai.js';
import { acceptSuggestionItem, createManualOutput, updateDefinition, transitionDefinition, newDefinitionVersion, saveAtkinson, saveQuantity } from '../../services/definitions.js';
import { submitAnnual, requestAmendment } from '../../services/approvals.js';
import { storeEvidence, readEvidence } from '../../services/files.js';
import { computeLiveScope } from '../../services/measures.js';
import { COFOG, ATKINSON_CRITERIA } from '../../seed/reference.js';
import { config } from '../../config.js';
import { dt, num, rm, idx, DEF_STATUS_LABEL, VALUE_STATUS_LABEL, ATK_STATUS_LABEL, MEASURE_LABEL } from '../format.js';
import { STATUS_TEXT } from '../../engine/measure.js';

const years = () => { const out: number[] = []; for (let y = config.firstYear; y <= config.reportingYearMax; y++) out.push(y); return out; };
const cofogOptions: [string, string][] = [['', '— Pilih kod COFOG —'], ...COFOG.map(([c, n]) => [c, `${c} ${n}`] as [string, string])];

async function requireCoordinator(c: C, orgId: string) {
  const u = requireRole(c, 'agency_officer');
  const m = u.orgs.find((o) => o.id === orgId);
  if (!m || m.role !== 'penyelaras') throw new AppError(403, 'Tindakan ini memerlukan penyelaras agensi (pengguna berkuasa).');
}

export function mountAgency(app: Hono<Env>) {
  // ---------------- Laman agensi: tindakan mengikut keadaan sebenar ----------------
  app.get('/agensi', async (c) => {
    const orgId = currentAgencyId(c);
    const db = c.get('db');
    const org = await requireOrgAccess(c, orgId, 'baca');
    if (org.profile_status === 'belum_didaftar') { flash(c, 'info', org.catalogue_source ? 'Selamat datang. Fungsi dan calon output agensi telah dicadangkan daripada buku Anggaran Perbelanjaan Persekutuan 2024. Langkah pertama: sahkan profil agensi, kemudian semak cadangan.' : 'Selamat datang. Langkah pertama: daftar profil agensi.'); return c.redirect('/agensi/profil'); }
    const u = c.get('user')!;
    const fns = await db.query(`SELECT * FROM agency_functions WHERE org_id = $1 ORDER BY sort_order, created_at`, [orgId]);
    const defs = await db.query(`SELECT DISTINCT ON (d.output_id) d.*, o.function_id FROM output_definitions d JOIN outputs o ON o.id = d.output_id WHERE d.org_id = $1 ORDER BY d.output_id, d.version_no DESC`, [orgId]);
    const drafts = defs.filter((d: any) => ['cadangan_sistem', 'semakan_agensi', 'dikembalikan', 'disahkan_agensi'].includes(d.status));
    const decisions = await db.query(`
      SELECT 'definisi' AS kind, d.name AS label, d.status, d.decided_at AS at, d.decision_reason AS reason FROM output_definitions d WHERE d.org_id = $1 AND d.decided_at IS NOT NULL AND NOT d.is_simulated
      UNION ALL SELECT 'data_tahunan', f.name || ' · ' || a.year, a.status, a.decided_at, a.reason FROM annual_approvals a JOIN agency_functions f ON f.id = a.function_id WHERE a.org_id = $1 AND a.decided_at IS NOT NULL
      UNION ALL SELECT 'pindaan', a.entity_type || ' · ' || a.year, a.status, a.decided_at, a.decision_reason FROM amendments a WHERE a.org_id = $1 AND a.decided_at IS NOT NULL
      ORDER BY at DESC LIMIT 8`, [orgId]);
    const pending = await db.query(`SELECT 'definisi' AS kind, name AS label FROM output_definitions WHERE org_id = $1 AND status = 'semakan_mpc' UNION ALL SELECT 'data_tahunan', f.name || ' · ' || a.year FROM annual_approvals a JOIN agency_functions f ON f.id = a.function_id WHERE a.org_id = $1 AND a.status = 'semakan_mpc'`, [orgId]);
    const qCount = await db.one<{ n: number }>(`SELECT count(*)::int AS n FROM quantities WHERE org_id = $1 AND is_current`, [orgId]);
    const fCount = await db.one<{ n: number }>(`SELECT count(*)::int AS n FROM financial_records WHERE org_id = $1 AND is_current`, [orgId]);
    const newDecisions = decisions.filter((x: any) => x.at && (!u || true));
    const actions: [string, string, string][] = [];
    if (!fns.length) actions.push(['/agensi/profil', 'Daftar fungsi agensi', 'Tambah sekurang-kurangnya satu fungsi rasmi.']);
    if (fns.length && !defs.length) actions.push([`/agensi/fungsi/${fns[0].id}`, 'Jana cadangan AI', 'Cadangkan kod COFOG dan calon output daripada penerangan fungsi.']);
    if (drafts.length) actions.push([`/agensi/output/${drafts[0].output_id}`, `Sambung draf (${drafts.length})`, 'Definisi output yang belum dihantar kepada MPC.']);
    if (newDecisions.length) actions.push(['#keputusan', `Semak keputusan MPC (${newDecisions.length})`, 'Keputusan terkini bagi definisi, data tahunan dan pindaan.']);
    if (defs.length && !qCount?.n) actions.push([`/agensi/output/${defs[0].output_id}#kuantiti`, 'Isi kuantiti output', 'Kuantiti boleh diisi mulai 2022 walaupun definisi belum diluluskan.']);
    if (fns.length && !fCount?.n) actions.push(['/agensi/kewangan', 'Isi data kewangan', 'Rekod mengikut PTJ → Vot → kod objek (buku Anggaran Perbelanjaan Persekutuan), secara manual atau import CSV/XLSX.']);
    const wCount = await db.one<{ n: number }>(`SELECT count(*)::int AS n FROM workforce WHERE org_id = $1`, [orgId]);
    const seedDrafts = defs.filter((d: any) => d.status === 'cadangan_sistem' && d.source === 'seed').length;
    if (org.catalogue_source && seedDrafts) actions.unshift(['/agensi/katalog', `Semak cadangan daripada buku Anggaran (${seedDrafts})`, `${fns.length} fungsi dan ${seedDrafts} calon output dicadangkan daripada buku Anggaran Perbelanjaan Persekutuan 2024. Sahkan, ubah atau tolak.`]);
    if (fns.length && fCount?.n && !wCount?.n) actions.push(['/agensi/pekerja', 'Isi bilangan pekerja', 'Input buruh diukur melalui bilangan pekerja setara sepenuh masa bagi setiap fungsi.']);
    return c.html(
      <Layout ctx={pageCtx(c)} title="Ruang agensi">
        <h1>{org.name}</h1>
        <p class="muted">Ruang agensi · {u.orgs.find((o) => o.id === orgId)?.role === 'penyelaras' ? 'Penyelaras' : 'Pegawai'}</p>
        <div class="choices">{actions.length ? actions.map(([href, t, s]) => <a class="choice" href={href}><strong>{t}</strong><span>{s}</span></a>) : <a class="choice" href="/agensi/pengukuran"><strong>Lihat pengukuran draf</strong><span>Semua langkah asas telah dimulakan.</span></a>}</div>
        <nav class="subnav" aria-label="Langkah agensi"><ul>
          <li><a href="/agensi/profil">1. Profil & fungsi</a></li><li><a href="/agensi/kewangan">2. Kewangan</a></li><li><a href="/agensi/pekerja">2a. Bilangan pekerja</a></li><li><a href="/agensi/aset">2b. Aset & CFC</a></li><li><a href="/agensi/kualiti">2c. Data kualiti</a></li>
          <li><a href="/agensi/pengukuran">3. Pengukuran draf</a></li><li><a href="/agensi/hantar">Hantar data tahunan</a></li><li><a href="/laporan">Laporan rasmi</a></li><li><a href="/agensi/import">Import</a></li>{org.catalogue_source ? <li><a href="/agensi/katalog">Rujukan buku Anggaran</a></li> : null}
        </ul></nav>
        <Section title="Fungsi dan output" id="fungsi">
          {!fns.length ? <Empty>Belum ada fungsi. <a href="/agensi/profil">Tambah fungsi</a>.</Empty> :
            <div class="tbl-wrap"><table><thead><tr><th>Fungsi</th><th>COFOG</th><th>Output</th></tr></thead>
              <tbody>{fns.map((f: any) => <tr><th scope="row"><a href={`/agensi/fungsi/${f.id}`}>{f.name}</a></th><td>{f.cofog_code ?? '—'}</td>
                <td>{defs.filter((d: any) => d.function_id === f.id).map((d: any) => <div><a href={`/agensi/output/${d.output_id}`}>{d.name}</a> <Badge tone={statusTone(d.status)}>{DEF_STATUS_LABEL[d.status]}</Badge></div>)}</td></tr>)}</tbody></table></div>}
        </Section>
        {pending.length ? <Section title="Menunggu semakan MPC" id="menunggu"><ul>{pending.map((p: any) => <li><Badge tone="info">Semakan MPC</Badge> {p.kind === 'definisi' ? 'Definisi' : 'Data tahunan'}: {p.label}</li>)}</ul></Section> : null}
        <Section title="Keputusan MPC terkini" id="keputusan">
          {!decisions.length ? <Empty>Belum ada keputusan.</Empty> : <ul class="list">{decisions.map((x: any) => <li><Badge tone={statusTone(x.status)}>{DEF_STATUS_LABEL[x.status] ?? x.status}</Badge> {x.kind === 'definisi' ? 'Definisi' : x.kind === 'pindaan' ? 'Pindaan' : 'Data tahunan'}: {x.label} <span class="muted small">· {dt(x.at)}{x.reason ? ` · ${x.reason}` : ''}</span></li>)}</ul>}
        </Section>
      </Layout>,
    );
  });

  // ---------------- Profil organisasi dan fungsi ----------------
  app.get('/agensi/profil', async (c) => {
    const orgId = currentAgencyId(c); const db = c.get('db');
    const org = await requireOrgAccess(c, orgId, 'baca');
    const fns = await db.query(`SELECT f.*, (SELECT string_agg(name, '; ') FROM services s WHERE s.function_id = f.id) AS services FROM agency_functions f WHERE org_id = $1 ORDER BY sort_order, created_at`, [orgId]);
    const ctx = pageCtx(c);
    return c.html(
      <Layout ctx={ctx} title="Daftar profil agensi">
        <Crumbs items={[['Ruang agensi', '/agensi'], ['Profil & fungsi', null]]} />
        <h1>{org.profile_status === 'belum_didaftar' ? 'Daftar profil agensi' : 'Profil agensi'}</h1>
        <Section title="Profil organisasi" id="profil">
          <form method="post" action="/agensi/profil" class="form">
            <Csrf ctx={ctx} /><input type="hidden" name="row_version" value={String(org.row_version)} />
            <Field label="Nama organisasi" name="name" value={org.name} required />
            <Field label="Visi" name="vision" value={org.vision} textarea />
            <Field label="Objektif" name="objectives" value={org.objectives} textarea />
            <Field label="Mandat / fungsi rasmi" name="mandate" value={org.mandate} textarea hint="Contoh: akta, perintah atau arahan yang memberi mandat." />
            <div class="actions"><button class="btn" name="tindakan" value="draf" type="submit">Simpan draf</button><button class="btn btn-primary" name="tindakan" value="lengkap" type="submit">Simpan profil</button></div>
          </form>
        </Section>
        <Section title="Fungsi rasmi" id="fungsi">
          {fns.length ? <div class="tbl-wrap"><table><thead><tr><th>Fungsi</th><th>Penerima</th><th>Perkhidmatan</th><th>COFOG</th></tr></thead>
            <tbody>{fns.map((f: any) => <tr><th scope="row"><a href={`/agensi/fungsi/${f.id}`}>{f.name}</a></th><td>{f.beneficiaries}</td><td>{f.services ?? '—'}</td><td>{f.cofog_code ?? 'Belum'}</td></tr>)}</tbody></table></div> : <Empty>Belum ada fungsi.</Empty>}
          <h3>Tambah fungsi</h3>
          <form method="post" action="/agensi/fungsi" class="form grid2">
            <Csrf ctx={ctx} />
            <Field label="Nama fungsi" name="name" required />
            <Field label="Penerima perkhidmatan" name="beneficiaries" />
            <Field label="Penerangan (bahasa agensi sendiri)" name="description" textarea required hint="Terangkan perkhidmatan yang disampaikan, kepada siapa, dan bagaimana ia direkodkan." />
            <Field label="Tujuan / objektif fungsi" name="objective" textarea />
            <Field label="Mandat fungsi" name="mandate" textarea />
            <Field label="Sumber rekod operasi" name="record_sources" textarea hint="Contoh: sistem permohonan dalam talian, daftar insiden." />
            <Field label="Perkhidmatan (satu setiap baris)" name="services" textarea />
            <div><button class="btn btn-primary" type="submit">Tambah fungsi</button></div>
          </form>
        </Section>
      </Layout>,
    );
  });
  app.post('/agensi/profil', async (c) => {
    const orgId = currentAgencyId(c); await requireOrgAccess(c, orgId, 'tulis');
    const status = str(c, 'tindakan') === 'lengkap' ? 'lengkap' : 'draf';
    const r = await c.get('db').one(`UPDATE organisations SET name = $2, vision = $3, objectives = $4, mandate = $5, profile_status = $6, row_version = row_version + 1, updated_at = now() WHERE id = $1 AND row_version = $7 RETURNING id`,
      [orgId, str(c, 'name'), str(c, 'vision'), str(c, 'objectives'), str(c, 'mandate'), status, Number(str(c, 'row_version'))]);
    if (!r) throw new AppError(409, 'Profil telah dikemas kini oleh pengguna lain. Muat semula halaman.', 'SERENTAK');
    await audit(c.get('db'), actor(c), 'profil.simpan', { orgId, detail: { status } });
    flash(c, 'ok', status === 'lengkap' ? 'Profil disimpan.' : 'Draf profil disimpan.');
    return c.redirect('/agensi/profil');
  });
  app.post('/agensi/fungsi', async (c) => {
    const orgId = currentAgencyId(c); await requireOrgAccess(c, orgId, 'tulis');
    if (!str(c, 'name')) throw new AppError(400, 'Nama fungsi wajib diisi.');
    const db = c.get('db');
    const id = await db.tx(async (t) => {
      const n = await t.one<{ n: number }>(`SELECT count(*)::int AS n FROM agency_functions WHERE org_id = $1`, [orgId]);
      const f = await t.one(`INSERT INTO agency_functions(org_id, name, description, objective, mandate, beneficiaries, record_sources, sort_order) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
        [orgId, str(c, 'name'), str(c, 'description'), str(c, 'objective'), str(c, 'mandate'), str(c, 'beneficiaries'), str(c, 'record_sources'), (n?.n ?? 0) + 1]);
      for (const s of str(c, 'services').split(/\r?\n/).map((x) => x.trim()).filter(Boolean)) await t.query(`INSERT INTO services(org_id, function_id, name, recipients) VALUES ($1,$2,$3,$4)`, [orgId, f.id, s, str(c, 'beneficiaries')]);
      await t.query(`UPDATE organisations SET profile_status = CASE WHEN profile_status = 'belum_didaftar' THEN 'draf' ELSE profile_status END WHERE id = $1`, [orgId]);
      await audit(t, actor(c), 'fungsi.cipta', { orgId, entityType: 'function', entityId: f.id });
      return f.id;
    });
    flash(c, 'ok', 'Fungsi ditambah. Jana cadangan AI untuk mencadangkan kod COFOG dan output.');
    return c.redirect(`/agensi/fungsi/${id}`);
  });

  // ---------------- Fungsi: cadangan AI ----------------
  app.get('/agensi/fungsi/:id', async (c) => {
    const db = c.get('db');
    const fn = await db.one(`SELECT * FROM agency_functions WHERE id = $1`, [c.req.param('id')]);
    if (!fn) throw new AppError(404, 'Fungsi tidak dijumpai.');
    const org = await requireOrgAccess(c, fn.org_id, 'baca');
    const canWrite = c.get('user')?.orgs.some((o) => o.id === fn.org_id) ?? false;
    const services = await db.query(`SELECT * FROM services WHERE function_id = $1 ORDER BY created_at`, [fn.id]);
    const sugg = await db.query(`SELECT * FROM ai_suggestions WHERE function_id = $1 ORDER BY updated_at DESC LIMIT 3`, [fn.id]);
    const outs = await db.query(`SELECT o.*, d.status, d.measure_type, d.measure_role, d.cofog_code AS dcofog FROM outputs o JOIN LATERAL (SELECT * FROM output_definitions x WHERE x.output_id = o.id ORDER BY version_no DESC LIMIT 1) d ON true WHERE o.function_id = $1 ORDER BY o.created_at`, [fn.id]);
    const ctx = pageCtx(c);
    const latest = sugg[0];
    return c.html(
      <Layout ctx={ctx} title={fn.name}>
        <Crumbs items={[['Ruang agensi', '/agensi'], ['Profil & fungsi', '/agensi/profil'], [fn.name, null]]} />
        <h1>{fn.name}</h1>
        <p class="muted">{org.name} · COFOG fungsi: {fn.cofog_code ?? 'belum ditetapkan'}</p>
        <Section title="Penerangan fungsi" id="penerangan">
          <form method="post" action={`/agensi/fungsi/${fn.id}`} class="form grid2">
            <Csrf ctx={ctx} /><input type="hidden" name="row_version" value={String(fn.row_version)} />
            <Field label="Nama fungsi" name="name" value={fn.name} required />
            <Select label="Kod COFOG fungsi" name="cofog_code" value={fn.cofog_code ?? ''} options={cofogOptions} hint="Disemak terhadap jadual COFOG berversi." />
            <Field label="Penerangan" name="description" value={fn.description} textarea />
            <Field label="Tujuan" name="objective" value={fn.objective} textarea />
            <Field label="Penerima" name="beneficiaries" value={fn.beneficiaries} />
            <Field label="Sumber rekod operasi" name="record_sources" value={fn.record_sources} textarea />
            <div class="field"><span class="label">Perkhidmatan</span><ul>{services.map((s: any) => <li>{s.name}</li>)}</ul></div>
            {canWrite ? <div><button class="btn" type="submit">Simpan penerangan</button></div> : null}
          </form>
        </Section>
        <Section title="Cadangan pintar melalui AI" id="ai" actions={canWrite ? <form method="post" action={`/agensi/fungsi/${fn.id}/ai`} class="inline"><Csrf ctx={ctx} /><button class="btn btn-primary" type="submit">Jana cadangan AI</button></form> : null}>
          <p class="muted small">Model hanya mencadangkan. Kod COFOG disemak terhadap jadual {COFOG[0] ? 'COFOG-1999-UN' : ''}; rujukan definisi diambil daripada jadual rujukan, bukan daripada model. Hanya profil fungsi dihantar — tiada lejar, lampiran atau data peribadi. Adapter: {config.aiAdapter === 'ujian' ? 'Respons ujian AI (deterministik) — bukan model sebenar' : config.anthropicModel}.</p>
          {!latest ? <Empty>Belum ada cadangan. Tekan “Jana cadangan AI”.</Empty> : <SuggestionView s={latest} fnId={fn.id} ctx={ctx} canWrite={canWrite} outs={outs} />}
        </Section>
        <Section title="Calon output" id="output">
          {!outs.length ? <Empty>Belum ada calon output.</Empty> : <div class="tbl-wrap"><table><thead><tr><th>Output</th><th>COFOG</th><th>Ukuran</th><th>Status definisi</th></tr></thead>
            <tbody>{outs.map((o: any) => <tr><th scope="row"><a href={`/agensi/output/${o.id}`}>{o.name}</a><div class="muted small">{o.code}</div></th><td>{o.dcofog}</td><td>{MEASURE_LABEL[o.measure_type]} · {o.measure_role}</td><td><Badge tone={statusTone(o.status)}>{DEF_STATUS_LABEL[o.status]}</Badge></td></tr>)}</tbody></table></div>}
          {canWrite ? <details><summary>Tambah calon output secara manual</summary>
            <form method="post" action={`/agensi/fungsi/${fn.id}/output`} class="form grid2"><Csrf ctx={ctx} />
              <Field label="Nama output" name="name" required /><Field label="Unit" name="unit" required />
              <Field label="Penerima" name="recipient" /><Field label="Titik siap" name="completion_point" />
              <Field label="Kaedah mengelakkan pendua" name="dedup_method" /><Field label="Sumber rekod" name="record_source" />
              <Select label="Jenis ukuran" name="measure_type" options={[['langsung', 'Langsung'], ['proksi', 'Proksi'], ['belum_dapat_diukur', 'Belum dapat diukur']]} />
              <Select label="Peranan" name="measure_role" options={[['utama', 'Ukuran utama indeks'], ['sokongan', 'Ukuran sokongan']]} />
              <Select label="Kod COFOG" name="cofog_code" value={fn.cofog_code ?? ''} options={cofogOptions} />
              <div><button class="btn" type="submit">Tambah</button></div></form></details> : null}
        </Section>
      </Layout>,
    );
  });
  app.post('/agensi/fungsi/:id', async (c) => {
    const db = c.get('db');
    const fn = await db.one(`SELECT * FROM agency_functions WHERE id = $1`, [c.req.param('id')]);
    if (!fn) throw new AppError(404, 'Fungsi tidak dijumpai.');
    await requireOrgAccess(c, fn.org_id, 'tulis');
    const code = str(c, 'cofog_code') || null;
    if (code && !COFOG.some(([x]) => x === code)) throw new AppError(400, 'Kod COFOG tidak sah.');
    const r = await db.one(`UPDATE agency_functions SET name=$2, description=$3, objective=$4, beneficiaries=$5, record_sources=$6, cofog_version_id = $7, cofog_code=$8, row_version = row_version + 1 WHERE id = $1 AND row_version = $9 RETURNING id`,
      [fn.id, str(c, 'name'), str(c, 'description'), str(c, 'objective'), str(c, 'beneficiaries'), str(c, 'record_sources'), code ? 'COFOG-1999-UN' : null, code, Number(str(c, 'row_version'))]);
    if (!r) throw new AppError(409, 'Fungsi telah dikemas kini oleh pengguna lain. Muat semula halaman.', 'SERENTAK');
    await audit(db, actor(c), 'fungsi.kemas_kini', { orgId: fn.org_id, entityType: 'function', entityId: fn.id });
    flash(c, 'ok', 'Penerangan fungsi disimpan.');
    return c.redirect(`/agensi/fungsi/${fn.id}`);
  });
  app.post('/agensi/fungsi/:id/ai', async (c) => {
    const db = c.get('db');
    const fn = await db.one(`SELECT * FROM agency_functions WHERE id = $1`, [c.req.param('id')]);
    if (!fn) throw new AppError(404, 'Fungsi tidak dijumpai.');
    await requireOrgAccess(c, fn.org_id, 'tulis');
    const r = await generateSuggestion(db, actor(c), fn.org_id, fn.id);
    flash(c, r.status === 'berjaya' ? 'ok' : 'ralat', r.status === 'berjaya' ? 'Cadangan AI dijana. Semak setiap cadangan sebelum menerima.' : `Cadangan AI gagal: ${r.error}. Draf anda dikekalkan; cuba semula.`);
    return c.redirect(`/agensi/fungsi/${fn.id}#ai`);
  });
  app.post('/agensi/fungsi/:id/ai/:sid/terima/:i', async (c) => {
    const db = c.get('db');
    const fn = await db.one(`SELECT * FROM agency_functions WHERE id = $1`, [c.req.param('id')]);
    if (!fn) throw new AppError(404, 'Fungsi tidak dijumpai.');
    await requireOrgAccess(c, fn.org_id, 'tulis');
    const outId = await acceptSuggestionItem(db, actor(c), fn.org_id, c.req.param('sid'), Number(c.req.param('i')));
    flash(c, 'ok', 'Calon output diwujudkan daripada cadangan (status: Cadangan sistem). Semak dan sahkan definisi.');
    return c.redirect(`/agensi/output/${outId}`);
  });
  app.post('/agensi/fungsi/:id/output', async (c) => {
    const db = c.get('db');
    const fn = await db.one(`SELECT * FROM agency_functions WHERE id = $1`, [c.req.param('id')]);
    if (!fn) throw new AppError(404, 'Fungsi tidak dijumpai.');
    await requireOrgAccess(c, fn.org_id, 'tulis');
    const b = body(c);
    const id = await createManualOutput(db, actor(c), fn.org_id, fn.id, Object.fromEntries(Object.entries(b).map(([k, v]) => [k, String(v)])));
    return c.redirect(`/agensi/output/${id}`);
  });

  // ---------------- Output: definisi, Atkinson, kuantiti ----------------
  app.get('/agensi/output/:id', async (c) => {
    const db = c.get('db');
    const out = await db.one(`SELECT o.*, f.name AS fn_name FROM outputs o JOIN agency_functions f ON f.id = o.function_id WHERE o.id = $1`, [c.req.param('id')]);
    if (!out) throw new AppError(404, 'Output tidak dijumpai.');
    const org = await requireOrgAccess(c, out.org_id, 'baca');
    const canWrite = c.get('user')?.role === 'agency_officer' && c.get('user')!.orgs.some((o) => o.id === out.org_id);
    const defs = await db.query(`SELECT d.*, u.name AS verifier, m.name AS decider FROM output_definitions d LEFT JOIN users u ON u.id = d.agency_verified_by LEFT JOIN users m ON m.id = d.decided_by WHERE d.output_id = $1 ORDER BY version_no DESC`, [out.id]);
    const def = defs[0];
    const atk = await db.query(`SELECT * FROM atkinson_assessments WHERE definition_id = $1 ORDER BY criterion`, [def.id]);
    const qs = await db.query(`SELECT q.*, d.version_no, u.name AS officer FROM quantities q JOIN output_definitions d ON d.id = q.definition_id LEFT JOIN users u ON u.id = q.officer_id WHERE q.output_id = $1 AND q.is_current`, [out.id]);
    const files = await db.query(`SELECT * FROM evidence_files WHERE entity_type = 'definisi' AND entity_id = $1 ORDER BY created_at`, [def.id]);
    const amends = await db.query(`SELECT * FROM amendments WHERE entity_type = 'kuantiti' AND entity_id IN (SELECT id FROM quantities WHERE output_id = $1) ORDER BY requested_at DESC`, [out.id]);
    const ctx = pageCtx(c);
    const editable = canWrite && !def.is_locked && !['semakan_mpc', 'ditolak'].includes(def.status);
    return c.html(
      <Layout ctx={ctx} title={out.name} demo={org.space === 'demo' ? 'Data demonstrasi — Agensi XYZ' : null}>
        <Crumbs items={[['Ruang agensi', '/agensi'], [out.fn_name, `/agensi/fungsi/${out.function_id}`], [out.name, null]]} />
        <h1>{out.name}</h1>
        <div class="status-row"><Badge tone={statusTone(def.status)}>{DEF_STATUS_LABEL[def.status]}</Badge> <span class="muted">Definisi versi {def.version_no}{def.is_locked ? ' · 🔒 dikunci' : ''} · {out.code}</span></div>
        <ol class="flow" aria-label="Aliran definisi">{['cadangan_sistem', 'semakan_agensi', 'disahkan_agensi', 'semakan_mpc', 'diluluskan'].map((s) => <li aria-current={def.status === s ? 'step' : undefined} class={def.status === s ? 'on' : ''}>{DEF_STATUS_LABEL[s]}</li>)}</ol>
        {def.decision_reason && def.status !== 'diluluskan' ? <div class="flash flash-info">ℹ Keputusan MPC: {def.decision_reason}</div> : null}
        <Section title="Definisi output" id="definisi">
          <form method="post" action={`/agensi/definisi/${def.id}`} class="form grid2">
            <Csrf ctx={ctx} /><input type="hidden" name="row_version" value={String(def.row_version)} />
            <Field label="Nama output" name="name" value={def.name} required readonly={!editable} />
            <Field label="Unit" name="unit" value={def.unit} required readonly={!editable} />
            <Field label="Penerima" name="recipient" value={def.recipient} readonly={!editable} />
            <Field label="Titik siap" name="completion_point" value={def.completion_point} readonly={!editable} hint="Contoh: permohonan diterima / keputusan dibuat / keputusan dimaklumkan." />
            <Field label="Tempoh" name="period" value={def.period} readonly={!editable} />
            <Field label="Kaedah mengelakkan pendua" name="dedup_method" value={def.dedup_method} readonly={!editable} />
            <Field label="Sumber rekod" name="record_source" value={def.record_source} readonly={!editable} />
            <Field label="Cara memeriksa kualiti" name="quality_check" value={def.quality_check} readonly={!editable} />
            <Select label="Jenis ukuran" name="measure_type" value={def.measure_type} options={[['langsung', 'Langsung'], ['proksi', 'Proksi'], ['belum_dapat_diukur', 'Belum dapat diukur']]} />
            <Select label="Peranan" name="measure_role" value={def.measure_role} options={[['utama', 'Ukuran utama indeks'], ['sokongan', 'Ukuran sokongan']]} />
            <Select label="Kod COFOG" name="cofog_code" value={def.cofog_code ?? ''} options={cofogOptions} />
            <Field label="Catatan kebolehbandingan" name="comparability_note" value={def.comparability_note} readonly={!editable} hint="Wajib dinyatakan jika unit, skop atau peraturan kiraan berubah." />
            {editable ? <div><button class="btn" type="submit">Simpan definisi</button></div> : null}
          </form>
          <div class="actions">
            {canWrite && ['cadangan_sistem', 'semakan_agensi', 'dikembalikan'].includes(def.status) ? <form method="post" action={`/agensi/definisi/${def.id}/sahkan`} class="inline"><Csrf ctx={ctx} /><button class="btn btn-primary" type="submit">Sahkan definisi (agensi)</button></form> : null}
            {canWrite && def.status === 'disahkan_agensi' ? <form method="post" action={`/agensi/definisi/${def.id}/hantar`} class="inline"><Csrf ctx={ctx} /><button class="btn btn-primary" type="submit">Hantar ke MPC</button></form> : null}
            {canWrite && def.status === 'diluluskan' ? <form method="post" action={`/agensi/output/${out.id}/versi`} class="inline form"><Csrf ctx={ctx} /><Field label="Sebab perubahan (unit/skop/peraturan kiraan)" name="reason" required /><button class="btn" type="submit">Wujudkan versi baharu</button></form> : null}
          </div>
          {defs.length > 1 ? <details><summary>Sejarah versi definisi ({defs.length})</summary><ul>{defs.map((d: any) => <li>v{d.version_no}: {DEF_STATUS_LABEL[d.status]} · {d.unit} {d.change_reason ? `· ${d.change_reason}` : ''} {d.decided_at ? `· diputuskan ${dt(d.decided_at)} oleh ${d.decider ?? 'sistem'}` : ''}</li>)}</ul></details> : null}
        </Section>

        <Section title="Penilaian Atkinson" id="atkinson">
          <p class="muted small">AI memberikan cadangan; status bukti disahkan oleh penyelaras agensi.</p>
          <form method="post" action={`/agensi/definisi/${def.id}/atkinson`} class="form">
            <Csrf ctx={ctx} />
            {ATKINSON_CRITERIA.map(([n, t, desc]) => { const a = atk.find((x: any) => x.criterion === n); return (
              <fieldset class="atk">
                <legend>{n}. {t}</legend>
                <p class="muted small">{desc}</p>
                {a?.ai_note ? <p class="ai-note"><span aria-hidden="true">✦</span> Cadangan AI: {a.ai_note}</p> : null}
                <Select label="Status" name={`status_${n}`} id={`st-${n}`} value={a?.status ?? ''} options={[['', '— Belum dinilai —'], ['disokong', 'Disokong bukti'], ['sebahagian', 'Disokong sebahagian'], ['belum_mencukupi', 'Bukti belum mencukupi']]} />
                <Field label="Bukti" name={`evidence_${n}`} value={a?.evidence} textarea readonly={!canWrite || def.is_locked} />
                <Field label="Ulasan" name={`comment_${n}`} value={a?.comment} readonly={!canWrite || def.is_locked} />
                {a?.verified_at ? <p class="small"><Badge tone="ok">Disahkan {dt(a.verified_at)}</Badge></p> : null}
              </fieldset>
            ); })}
            {canWrite && !def.is_locked ? <div class="actions"><button class="btn" name="tindakan" value="simpan" type="submit">Simpan penilaian</button><button class="btn btn-primary" name="tindakan" value="sahkan" type="submit">Sahkan penilaian (penyelaras)</button></div> : null}
          </form>
          <h3>Fail bukti</h3>
          {files.length ? <ul>{files.map((f: any) => <li><a href={`/fail/${f.id}`}>{f.filename}</a> <span class="muted small">{Math.round(f.size_bytes / 1024)} KB · {dt(f.created_at)}</span></li>)}</ul> : <Empty>Tiada fail bukti.</Empty>}
          {canWrite && !def.is_locked ? <form method="post" action={`/agensi/definisi/${def.id}/bukti`} enctype="multipart/form-data" class="form inline"><Csrf ctx={ctx} /><label for="fail-bukti">Muat naik bukti</label><input id="fail-bukti" type="file" name="fail" required /><button class="btn btn-sm" type="submit">Muat naik</button></form> : null}
        </Section>

        <Section title="Kuantiti output tahunan" id="kuantiti">
          <p class="muted small">Kuantiti boleh diisi mulai 2022 sebaik calon output diwujudkan, termasuk semasa menunggu kelulusan MPC. Draf tidak masuk laporan rasmi. Bezakan sifar (nilai 0) daripada belum diisi, tidak tersedia dan tidak berkenaan.</p>
          <form method="post" action={`/agensi/output/${out.id}/kuantiti`} class="form">
            <Csrf ctx={ctx} />
            <div class="tbl-wrap"><table>
              <thead><tr><th>Tahun</th><th>Status nilai</th><th>Kuantiti ({def.unit})</th><th>Sumber</th><th>Rekod</th></tr></thead>
              <tbody>{years().map((y) => { const q = qs.find((x: any) => x.year === y); const locked = !!q?.locked_approval_id; return (
                <tr>
                  <th scope="row">{y}</th>
                  <td>{locked || !canWrite ? <span>{VALUE_STATUS_LABEL[q?.value_status ?? 'tiada_rekod']}</span> :
                    <select name={`status_${y}`} aria-label={`Status nilai ${y}`}>{[['nilai', 'Nilai'], ['belum_diisi', 'Belum diisi'], ['tidak_tersedia', 'Tidak tersedia'], ['tidak_berkenaan', 'Tidak berkenaan']].map(([v, l]) => <option value={v} selected={(q?.value_status ?? 'belum_diisi') === v}>{l}</option>)}</select>}</td>
                  <td>{locked || !canWrite ? num(q?.value) : <input name={`value_${y}`} inputmode="decimal" value={q?.value ? num(q.value).replace(/,/g, '') : ''} aria-label={`Kuantiti ${y}`} />}</td>
                  <td>{locked || !canWrite ? (q?.source ?? '') : <input name={`source_${y}`} value={q?.source ?? ''} aria-label={`Sumber ${y}`} />}</td>
                  <td class="small">{q ? <>{locked ? <Badge tone="lock">Diluluskan MPC · Dikunci</Badge> : <Badge tone={q.entry_status === 'dihantar' ? 'info' : 'warn'}>{q.entry_status === 'dihantar' ? 'Dihantar' : 'Draf'}</Badge>} v{q.version_no} definisi · {q.officer ?? '—'} · {dt(q.updated_at)}
                    {locked && canWrite ? <details><summary>Mohon pindaan</summary>
                      <div class="form"><p class="small">Pindaan akan mewujudkan versi baharu selepas kelulusan MPC; versi asal dikekalkan.</p></div>
                    </details> : null}</> : <span class="muted">Belum diisi</span>}</td>
                </tr>); })}</tbody>
            </table></div>
            {canWrite ? <button class="btn btn-primary" type="submit">Simpan draf kuantiti</button> : null}
          </form>
          {canWrite ? qs.filter((q: any) => q.locked_approval_id).map((q: any) => (
            <form method="post" action={`/agensi/pindaan`} enctype="multipart/form-data" class="form card amend" id={`pindaan-${q.year}`}>
              <h3>Mohon pindaan kuantiti {q.year}</h3>
              <Csrf ctx={ctx} /><input type="hidden" name="entity_type" value="kuantiti" /><input type="hidden" name="entity_id" value={q.id} />
              <Select label="Status nilai baharu" name="value_status" value="nilai" options={[['nilai', 'Nilai'], ['tidak_tersedia', 'Tidak tersedia'], ['tidak_berkenaan', 'Tidak berkenaan']]} />
              <Field label="Kuantiti baharu" name="value" value={q.value} />
              <Field label="Sebab pindaan" name="reason" required textarea />
              <div class="field"><label for={`fail-${q.year}`}>Bukti (pilihan)</label><input id={`fail-${q.year}`} type="file" name="fail" /></div>
              <button class="btn" type="submit">Mohon pindaan</button>
            </form>)) : null}
          {amends.length ? <><h3>Permohonan pindaan</h3><ul>{amends.map((a: any) => <li><Badge tone={statusTone(a.status)}>{a.status}</Badge> {a.year}: {a.proposed.value ?? a.proposed.value_status} — {a.reason} <span class="muted small">{dt(a.requested_at)}{a.decision_reason ? ` · ${a.decision_reason}` : ''}</span></li>)}</ul></> : null}
        </Section>
      </Layout>,
    );
  });

  const loadDef = async (c: C) => {
    const def = await c.get('db').one(`SELECT * FROM output_definitions WHERE id = $1`, [c.req.param('id')]);
    if (!def) throw new AppError(404, 'Definisi tidak dijumpai.');
    await requireOrgAccess(c, def.org_id, 'tulis');
    return def;
  };
  app.post('/agensi/definisi/:id', async (c) => {
    const def = await loadDef(c);
    const f: Record<string, string> = {}; for (const k of ['name', 'unit', 'recipient', 'completion_point', 'period', 'dedup_method', 'record_source', 'quality_check', 'measure_type', 'measure_role', 'cofog_code', 'comparability_note']) f[k] = str(c, k);
    await updateDefinition(c.get('db'), actor(c), def.org_id, def.id, f, Number(str(c, 'row_version')));
    flash(c, 'ok', 'Definisi disimpan (status: Semakan agensi).');
    return c.redirect(`/agensi/output/${def.output_id}`);
  });
  app.post('/agensi/definisi/:id/sahkan', async (c) => {
    const def = await loadDef(c); await requireCoordinator(c, def.org_id);
    await transitionDefinition(c.get('db'), actor(c), def.org_id, def.id, 'sahkan');
    flash(c, 'ok', 'Definisi disahkan oleh agensi.');
    return c.redirect(`/agensi/output/${def.output_id}`);
  });
  app.post('/agensi/definisi/:id/hantar', async (c) => {
    const def = await loadDef(c); await requireCoordinator(c, def.org_id);
    await transitionDefinition(c.get('db'), actor(c), def.org_id, def.id, 'hantar');
    flash(c, 'ok', 'Definisi dihantar untuk semakan MPC.');
    return c.redirect(`/agensi/output/${def.output_id}`);
  });
  app.post('/agensi/output/:id/versi', async (c) => {
    const out = await c.get('db').one(`SELECT * FROM outputs WHERE id = $1`, [c.req.param('id')]);
    if (!out) throw new AppError(404, 'Output tidak dijumpai.');
    await requireOrgAccess(c, out.org_id, 'tulis');
    await newDefinitionVersion(c.get('db'), actor(c), out.org_id, out.id, str(c, 'reason'));
    flash(c, 'ok', 'Versi definisi baharu diwujudkan. Versi diluluskan terdahulu kekal dikunci.');
    return c.redirect(`/agensi/output/${out.id}`);
  });
  app.post('/agensi/definisi/:id/atkinson', async (c) => {
    const def = await loadDef(c);
    const verify = str(c, 'tindakan') === 'sahkan';
    if (verify) await requireCoordinator(c, def.org_id);
    await saveAtkinson(c.get('db'), actor(c), def.org_id, def.id, ATKINSON_CRITERIA.map(([n]) => ({ criterion: n, status: str(c, `status_${n}`) || null, evidence: str(c, `evidence_${n}`), comment: str(c, `comment_${n}`) })), verify);
    flash(c, 'ok', verify ? 'Penilaian Atkinson disahkan.' : 'Penilaian Atkinson disimpan.');
    return c.redirect(`/agensi/output/${def.output_id}#atkinson`);
  });
  app.post('/agensi/definisi/:id/bukti', async (c) => {
    const def = await loadDef(c);
    const f = body(c).fail;
    await storeEvidence(c.get('db'), actor(c), def.org_id, 'definisi', def.id, Array.isArray(f) ? f[0] : f);
    flash(c, 'ok', 'Fail bukti dimuat naik.');
    return c.redirect(`/agensi/output/${def.output_id}#atkinson`);
  });
  app.post('/agensi/output/:id/kuantiti', async (c) => {
    const out = await c.get('db').one(`SELECT * FROM outputs WHERE id = $1`, [c.req.param('id')]);
    if (!out) throw new AppError(404, 'Output tidak dijumpai.');
    await requireOrgAccess(c, out.org_id, 'tulis');
    let n = 0;
    for (const y of years()) {
      const st = str(c, `status_${y}`); if (!st) continue;
      const existing = await c.get('db').one(`SELECT locked_approval_id FROM quantities WHERE output_id = $1 AND year = $2 AND is_current`, [out.id, y]);
      if (existing?.locked_approval_id) continue;
      if (st === 'belum_diisi' && !existing && !str(c, `value_${y}`)) continue;
      await saveQuantity(c.get('db'), actor(c), out.org_id, out.id, y, st, str(c, `value_${y}`), str(c, `source_${y}`)); n++;
    }
    flash(c, 'ok', `Draf kuantiti disimpan (${n} tahun).`);
    return c.redirect(`/agensi/output/${out.id}#kuantiti`);
  });

  // ---------------- Pindaan ----------------
  app.post('/agensi/pindaan', async (c) => {
    const orgId = currentAgencyId(c); await requireOrgAccess(c, orgId, 'tulis');
    const db = c.get('db');
    const type = str(c, 'entity_type') as 'kuantiti' | 'kewangan';
    const entityId = str(c, 'entity_id');
    const f = body(c).fail; const file = Array.isArray(f) ? f[0] : f;
    let evid: string | null = null;
    if (file && typeof file !== 'string' && file.size > 0) evid = await storeEvidence(db, actor(c), orgId, 'pindaan', entityId, file);
    const proposed = type === 'kuantiti' ? { value_status: str(c, 'value_status'), value: str(c, 'value').replace(/,/g, ''), source: str(c, 'source') } : { amount: str(c, 'amount').replace(/,/g, ''), source_ref: str(c, 'source_ref') };
    await requestAmendment(db, actor(c), orgId, type, entityId, proposed, str(c, 'reason'), evid);
    flash(c, 'ok', 'Permohonan pindaan dihantar kepada MPC. Rekod asal kekal dikunci sehingga keputusan dibuat.');
    const back = c.req.header('referer'); return c.redirect(back && back.startsWith(config.baseUrl) ? back : '/agensi');
  });

  // ---------------- Hantar data tahunan ----------------
  app.get('/agensi/hantar', async (c) => {
    const orgId = currentAgencyId(c); const db = c.get('db');
    const org = await requireOrgAccess(c, orgId, 'baca');
    const s = await computeLiveScope(db, [orgId]);
    const apprs = await db.query(`SELECT DISTINCT ON (function_id, year) * FROM annual_approvals WHERE org_id = $1 ORDER BY function_id, year, submitted_at DESC`, [orgId]);
    const ctx = pageCtx(c);
    return c.html(
      <Layout ctx={ctx} title="Hantar data tahunan">
        <Crumbs items={[['Ruang agensi', '/agensi'], ['Hantar data tahunan', null]]} />
        <h1>Hantar data tahunan untuk kelulusan MPC</h1>
        <p class="muted">Kelulusan definisi dan kelulusan data tahunan ialah tindakan berasingan. Tahun asas {config.baseYear} perlu diluluskan dahulu supaya asas indeks dibekukan. Data {config.baseYear} yang dikunci tidak menghalang pengisian tahun lain.</p>
        <div class="tbl-wrap"><table>
          <thead><tr><th>Fungsi</th><th>Tahun</th><th>Status pengiraan (draf)</th><th class="n">Indeks produktiviti (draf)</th><th>Status kelulusan</th><th></th></tr></thead>
          <tbody>{s.measures.flatMap((m) => s.years.map((y) => { const a = apprs.find((x: any) => x.function_id === m.functionId && x.year === y); const r = m.years[y]; return (
            <tr><th scope="row">{m.functionName}</th><td>{y}</td><td><Badge tone={statusTone(r.status)}>{STATUS_TEXT[r.status]}</Badge></td><td class="n">{idx(r.productivityIndex)}</td>
              <td>{a ? <Badge tone={a.status === 'diluluskan' ? 'lock' : statusTone(a.status)}>{a.status === 'diluluskan' ? 'Diluluskan MPC · Dikunci' : DEF_STATUS_LABEL[a.status] ?? a.status}</Badge> : <Badge tone="warn">Belum dihantar</Badge>}{a?.reason ? <div class="small muted">{a.reason}</div> : null}</td>
              <td>{(!a || ['dikembalikan', 'ditolak'].includes(a.status)) ? <form method="post" action="/agensi/hantar" class="inline"><Csrf ctx={ctx} /><input type="hidden" name="function_id" value={m.functionId} /><input type="hidden" name="year" value={String(y)} /><button class="btn btn-sm btn-primary" type="submit">Hantar {y}</button></form> : null}</td></tr>); }))}</tbody>
        </table></div>
      </Layout>,
    );
  });
  app.post('/agensi/hantar', async (c) => {
    const orgId = currentAgencyId(c); await requireOrgAccess(c, orgId, 'tulis'); await requireCoordinator(c, orgId);
    const fn = await c.get('db').one(`SELECT id FROM agency_functions WHERE id = $1 AND org_id = $2`, [str(c, 'function_id'), orgId]);
    if (!fn) throw new AppError(404, 'Fungsi tidak dijumpai.');
    await submitAnnual(c.get('db'), actor(c), orgId, fn.id, Number(str(c, 'year')));
    flash(c, 'ok', 'Data tahunan dihantar untuk semakan MPC.');
    return c.redirect('/agensi/hantar');
  });

  // ---------------- Muat turun fail bukti (berkawal akses) ----------------
  app.get('/fail/:id', async (c) => {
    const f = await c.get('db').one(`SELECT * FROM evidence_files WHERE id = $1`, [c.req.param('id')]);
    if (!f) throw new AppError(404, 'Fail tidak dijumpai.');
    await requireOrgAccess(c, f.org_id, 'baca');
    if (!c.get('user')) throw new AppError(401, 'Sila log masuk.');
    await audit(c.get('db'), actor(c), 'fail.muat_turun', { orgId: f.org_id, entityType: 'evidence_file', entityId: f.id });
    c.header('Content-Type', f.mime); c.header('Content-Disposition', `attachment; filename="${encodeURIComponent(f.filename)}"`);
    return c.body(new Uint8Array(readEvidence(f.storage_key)));
  });
}

function SuggestionView({ s, fnId, ctx, canWrite, outs }: { s: any; fnId: string; ctx: any; canWrite: boolean; outs: any[] }) {
  if (s.status === 'menunggu') return <div class="flash flash-info" role="status">ℹ Cadangan sedang dijana… Muat semula halaman.</div>;
  if (s.status === 'gagal') return <div class="flash flash-ralat" role="alert">✕ Cadangan AI gagal ({s.error}). Draf fungsi anda tidak terjejas. Tekan “Jana cadangan AI” untuk cuba semula — cubaan semula tidak mencipta pendua. (Cubaan: {s.attempts})</div>;
  const v = s.validation ?? { accepted: [], rejected: [], questions: [] };
  return (
    <div>
      <p class="small muted">Dijana {dt(s.updated_at)} · {s.adapter === 'ujian' ? 'Respons ujian AI (deterministik)' : s.model}</p>
      {v.questions?.length ? <div class="card questions"><h3>Soalan penjelasan</h3><p class="small muted">Jawab dengan mengemas kini penerangan fungsi, kemudian jana semula.</p><ul>{v.questions.map((q: string) => <li>? {q}</li>)}</ul></div> : null}
      {v.accepted.map((it: any, i: number) => { const done = outs.find((o) => o.ai_suggestion_id === s.id && o.ai_item_index === i); return (
        <article class="card suggestion">
          <h3>{it.output_name} <Badge tone={it.measure_type === 'langsung' ? 'ok' : 'warn'}>{MEASURE_LABEL[it.measure_type]}</Badge> <Badge>{it.measure_role === 'utama' ? 'Ukuran utama indeks' : 'Ukuran sokongan'}</Badge></h3>
          <dl class="dl">
            <dt>COFOG</dt><dd>{it.cofog_code} {it.cofog_name} (aras {it.cofog_level}) · <span class="muted">Rujukan: {it.definition_ref}</span></dd>
            <dt>Alasan (cadangan model)</dt><dd>{it.rationale}</dd>
            <dt>Penerima / unit</dt><dd>{it.recipient} · {it.unit}</dd>
            <dt>Titik siap</dt><dd>{it.completion_point}</dd><dt>Tempoh</dt><dd>{it.period}</dd>
            <dt>Mengelakkan pendua</dt><dd>{it.dedup_method}</dd>
            <dt>Sumber rekod & kualiti</dt><dd>{it.record_sources} · {it.quality_check}</dd>
          </dl>
          {canWrite ? (done ? <a class="btn btn-sm" href={`/agensi/output/${done.id}`}>Telah diterima — buka output</a> : <form method="post" action={`/agensi/fungsi/${fnId}/ai/${s.id}/terima/${i}`} class="inline"><Csrf ctx={ctx} /><button class="btn btn-sm btn-primary" type="submit">Terima sebagai calon output</button></form>) : null}
        </article>); })}
      {v.rejected?.length ? <div class="card rejected"><h3>Ditolak oleh semakan rujukan</h3><ul>{v.rejected.map((r: any) => <li>✕ {r.output_name}: {r.reason}</li>)}</ul></div> : null}
      {!v.accepted.length && !v.questions?.length ? <Empty>Tiada cadangan yang sah.</Empty> : null}
    </div>
  );
}
