// Katalog agensi Kerajaan Persekutuan daripada buku Anggaran Perbelanjaan Persekutuan 2024 (MOF).
// Memuatkan agensi pra-daftar (mengikut Maksud Bekalan), aktiviti, perjawatan diluluskan, KPI rujukan, serta fungsi dan
// calon output sebagai CADANGAN SISTEM. Pentadbir agensi mengesahkan; MPC meluluskan. Idempoten bagi setiap agensi.
import type { Db } from '../db/index.js';
import { audit, type Actor, SYSTEM } from '../services/audit.js';
import { ATKINSON_CRITERIA, COFOG_VERSION } from './reference.js';
import katalog from './data/katalog-app2024.json';

type Cand = { name: string; unit: string; recipient: string; completion_point: string; measure_type: 'langsung' | 'proksi' | 'belum_dapat_diukur'; clause: string; atkinson: Record<string, string> };
type Act = { code: string; name: string; alloc2024: number | null; posts2024: number | null; objek: Record<string, number>; fungsi: string; ms: number | null; ms_fungsi: number | null;
  kind: 'perkhidmatan' | 'sokongan' | 'program_khusus' | 'pindahan'; kindReason: string; cofog: string; cofogReason: string; collective: boolean; candidates: Cand[]; subactivities: string[] };
type Prog = { code: string; name: string; activities: Act[] };
type Kpi = { level: 'kementerian' | 'program'; programme: string | null; outcome: string | null; text: string; unit: string; v2022: string; t2023: string; t2024: string; ms: number | null;
  kind: 'kualiti' | 'keberhasilan' | 'kuantiti' | 'ekonomi' | 'lain'; direction: string | null; note: string };
type Agency = { vot: string; no: number; code: string; name: string; pegawai: string | null; role: 'agensi' | 'pindahan'; alloc2024: number | null; posts2024: number | null;
  visi?: string; misi?: string; pages: number[]; programmes: Prog[]; kpis: Kpi[] };

export const KATALOG = katalog as unknown as { source: string; url: string; note: string; agencies: Agency[] };
export const KATALOG_SOURCE = 'APP2024';

export function catalogueSummary() {
  const ag = KATALOG.agencies.filter((a) => a.role === 'agensi');
  const acts = ag.flatMap((a) => a.programmes.flatMap((p) => p.activities));
  return {
    agencies: ag.length, excludedVotes: KATALOG.agencies.filter((a) => a.role !== 'agensi').map((a) => `${a.vot} ${a.name}`),
    activities: acts.length, functions: acts.filter((x) => x.kind === 'perkhidmatan').length,
    candidates: acts.reduce((n, x) => n + x.candidates.length, 0), kpis: ag.reduce((n, a) => n + a.kpis.length, 0),
    posts: ag.reduce((n, a) => n + (a.posts2024 ?? 0), 0),
  };
}

/** Muat katalog ke ruang rasmi. Agensi yang telah dimuatkan dilangkau (idempoten). */
export async function loadCatalogue(db: Db, actor: Actor = SYSTEM) {
  return db.tx(async (t) => {
    const settings = Object.fromEntries((await t.query(`SELECT key, value FROM app_settings WHERE key LIKE 'rasmi.%'`)).map((r: any) => [r.key, r.value]));
    let created = 0, skipped = 0, functions = 0, outputs = 0;
    for (const a of KATALOG.agencies) {
      if (a.role !== 'agensi') continue;
      let org = await t.one(`SELECT * FROM organisations WHERE space = 'rasmi' AND (code = $1 OR lower(name) = lower($2))`, [a.code, a.name]);
      if (org && org.catalogue_source) { skipped++; continue; }
      if (!org) {
        org = await t.one(`INSERT INTO organisations(space, code, name, vision, deflator_version_id, cfc_rate_version_id, chart_version_id, vot_code, controlling_officer, approved_posts, catalogue_source)
          VALUES ('rasmi',$1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
          [a.code, a.name, a.visi ?? null, settings['rasmi.deflator_version'] ?? null, settings['rasmi.cfc_rate_version'] ?? null, settings['rasmi.chart_version'] ?? null,
            a.vot, a.pegawai, a.posts2024, KATALOG_SOURCE]);
        created++;
      } else {
        await t.query(`UPDATE organisations SET vot_code = $2, controlling_officer = $3, approved_posts = $4, catalogue_source = $5, vision = COALESCE(vision, $6) WHERE id = $1`,
          [org.id, a.vot, a.pegawai, a.posts2024, KATALOG_SOURCE, a.visi ?? null]);
      }
      const orgCode = org.code as string;
      let outN = (await t.one<{ n: number }>(`SELECT count(*)::int AS n FROM outputs WHERE org_id = $1`, [org.id]))!.n;
      let sort = 0;
      for (const p of a.programmes) {
        for (const x of p.activities) {
          let fnId: string | null = null;
          if (x.kind === 'perkhidmatan') {
            const fn = await t.one(`INSERT INTO agency_functions(org_id, name, description, cofog_version_id, cofog_code, sort_order, budget_code, approved_posts, source_ref, record_sources)
              VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'') RETURNING id`,
              [org.id, x.name, x.fungsi || `Aktiviti ${x.name} (${p.name}).`, COFOG_VERSION.id, x.cofog, sort++, x.code, x.posts2024,
                `${KATALOG.source}: butiran ${x.code} ${x.name} (ms. ${x.ms ?? '—'})${x.ms_fungsi ? `; fungsi ms. ${x.ms_fungsi}` : ''}`]);
            fnId = fn.id; functions++;
            for (const cnd of x.candidates) {
              outN++;
              const out = await t.one(`INSERT INTO outputs(org_id, function_id, code, name, sort_order) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
                [org.id, fnId, `${orgCode}-O${String(outN).padStart(3, '0')}`, cnd.name, outN]);
              const def = await t.one(`INSERT INTO output_definitions(org_id, output_id, version_no, name, recipient, unit, completion_point, record_source, measure_type, measure_role,
                  cofog_version_id, cofog_code, status, source, comparability_note)
                VALUES ($1,$2,1,$3,$4,$5,$6,'',$7,'utama',$8,$9,'cadangan_sistem','seed',$10) RETURNING id`,
                [org.id, out.id, cnd.name, cnd.recipient, cnd.unit, cnd.completion_point, cnd.measure_type, COFOG_VERSION.id, x.cofog,
                  `Cadangan sistem daripada ${KATALOG.source}. ${x.collective ? 'Perkhidmatan kolektif — output sukar diukur terus.' : 'Perkhidmatan individu.'}`]);
              for (const [n] of ATKINSON_CRITERIA) {
                await t.query(`INSERT INTO atkinson_assessments(org_id, definition_id, criterion, ai_note) VALUES ($1,$2,$3,$4)`, [org.id, def.id, n, cnd.atkinson?.[String(n)] ?? '']);
              }
              outputs++;
            }
          }
          await t.query(`INSERT INTO catalogue_items(org_id, budget_code, programme, name, kind, reason, cofog_code, cofog_reason, alloc_2024, posts_2024, objek, fungsi, source_page, function_id)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) ON CONFLICT (org_id, budget_code) DO NOTHING`,
            [org.id, x.code, p.name, x.name, x.kind, x.kindReason, x.cofog, x.cofogReason, x.alloc2024, x.posts2024, JSON.stringify(x.objek ?? {}), x.fungsi ?? '', x.ms, fnId]);
        }
      }
      for (const k of a.kpis) {
        await t.query(`INSERT INTO kpi_references(org_id, level, programme, outcome, text, unit, v2022, t2023, t2024, kind, direction, note, source_page) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
          [org.id, k.level, k.programme, k.outcome, k.text, k.unit, k.v2022, k.t2023, k.t2024, k.kind, k.direction, k.note, k.ms]);
      }
    }
    await audit(t, actor, 'katalog.muat', { space: 'rasmi', entityType: 'katalog', detail: { source: KATALOG.source, created, skipped, functions, outputs } });
    return { created, skipped, functions, outputs };
  });
}
