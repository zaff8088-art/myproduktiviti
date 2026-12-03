// Seed idempoten: rujukan, pengguna MPC, demo Agensi XYZ, senario klinik (ruang ujian).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { Db } from '../db/index.js';
import { config } from '../config.js';
import {
  COFOG_VERSION, COFOG, cofogDefinitionRef, CHART_VERSION, OBJECT_CODES, OFFICIAL_CHART, OFFICIAL_OBJECT_CODES, VOT_2024, FEDERAL_OPEX, DEMO_DEFLATOR_VERSION, DEMO_DEFLATORS,
  DEMO_CFC_VERSION, DEMO_CFC_RATES, OFFICIAL_DEFLATOR_VERSION, OFFICIAL_CFC_VERSION, ATKINSON_CRITERIA,
} from './reference.js';
import { buildXyzDataset, buildClinicDataset, buildNationalDemoDatasets, type Dataset } from './datasets.js';
import { submitAnnual, decideAnnual } from '../services/approvals.js';
import { hashPassword } from '../services/passwords.js';
import { audit, type Actor } from '../services/audit.js';

const SEED_ACTOR: Actor = { id: null, label: 'Seed demonstrasi (simulasi)' };

export async function seedReference(db: Db) {
  await db.tx(async (t) => {
    await t.query(`SELECT set_config('myprod.seed_rujukan', 'on', true)`);
    await t.query(`INSERT INTO cofog_versions(id, label, source, status, note) VALUES ($1,$2,$3,'aktif',$4) ON CONFLICT (id) DO NOTHING`,
      [COFOG_VERSION.id, COFOG_VERSION.label, COFOG_VERSION.source, 'Nama BM ialah terjemahan kerja — perlu disahkan.']);
    for (const [code, ms, en] of COFOG) {
      await t.query(`INSERT INTO cofog_codes(version_id, code, level, parent_code, name_ms, name_en, definition_ref) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING`,
        [COFOG_VERSION.id, code, code.includes('.') ? 2 : 1, code.includes('.') ? code.slice(0, 2) : null, ms, en, cofogDefinitionRef(code)]);
    }
    await t.query(`INSERT INTO chart_versions(id, label, year_from, status, note) VALUES ($1,$2,2022,'aktif',$3) ON CONFLICT (id) DO NOTHING`, [CHART_VERSION.id, CHART_VERSION.label, CHART_VERSION.note]);
    for (const [code, level, parent, name, component, flags] of OBJECT_CODES) {
      await t.query(`INSERT INTO object_codes(chart_version_id, code, level, parent_code, name, component, flags) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING`, [CHART_VERSION.id, code, level, parent, name, component, flags]);
    }
    await t.query(`INSERT INTO chart_versions(id, label, year_from, status, note) VALUES ($1,$2,2024,'aktif',$3) ON CONFLICT (id) DO NOTHING`, [OFFICIAL_CHART.id, OFFICIAL_CHART.label, OFFICIAL_CHART.note]);
    for (const [code, level, parent, name, component, flags] of OFFICIAL_OBJECT_CODES) {
      await t.query(`INSERT INTO object_codes(chart_version_id, code, level, parent_code, name, component, flags, verification) VALUES ($1,$2,$3,$4,$5,$6,$7,'disahkan') ON CONFLICT DO NOTHING`, [OFFICIAL_CHART.id, code, level, parent, name, component, flags]);
    }
    for (const [code, name, supply, dev] of VOT_2024) {
      await t.query(`INSERT INTO vot_codes(book_year, code, name, supply_rm, development_rm, source) VALUES (2024,$1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`, [code, name, supply, dev, 'Anggaran Perbelanjaan Persekutuan 2024 (Kementerian Kewangan)']);
    }
    for (const f of FEDERAL_OPEX) {
      await t.query(`INSERT INTO federal_expenditure(year, operating_rm_million, status, source) VALUES ($1,$2,$3,$4) ON CONFLICT (year) DO NOTHING`, [f.year, f.amount, f.status, f.source]);
    }
    await t.query(`INSERT INTO deflator_versions(id, label, base_year, status, is_illustrative, source) VALUES ($1,$2,$3,'diterbitkan',true,$4) ON CONFLICT (id) DO NOTHING`, [DEMO_DEFLATOR_VERSION.id, DEMO_DEFLATOR_VERSION.label, DEMO_DEFLATOR_VERSION.base_year, DEMO_DEFLATOR_VERSION.source]);
    for (const x of DEMO_DEFLATORS) {
      await t.query(`INSERT INTO deflators(version_id, component, category, year, index_value, source) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`, [DEMO_DEFLATOR_VERSION.id, x.component, x.category, x.year, x.index, DEMO_DEFLATOR_VERSION.source]);
    }
    await t.query(`INSERT INTO cfc_rate_versions(id, label, status, is_illustrative, source) VALUES ($1,$2,'diterbitkan',true,$3) ON CONFLICT (id) DO NOTHING`, [DEMO_CFC_VERSION.id, DEMO_CFC_VERSION.label, DEMO_CFC_VERSION.source]);
    for (const r of DEMO_CFC_RATES) {
      await t.query(`INSERT INTO cfc_rates(version_id, asset_class, year, unit, replacement_cost_per_unit, useful_life_years, price_basis, source) VALUES ($1,$2,$3,$4,$5,$6,'semasa',$7) ON CONFLICT DO NOTHING`, [DEMO_CFC_VERSION.id, r.asset_class, r.year, r.unit, r.rc, r.life, DEMO_CFC_VERSION.source]);
    }
    await t.query(`INSERT INTO deflator_versions(id, label, base_year, status, source) VALUES ($1,$2,$3,'draf',$4) ON CONFLICT (id) DO NOTHING`, [OFFICIAL_DEFLATOR_VERSION.id, OFFICIAL_DEFLATOR_VERSION.label, OFFICIAL_DEFLATOR_VERSION.base_year, OFFICIAL_DEFLATOR_VERSION.source]);
    await t.query(`INSERT INTO cfc_rate_versions(id, label, status, source) VALUES ($1,$2,'draf',$3) ON CONFLICT (id) DO NOTHING`, [OFFICIAL_CFC_VERSION.id, OFFICIAL_CFC_VERSION.label, OFFICIAL_CFC_VERSION.source]);
    for (const [k, v] of [['rasmi.deflator_version', OFFICIAL_DEFLATOR_VERSION.id], ['rasmi.cfc_rate_version', OFFICIAL_CFC_VERSION.id], ['rasmi.chart_version', OFFICIAL_CHART.id]]) {
      await t.query(`INSERT INTO app_settings(key, value) VALUES ($1,$2) ON CONFLICT (key) DO NOTHING`, [k, v]);
    }
  });
}

/** Akaun MPC tempatan. Kata laluan dijana rawak (atau daripada env) dan ditulis ke fail setempat yang tidak dikongsi. */
export async function seedMpcUsers(db: Db): Promise<{ email: string; password: string | null; role: string }[]> {
  const accounts = [
    { email: 'pentadbir@mpc.local', name: 'Pentadbir MPC (setempat)', role: 'mpc_admin', env: 'SEED_ADMIN_PASSWORD' },
    { email: 'pelulus@mpc.local', name: 'Pelulus MPC (setempat)', role: 'mpc_approver', env: 'SEED_APPROVER_PASSWORD' },
  ];
  const out: { email: string; password: string | null; role: string }[] = [];
  for (const a of accounts) {
    const exists = await db.one(`SELECT id FROM users WHERE lower(email) = lower($1)`, [a.email]);
    if (exists) { out.push({ email: a.email, password: null, role: a.role }); continue; }
    const pw = process.env[a.env] || crypto.randomBytes(9).toString('base64url');
    await db.query(`INSERT INTO users(email, name, password_hash, role) VALUES ($1,$2,$3,$4)`, [a.email, a.name, await hashPassword(pw), a.role]);
    out.push({ email: a.email, password: pw, role: a.role });
  }
  // Pentadbir sistem bernama (contoh: pegawai MPC sebenar). Kata laluan dibekalkan melalui konfigurasi sebagai cincangan scrypt
  // (SEED_PENTADBIR_SISTEM_HASH) atau teks biasa (SEED_PENTADBIR_SISTEM_KATA_LALUAN); tidak pernah ditulis ke fail atau dipaparkan.
  const sysEmail = process.env.SEED_PENTADBIR_SISTEM_EMEL?.trim();
  if (sysEmail) {
    const exists = await db.one(`SELECT id FROM users WHERE lower(email) = lower($1)`, [sysEmail]);
    const plain = process.env.SEED_PENTADBIR_SISTEM_KATA_LALUAN;
    const hash = process.env.SEED_PENTADBIR_SISTEM_HASH?.trim();
    if (!exists && (hash || plain)) {
      if (config.appEnv === 'production' && !hash && (plain ?? '').length < 10) {
        console.warn(`[seed] Pentadbir sistem ${sysEmail} tidak dicipta: kata laluan produksi mesti sekurang-kurangnya 10 aksara.`);
      } else {
        await db.query(`INSERT INTO users(email, name, password_hash, role) VALUES ($1,$2,$3,'mpc_admin')`,
          [sysEmail, process.env.SEED_PENTADBIR_SISTEM_NAMA?.trim() || sysEmail, hash || await hashPassword(plain!)]);
        await audit(db, { id: null, label: 'sistem' }, 'pengguna.pentadbir_sistem_dicipta', { entityType: 'user', detail: { email: sysEmail } });
      }
    }
    out.push({ email: sysEmail, password: null, role: 'mpc_admin' });
  }
  const created = out.filter((x) => x.password);
  if (created.length && config.appEnv !== 'test') {
    fs.mkdirSync(config.dataDir, { recursive: true });
    const f = path.join(config.dataDir, 'akaun-setempat.txt');
    fs.appendFileSync(f, created.map((x) => `${x.role}\t${x.email}\t${x.password}`).join('\n') + '\n', { mode: 0o600 });
  }
  return out;
}

export function datasetHash(ds: Dataset) {
  return crypto.createHash('sha256').update(JSON.stringify(ds)).digest('hex').slice(0, 16);
}

export async function seedDataset(db: Db, ds: Dataset, opts: { simulateApprovals: boolean }) {
  const key = `seed:${ds.space}:${ds.org.code}`;
  const hash = datasetHash(ds);
  const done = await db.one<{ value: string }>(`SELECT value FROM app_settings WHERE key = $1`, [key]);
  const exists = await db.one(`SELECT id FROM organisations WHERE id = $1`, [ds.org.id]);
  if (done && exists) {
    return { skipped: true, outdated: done.value !== hash };
  }
  await db.tx(async (t) => {
    const settings = await t.query(`SELECT key, value FROM app_settings`);
    const chart = settings.find((s: any) => s.key === 'rasmi.chart_version')?.value ?? CHART_VERSION.id;
    await t.query(`INSERT INTO organisations(id, space, code, name, vision, objectives, mandate, profile_status, is_fictional, deflator_version_id, cfc_rate_version_id, chart_version_id, demo_set)
      VALUES ($1,$2,$3,$4,$5,$6,$7,'lengkap',true,$8,$9,$10,$11)`, [ds.org.id, ds.space, ds.org.code, ds.org.name, ds.org.vision, ds.org.objectives, ds.org.mandate, DEMO_DEFLATOR_VERSION.id, DEMO_CFC_VERSION.id, chart, ds.demoSet ?? null]);
    for (const f of ds.functions) {
      await t.query(`INSERT INTO agency_functions(id, org_id, name, description, beneficiaries, record_sources, cofog_version_id, cofog_code, sort_order) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [f.id, ds.org.id, f.name, f.description, f.beneficiaries, f.recordSources, COFOG_VERSION.id, f.cofogCode, f.sortOrder]);
    }
    for (const s of ds.services) await t.query(`INSERT INTO services(id, org_id, function_id, name, recipients) VALUES ($1,$2,$3,$4,$5)`, [s.id, ds.org.id, s.functionId, s.name, s.recipients]);
    let i = 0;
    for (const o of ds.outputs) {
      const fn = ds.functions.find((f) => f.id === o.functionId)!;
      await t.query(`INSERT INTO outputs(id, org_id, function_id, code, name, sort_order) VALUES ($1,$2,$3,$4,$5,$6)`, [o.id, ds.org.id, o.functionId, o.code, o.name, i++]);
      await t.query(`INSERT INTO output_definitions(id, org_id, output_id, version_no, name, recipient, unit, completion_point, dedup_method, record_source, quality_check, measure_type, measure_role, cofog_version_id, cofog_code, status, is_locked, is_simulated, source, decided_at, decision_reason, agency_verified_at)
        VALUES ($1,$2,$3,1,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'diluluskan',true,true,'seed',now(),'Kelulusan simulasi (demo)',now())`,
        [o.definitionId, ds.org.id, o.id, o.name, o.recipient, o.unit, o.completionPoint, o.dedup, o.recordSource, o.qualityCheck, o.measureType, o.role, COFOG_VERSION.id, fn.cofogCode]);
      for (const [n, title] of ATKINSON_CRITERIA) {
        const partial = o.measureType === 'proksi' && (n === 1 || n === 4);
        await t.query(`INSERT INTO atkinson_assessments(org_id, definition_id, criterion, status, evidence, comment, ai_note, verified_at) VALUES ($1,$2,$3,$4,$5,$6,$7,now())`,
          [ds.org.id, o.definitionId, n, partial ? 'sebahagian' : 'disokong', `Ilustrasi demo bagi kriteria “${title}”.`, partial ? 'Ukuran proksi — liputan kualiti perkhidmatan terhad.' : 'Simulasi.', 'Respons ujian (demo).']);
      }
    }
    for (const q of ds.quantities) {
      const o = ds.outputs.find((x) => x.id === q.outputId)!;
      await t.query(`INSERT INTO quantities(id, org_id, output_id, definition_id, year, value, value_status, unit, source, entry_status) VALUES ($1,$2,$3,$4,$5,$6,'nilai',$7,$8,'dihantar')`, [q.id, ds.org.id, q.outputId, q.definitionId, q.year, q.value, o.unit, q.source]);
    }
    for (const r of ds.records) {
      const nk = [r.year, r.ptjCode, r.votCode, r.programme, r.activity, r.objectCode, r.functionId ?? '-', 'sebenar', r.sourceRef].join('|');
      const total = r.amount;
      const allocTotal = r.allocations.reduce((a, x) => a + Number(x.amount), 0);
      const isTransfer = r.objectCode.startsWith('4');
      const shared = isTransfer ? 0 : Math.round((Number(total) - allocTotal) * 100) / 100;
      await t.query(`INSERT INTO financial_records(id, org_id, year, chart_version_id, ptj_code, ptj_name, vot_code, vot_name, programme, activity, object_code, scope_function_id, amount, shared_amount, unallocated_amount, description, source_ref, natural_key, fictional_codes)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,true)`,
        [r.id, ds.org.id, r.year, chart, r.ptjCode, r.ptjName, r.votCode, r.votName, r.programme, r.activity, r.objectCode, r.functionId, total, shared.toFixed(2), isTransfer ? total : '0', r.description, r.sourceRef, nk]);
      for (const a of r.allocations) {
        await t.query(`INSERT INTO cost_allocations(org_id, record_id, output_id, mode, amount, percent) VALUES ($1,$2,$3,$4,$5,$6)`, [ds.org.id, r.id, a.outputId, a.mode, a.amount, a.percent]);
      }
    }
    for (const g of ds.assets) {
      await t.query(`INSERT INTO asset_groups(id, org_id, scope_function_id, ptj_code, vot_code, chart_version_id, object_code, asset_class, description, unit, opening_qty, source_ref, natural_key, fictional_codes)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,true)`,
        [g.id, ds.org.id, g.functionId, g.ptjCode, g.votCode, chart, g.objectCode, g.assetClass, g.description, g.unit, g.openingQty, g.sourceRef, `${g.functionId}|${g.assetClass}|${g.description}`]);
      for (const m of g.movements) await t.query(`INSERT INTO asset_movements(id, org_id, asset_group_id, year, month, kind, qty, note) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [m.id, ds.org.id, g.id, m.year, m.month, m.kind, m.qty, m.note]);
      for (const a of g.allocations) await t.query(`INSERT INTO asset_allocations(id, org_id, asset_group_id, year, output_id, qty) VALUES ($1,$2,$3,$4,$5,$6)`, [a.id, ds.org.id, g.id, a.year, a.outputId, a.qty]);
    }
    for (const b of ds.bases) {
      await t.query(`INSERT INTO allocation_bases(id, org_id, year, scope_function_id, basis_type, output_id, driver_value, source) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [b.id, ds.org.id, b.year, b.functionId, b.basisType, b.outputId, b.driver, b.source]);
    }
    for (const w of ds.workforce ?? []) {
      await t.query(`INSERT INTO workforce(id, org_id, function_id, year, headcount, source) VALUES ($1,$2,$3,$4,$5,$6)`, [w.id, ds.org.id, w.functionId, w.year, w.headcount, w.source]);
    }
    for (const q of ds.quality ?? []) {
      await t.query(`INSERT INTO quality_indicators(id, org_id, output_id, name, unit, direction, source) VALUES ($1,$2,$3,$4,$5,$6,$7)`, [q.indicatorId, ds.org.id, q.outputId, q.name, q.unit, q.direction, q.source]);
      for (const v of q.values) await t.query(`INSERT INTO quality_values(id, org_id, output_id, year, value, source) VALUES ($1,$2,$3,$4,$5,$6)`, [v.id, ds.org.id, q.outputId, v.year, v.value, q.source]);
    }
    if (opts.simulateApprovals) {
      for (const year of ds.years) {
        for (const f of ds.functions) {
          const a = await submitAnnual(t, SEED_ACTOR, ds.org.id, f.id, year, 'Penghantaran simulasi (demo)');
          await decideAnnual(t, SEED_ACTOR, a.id, 'diluluskan', 'Kelulusan simulasi (demo)', { simulated: true });
        }
      }
    }
    await t.query(`INSERT INTO app_settings(key, value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, [key, hash]);
    await audit(t, SEED_ACTOR, 'seed.dataset', { orgId: ds.org.id, space: ds.space, detail: { code: ds.org.code, hash } });
  });
  return { skipped: false, outdated: false };
}

/** Tetap semula ruang demo/ujian. Hanya menyentuh organisasi dalam ruang itu (dikuatkuasakan juga oleh trigger). */
export async function resetSpace(db: Db, space: 'demo' | 'ujian') {
  await db.tx(async (t) => {
    await t.query(`SELECT set_config('myprod.reset_ruang', $1, true)`, [space]);
    const orgs = (await t.query<{ id: string; code: string }>(`SELECT id, code FROM organisations WHERE space = $1`, [space]));
    const ids = orgs.map((o) => o.id);
    if (!ids.length) return;
    const tables = ['quality_values', 'quality_indicators', 'workforce', 'data_access_grants', 'amendments', 'result_snapshots', 'annual_approvals', 'cost_allocations', 'allocation_bases', 'asset_allocations', 'asset_movements', 'cfc_records',
      'asset_groups', 'financial_records', 'imports', 'quantities', 'atkinson_assessments', 'evidence_files', 'output_definitions', 'outputs', 'ai_suggestions', 'services',
      'agency_functions', 'invitations', 'memberships', 'audit_log'];
    for (const tb of tables) await t.query(`DELETE FROM ${tb} WHERE org_id = ANY($1)`, [ids]);
    await t.query(`DELETE FROM organisations WHERE id = ANY($1) AND space = $2`, [ids, space]);
    for (const o of orgs) await t.query(`DELETE FROM app_settings WHERE key = $1`, [`seed:${space}:${o.code}`]);
  });
}

/** Data demo: Agensi XYZ (ruang /demo) dan dua agensi demo tambahan untuk dashboard nasional. */
export async function seedDemoData(db: Db) {
  const demo = await seedDataset(db, buildXyzDataset(), { simulateApprovals: true });
  for (const ds of buildNationalDemoDatasets()) await seedDataset(db, ds, { simulateApprovals: true });
  const accounts = await seedDemoAccounts(db);
  return { ...demo, accounts };
}

/**
 * Akaun demo bukan produksi: orang awam dan pentadbir jabatan (penyelaras Agensi Demo Utara).
 * Tidak diwujudkan dalam produksi. Idempoten; keahlian diwujudkan semula selepas tetap semula demo.
 */
export async function seedDemoAccounts(db: Db): Promise<{ email: string; password: string | null; role: string }[]> {
  if (config.appEnv === 'production') return [];
  const accounts = [
    { email: 'awam@demo.local', name: 'Orang Awam (demo)', role: 'public', env: 'SEED_AWAM_PASSWORD', org: null as string | null },
    { email: 'jabatan@demo.local', name: 'Pentadbir Jabatan (demo)', role: 'agency_officer', env: 'SEED_JABATAN_PASSWORD', org: 'UTARA-DEMO' },
  ];
  const out: { email: string; password: string | null; role: string }[] = [];
  for (const a of accounts) {
    let u = await db.one<{ id: string }>(`SELECT id FROM users WHERE lower(email) = lower($1)`, [a.email]);
    let pw: string | null = null;
    if (!u) {
      pw = process.env[a.env] || crypto.randomBytes(9).toString('base64url');
      u = await db.one<{ id: string }>(`INSERT INTO users(email, name, password_hash, role, email_verified_at) VALUES ($1,$2,$3,$4, now()) RETURNING id`, [a.email, a.name, await hashPassword(pw), a.role]);
    }
    if (a.org) {
      const org = await db.one<{ id: string }>(`SELECT id FROM organisations WHERE space = 'demo' AND code = $1`, [a.org]);
      if (org) await db.query(`INSERT INTO memberships(user_id, org_id, role) VALUES ($1,$2,'penyelaras') ON CONFLICT (user_id, org_id) DO UPDATE SET is_active = true, role = 'penyelaras'`, [u!.id, org.id]);
    }
    out.push({ email: a.email, password: pw, role: a.role });
  }
  const created = out.filter((x) => x.password);
  if (created.length && config.appEnv !== 'test' && !config.sandbox) {
    fs.mkdirSync(config.dataDir, { recursive: true });
    fs.appendFileSync(path.join(config.dataDir, 'akaun-setempat.txt'), created.map((x) => `${x.role}\t${x.email}\t${x.password}`).join('\n') + '\n', { mode: 0o600 });
  }
  return out;
}

export async function seedAll(db: Db, log = false) {
  await seedReference(db);
  const users = await seedMpcUsers(db);
  const demo = await seedDemoData(db);
  users.push(...demo.accounts.filter((x) => x.password));
  const clinic = await seedDataset(db, buildClinicDataset(), { simulateApprovals: false });
  if (log) {
    console.log(`[seed] rujukan: OK; demo XYZ: ${demo.skipped ? 'sedia ada' : 'dimuatkan'}${demo.outdated ? ' (dataset berubah — jalankan npm run demo:reset)' : ''}; klinik: ${clinic.skipped ? 'sedia ada' : 'dimuatkan'}`);
    for (const u of users.filter((x) => x.password)) console.log(`[seed] akaun ${u.role}: ${u.email} / ${u.password}  (disimpan di ${path.join(config.dataDir, 'akaun-setempat.txt')})`);
  }
  return { demo, clinic, users };
}
