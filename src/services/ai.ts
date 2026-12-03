// Cadangan output melalui AI. Model hanya MENCADANGKAN; kod COFOG disemak terhadap jadual rujukan berversi,
// rujukan definisi diambil daripada jadual (bukan daripada model), dan pengesahan dibuat oleh pengguna berkuasa.
import type { Db } from '../db/index.js';
import { AppError } from '../db/index.js';
import { config } from '../config.js';
import { sha256 } from './passwords.js';
import { audit, type Actor } from './audit.js';
import { COFOG_VERSION, ATKINSON_CRITERIA } from '../seed/reference.js';

export interface FunctionProfile { orgName: string; functionName: string; description: string; objective: string; mandate: string; beneficiaries: string; services: string[]; recordSources: string }
export interface RawItem {
  cofog_code: string; rationale: string; output_name: string; recipient: string; unit: string; completion_point: string; period?: string;
  dedup_method: string; record_sources: string; quality_check: string; measure_type: string; measure_role?: string; service?: string;
  atkinson?: Record<string, string>;
}
export interface RawSuggestion { items: RawItem[]; questions: string[]; notes?: string[] }
export interface AiAdapter { name: string; model: string | null; label: string; suggest(p: FunctionProfile): Promise<RawSuggestion> }

// ---------------- Adapter ujian (deterministik; dilabel jelas) ----------------
type Rule = { re: RegExp; code: string; out: string; unit: string; done: string; dedup: string; type?: 'langsung' | 'proksi'; q?: string[] };
const RULES: Rule[] = [
  { re: /bayaran balik cukai|cukai|hasil dalam negeri/i, code: '01.1', out: 'Permohonan bayaran balik cukai yang diputuskan', unit: 'permohonan', done: 'Keputusan direkodkan dalam sistem', dedup: 'Satu permohonan dikira sekali walaupun dikemukakan semula' },
  { re: /pertahanan|tentera|kesiagaan/i, code: '02.1', out: 'Hari-unit memenuhi tahap kesiagaan', unit: 'hari-unit', done: 'Hari unit disahkan memenuhi tahap kesiagaan', dedup: 'Satu unit sehari', type: 'proksi', q: ['Adakah terdapat rekod operasi yang mengukur perkhidmatan pertahanan secara langsung, atau hanya proksi kesiagaan?'] },
  { re: /bomba|kebakaran|penyelamat/i, code: '03.2', out: 'Insiden kebakaran dan penyelamat yang dihadiri', unit: 'insiden', done: 'Insiden ditutup selepas kehadiran', dedup: 'Satu insiden dikira sekali walaupun beberapa jentera hadir (tiga jentera ≠ tiga insiden)' },
  { re: /polis|jenayah|rondaan/i, code: '03.1', out: 'Kes siasatan yang diselesaikan', unit: 'kes', done: 'Kes ditutup dalam sistem', dedup: 'Satu nombor kes' },
  { re: /mahkamah|perbicaraan/i, code: '03.3', out: 'Kes mahkamah yang diselesaikan', unit: 'kes', done: 'Penghakiman direkodkan', dedup: 'Satu nombor kes' },
  { re: /penjara|banduan/i, code: '03.4', out: 'Hari-banduan dalam jagaan', unit: 'hari-banduan', done: 'Kiraan harian', dedup: 'Satu banduan sehari' },
  { re: /lesen|pelesenan|permit/i, code: '04.1', out: 'Permohonan lesen yang diputuskan', unit: 'permohonan', done: 'Keputusan lesen dibuat', dedup: 'Satu permohonan bagi setiap nombor rujukan',
    q: ['Apakah jenis lesen yang dikeluarkan, dan adakah setiap jenis memerlukan usaha pemprosesan yang berbeza?', 'Adakah rekod menandakan permohonan diterima, keputusan dibuat, atau keputusan dimaklumkan kepada pemohon? Titik siap mana yang paling boleh dipercayai?'] },
  { re: /produktiviti|penambahbaikan perusahaan/i, code: '04.1', out: 'Projek penambahbaikan produktiviti perusahaan yang disiapkan', unit: 'projek', done: 'Laporan akhir projek diterima pelanggan', dedup: 'Satu projek bagi setiap perusahaan dan kitaran' },
  { re: /jalan|lorong|turapan/i, code: '04.5', out: 'Kilometer-lorong siap disenggara mengikut spesifikasi', unit: 'km-lorong', done: 'Kerja disahkan siap mengikut spesifikasi', dedup: 'Segmen jalan dikira sekali setahun' },
  { re: /pertanian|perikanan|ternakan/i, code: '04.2', out: 'Khidmat pengembangan pertanian yang disampaikan', unit: 'lawatan', done: 'Laporan lawatan direkodkan', dedup: 'Satu lawatan setiap pelanggan sehari' },
  { re: /air sisa|kumbahan/i, code: '05.2', out: 'Meter padu air sisa dirawat', unit: 'meter padu', done: 'Bacaan meter loji', dedup: 'Bacaan pukal' },
  { re: /sisa|sampah|kutipan/i, code: '05.1', out: 'Tan sisa domestik dikutip', unit: 'tan', done: 'Timbangan di tapak pelupusan', dedup: 'Satu tiket timbang' },
  { re: /bekalan air|air terawat|air bersih/i, code: '06.3', out: 'Meter padu air terawat dibekalkan', unit: 'meter padu', done: 'Bacaan meter pukal pengeluaran', dedup: 'Bacaan pukal' },
  { re: /perumahan|rumah/i, code: '06.1', out: 'Unit rumah siap diserahkan', unit: 'unit', done: 'Kunci diserahkan', dedup: 'Satu unit' },
  { re: /klinik|pesakit luar/i, code: '07.2', out: 'Konsultasi pesakit luar selesai', unit: 'konsultasi', done: 'Konsultasi ditutup dalam sistem rekod pesakit', dedup: 'Satu konsultasi setiap lawatan pesakit' },
  { re: /hospital|wad/i, code: '07.3', out: 'Episod rawatan pesakit dalam yang selesai', unit: 'episod', done: 'Discaj direkodkan', dedup: 'Satu episod kemasukan' },
  { re: /vaksin|imunisasi|kesihatan awam/i, code: '07.4', out: 'Dos vaksin diberikan', unit: 'dos', done: 'Dos direkodkan', dedup: 'Satu dos setiap individu' },
  { re: /perpustakaan/i, code: '08.2', out: 'Pinjaman bahan perpustakaan', unit: 'pinjaman', done: 'Transaksi pinjaman direkodkan', dedup: 'Satu transaksi' },
  { re: /sukan|rekreasi/i, code: '08.1', out: 'Hari-pengguna kemudahan sukan', unit: 'hari-pengguna', done: 'Kemasukan direkodkan', dedup: 'Satu pengguna sehari' },
  { re: /sekolah rendah|murid/i, code: '09.1', out: 'Hari-murid menerima pengajaran', unit: 'hari-murid', done: 'Kehadiran murid', dedup: 'Satu murid sehari' },
  { re: /sekolah menengah|pelajar menengah/i, code: '09.2', out: 'Hari-pelajar menerima pengajaran', unit: 'hari-pelajar', done: 'Kehadiran pelajar', dedup: 'Satu pelajar sehari' },
  { re: /universiti|tertiari|ijazah/i, code: '09.4', out: 'Jam kredit pelajar yang lulus', unit: 'jam kredit', done: 'Keputusan peperiksaan disahkan', dedup: 'Satu pelajar setiap kursus' },
  { re: /bantuan|kebajikan|tuntutan/i, code: '10.7', out: 'Tuntutan bantuan diputuskan', unit: 'tuntutan', done: 'Keputusan dimaklumkan kepada pemohon', dedup: 'Satu tuntutan bagi setiap nombor rujukan' },
  { re: /pencen|warga emas/i, code: '10.2', out: 'Akaun pencen yang dibayar tepat pada masanya', unit: 'akaun-bulan', done: 'Bayaran dikreditkan', dedup: 'Satu akaun sebulan' },
];

export const testAdapter: AiAdapter = {
  name: 'ujian', model: null, label: 'Respons ujian AI (deterministik) — bukan model sebenar',
  async suggest(p) {
    const text = [p.functionName, p.description, p.objective, p.mandate, p.beneficiaries, p.services.join(' '), p.recordSources].join(' ');
    if (text.includes('[uji-gagal]')) throw new Error('Simulasi kegagalan penyedia AI (ujian).');
    const words = text.trim().split(/\s+/).filter(Boolean).length;
    const questions: string[] = [];
    const items: RawItem[] = [];
    const hits = RULES.filter((r) => r.re.test(text)).slice(0, 3);
    for (const [i, r] of hits.entries()) {
      items.push({
        cofog_code: r.code, rationale: `Penerangan fungsi menyebut perkhidmatan yang sepadan dengan definisi COFOG ${r.code}.`,
        output_name: r.out, recipient: p.beneficiaries || 'Orang awam', unit: r.unit, completion_point: r.done, period: 'Tahun kalendar (1 Jan – 31 Dis)',
        dedup_method: r.dedup, record_sources: p.recordSources || '(belum dinyatakan)', quality_check: 'Rekonsiliasi bulanan antara sistem operasi dan laporan; semakan sampel rekod.',
        measure_type: r.type ?? 'langsung', measure_role: i === 0 ? 'utama' : 'sokongan', service: p.services[0],
        atkinson: Object.fromEntries(ATKINSON_CRITERIA.map(([n, t]) => [String(n), `Cadangan: kumpulkan bukti bagi “${t}” daripada ${p.recordSources || 'sumber rekod operasi'}.`])),
      });
      if (r.q) questions.push(...r.q);
    }
    if (text.includes('[uji-kod-tidak-sah]')) items.push({ cofog_code: '11.9', rationale: 'Ujian kod tidak sah.', output_name: 'Output dengan kod rekaan', recipient: '-', unit: '-', completion_point: '-', dedup_method: '-', record_sources: '-', quality_check: '-', measure_type: 'langsung' });
    if (!hits.length || words < 8) {
      questions.push('Apakah perkhidmatan utama yang disampaikan oleh fungsi ini, dan siapakah penerimanya?');
      questions.push('Apakah tujuan fungsi ini (contoh: penyampaian terus kepada orang awam, kawal selia, atau sokongan dalaman)?');
    }
    if (!p.recordSources.trim()) questions.push('Apakah sistem atau daftar yang merekod setiap perkhidmatan yang selesai, dan pada titik mana rekod dicipta?');
    return { items, questions: [...new Set(questions)], notes: ['Respons ujian deterministik — digunakan dalam demo/pembangunan tanpa kelayakan AI.'] };
  },
};

// ---------------- Adapter Anthropic (produksi; memerlukan ANTHROPIC_API_KEY) ----------------
export function anthropicAdapter(cofogList: string): AiAdapter {
  return {
    name: 'anthropic', model: config.anthropicModel, label: `Model ${config.anthropicModel}`,
    async suggest(p) {
      if (!config.anthropicApiKey) throw new Error('ANTHROPIC_API_KEY tidak dikonfigurasi.');
      const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), config.aiTimeoutMs);
      const system = [
        'Anda membantu agensi kerajaan Malaysia mentakrif output perkhidmatan untuk pengukuran produktiviti.',
        'Gunakan HANYA kod COFOG dalam senarai rujukan yang diberi. Jangan cipta kod, bukti atau statistik.',
        'Jika fungsi, tujuan atau sumber rekod kabur, kemukakan soalan penjelasan dan jangan meneka.',
        'Bezakan satu ukuran utama untuk indeks bagi setiap perkhidmatan daripada ukuran sokongan.',
        'Jawab dalam Bahasa Melayu sebagai JSON sahaja: {"items":[{"cofog_code","rationale","output_name","recipient","unit","completion_point","period","dedup_method","record_sources","quality_check","measure_type":"langsung|proksi|belum_dapat_diukur","measure_role":"utama|sokongan","service","atkinson":{"1":"..","2":"..","3":"..","4":"..","5":".."}}],"questions":["..."]}',
        'Kriteria Atkinson: 1 liputan perkhidmatan & jurang; 2 perubahan kualiti & cara mengesan; 3 ujian dengan rekod operasi; 4 implikasi terhadap tafsiran produktiviti; 5 pemilik indikator & semakan berkala.',
        `Senarai kod COFOG rujukan:\n${cofogList}`,
      ].join('\n');
      const user = JSON.stringify({ agensi: p.orgName, fungsi: p.functionName, penerangan: p.description, objektif: p.objective, mandat: p.mandate, penerima: p.beneficiaries, perkhidmatan: p.services, sumber_rekod: p.recordSources });
      try {
        const res = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST', signal: ctl.signal,
          headers: { 'content-type': 'application/json', 'x-api-key': config.anthropicApiKey, 'anthropic-version': '2023-06-01' },
          body: JSON.stringify({ model: config.anthropicModel, max_tokens: 3000, system, messages: [{ role: 'user', content: user }] }),
        });
        if (!res.ok) throw new Error(`Penyedia AI mengembalikan status ${res.status}`);
        const j: any = await res.json();
        const text = (j.content ?? []).map((b: any) => b.text ?? '').join('');
        const m = text.match(/\{[\s\S]*\}/);
        if (!m) throw new Error('Respons AI bukan JSON yang sah.');
        const parsed = JSON.parse(m[0]);
        return { items: Array.isArray(parsed.items) ? parsed.items : [], questions: Array.isArray(parsed.questions) ? parsed.questions : [] };
      } finally { clearTimeout(timer); }
    },
  };
}

export async function getAdapter(db: Db): Promise<AiAdapter> {
  if (config.aiAdapter === 'anthropic') {
    const codes = await db.query(`SELECT code, name_en FROM cofog_codes WHERE version_id = $1 ORDER BY code`, [COFOG_VERSION.id]);
    return anthropicAdapter(codes.map((c: any) => `${c.code} ${c.name_en}`).join('\n'));
  }
  return testAdapter;
}

/** Sahkan cadangan terhadap jadual COFOG. Item dengan kod tidak sah ditolak. */
export async function validateSuggestion(db: Db, raw: RawSuggestion) {
  const codes = new Map((await db.query(`SELECT code, level, name_ms, definition_ref FROM cofog_codes WHERE version_id = $1`, [COFOG_VERSION.id])).map((r: any) => [r.code, r]));
  const accepted: any[] = []; const rejected: any[] = [];
  const primaryByService = new Set<string>();
  for (const it of raw.items ?? []) {
    const code = String(it.cofog_code ?? '').trim();
    const ref = codes.get(code);
    if (!ref) { rejected.push({ ...it, reason: `Kod COFOG “${code}” tidak wujud dalam jadual rujukan ${COFOG_VERSION.id}. Cadangan ditolak.` }); continue; }
    if (!it.output_name || !it.unit) { rejected.push({ ...it, reason: 'Cadangan tidak lengkap (nama output atau unit tiada).' }); continue; }
    const mt = ['langsung', 'proksi', 'belum_dapat_diukur'].includes(it.measure_type) ? it.measure_type : 'belum_dapat_diukur';
    const svc = it.service ?? '-';
    let role = it.measure_role === 'sokongan' ? 'sokongan' : 'utama';
    if (role === 'utama' && primaryByService.has(svc)) role = 'sokongan';
    if (role === 'utama') primaryByService.add(svc);
    accepted.push({
      ...it, cofog_code: code, cofog_level: ref.level, cofog_name: ref.name_ms, definition_ref: ref.definition_ref, // rujukan daripada jadual, bukan model
      measure_type: mt, measure_role: role, rationale: it.rationale || '(tiada alasan diberikan)',
    });
  }
  return { accepted, rejected, questions: (raw.questions ?? []).map(String), notes: raw.notes ?? [] };
}

export async function generateSuggestion(db: Db, actor: Actor, orgId: string, functionId: string) {
  const fn = await db.one(`SELECT f.*, o.name AS org_name FROM agency_functions f JOIN organisations o ON o.id = f.org_id WHERE f.id = $1 AND f.org_id = $2`, [functionId, orgId]);
  if (!fn) throw new AppError(404, 'Fungsi tidak dijumpai.');
  const services = (await db.query(`SELECT name FROM services WHERE function_id = $1 ORDER BY created_at`, [functionId])).map((s: any) => s.name);
  // Data minimum sahaja: profil fungsi. Tiada lejar, lampiran atau data peribadi dihantar.
  const profile: FunctionProfile = { orgName: fn.org_name, functionName: fn.name, description: fn.description, objective: fn.objective, mandate: fn.mandate, beneficiaries: fn.beneficiaries, services, recordSources: fn.record_sources };
  const adapter = await getAdapter(db);
  const key = sha256(JSON.stringify({ functionId, profile, adapter: adapter.name, model: adapter.model }));
  let row = await db.one(`SELECT * FROM ai_suggestions WHERE idempotency_key = $1`, [key]);
  if (row?.status === 'berjaya') return row; // tiada pendua untuk profil yang sama
  if (row?.status === 'menunggu' && new Date(row.updated_at).getTime() > Date.now() - config.aiTimeoutMs) return row;
  if (!row) {
    row = await db.one(`INSERT INTO ai_suggestions(org_id, function_id, idempotency_key, adapter, model, status, request_summary, created_by) VALUES ($1,$2,$3,$4,$5,'menunggu',$6,$7)
      ON CONFLICT (idempotency_key) DO UPDATE SET updated_at = now() RETURNING *`, [orgId, functionId, key, adapter.name, adapter.model, JSON.stringify(profile), actor.id]);
  } else {
    await db.query(`UPDATE ai_suggestions SET status = 'menunggu', updated_at = now() WHERE id = $1`, [row.id]);
  }
  try {
    const raw = await adapter.suggest(profile);
    const v = await validateSuggestion(db, raw);
    row = await db.one(`UPDATE ai_suggestions SET status = 'berjaya', response = $2, validation = $3, error = NULL, attempts = attempts + 1, updated_at = now() WHERE id = $1 RETURNING *`,
      [row.id, JSON.stringify(raw), JSON.stringify(v)]);
    await audit(db, actor, 'ai.cadangan', { orgId, entityType: 'ai_suggestion', entityId: row.id, detail: { adapter: adapter.name, accepted: v.accepted.length, rejected: v.rejected.length, questions: v.questions.length } });
  } catch (e: any) {
    row = await db.one(`UPDATE ai_suggestions SET status = 'gagal', error = $2, attempts = attempts + 1, updated_at = now() WHERE id = $1 RETURNING *`, [row.id, String(e?.message ?? e)]);
    await audit(db, actor, 'ai.gagal', { orgId, entityType: 'ai_suggestion', entityId: row.id, detail: { error: String(e?.message ?? e) } });
  }
  return row;
}
