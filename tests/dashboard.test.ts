// Ujian dashboard prestasi versi 2: log masuk sebagai skrin pertama, pendaftaran awam, peranan dan akses data mentah.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { setup, Client, lastMail, onboard } from './helpers.js';
import { seedMpcUsers } from '../src/seed/index.js';
import { hashPassword } from '../src/services/passwords.js';
import { config } from '../src/config.js';
import type { Db } from '../src/db/index.js';

let db: Db; let app: any;
const prevSource = config.dashboardSource;
const verifyToken = (t: string) => t.match(/\/daftar\/sahkan\/([A-Za-z0-9_-]{20,})/)![1];
const resetToken = (t: string) => t.match(/\/set-semula\/([A-Za-z0-9_-]{20,})/)![1];

beforeAll(async () => { ({ db, app } = await setup()); config.dashboardSource = 'demo'; });
afterAll(() => { config.dashboardSource = prevSource; });

describe('Dashboard prestasi v2', () => {
  it('Skrin pertama log masuk (Jata di tengah, logo MPC di kanan); dashboard memerlukan log masuk', async () => {
    const v = new Client(app);
    const home = await v.get('/');
    expect(home.status).toBe(200);
    // Jata Negara di tengah; logo MPC di tepi kanan (fail rasmi dalam public/brand/)
    expect(home.text).toMatch(/class="brand-centre"><img src="\/static\/brand\/jata-negara\.png" alt="Jata Negara Malaysia"[^>]*>.*class="brand-right"><img src="\/static\/brand\/logo-mpc\.png" alt="Logo Perbadanan Produktiviti Malaysia \(MPC\)"/);
    expect(home.text).not.toContain('LOGO MPC'); expect(home.text).not.toContain('JATA NEGARA');
    expect(home.text).toContain('href="/daftar"'); expect(home.text).toContain('href="/lupa-kata-laluan"');
    const d = await v.get('/dashboard');
    expect(d.status).toBe(302); expect(d.location).toContain('/log-masuk');
    expect((await v.get('/metodologi')).status).toBe(200); // metodologi awam
  });

  it('Paparan 1: hanya indeks nasional 106.58 / 102.98 / 103.49 (data demo 3 agensi)', async () => {
    const u = new Client(app); await u.devLogin(db, 'pelulus@mpc.local');
    const p = await u.get('/dashboard?tahun=2023');
    expect(p.status).toBe(200);
    for (const v of ['106.58', '102.98', '103.49', '+6.58%', '+2.98%', '+3.49%']) expect(p.text).toContain(v);
    expect(p.text).toContain('Data demonstrasi'); expect(p.text).toContain('3 agensi/jabatan');
    expect(p.text).toContain('href="/metodologi"');
    expect(p.text).not.toContain('Agensi Demo Utara</a>'); // tiada butiran agensi pada paparan pertama
    expect((await u.get('/dashboard?tahun=2023&paparan=indeks')).status).toBe(200);
  });

  it('Paparan 2: 10 fungsi dengan nilai kawalan; fungsi → agensi → output', async () => {
    const u = new Client(app); await u.devLogin(db, 'pelulus@mpc.local');
    const f = await u.get('/dashboard/fungsi?tahun=2023');
    for (const v of ['102.94', '100.00', '100.96', '103.77', '104.76', '100.99', '107.32', '101.94', '102.91', '103.85']) expect(f.text).toContain(`<td class="n strong">${v}</td>`);
    expect((f.text.match(/href="\/dashboard\/fungsi\/\d\d\?tahun=2023"/g) ?? []).length).toBe(10);
    const a = await u.get('/dashboard/fungsi/07?tahun=2023');
    for (const n of ['Agensi XYZ', 'Agensi Demo Utara', 'Agensi Demo Selatan']) expect(a.text).toContain(n);
    expect(a.text).toContain('107.32'); // agregat fungsi kekal
    const o = await u.get('/dashboard/fungsi/07/agensi/UTARA-DEMO?tahun=2023');
    expect(o.text).toContain('Konsultasi pesakit luar selesai');
    expect(o.text).toContain('6,000'); expect(o.text).toContain('6,660');
    expect(o.text).toContain('111.00'); expect(o.text).toContain('108.73');
  });

  it('Orang awam: daftar melalui pautan e-mel; nasional dan 10 fungsi sahaja', async () => {
    const p = new Client(app);
    let r = await p.post('/daftar', { name: 'Aminah', email: 'aminah@contoh.test', password: 'kata-laluan-awam-1', confirm: 'kata-laluan-awam-1', consent: 'ya' });
    expect(r.status).toBe(302); expect(r.location).toContain('/daftar/semak-emel');
    // belum aktif: log masuk ditolak
    r = await p.post('/log-masuk', { email: 'aminah@contoh.test', password: 'kata-laluan-awam-1' });
    expect(r.location).toBe('/log-masuk');
    const mail = await lastMail(db, 'aminah@contoh.test', 'daftar_awam');
    const t = verifyToken(mail!.body_text);
    expect((await p.get(`/daftar/sahkan/${t}`)).text).toContain('Aktifkan dan log masuk');
    r = await p.post(`/daftar/sahkan/${t}`, {});
    expect(r.status).toBe(302); expect(r.location).toBe('/dashboard');
    expect((await new Client(app).post(`/daftar/sahkan/${t}`, {})).status).toBe(409); // sekali guna
    expect((await p.get('/dashboard?tahun=2023')).text).toContain('103.49');
    const f = await p.get('/dashboard/fungsi?tahun=2023');
    expect(f.status).toBe(200); expect(f.text).toContain('Paparan ini sama untuk semua pengguna berdaftar');
    expect(f.text).not.toMatch(/href="\/dashboard\/fungsi\/07/);
    for (const [path, st] of [['/dashboard/fungsi/07?tahun=2023', 403], ['/dashboard/fungsi/07/agensi/XYZ-DEMO?tahun=2023', 404], ['/dashboard/fungsi/07/agensi/XYZ-DEMO/jejak?tahun=2023', 404], ['/laporan', 403], ['/agensi', 403], ['/mpc', 403]] as [string, number][]) {
      expect((await p.get(path)).status, path).toBe(st);
    }
    // e-mel sedia ada tidak didedahkan pada skrin
    r = await new Client(app).post('/daftar', { name: 'X', email: 'aminah@contoh.test', password: 'kata-laluan-awam-2', confirm: 'kata-laluan-awam-2', consent: 'ya' });
    expect(r.location).toContain('/daftar/semak-emel');
    expect(await lastMail(db, 'aminah@contoh.test', 'daftar_awam_wujud')).toBeTruthy();
  });

  it('Pentadbir agensi: paparan awal sama, butiran dan data mentah agensi sendiri sahaja; MPC beri dan tarik balik akses', async () => {
    const j = new Client(app); await j.devLogin(db, 'jabatan@demo.local');
    const f = await j.get('/dashboard/fungsi?tahun=2023');
    expect(f.text).toContain('Fungsi yang boleh diklik mengandungi data agensi anda');
    const list = await j.get('/dashboard/fungsi/07?tahun=2023');
    expect(list.text).toContain('Agensi Demo Utara'); expect(list.text).toContain('107.32');
    expect(list.text).not.toContain('XYZ-DEMO'); expect(list.text).not.toContain('SELATAN-DEMO');
    const own = await j.get('/dashboard/fungsi/07/agensi/UTARA-DEMO?tahun=2023&tab=mentah');
    expect(own.text).toContain('Pentadbir agensi — akses data mentah agensi sendiri sahaja');
    expect(own.text).toContain('PTJ-DEMO-02'); expect(own.text).toContain('RM147,000.00');
    expect((await j.get('/dashboard/fungsi/07/agensi/UTARA-DEMO/data-mentah.csv?tahun=2023')).status).toBe(200);
    expect((await j.get('/dashboard/fungsi/07/agensi/UTARA-DEMO/jejak?tahun=2023')).status).toBe(200);
    for (const path of ['/dashboard/fungsi/07/agensi/XYZ-DEMO?tahun=2023', '/dashboard/fungsi/07/agensi/XYZ-DEMO?tahun=2023&tab=mentah', '/dashboard/fungsi/07/agensi/XYZ-DEMO/jejak?tahun=2023', '/dashboard/fungsi/07/agensi/XYZ-DEMO/data-mentah.csv?tahun=2023']) {
      expect((await j.get(path)).status, path).toBe(404);
    }
    const log = await db.one<{ n: number }>(`SELECT count(*)::int AS n FROM audit_log WHERE action LIKE 'data_mentah.%'`);
    expect(log!.n).toBeGreaterThanOrEqual(3);
    // MPC (pentadbir super) beri akses Agensi XYZ kepada pentadbir ini
    const admin = new Client(app); await admin.devLogin(db, 'pentadbir@mpc.local');
    const ju = await db.one<{ id: string }>(`SELECT id FROM users WHERE email = 'jabatan@demo.local'`);
    const xyz = await db.one<{ id: string }>(`SELECT id FROM organisations WHERE code = 'XYZ-DEMO'`);
    expect((await admin.get('/mpc/akses')).status).toBe(200);
    expect((await admin.post('/mpc/akses', { user_id: ju!.id, org_id: xyz!.id, note: 'semakan' })).status).toBe(302);
    expect((await j.get('/dashboard/fungsi/07/agensi/XYZ-DEMO?tahun=2023&tab=mentah')).text).toContain('Pentadbir yang diberi akses oleh MPC');
    expect((await j.get('/dashboard/fungsi/07/agensi/XYZ-DEMO/jejak?tahun=2023')).text).toContain('PTJ-DEMO-01');
    const g = await db.one<{ id: string }>(`SELECT id FROM data_access_grants WHERE revoked_at IS NULL`);
    expect((await admin.post(`/mpc/akses/${g!.id}/tarik-balik`, {})).status).toBe(302);
    expect((await j.get('/dashboard/fungsi/07/agensi/XYZ-DEMO/jejak?tahun=2023')).status).toBe(404);
    // pelulus MPC tidak boleh mengurus akses; akaun awam tidak boleh diberi akses
    const appr = new Client(app); await appr.devLogin(db, 'pelulus@mpc.local');
    expect((await appr.get('/mpc/akses')).status).toBe(403);
    const pub = await db.one<{ id: string }>(`SELECT id FROM users WHERE email = 'awam@demo.local'`);
    expect((await admin.post('/mpc/akses', { user_id: pub!.id, org_id: xyz!.id, note: '' })).status).toBe(400);
  });

  it('Pegawai agensi (bukan pentadbir): butiran agensi sendiri tanpa data mentah; pengguna tanpa agensi = paparan awam', async () => {
    const sel = await db.one<{ id: string }>(`SELECT id FROM organisations WHERE code = 'SELATAN-DEMO'`);
    const u = await db.one<{ id: string }>(`INSERT INTO users(email, name, password_hash, role) VALUES ('pegawai@demo.test','Pegawai Ujian', NULL, 'agency_officer') RETURNING id`);
    await db.query(`INSERT INTO memberships(user_id, org_id, role) VALUES ($1,$2,'pegawai')`, [u!.id, sel!.id]);
    const pg = new Client(app); await pg.devLogin(db, 'pegawai@demo.test');
    const page = await pg.get('/dashboard/fungsi/07/agensi/SELATAN-DEMO?tahun=2023&tab=mentah');
    expect(page.status).toBe(200); expect(page.text).toContain('Data mentah terhad'); expect(page.text).toContain('105.21');
    expect((await pg.get('/dashboard/fungsi/07/agensi/SELATAN-DEMO/jejak?tahun=2023')).status).toBe(403);
    expect((await pg.get('/dashboard/fungsi/07/agensi/UTARA-DEMO?tahun=2023')).status).toBe(404);
    await db.query(`INSERT INTO users(email, name, password_hash, role) VALUES ('tanpa.agensi@demo.test','Tanpa Agensi', NULL, 'agency_officer')`);
    const na = new Client(app); await na.devLogin(db, 'tanpa.agensi@demo.test');
    const fl = await na.get('/dashboard/fungsi?tahun=2023');
    expect(fl.text).toContain('Paparan ini sama untuk semua pengguna berdaftar');
    expect(fl.text).not.toMatch(/href="\/dashboard\/fungsi\/07/);
    expect((await na.get('/dashboard/fungsi/07?tahun=2023')).status).toBe(403);
  });

  it('Tiada perkataan COFOG pada dashboard; dihuraikan dalam metodologi', async () => {
    const u = new Client(app); await u.devLogin(db, 'pentadbir@mpc.local');
    for (const path of ['/dashboard?tahun=2023', '/dashboard/fungsi?tahun=2023', '/dashboard/fungsi/07?tahun=2023', '/dashboard/fungsi/07/agensi/XYZ-DEMO?tahun=2023', '/dashboard/fungsi/07/agensi/XYZ-DEMO?tahun=2023&tab=mentah']) {
      expect((await u.get(path)).text, path).not.toMatch(/COFOG/i);
    }
    const m = await u.get('/metodologi');
    expect(m.text).toContain('Classification of the Functions of Government');
    expect(m.text).toContain('07.2');
  });

  it('Siri terlaras kualiti, liputan perbelanjaan Persekutuan dan label agregat agensi yang diukur', async () => {
    const u = new Client(app); await u.devLogin(db, 'pelulus@mpc.local');
    const q = await u.get('/dashboard?tahun=2023');
    expect(q.text).toContain('Agregat agensi yang diukur');
    expect(q.text).toContain('perbelanjaan mengurus Kerajaan Persekutuan 2023');
    expect(q.text).toContain('103.49'); // siri lalai: tanpa pelarasan kualiti
    const qa = await u.get('/dashboard?tahun=2023&siri=kualiti');
    // Utara 07 (+5%), Selatan 03 (11 → 10.5 minit, rendah lebih baik) dan Selatan 09 (−2%)
    expect(qa.text).toContain('106.97'); expect(qa.text).toContain('103.88'); expect(qa.text).toContain('102.98');
    expect(qa.text).toContain('Pelarasan kualiti meliputi 9.82%');
    expect(qa.text).toContain('href="/dashboard/fungsi?tahun=2023&amp;siri=kualiti"');
    const o = await u.get('/dashboard/fungsi/07/agensi/UTARA-DEMO?tahun=2023');
    expect(o.text).toContain('faktor 1.050'); expect(o.text).toContain('bilangan pekerja × kos seorang pekerja tahun asas');
    const r = await u.get('/mpc/rujukan');
    expect(r.text).toContain('B/P.42'); expect(r.text).toContain('Kementerian Kesihatan'); expect(r.text).toContain('292,693');
  });

  it('Agensi: bilangan pekerja (semua pegawai) dan data kualiti (pentadbir agensi sahaja; kosong = tiada pelarasan)', async () => {
    const admin = new Client(app); await admin.devLogin(db, 'pentadbir@mpc.local');
    const { u, org } = await onboard(app, db, admin, 'Jabatan Pekerja Ujian', 'penyelaras@jpk.gov.my');
    await u.post('/agensi/profil', { name: org.name, vision: 'v', objectives: 'o', mandate: 'm', tindakan: 'lengkap', row_version: String(org.row_version) });
    await u.post('/agensi/fungsi', { name: 'Perkhidmatan kaunter', description: 'Kaunter perkhidmatan awam', record_sources: 'Sistem kaunter', services: '' });
    const fn = await db.one<{ id: string }>(`SELECT id FROM agency_functions WHERE org_id = $1`, [org.id]);
    await u.post(`/agensi/fungsi/${fn!.id}/output`, { name: 'Permohonan diputuskan', unit: 'permohonan', cofog_code: '01.3', measure_type: 'langsung', measure_role: 'utama' });
    const out = await db.one<{ id: string }>(`SELECT id FROM outputs WHERE org_id = $1`, [org.id]);
    // bilangan pekerja
    expect((await u.get('/agensi/pekerja')).text).toContain('Perkhidmatan kaunter');
    expect((await u.post('/agensi/pekerja', { [`h_${fn!.id}_2022`]: 'dua belas', source: 'HRMIS' })).status).toBe(400);
    expect((await u.post('/agensi/pekerja', { [`h_${fn!.id}_2022`]: '12', [`h_${fn!.id}_2023`]: '12.5', source: 'HRMIS' })).status).toBe(302);
    const w = await db.query<{ year: number; headcount: string }>(`SELECT year, headcount FROM workforce WHERE function_id = $1 ORDER BY year`, [fn!.id]);
    expect(w.map((x) => [x.year, Number(x.headcount)])).toEqual([[2022, 12], [2023, 12.5]]);
    // kualiti: penyelaras boleh simpan
    expect((await u.post(`/agensi/kualiti/${out!.id}`, { name: '', v_2022: '90' })).status).toBe(400);
    expect((await u.post(`/agensi/kualiti/${out!.id}`, { name: 'Diputuskan dalam tempoh piagam', unit: '%', direction: 'tinggi_lebih_baik', source: 'Sistem', v_2022: '90', v_2023: '95' })).status).toBe(302);
    expect((await db.query(`SELECT year FROM quality_values WHERE output_id = $1`, [out!.id])).length).toBe(2);
    // pegawai (bukan pentadbir) tidak boleh mengisi kualiti
    const pu = await db.one<{ id: string }>(`INSERT INTO users(email, name, password_hash, role) VALUES ('pegawai@jpk.gov.my','Pegawai JPK', NULL, 'agency_officer') RETURNING id`);
    await db.query(`INSERT INTO memberships(user_id, org_id, role) VALUES ($1,$2,'pegawai')`, [pu!.id, org.id]);
    const pg = new Client(app); await pg.devLogin(db, 'pegawai@jpk.gov.my');
    expect((await pg.get('/agensi/kualiti')).text).toContain('Hanya pentadbir agensi');
    expect((await pg.post(`/agensi/kualiti/${out!.id}`, { name: 'X', v_2022: '1' })).status).toBe(403);
    expect((await pg.post('/agensi/pekerja', { [`h_${fn!.id}_2024`]: '13', source: 'HRMIS' })).status).toBe(302);
    // medan yang tidak dihantar tidak dipadam
    expect((await db.query(`SELECT year FROM workforce WHERE function_id = $1`, [fn!.id])).length).toBe(3);
    // kosongkan → tiada pelarasan kualiti
    expect((await u.post(`/agensi/kualiti/${out!.id}`, { name: '', v_2022: '', v_2023: '' })).status).toBe(302);
    expect(await db.one(`SELECT 1 AS x FROM quality_indicators WHERE output_id = $1`, [out!.id])).toBeFalsy();
    // carta akaun rasmi bagi agensi baharu: Objek Sebagai mengikut buku Anggaran Perbelanjaan Persekutuan
    const chart = await db.one<{ chart_version_id: string }>(`SELECT chart_version_id FROM organisations WHERE id = $1`, [org.id]);
    expect(chart!.chart_version_id).toBe('BELANJAWAN-PERSEKUTUAN-2024');
    const k = await u.get('/agensi/kewangan?tahun=2023');
    expect(k.text).toContain('Objek Am dan Objek Sebagai'); expect(k.text).toContain('<option value="B/P.42">');
    // kunci: tahun diluluskan tidak boleh diubah (trigger)
    await db.query(`INSERT INTO annual_approvals(org_id, function_id, year, status) VALUES ($1,$2,2022,'diluluskan')`, [org.id, fn!.id]);
    await expect(db.query(`UPDATE workforce SET headcount = 99 WHERE function_id = $1 AND year = 2022`, [fn!.id])).rejects.toThrow(/SKOP_DIKUNCI/);
  });

  it('Pentadbir sistem MPC bernama dicipta daripada konfigurasi (cincangan sahaja) dan boleh log masuk', async () => {
    process.env.SEED_PENTADBIR_SISTEM_EMEL = 'pentadbir.sistem@ujian.gov.my';
    process.env.SEED_PENTADBIR_SISTEM_NAMA = 'Pentadbir Sistem Ujian (MPC)';
    process.env.SEED_PENTADBIR_SISTEM_HASH = await hashPassword('ujian-kata-laluan-12');
    try {
      const out = await seedMpcUsers(db);
      expect(out.find((x) => x.email === 'pentadbir.sistem@ujian.gov.my')!.password).toBeNull(); // kata laluan tidak dipaparkan/ditulis
      const u = await db.one(`SELECT role, is_active, password_hash FROM users WHERE lower(email) = 'pentadbir.sistem@ujian.gov.my'`);
      expect(u.role).toBe('mpc_admin'); expect(u.password_hash.startsWith('scrypt$')).toBe(true);
      await seedMpcUsers(db); // idempoten
      expect((await db.one(`SELECT count(*)::int AS n FROM users WHERE lower(email) = 'pentadbir.sistem@ujian.gov.my'`)).n).toBe(1);
      const c = new Client(app);
      expect((await c.post('/log-masuk', { email: 'pentadbir.sistem@ujian.gov.my', password: 'salah-kata-laluan' })).location).toBe('/log-masuk');
      const ok = await c.post('/log-masuk', { email: 'pentadbir.sistem@ujian.gov.my', password: 'ujian-kata-laluan-12' });
      expect(ok.status).toBe(302); expect(ok.location).toBe('/dashboard');
      const m = await c.get('/mpc/agensi');
      expect(m.status).toBe(200); expect(m.text).toContain('Pentadbir Sistem Ujian');
    } finally {
      delete process.env.SEED_PENTADBIR_SISTEM_EMEL; delete process.env.SEED_PENTADBIR_SISTEM_NAMA; delete process.env.SEED_PENTADBIR_SISTEM_HASH;
    }
  });

  it('Lupa kata laluan: pautan sekali guna, sesi lama ditamatkan', async () => {
    const u = new Client(app);
    await u.post('/log-masuk', { email: 'awam@demo.local', password: 'salah-salah' });
    expect((await u.post('/lupa-kata-laluan', { email: 'awam@demo.local' })).status).toBe(200);
    const t = resetToken((await lastMail(db, 'awam@demo.local', 'set_semula'))!.body_text);
    expect((await u.post(`/set-semula/${t}`, { password: 'pendek', confirm: 'pendek' })).status).toBe(400);
    expect((await u.post(`/set-semula/${t}`, { password: 'kata-laluan-baharu-1', confirm: 'kata-laluan-baharu-1' })).location).toBe('/log-masuk');
    expect((await u.post(`/set-semula/${t}`, { password: 'kata-laluan-baharu-2', confirm: 'kata-laluan-baharu-2' })).status).toBe(409);
    const r = await u.post('/log-masuk', { email: 'awam@demo.local', password: 'kata-laluan-baharu-1' });
    expect(r.location).toBe('/dashboard');
    // e-mel tidak berdaftar: respons sama, tiada e-mel dihantar
    expect((await new Client(app).post('/lupa-kata-laluan', { email: 'tiada@contoh.test' })).status).toBe(200);
    expect(await lastMail(db, 'tiada@contoh.test', 'set_semula')).toBeFalsy();
  });

  it('Sumber rasmi: tanpa data diluluskan, dashboard memaparkan keadaan kosong (bukan data demo)', async () => {
    config.dashboardSource = 'rasmi';
    try {
      const u = new Client(app); await u.devLogin(db, 'pelulus@mpc.local');
      const p = await u.get('/dashboard');
      expect(p.text).toContain('Belum ada data diluluskan MPC');
      expect(p.text).not.toContain('Data demonstrasi');
    } finally { config.dashboardSource = 'demo'; }
  });
});
