// Ujian penerimaan (seksyen 11) melalui HTTP terhadap aplikasi sebenar dan pangkalan data PostgreSQL (PGlite atau PG).
import { describe, it, expect, beforeAll } from 'vitest';
import { setup, Client, onboard, lastMail, tokenFrom, otpFrom } from './helpers.js';
import { seedAll } from '../src/seed/index.js';
import { computeOfficialScope, computeLiveScope } from '../src/services/measures.js';
import { d } from '../src/engine/decimal.js';
import type { Db } from '../src/db/index.js';

let db: Db; let app: any;
let admin: Client; let approver: Client;
const r2 = (x: string | null | undefined) => (x ? d(x).toFixed(2) : null);

beforeAll(async () => {
  ({ db, app } = await setup());
  admin = new Client(app); await admin.devLogin(db, 'pentadbir@mpc.local');
  approver = new Client(app); await approver.devLogin(db, 'pelulus@mpc.local');
});

describe('Ujian penerimaan MyProduktiviti', () => {
  it('1. Pemasangan baharu terus memaparkan demo XYZ: 10 fungsi, 1 agensi, angka kawalan tepat', async () => {
    const visitor = new Client(app);
    const home = await visitor.get('/');
    // Skrin pertama ialah log masuk; ruang demonstrasi (data rekaan) masih boleh dibuka tanpa akaun
    expect(home.text).toContain('Nama pengguna (e-mel)');
    expect(home.text).toContain('href="/demo"');
    const p = await visitor.get('/demo?tahun=2023');
    expect(p.status).toBe(200);
    expect(p.text).toContain('Data demonstrasi — Agensi XYZ');
    expect(p.text).toContain('1 agensi · 10 fungsi)');
    expect(p.text).not.toContain('COFOG');
    for (const v of ['103.49', '106.58', '102.98']) expect(p.text).toContain(v);
    for (const v of ['102.94', '100.00', '100.96', '103.77', '104.76', '100.99', '107.32', '101.94', '102.91', '103.85']) expect(p.text).toContain(`<td class="n strong">${v}</td>`);
    expect(p.text).toContain('Proksi demo');
    expect((p.text.match(/href="\/demo\/fungsi\/\d\d\?tahun=2023/g) ?? []).length).toBe(10);
    const tr = await visitor.get('/demo/jejak-agregat?tahun=2023');
    for (const v of ['RM1,140,000.00', 'RM1,215,000.00', 'RM1,174,000.00']) expect(tr.text).toContain(v);
    const api = JSON.parse((await visitor.get('/api/v1/ruang/demo/ringkasan')).text);
    expect(api.agensi_unik).toBe(1); expect(api.fungsi).toBe(10); expect(api.output).toBe(10);
    expect(api.tahun['2023'].indeks_produktiviti).toBe('103.49');
    const csv = await visitor.get('/demo/eksport.csv?tahun=2023');
    expect(csv.text).toContain('Data demonstrasi — Agensi XYZ');
    expect(csv.text).toContain('proksi demo');
  });

  it('1b. Laluan wajib: Ringkasan → 07 Kesihatan → Agensi XYZ → Konsultasi pesakit luar', async () => {
    const v = new Client(app);
    const l1 = await v.get('/demo?tahun=2023');
    const l2href = l1.text.match(/href="(\/demo\/fungsi\/07\?[^"]+)"/)![1].replace(/&amp;/g, '&');
    const l2 = await v.get(l2href);
    expect(l2.text).toContain('07 Kesihatan');
    const l3href = l2.text.match(/href="(\/demo\/fungsi\/07\/agensi\/XYZ-DEMO\?[^"]+)"/)![1].replace(/&amp;/g, '&');
    const l3 = await v.get(l3href);
    expect(l3.text).toContain('Konsultasi pesakit luar selesai');
    const l4href = l3.text.match(/href="([^"]+jejak[^"]+output=[^"]+)"/)![1].replace(/&amp;/g, '&');
    const l4 = await v.get(l4href);
    expect(l4.text).toContain('10,000 → 11,000');
    expect(l4.text).toContain('+10.00%'); expect(l4.text).toContain('+2.50%'); expect(l4.text).toContain('+7.32%');
    expect(l4.text).toContain('PTJ-DEMO-01'); expect(l4.text).toContain('20000 › 23000');
  });

  it('2. Seed dan import berulang tidak menggandakan rekod', async () => {
    const count = async () => (await db.one(`SELECT (SELECT count(*)::int FROM quantities) q, (SELECT count(*)::int FROM financial_records) f, (SELECT count(*)::int FROM result_snapshots) s, (SELECT count(*)::int FROM organisations) o, (SELECT count(*)::int FROM asset_groups) a`));
    const before = await count();
    await seedAll(db); await seedAll(db);
    expect(await count()).toEqual(before);
  });

  let B: Awaited<ReturnType<typeof onboard>>;
  it('3. Jemputan: diterima sekali oleh penerima sepadan; token luput, dibatalkan dan diganti ditolak', async () => {
    // pratonton tidak menggunakan token
    await admin.post('/mpc/jemputan', { org_name: 'Jabatan Ujian Jemputan', coordinator_name: 'Siti', email: 'siti@jabatan.gov.my', agency_email: 'pentadbiran@jabatan.gov.my' });
    const t1 = tokenFrom((await lastMail(db, 'siti@jabatan.gov.my', 'jemputan'))!.body_text);
    expect((await lastMail(db, 'pentadbiran@jabatan.gov.my', 'jemputan_makluman_agensi'))?.body_text).toContain('/jemputan/');
    const anon = new Client(app);
    await anon.get(`/jemputan/${t1}`); await anon.get(`/jemputan/${t1}`);
    expect((await db.one(`SELECT status FROM invitations WHERE email = 'siti@jabatan.gov.my'`)).status).toBe('aktif');
    // token disimpan sebagai cincangan sahaja
    expect((await db.one(`SELECT count(*)::int n FROM invitations WHERE token_hash = $1`, [t1])).n).toBe(0);
    // e-mel tidak sepadan ditolak
    expect((await anon.post(`/jemputan/${t1}/kod`, { email: 'orang.lain@x.my' })).status).toBe(403);
    // diganti: hantar semula -> token lama ditolak
    const inv1 = await db.one(`SELECT id FROM invitations WHERE email = 'siti@jabatan.gov.my'`);
    await admin.post(`/mpc/jemputan/${inv1.id}/hantar-semula`, {});
    const t2 = tokenFrom((await lastMail(db, 'siti@jabatan.gov.my', 'jemputan'))!.body_text);
    expect(t2).not.toBe(t1);
    expect((await anon.get(`/jemputan/${t1}`)).text).toContain('telah diganti');
    expect((await anon.post(`/jemputan/${t1}/kod`, { email: 'siti@jabatan.gov.my' })).status).toBe(400);
    // dibatalkan
    const inv2 = await db.one(`SELECT id FROM invitations WHERE email = 'siti@jabatan.gov.my' AND status = 'aktif'`);
    await admin.post(`/mpc/jemputan/${inv2.id}/batal`, { reason: 'ujian' });
    expect((await anon.get(`/jemputan/${t2}`)).text).toContain('dibatalkan');
    // luput
    await admin.post(`/mpc/jemputan/${inv2.id}/hantar-semula`, {});
    const t3 = tokenFrom((await lastMail(db, 'siti@jabatan.gov.my', 'jemputan'))!.body_text);
    await db.query(`UPDATE invitations SET expires_at = now() - interval '1 minute' WHERE status = 'aktif' AND email = 'siti@jabatan.gov.my'`);
    expect((await anon.get(`/jemputan/${t3}`)).text).toContain('luput');
    expect((await anon.post(`/jemputan/${t3}/kod`, { email: 'siti@jabatan.gov.my' })).status).toBe(400);
    // tukar penyelaras: pautan terdahulu dinyahaktifkan; penerima baharu sahaja boleh menerima
    const inv3 = await db.one(`SELECT id FROM invitations WHERE email = 'siti@jabatan.gov.my' ORDER BY created_at DESC LIMIT 1`);
    await admin.post(`/mpc/jemputan/${inv3.id}/tukar`, { coordinator_name: 'Ahmad', email: 'ahmad@jabatan.gov.my' });
    const t4 = tokenFrom((await lastMail(db, 'ahmad@jabatan.gov.my', 'jemputan'))!.body_text);
    const ahmad = new Client(app);
    await ahmad.post(`/jemputan/${t4}/kod`, { email: 'ahmad@jabatan.gov.my' });
    const otp = otpFrom((await lastMail(db, 'ahmad@jabatan.gov.my', 'kod_pengesahan'))!.body_text);
    expect((await ahmad.post(`/jemputan/${t4}/terima`, { email: 'ahmad@jabatan.gov.my', otp: '000000', name: 'A', password: 'kata-laluan-kukuh-1' })).status).toBe(400);
    const ok = await ahmad.post(`/jemputan/${t4}/terima`, { email: 'ahmad@jabatan.gov.my', otp, name: 'Ahmad', password: 'kata-laluan-kukuh-1' });
    expect(ok.status).toBe(302); expect(ok.location).toBe('/agensi');
    // diterima sekali sahaja
    const again = new Client(app);
    expect((await again.post(`/jemputan/${t4}/terima`, { email: 'ahmad@jabatan.gov.my', otp, name: 'X', password: 'kata-laluan-kukuh-1' })).status).toBe(409);
    // log masuk pertama -> Daftar profil agensi
    const home = await ahmad.get('/agensi');
    expect(home.location).toBe('/agensi/profil');
    expect((await ahmad.get('/agensi/profil')).text).toContain('Daftar profil agensi');
  });

  it('4 & 5. Pendaftaran, cadangan AI (alasan, rujukan, kod tidak sah ditolak, soalan), draf kuantiti sebelum kelulusan', async () => {
    B = await onboard(app, db, admin, 'Jabatan Kesihatan Ujian', 'penyelaras@jku.gov.my');
    const u = B.u;
    expect(B.acc.status).toBe(302);
    const org = B.org;
    let r = await u.post('/agensi/profil', { name: org.name, vision: 'Rakyat sihat', objectives: 'Akses rawatan', mandate: 'Akta (ujian)', tindakan: 'lengkap', row_version: String(org.row_version) });
    expect(r.status).toBe(302);
    // fungsi kabur -> soalan penjelasan
    r = await u.post('/agensi/fungsi', { name: 'Urusan am', description: 'Pelbagai urusan', services: '' });
    const vagueId = r.location!.split('/').pop()!;
    await u.post(`/agensi/fungsi/${vagueId}/ai`, {});
    let page = await u.get(`/agensi/fungsi/${vagueId}`);
    expect(page.text).toContain('Soalan penjelasan');
    expect(page.text).toContain('Apakah perkhidmatan utama');
    // fungsi jelas + penanda ujian kod tidak sah
    r = await u.post('/agensi/fungsi', { name: 'Perkhidmatan klinik', description: 'Klinik kesihatan menyediakan konsultasi pesakit luar kepada penduduk setempat setiap hari bekerja [uji-kod-tidak-sah]', beneficiaries: 'Pesakit', record_sources: 'Sistem rekod pesakit klinik', services: 'Konsultasi pesakit luar' });
    const fnId = r.location!.split('/').pop()!;
    await u.post(`/agensi/fungsi/${fnId}/ai`, {});
    page = await u.get(`/agensi/fungsi/${fnId}`);
    expect(page.text).toContain('Konsultasi pesakit luar selesai');
    expect(page.text).toContain('07.2');
    expect(page.text).toContain('Alasan (cadangan model)');
    expect(page.text).toContain('COFOG 1999 (UN), kod 07.2');
    expect(page.text).toContain('Ditolak oleh semakan rujukan');
    expect(page.text).toContain('“11.9” tidak wujud');
    // jana semula untuk profil yang sama tidak mencipta pendua
    await u.post(`/agensi/fungsi/${fnId}/ai`, {});
    expect((await db.one(`SELECT count(*)::int n FROM ai_suggestions WHERE function_id = $1`, [fnId])).n).toBe(1);
    // kegagalan AI: draf kekal, cuba semula tanpa pendua
    const failFn = (await u.post('/agensi/fungsi', { name: 'Fungsi gagal', description: 'klinik pesakit luar [uji-gagal]', record_sources: 'x' })).location!.split('/').pop()!;
    await u.post(`/agensi/fungsi/${failFn}/ai`, {}); await u.post(`/agensi/fungsi/${failFn}/ai`, {});
    const fr = await db.query(`SELECT status, attempts FROM ai_suggestions WHERE function_id = $1`, [failFn]);
    expect(fr.length).toBe(1); expect(fr[0].status).toBe('gagal'); expect(fr[0].attempts).toBe(2);
    expect((await db.one(`SELECT name FROM agency_functions WHERE id = $1`, [failFn])).name).toBe('Fungsi gagal');
    // terima cadangan (idempoten)
    const sid = (await db.one(`SELECT id FROM ai_suggestions WHERE function_id = $1`, [fnId])).id;
    r = await u.post(`/agensi/fungsi/${fnId}/ai/${sid}/terima/0`, {});
    await u.post(`/agensi/fungsi/${fnId}/ai/${sid}/terima/0`, {});
    expect((await db.one(`SELECT count(*)::int n FROM outputs WHERE function_id = $1`, [fnId])).n).toBe(1);
    const outId = r.location!.split('/').pop()!;
    // indeks item ditolak tidak boleh diterima
    expect((await u.post(`/agensi/fungsi/${fnId}/ai/${sid}/terima/5`, {})).status).toBe(400);
    // 4. draf kuantiti 2022 sebelum definisi diluluskan
    r = await u.post(`/agensi/output/${outId}/kuantiti`, { status_2022: 'nilai', value_2022: '1000', source_2022: 'Sistem klinik', status_2023: 'nilai', value_2023: '1100', source_2023: 'Sistem klinik' });
    expect(r.status).toBe(302);
    const q = await db.query(`SELECT year, value, entry_status FROM quantities WHERE output_id = $1 ORDER BY year`, [outId]);
    expect(q.map((x: any) => [x.year, d(x.value).toString(), x.entry_status])).toEqual([[2022, '1000', 'draf'], [2023, '1100', 'draf']]);
    const off = await computeOfficialScope(db, [org.id]);
    expect(off.measures.length).toBe(0); // draf tidak masuk laporan rasmi
    const rep = await u.get('/laporan');
    expect(rep.text).toContain('Tiada data dalam skop ini');
    (B as any).fnId = fnId; (B as any).outId = outId;
  });

  it('Aliran definisi: semakan agensi → disahkan agensi → semakan MPC → diluluskan (versi dikunci)', async () => {
    const { u } = B; const outId = (B as any).outId;
    const def = await db.one(`SELECT * FROM output_definitions WHERE output_id = $1`, [outId]);
    expect(def.status).toBe('cadangan_sistem');
    // pelulus tidak boleh meluluskan sebelum dihantar
    expect((await approver.post(`/mpc/definisi/${def.id}/keputusan`, { keputusan: 'lulus' })).status).toBe(409);
    await u.post(`/agensi/definisi/${def.id}/sahkan`, {});
    await u.post(`/agensi/definisi/${def.id}/hantar`, {});
    expect((await db.one(`SELECT status FROM output_definitions WHERE id = $1`, [def.id])).status).toBe('semakan_mpc');
    // agensi tidak boleh meluluskan; pentadbir juga tidak (pemisahan tugas)
    expect((await u.post(`/mpc/definisi/${def.id}/keputusan`, { keputusan: 'lulus' })).status).toBe(403);
    expect((await admin.post(`/mpc/definisi/${def.id}/keputusan`, { keputusan: 'lulus' })).status).toBe(403);
    // kembali memerlukan alasan
    expect((await approver.post(`/mpc/definisi/${def.id}/keputusan`, { keputusan: 'kembali', reason: '' })).status).toBe(400);
    expect((await approver.post(`/mpc/definisi/${def.id}/keputusan`, { keputusan: 'lulus' })).status).toBe(302);
    const after = await db.one(`SELECT status, is_locked FROM output_definitions WHERE id = $1`, [def.id]);
    expect(after).toEqual({ status: 'diluluskan', is_locked: true });
    await expect(db.query(`UPDATE output_definitions SET unit = 'x' WHERE id = $1`, [def.id])).rejects.toThrow(/REKOD_DIKUNCI/);
    // borang input tahun terbuka kekal boleh diisi
    expect((await u.post(`/agensi/output/${outId}/kuantiti`, { status_2023: 'nilai', value_2023: '1100', source_2023: 'Sistem klinik (semakan)' })).status).toBe(302);
  });

  it('6. Agihan RM120,000 40/25/15% → 48k/30k/18k + 24k gunasama (mod % dan RM), tanpa pengesahan baki', async () => {
    const { u } = B; const fnId = (B as any).fnId;
    // dua output tambahan untuk menguji tiga lajur
    for (const name of ['Vaksinasi', 'Saringan']) await u.post(`/agensi/fungsi/${fnId}/output`, { name, unit: 'kes', measure_type: 'langsung', measure_role: 'sokongan', cofog_code: '07.2', completion_point: 'x', record_source: 'x' });
    const outs = await db.query(`SELECT id, name FROM outputs WHERE function_id = $1 ORDER BY created_at`, [fnId]);
    await u.post('/agensi/kewangan', { year: '2024', function_id: fnId, ptj_code: 'P1', vot_code: 'V1', programme: 'Agihan', object_code: '28000', amount: '120000', source_ref: 'AGIHAN-1' });
    const rec = await db.one(`SELECT * FROM financial_records WHERE source_ref = 'AGIHAN-1'`);
    let r = await u.post(`/agensi/kewangan/${rec.id}/agihan`, { mode: 'peratus', row_version: String(rec.row_version), [`o_${outs[0].id}`]: '40', [`o_${outs[1].id}`]: '25', [`o_${outs[2].id}`]: '15' });
    expect(r.status).toBe(302);
    let a = await db.query(`SELECT amount FROM cost_allocations WHERE record_id = $1 ORDER BY amount DESC`, [rec.id]);
    expect(a.map((x: any) => d(x.amount).toFixed(2))).toEqual(['48000.00', '30000.00', '18000.00']);
    expect(d((await db.one(`SELECT shared_amount FROM financial_records WHERE id = $1`, [rec.id])).shared_amount).toFixed(2)).toBe('24000.00');
    const rv = (await db.one(`SELECT row_version FROM financial_records WHERE id = $1`, [rec.id])).row_version;
    r = await u.post(`/agensi/kewangan/${rec.id}/agihan`, { mode: 'rm', row_version: String(rv), [`o_${outs[0].id}`]: '48000', [`o_${outs[1].id}`]: '30000', [`o_${outs[2].id}`]: '18000' });
    a = await db.query(`SELECT amount FROM cost_allocations WHERE record_id = $1 ORDER BY amount DESC`, [rec.id]);
    expect(a.map((x: any) => d(x.amount).toFixed(2))).toEqual(['48000.00', '30000.00', '18000.00']);
    expect(d((await db.one(`SELECT shared_amount FROM financial_records WHERE id = $1`, [rec.id])).shared_amount).toFixed(2)).toBe('24000.00');
    // melebihi 100% dihalang
    const rv2 = (await db.one(`SELECT row_version FROM financial_records WHERE id = $1`, [rec.id])).row_version;
    expect((await u.post(`/agensi/kewangan/${rec.id}/agihan`, { mode: 'peratus', row_version: String(rv2), [`o_${outs[0].id}`]: '80', [`o_${outs[1].id}`]: '30' })).status).toBe(400);
    // perubahan serentak (versi lama) ditolak
    expect((await u.post(`/agensi/kewangan/${rec.id}/agihan`, { mode: 'peratus', row_version: '1', [`o_${outs[0].id}`]: '10' })).status).toBe(409);
    await u.post(`/agensi/kewangan/${rec.id}/padam`, {});
  });

  it('Persediaan pengukuran: rujukan diterbitkan, kewangan 2022–2023 dan import CSV berulang tanpa pendua (2)', async () => {
    const { u } = B; const fnId = (B as any).fnId; const outId = (B as any).outId;
    // Pentadbir menerbitkan deflator rasmi ujian
    let r = await admin.post('/mpc/rujukan/deflator', { id: 'UJIAN-DEFLATOR-1', label: 'Deflator ujian 1', source: 'Ujian automatik', rows: 'buruh,*,2022,100\nburuh,*,2023,105\nbekalan,*,2022,100\nbekalan,*,2023,105\ncfc,*,2022,100\ncfc,*,2023,105', apply: 'ya' });
    expect(r.status).toBe(302);
    await expect(db.query(`UPDATE deflators SET index_value = 999 WHERE version_id = 'UJIAN-DEFLATOR-1'`)).rejects.toThrow(/REKOD_DIKUNCI/);
    // Import CSV: induk 20000 + anak, gaji 100% kepada output utama
    const vaks = (await db.one(`SELECT code FROM outputs WHERE function_id = $1 AND name = 'Vaksinasi'`, [fnId])).code;
    const main = (await db.one(`SELECT code FROM outputs WHERE id = $1`, [outId])).code;
    const csv = [
      `tahun,ptj_kod,vot_kod,program,aktiviti,kod_objek,fungsi,jenis_amaun,amaun_rm,rujukan_sumber,keterangan,agihan_${main},agihan_${vaks}`,
      `2022,P1,V1,Klinik,Rawatan,11000,Perkhidmatan klinik,sebenar,"60,000.00",GL22-1,Gaji,100,`,
      `2022,P1,V1,Klinik,Rawatan,20000,Perkhidmatan klinik,sebenar,40000.00,GL22-2,Induk bekalan,,`,
      `2022,P1,V1,Klinik,Rawatan,23000,Perkhidmatan klinik,sebenar,10000.00,GL22-3,Utiliti,100,`,
      `2022,P1,V1,Klinik,Rawatan,27000,Perkhidmatan klinik,sebenar,30000.00,GL22-4,Bekalan,100,`,
      `2023,P1,V1,Klinik,Rawatan,11000,Perkhidmatan klinik,sebenar,63000.00,GL23-1,Gaji,100,`,
      `2023,P1,V1,Klinik,Rawatan,27000,Perkhidmatan klinik,sebenar,42000.00,GL23-4,Bekalan,100,`,
      `2023,P1,V1,Klinik,Rawatan,99999,Perkhidmatan klinik,sebenar,5.00,GL23-X,Kod salah,,`,
    ].join('\n');
    const up = async () => { const fd = new FormData(); fd.set('fail', new File([csv], 'kewangan.csv', { type: 'text/csv' })); return u.post('/agensi/import', fd); };
    r = await up(); expect(r.status).toBe(302);
    const imp1 = r.location!.split('/').pop()!;
    const prev = await u.get(`/agensi/import/${imp1}`);
    expect(prev.text).toContain('Kod objek “99999” tidak sah');
    expect(prev.text).toContain('Sepadan'); // rekonsiliasi induk 20000 = 10000 + 30000
    r = await u.post(`/agensi/import/${imp1}/sahkan`, {});
    const i1 = await db.one(`SELECT rows_inserted, rows_updated, rows_unchanged, rows_error FROM imports WHERE id = $1`, [imp1]);
    expect(i1).toEqual({ rows_inserted: 6, rows_updated: 0, rows_unchanged: 0, rows_error: 1 });
    const n1 = (await db.one(`SELECT count(*)::int n FROM financial_records WHERE org_id = $1`, [B.org.id])).n;
    r = await up(); const imp2 = r.location!.split('/').pop()!;
    await u.post(`/agensi/import/${imp2}/sahkan`, {});
    const i2 = await db.one(`SELECT rows_inserted, rows_updated, rows_unchanged FROM imports WHERE id = $1`, [imp2]);
    expect(i2).toEqual({ rows_inserted: 0, rows_updated: 0, rows_unchanged: 6 });
    expect((await db.one(`SELECT count(*)::int n FROM financial_records WHERE org_id = $1`, [B.org.id])).n).toBe(n1);
    // 8 (melalui DB): induk 40,000 dan anak 40,000 -> input bekalan 40,000
    const live = await computeLiveScope(db, [B.org.id]);
    const m = live.measures.find((x) => x.functionId === fnId)!;
    expect(d(m.years[2022].input.components.bekalan.nominal).toFixed(2)).toBe('40000.00');
    expect(d(m.years[2022].input.totalBase!).toFixed(2)).toBe('100000.00');
    expect(d(m.years[2023].input.totalBase!).toFixed(2)).toBe('100000.00');
    expect(r2(m.years[2023].productivityIndex)).toBe('110.00');
  });

  it('14 & Takrif siap: kelulusan tahunan → laporan terkunci; suntingan/import/API ditolak; pindaan versi baharu; rujukan baharu tidak mengubah laporan', async () => {
    const { u } = B; const fnId = (B as any).fnId; const outId = (B as any).outId;
    // 2023 tidak boleh diluluskan sebelum tahun asas
    await u.post('/agensi/hantar', { function_id: fnId, year: '2023' });
    const a23 = await db.one(`SELECT id FROM annual_approvals WHERE function_id = $1 AND year = 2023`, [fnId]);
    expect((await approver.post(`/mpc/tahunan/${a23.id}/keputusan`, { keputusan: 'diluluskan' })).status).toBe(409);
    await u.post('/agensi/hantar', { function_id: fnId, year: '2022' });
    const a22 = await db.one(`SELECT id FROM annual_approvals WHERE function_id = $1 AND year = 2022`, [fnId]);
    expect((await approver.post(`/mpc/tahunan/${a22.id}/keputusan`, { keputusan: 'diluluskan' })).status).toBe(302);
    // 2022 dikunci tidak menghalang pengisian 2023 (2023 masih dalam semakan — kembalikan dahulu)
    await approver.post(`/mpc/tahunan/${a23.id}/keputusan`, { keputusan: 'dikembalikan', reason: 'Semak sumber 2023' });
    expect((await u.post(`/agensi/output/${outId}/kuantiti`, { status_2023: 'nilai', value_2023: '1100', source_2023: 'Sistem klinik v2' })).status).toBe(302);
    await u.post('/agensi/hantar', { function_id: fnId, year: '2023' });
    const a23b = await db.one(`SELECT id FROM annual_approvals WHERE function_id = $1 AND year = 2023 AND status = 'semakan_mpc'`, [fnId]);
    expect((await approver.post(`/mpc/tahunan/${a23b.id}/keputusan`, { keputusan: 'diluluskan' })).status).toBe(302);

    // Laporan rasmi terkunci
    const rep = await u.get('/laporan?tahun=2023');
    expect(rep.text).toContain('Diluluskan MPC · Dikunci');
    expect(rep.text).toContain('110.00');
    const snaps = await db.query(`SELECT * FROM result_snapshots WHERE function_id = $1 ORDER BY year`, [fnId]);
    expect(snaps.map((s: any) => [s.year, s.status])).toEqual([[2022, 'berkuat_kuasa'], [2023, 'berkuat_kuasa']]);
    expect(snaps[1].content_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(snaps[1].inputs.context.deflatorVersion).toBe('UJIAN-DEFLATOR-1');
    // Draf output sokongan/definisi belum diluluskan tidak termasuk dalam petikan
    expect(snaps[1].results.measure.outputs.map((o: any) => o.id)).toEqual([outId]);

    // Suntingan ditolak: borang, API, import, SQL terus, kerja latar (trigger)
    const q23 = await db.one(`SELECT * FROM quantities WHERE output_id = $1 AND year = 2023 AND is_current`, [outId]);
    expect(q23.locked_approval_id).toBeTruthy();
    const api = await u.post(`/api/v1/agensi/${B.org.id}/kuantiti`, { output_id: outId, year: '2023', value_status: 'nilai', value: '9999' }, { json: true });
    expect(api.status).toBe(409);
    expect((await u.post('/agensi/kewangan', { year: '2023', function_id: fnId, ptj_code: 'P1', vot_code: 'V1', programme: 'Klinik', activity: 'Rawatan', object_code: '11000', amount: '1', source_ref: 'GL23-1' })).status).toBe(409);
    expect((await u.post('/agensi/kewangan', { year: '2023', function_id: fnId, ptj_code: 'P9', vot_code: 'V9', object_code: '21000', amount: '5', source_ref: 'BAHARU' })).status).toBe(409);
    await expect(db.query(`UPDATE quantities SET value = 1 WHERE id = $1`, [q23.id])).rejects.toThrow(/REKOD_DIKUNCI/);
    await expect(db.query(`DELETE FROM financial_records WHERE org_id = $1 AND year = 2022`, [B.org.id])).rejects.toThrow(/REKOD_DIKUNCI/);
    const csv = `tahun,ptj_kod,vot_kod,program,aktiviti,kod_objek,fungsi,amaun_rm,rujukan_sumber,keterangan\n2023,P1,V1,Klinik,Rawatan,11000,Perkhidmatan klinik,70000.00,GL23-1,Gaji`;
    const fd = new FormData(); fd.set('fail', new File([csv], 'ubah.csv', { type: 'text/csv' }));
    const imp = (await u.post('/agensi/import', fd)).location!.split('/').pop()!;
    await u.post(`/agensi/import/${imp}/sahkan`, {});
    const ir = await db.one(`SELECT rows_updated, rows_error, error_report FROM imports WHERE id = $1`, [imp]);
    expect(ir.rows_updated).toBe(0); expect(ir.rows_error).toBe(1);
    expect(JSON.stringify(ir.error_report)).toContain('dikunci');

    // Rujukan baharu tidak mengubah laporan rasmi terdahulu
    const offBefore = await computeOfficialScope(db, [B.org.id]);
    await admin.post('/mpc/rujukan/deflator', { id: 'UJIAN-DEFLATOR-2', label: 'Deflator ujian 2', source: 'Ujian', rows: 'buruh,*,2022,100\nburuh,*,2023,120\nbekalan,*,2022,100\nbekalan,*,2023,120\ncfc,*,2022,100\ncfc,*,2023,120', apply: 'ya' });
    const offAfter = await computeOfficialScope(db, [B.org.id]);
    expect(offAfter.aggregate.years[2023].productivityIndex).toBe(offBefore.aggregate.years[2023].productivityIndex);
    const live = await computeLiveScope(db, [B.org.id]);
    expect(live.aggregate.years[2023].productivityIndex).not.toBe(offBefore.aggregate.years[2023].productivityIndex);

    // Mohon pindaan -> versi baharu; versi asal, pelulus dan petikan asal dikekalkan
    const fdA = new FormData();
    fdA.set('entity_type', 'kuantiti'); fdA.set('entity_id', q23.id); fdA.set('value_status', 'nilai'); fdA.set('value', '1210'); fdA.set('reason', 'Rekod lewat dimasukkan');
    fdA.set('fail', new File(['bukti pindaan'], 'bukti.txt', { type: 'text/plain' }));
    expect((await u.post('/agensi/pindaan', fdA)).status).toBe(302);
    const am = await db.one(`SELECT * FROM amendments WHERE entity_id = $1`, [q23.id]);
    expect(am.status).toBe('menunggu');
    expect((await approver.post(`/mpc/pindaan/${am.id}/keputusan`, { keputusan: 'diluluskan', reason: 'Bukti mencukupi' })).status).toBe(302);
    const versions = await db.query(`SELECT value, is_current, version_no, superseded_by FROM quantities WHERE output_id = $1 AND year = 2023 ORDER BY version_no`, [outId]);
    expect(versions.map((v: any) => [d(v.value).toString(), v.is_current, v.version_no])).toEqual([['1100', false, 1], ['1210', true, 2]]);
    const s23 = await db.query(`SELECT version_no, status, amendment_id, approved_by FROM result_snapshots WHERE function_id = $1 AND year = 2023 ORDER BY version_no`, [fnId]);
    expect(s23.map((s: any) => [s.version_no, s.status])).toEqual([[1, 'digantikan'], [2, 'berkuat_kuasa']]);
    expect(s23[0].approved_by).toBeTruthy();
    const off2 = await computeOfficialScope(db, [B.org.id]);
    expect(r2(off2.measures[0].years[2023].outputIndex)).toBe('121.00');
    // Jejak audit
    const acts = (await db.query(`SELECT action FROM audit_log WHERE org_id = $1`, [B.org.id])).map((x: any) => x.action);
    for (const a of ['jemputan.terima', 'ai.cadangan', 'definisi.sahkan', 'definisi.lulus', 'data_tahunan.diluluskan', 'pindaan.mohon', 'pindaan.diluluskan', 'import.sahkan']) expect(acts).toContain(a);
    await expect(db.query(`DELETE FROM audit_log`)).rejects.toThrow();
  });

  it('13. Agensi A tidak boleh membaca atau mengubah agensi B melalui URL, API, eksport, fail atau AI', async () => {
    const A = await onboard(app, db, admin, 'Jabatan Lain Ujian', 'penyelaras@jlu.gov.my');
    const a = A.u;
    const fnId = (B as any).fnId; const outId = (B as any).outId;
    const file = await db.one(`SELECT id FROM evidence_files WHERE org_id = $1 LIMIT 1`, [B.org.id]);
    expect(file).toBeTruthy();
    expect((await a.get(`/agensi/output/${outId}`)).status).toBe(404);
    expect((await a.get(`/agensi/fungsi/${fnId}`)).status).toBe(404);
    expect((await a.get(`/api/v1/agensi/${B.org.id}/ukuran`)).status).toBe(404);
    expect((await a.post(`/api/v1/agensi/${B.org.id}/kuantiti`, { output_id: outId, year: '2024', value: '1' }, { json: true })).status).toBe(404);
    expect((await a.post(`/agensi/fungsi/${fnId}/ai`, {})).status).toBe(404);
    expect((await a.post(`/agensi/output/${outId}/kuantiti`, { status_2024: 'nilai', value_2024: '5' })).status).toBe(404);
    expect((await a.get(`/fail/${file.id}`)).status).toBe(404);
    expect((await a.get(`/agensi/kewangan?org=${B.org.id}`)).status).toBe(403);
    const exp = await a.get('/laporan/eksport.csv?tahun=2023');
    expect(exp.text).not.toContain('Jabatan Kesihatan Ujian');
    const rec = await db.one(`SELECT id FROM financial_records WHERE org_id = $1 AND locked_approval_id IS NULL LIMIT 1`, [B.org.id]);
    if (rec) expect((await a.post(`/agensi/kewangan/${rec.id}/padam`, {})).status).toBe(404);
    // tanpa log masuk: halaman rasmi memerlukan log masuk
    const anon = new Client(app);
    expect((await anon.get('/laporan')).status).toBe(302);
    expect((await anon.get(`/api/v1/agensi/${B.org.id}/ukuran`)).status).toBe(401);
    // CSRF: POST tanpa token ditolak
    const raw = await app.request('/agensi/profil', { method: 'POST', body: 'name=x', headers: { 'content-type': 'application/x-www-form-urlencoded', cookie: [...a.jar].map(([k, v]) => `${k}=${v}`).join('; ') } });
    expect(raw.status).toBe(403);
    // MPC boleh membaca, tetapi tidak menulis data agensi
    expect((await approver.get(`/api/v1/agensi/${B.org.id}/ukuran`)).status).toBe(200);
    expect((await approver.post(`/api/v1/agensi/${B.org.id}/kuantiti`, { output_id: outId, year: '2024', value: '1' }, { json: true })).status).toBe(404);
    // demo adalah baca sahaja
    const demoOrg = await db.one(`SELECT id FROM organisations WHERE code = 'XYZ-DEMO'`);
    expect((await a.post(`/api/v1/agensi/${demoOrg.id}/kuantiti`, { output_id: 'x', year: '2024', value: '1' }, { json: true })).status).toBe(403);
  });

  it('Templat import: contoh sah lulus sepenuhnya, contoh ralat ditolak baris demi baris (CSV dan XLSX)', async () => {
    const fs = await import('node:fs');
    const { u } = B;
    for (const ext of ['csv', 'xlsx']) {
      for (const [name, okRows, errRows] of [['contoh-sah', 6, 0], ['contoh-ralat', 1, 8]] as const) {
        const fd = new FormData(); fd.set('fail', new File([fs.readFileSync(`templates/${name}.${ext}`)], `${name}.${ext}`));
        const r = await u.post('/agensi/import', fd);
        expect(r.status).toBe(302);
        const imp = await db.one(`SELECT rows_ok, rows_error, reconciliation FROM imports WHERE id = $1`, [r.location!.split('/').pop()]);
        expect([name, ext, imp.rows_ok, imp.rows_error]).toEqual([name, ext, okRows, errRows]);
        if (name === 'contoh-sah') expect(imp.reconciliation[0].status).toBe('sepadan');
      }
    }
  });

  it('11. Senario klinik menghasilkan wajaran dan indeks seksyen 9 (dipaparkan)', async () => {
    const p = await new Client(app).get('/ujian/klinik/fungsi/07/agensi/KLINIK-UJIAN/jejak?tahun=2023');
    for (const v of ['53.33%', '30.67%', '16.00%', '105.33', '103.33', '101.94', 'RM474,000.00', 'RM465,000.00', 'RM215,000.00', 'RM123,000.00', 'RM62,000.00', 'RM240,000.00', 'RM138,000.00', 'RM72,000.00']) expect(p.text).toContain(v);
    const demo = await new Client(app).get('/demo?tahun=2023');
    expect(demo.text).not.toContain('Klinik Ujian');
  });

  it('15. Navigasi empat peringkat mengekalkan tahun dan skop', async () => {
    const v = new Client(app);
    const l1 = await v.get('/demo?tahun=2022');
    expect(l1.text).toContain('href="/demo/fungsi/05?tahun=2022&amp;asas=2022"');
    const l2 = await v.get('/demo/fungsi/05?tahun=2022&asas=2022');
    expect(l2.text).toContain('href="/demo/fungsi/05/agensi/XYZ-DEMO?tahun=2022&amp;asas=2022"');
    expect(l2.text).toContain('href="/demo?tahun=2022&amp;asas=2022"');
    const l3 = await v.get('/demo/fungsi/05/agensi/XYZ-DEMO?tahun=2022&asas=2022');
    expect(l3.text).toContain('jejak?tahun=2022&amp;asas=2022');
    expect(l3.text).toContain('href="/demo/fungsi/05?tahun=2022&amp;asas=2022"');
  });

  it('Tetap semula demo hanya menyentuh data demo', async () => {
    const officialBefore = await db.one(`SELECT (SELECT count(*)::int FROM quantities q JOIN organisations o ON o.id = q.org_id WHERE o.space = 'rasmi') q, (SELECT count(*)::int FROM result_snapshots s JOIN organisations o ON o.id = s.org_id WHERE o.space = 'rasmi') s`);
    expect((await admin.post('/mpc/demo/tetap-semula', {})).status).toBe(302);
    const officialAfter = await db.one(`SELECT (SELECT count(*)::int FROM quantities q JOIN organisations o ON o.id = q.org_id WHERE o.space = 'rasmi') q, (SELECT count(*)::int FROM result_snapshots s JOIN organisations o ON o.id = s.org_id WHERE o.space = 'rasmi') s`);
    expect(officialAfter).toEqual(officialBefore);
    expect((await new Client(app).get('/demo?tahun=2023')).text).toContain('103.49');
    // trigger: konteks tetap semula demo tidak boleh memadam data rasmi
    await expect(db.tx(async (t) => { await t.query(`SELECT set_config('myprod.reset_ruang', 'demo', true)`); await t.query(`DELETE FROM quantities WHERE org_id = $1`, [B.org.id]); })).rejects.toThrow(/REKOD_DIKUNCI/);
  });
});
