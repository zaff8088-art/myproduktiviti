import { describe, it, expect, beforeAll } from 'vitest';
import { setup, Client, lastMail, tokenFrom, otpFrom } from './helpers.js';
import { loadCatalogue, catalogueSummary, KATALOG } from '../src/seed/katalog.js';

describe('Katalog agensi daripada buku Anggaran Perbelanjaan Persekutuan 2024', () => {
  let app: any, db: any;
  beforeAll(async () => { ({ app, db } = await setup()); });

  it('Ekstrak: semua Maksud Bekalan, perjawatan dan aktiviti; jumlah perjawatan sepadan dengan buku', () => {
    const s = catalogueSummary();
    expect(s.agencies).toBe(35);
    expect(s.excludedVotes.map((x) => x.split(' ')[0])).toEqual(['B.11', 'B.12']);
    const kkm = KATALOG.agencies.find((a) => a.vot === 'B.42')!;
    expect(kkm.name).toBe('Kementerian Kesihatan');
    expect(kkm.posts2024).toBe(294287);
    const kdn = KATALOG.agencies.find((a) => a.vot === 'B.62')!;
    const polis = kdn.programmes.flatMap((p) => p.activities).find((x) => x.code === '020100')!;
    expect(polis.name).toBe('Kepolisan'); expect(polis.posts2024).toBe(142296); expect(polis.cofog).toBe('03.1'); expect(polis.kind).toBe('perkhidmatan');
    expect(polis.candidates[0].measure_type).toBe('proksi'); // perkhidmatan kolektif
    const kpm = KATALOG.agencies.find((a) => a.vot === 'B.63')!.programmes.flatMap((p) => p.activities);
    const rendah = kpm.find((x) => x.name === 'Pendidikan Rendah')!;
    expect(rendah.cofog).toBe('09.1'); expect(rendah.candidates[0].unit).toBe('murid'); expect(rendah.candidates[0].measure_type).toBe('langsung');
    expect(kpm.find((x) => x.name.startsWith('Pengurusan Am'))!.kind).toBe('sokongan');
    expect(kpm.find((x) => x.name.startsWith('Dewan Bahasa'))!.kind).toBe('pindahan');
    for (const a of KATALOG.agencies) for (const p of a.programmes) for (const x of p.activities) for (const c of x.candidates) expect(Object.keys(c.atkinson)).toEqual(['1', '2', '3', '4', '5']);
  });

  it('Muat: agensi pra-daftar dengan fungsi dan calon output berstatus cadangan sistem; idempoten', async () => {
    const r = await loadCatalogue(db);
    const s = catalogueSummary();
    expect(r.created).toBe(35); expect(r.functions).toBe(s.functions); expect(r.outputs).toBe(s.candidates);
    const again = await loadCatalogue(db);
    expect(again.created).toBe(0); expect(again.skipped).toBe(35);
    const kkm = await db.one(`SELECT * FROM organisations WHERE space = 'rasmi' AND vot_code = 'B.42'`);
    expect(kkm.profile_status).toBe('belum_didaftar'); expect(kkm.approved_posts).toBe(294287);
    const st = await db.query(`SELECT DISTINCT status, source FROM output_definitions WHERE org_id = $1`, [kkm.id]);
    expect(st).toEqual([{ status: 'cadangan_sistem', source: 'seed' }]);
    const atk = await db.one(`SELECT count(*)::int AS n FROM atkinson_assessments a JOIN output_definitions d ON d.id = a.definition_id WHERE d.org_id = $1 AND a.ai_note <> ''`, [kkm.id]);
    expect(atk.n).toBeGreaterThan(0);
    expect((await db.one(`SELECT count(*)::int AS n FROM kpi_references WHERE org_id = $1`, [kkm.id])).n).toBeGreaterThan(10);
  });

  it('MPC menjemput penyelaras agensi pra-daftar; penyelaras mengesahkan cadangan dan menghantar kepada MPC', async () => {
    const admin = new Client(app); await admin.devLogin(db, 'pentadbir@mpc.local');
    const page = await admin.get('/mpc/agensi?q=kesihatan');
    expect(page.text).toContain('Kementerian Kesihatan'); expect(page.text).toContain('B.42'); expect(page.text).toContain('Katalog telah dimuatkan');
    const org = await db.one(`SELECT * FROM organisations WHERE space = 'rasmi' AND vot_code = 'B.40'`); // Suruhanjaya Perkhidmatan Pendidikan
    const r = await admin.post(`/mpc/agensi/${org.id}/jemput`, { coordinator_name: 'Penyelaras SPP', email: 'penyelaras@spp.gov.my' });
    expect(r.status).toBe(302);
    expect((await admin.post(`/mpc/agensi/${org.id}/jemput`, { coordinator_name: 'X', email: 'x@spp.gov.my' })).status).toBe(409);
    const token = tokenFrom((await lastMail(db, 'penyelaras@spp.gov.my', 'jemputan'))!.body_text);
    const u = new Client(app);
    await u.get(`/jemputan/${token}`);
    await u.post(`/jemputan/${token}/kod`, { email: 'penyelaras@spp.gov.my' });
    const otp = otpFrom((await lastMail(db, 'penyelaras@spp.gov.my', 'kod_pengesahan'))!.body_text);
    const acc = await u.post(`/jemputan/${token}/terima`, { email: 'penyelaras@spp.gov.my', otp, name: 'Penyelaras SPP', password: 'kata-laluan-kukuh-123' });
    expect(acc.status).toBe(302);
    const first = await u.get('/agensi');
    expect(first.location).toBe('/agensi/profil');
    const prof = await u.get('/agensi/profil');
    expect(prof.text).toContain('buku Anggaran Perbelanjaan Persekutuan 2024');
    const kat = await u.get('/agensi/katalog');
    expect(kat.text).toContain('Rujukan buku Anggaran Perbelanjaan Persekutuan 2024'); expect(kat.text).toContain('Fungsi perkhidmatan');
    const def = await db.one(`SELECT d.* FROM output_definitions d WHERE d.org_id = $1 ORDER BY d.created_at LIMIT 1`, [org.id]);
    // sumber rekod sengaja kosong dalam cadangan: agensi mesti menamakan sistem rekod sebelum pengesahan
    expect((await u.post(`/agensi/definisi/${def.id}/sahkan`, {})).status).toBe(400);
    const f: Record<string, string> = { name: def.name, unit: def.unit, recipient: def.recipient, completion_point: def.completion_point || 'Keputusan dimaklumkan', period: def.period,
      dedup_method: 'Nombor rujukan unik', record_source: 'Sistem pengurusan pengambilan (ujian)', quality_check: 'Semakan bulanan', measure_type: def.measure_type, measure_role: 'utama',
      cofog_code: def.cofog_code, row_version: String(def.row_version) };
    expect((await u.post(`/agensi/definisi/${def.id}`, f)).status).toBe(302);
    expect((await u.post(`/agensi/definisi/${def.id}/sahkan`, {})).status).toBe(302);
    expect((await u.post(`/agensi/definisi/${def.id}/hantar`, {})).status).toBe(302);
    expect((await db.one(`SELECT status FROM output_definitions WHERE id = $1`, [def.id])).status).toBe('semakan_mpc');
    // MPC meluluskan
    const lulus = await admin.post(`/mpc/definisi/${def.id}/keputusan`, { keputusan: 'lulus', reason: '' });
    expect([302, 403]).toContain(lulus.status);
    const approver = new Client(app); await approver.devLogin(db, 'pelulus@mpc.local');
    expect((await approver.post(`/mpc/definisi/${def.id}/keputusan`, { keputusan: 'lulus', reason: '' })).status).toBe(302);
    expect((await db.one(`SELECT status FROM output_definitions WHERE id = $1`, [def.id])).status).toBe('diluluskan');
  });

  it('Metodologi: rujukan berpautan (Atkinson, ONS, SNA, MOF, JANM) dan jadual perbelanjaan yang diambil kira', async () => {
    const m = await new Client(app).get('/metodologi');
    expect(m.status).toBe(200);
    expect(m.text).toContain('id="rujukan"');
    expect(m.text).toContain('href="https://webarchive.nationalarchives.gov.uk/20160105160709/http://www.ons.gov.uk/ons/guide-method/method-quality/specific/public-sector-methodology/articles/atkinson-review-final-report.pdf"');
    expect(m.text).toContain('sourcesandmethodsforpublicserviceproductivityestimates');
    expect(m.text).toContain('rel="noopener noreferrer"');
    expect(m.text).toContain('href="#ruj-atkinson"');
    expect(m.text).toContain('Perbelanjaan kerajaan yang diambil kira');
    expect(m.text).toContain('133,649.9 (44.0%)');
    expect(m.text).toContain('Katalog agensi dan cadangan output');
  });
});
