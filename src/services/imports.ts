// Import CSV/XLSX rekod kewangan: pratonton, pemetaan lajur, laporan baris ralat, rekonsiliasi dan import semula tanpa pendua.
import crypto from 'node:crypto';
import { parse as parseCsv } from 'csv-parse/sync';
import ExcelJS from 'exceljs';
import type { Db } from '../db/index.js';
import { AppError, translateDbError } from '../db/index.js';
import { upsertRecord, validateRecordInput, naturalKey, resolveObjectCode, saveAllocations, type RecordInput } from './finance.js';
import { d } from '../engine/decimal.js';
import { audit, type Actor } from './audit.js';

export const TARGET_FIELDS: [string, string, boolean][] = [
  ['tahun', 'Tahun', true], ['ptj_kod', 'Kod PTJ', true], ['ptj_nama', 'Nama PTJ', false], ['vot_kod', 'Vot', true], ['vot_nama', 'Nama Vot', false],
  ['program', 'Program', false], ['aktiviti', 'Aktiviti', false], ['kod_objek', 'Kod objek', false], ['kod_akaun_asal', 'Kod akaun asal (carta lain)', false],
  ['fungsi', 'Fungsi (nama; kosong = rentas fungsi)', false], ['jenis_amaun', 'Jenis amaun (sebenar/anggaran)', false], ['amaun_rm', 'Amaun RM', true],
  ['pelarasan_stok_rm', 'Pelarasan stok RM', false], ['kategori_buruh', 'Kategori buruh', false], ['jam_kerja', 'Jam kerja', false],
  ['rujukan_sumber', 'Rujukan sumber', false], ['keterangan', 'Keterangan', false],
];
const ALIASES: Record<string, string[]> = {
  tahun: ['tahun', 'year'], ptj_kod: ['ptj_kod', 'ptj', 'kod_ptj'], ptj_nama: ['ptj_nama', 'nama_ptj'], vot_kod: ['vot_kod', 'vot', 'kod_vot'], vot_nama: ['vot_nama', 'nama_vot'],
  program: ['program', 'programme'], aktiviti: ['aktiviti', 'activity'], kod_objek: ['kod_objek', 'objek', 'object_code'], kod_akaun_asal: ['kod_akaun_asal', 'akaun_asal'],
  fungsi: ['fungsi', 'function'], jenis_amaun: ['jenis_amaun', 'jenis'], amaun_rm: ['amaun_rm', 'amaun', 'amount', 'rm'], pelarasan_stok_rm: ['pelarasan_stok_rm', 'pelarasan_stok'],
  kategori_buruh: ['kategori_buruh'], jam_kerja: ['jam_kerja', 'jam'], rujukan_sumber: ['rujukan_sumber', 'rujukan', 'source_ref'], keterangan: ['keterangan', 'description'],
};
const norm = (s: string) => s.toLowerCase().trim().replace(/\s+/g, '_');

export async function parseFile(filename: string, buf: Buffer): Promise<{ headers: string[]; rows: Record<string, string>[] }> {
  if (/\.xlsx$/i.test(filename)) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as any);
    const ws = wb.worksheets[0];
    if (!ws) throw new AppError(400, 'Fail XLSX tiada lembaran.');
    const headers: string[] = [];
    ws.getRow(1).eachCell({ includeEmpty: false }, (cell, col) => { headers[col - 1] = String(cell.text ?? '').trim(); });
    const rows: Record<string, string>[] = [];
    ws.eachRow((row, i) => {
      if (i === 1) return;
      const o: Record<string, string> = {}; let any = false;
      headers.forEach((h, idx) => { const v = row.getCell(idx + 1).text ?? ''; o[h] = String(v).trim(); if (o[h]) any = true; });
      if (any) rows.push(o);
    });
    return { headers: headers.filter(Boolean), rows };
  }
  if (/\.csv$/i.test(filename)) {
    const text = buf.toString('utf8').replace(/^﻿/, '');
    const recs = parseCsv(text, { columns: true, skip_empty_lines: true, trim: true, relax_column_count: true }) as Record<string, string>[];
    const headers = recs.length ? Object.keys(recs[0]) : (text.split(/\r?\n/)[0] ?? '').split(',').map((h) => h.trim());
    return { headers, rows: recs };
  }
  throw new AppError(400, 'Format fail tidak disokong. Gunakan CSV atau XLSX.');
}

export function autoMapping(headers: string[]): Record<string, string> {
  const m: Record<string, string> = {};
  for (const [field] of TARGET_FIELDS) {
    const h = headers.find((x) => (ALIASES[field] ?? [field]).includes(norm(x)));
    if (h) m[field] = h;
  }
  for (const h of headers) if (/^agihan[_:]/i.test(h)) m[`agihan:${h.replace(/^agihan[_:]/i, '').trim()}`] = h;
  return m;
}

interface RowResult { line: number; status: 'ok' | 'ralat'; errors: string[]; input?: RecordInput & { objectCode?: string }; allocations?: { outputCode: string; percent: string }[]; key?: string }

async function validateRows(db: Db, orgId: string, rows: Record<string, string>[], mapping: Record<string, string>) {
  const org = await db.one(`SELECT * FROM organisations WHERE id = $1`, [orgId]);
  const fns = await db.query(`SELECT id, name FROM agency_functions WHERE org_id = $1`, [orgId]);
  const outs = await db.query(`SELECT id, code, function_id FROM outputs WHERE org_id = $1`, [orgId]);
  const missing = TARGET_FIELDS.filter(([f, , req]) => req && !mapping[f]).map(([, l]) => l);
  if (!mapping.kod_objek && !mapping.kod_akaun_asal) missing.push('Kod objek atau kod akaun asal');
  if (missing.length) throw new AppError(400, `Pemetaan lajur wajib tiada: ${missing.join(', ')}.`);
  const get = (r: Record<string, string>, f: string) => (mapping[f] ? (r[mapping[f]] ?? '').trim() : '');
  const results: RowResult[] = []; const seen = new Set<string>();
  for (const [i, r] of rows.entries()) {
    const errors: string[] = [];
    const fname = get(r, 'fungsi');
    const fn = fname ? fns.find((f: any) => f.name.toLowerCase() === fname.toLowerCase()) : null;
    if (fname && !fn) errors.push(`Fungsi “${fname}” tidak dijumpai dalam profil agensi.`);
    const jenis = (get(r, 'jenis_amaun') || 'sebenar').toLowerCase();
    if (!['sebenar', 'anggaran'].includes(jenis)) errors.push('Jenis amaun mesti “sebenar” atau “anggaran”.');
    const input: RecordInput & { objectCode?: string } = {
      year: Number(get(r, 'tahun')), ptjCode: get(r, 'ptj_kod'), ptjName: get(r, 'ptj_nama'), votCode: get(r, 'vot_kod'), votName: get(r, 'vot_nama'),
      programme: get(r, 'program'), activity: get(r, 'aktiviti'), objectCode: get(r, 'kod_objek') || undefined, sourceAccountCode: get(r, 'kod_akaun_asal') || undefined,
      functionId: fn?.id ?? null, amountType: jenis as any, amount: get(r, 'amaun_rm').replace(/,/g, ''), stockAdjustment: get(r, 'pelarasan_stok_rm') || undefined,
      labourCategory: get(r, 'kategori_buruh') || undefined, labourHours: get(r, 'jam_kerja') || undefined, sourceRef: get(r, 'rujukan_sumber'), description: get(r, 'keterangan'),
    };
    errors.push(...validateRecordInput(input));
    try { const oc = await resolveObjectCode(db, org.chart_version_id, input.objectCode, input.sourceAccountCode); input.objectCode = oc.code; }
    catch (e: any) { errors.push(e.message); }
    const allocations: { outputCode: string; percent: string }[] = [];
    for (const [k, h] of Object.entries(mapping)) {
      if (!k.startsWith('agihan:')) continue;
      const v = (r[h] ?? '').trim().replace('%', '');
      if (!v) continue;
      const code = k.slice(7);
      const o = outs.find((x: any) => x.code === code);
      if (!o) { errors.push(`Output “${code}” tidak dijumpai.`); continue; }
      if (fn && o.function_id !== fn.id) errors.push(`Output “${code}” bukan dalam fungsi “${fname}”.`);
      if (!/^\d+(\.\d+)?$/.test(v)) errors.push(`Peratus agihan “${v}” tidak sah.`);
      allocations.push({ outputCode: code, percent: v });
    }
    if (allocations.reduce((s, a) => s.plus(d(a.percent || 0)), d(0)).greaterThan(100)) errors.push('Jumlah peratus agihan melebihi 100%.');
    const key = input.objectCode ? naturalKey({ ...input, objectCode: input.objectCode }) : undefined;
    if (key && seen.has(key)) errors.push('Baris pendua dalam fail yang sama (kunci rekod sama).');
    if (key) seen.add(key);
    results.push({ line: i + 2, status: errors.length ? 'ralat' : 'ok', errors, input, allocations, key });
  }
  return results;
}

/** Rekonsiliasi induk/anak dalam fail: jumlah anak dibanding induk bagi konteks yang sama. */
async function reconcile(db: Db, orgId: string, results: RowResult[]) {
  const org = await db.one(`SELECT chart_version_id FROM organisations WHERE id = $1`, [orgId]);
  const codes = new Map((await db.query(`SELECT code, parent_code FROM object_codes WHERE chart_version_id = $1`, [org.chart_version_id])).map((r: any) => [r.code, r.parent_code]));
  const groups = new Map<string, RowResult[]>();
  for (const r of results.filter((x) => x.status === 'ok' && x.input?.amountType !== 'anggaran')) {
    const i = r.input!; const k = [i.year, i.ptjCode, i.votCode, i.programme, i.activity, i.functionId ?? '-'].join('|');
    if (!groups.has(k)) groups.set(k, []); groups.get(k)!.push(r);
  }
  const out: any[] = [];
  for (const [k, rows] of groups) {
    for (const p of rows) {
      const kids = rows.filter((c) => { let x = codes.get(c.input!.objectCode!); while (x) { if (x === p.input!.objectCode) return true; x = codes.get(x); } return false; });
      if (!kids.length) continue;
      const sumKids = kids.reduce((s, c) => s.plus(d(c.input!.amount)), d(0));
      const diff = d(p.input!.amount).minus(sumKids);
      out.push({ context: k, parent: p.input!.objectCode, parentAmount: d(p.input!.amount).toFixed(2), childrenAmount: sumKids.toFixed(2), difference: diff.toFixed(2),
        status: diff.isZero() ? 'sepadan' : diff.isNegative() ? 'anak_melebihi_induk' : 'baki_belum_dipecahkan' });
    }
  }
  return out;
}

export async function previewImport(db: Db, actor: Actor, orgId: string, filename: string, buf: Buffer, mappingOverride?: Record<string, string>) {
  const { headers, rows } = await parseFile(filename, buf);
  if (!rows.length) throw new AppError(400, 'Fail tidak mengandungi baris data.');
  if (rows.length > 5000) throw new AppError(400, 'Fail melebihi 5,000 baris. Pecahkan kepada beberapa fail.');
  const mapping = mappingOverride && Object.keys(mappingOverride).length ? mappingOverride : autoMapping(headers);
  const results = await validateRows(db, orgId, rows, mapping);
  const recon = await reconcile(db, orgId, results);
  const sha = crypto.createHash('sha256').update(buf).digest('hex');
  const imp = await db.one(`INSERT INTO imports(org_id, kind, filename, sha256, status, mapping, parsed_rows, rows_total, rows_ok, rows_error, error_report, reconciliation, created_by)
    VALUES ($1,'kewangan',$2,$3,'pratonton',$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
    [orgId, filename, sha, JSON.stringify(mapping), JSON.stringify({ headers, rows }), rows.length, results.filter((r) => r.status === 'ok').length, results.filter((r) => r.status === 'ralat').length,
      JSON.stringify(results.filter((r) => r.status === 'ralat').map((r) => ({ line: r.line, errors: r.errors }))), JSON.stringify(recon), actor.id]);
  await audit(db, actor, 'import.pratonton', { orgId, entityType: 'import', entityId: imp.id, detail: { filename, rows: rows.length } });
  return { imp, results, recon, headers, mapping };
}

export async function remapImport(db: Db, actor: Actor, orgId: string, importId: string, mapping: Record<string, string>) {
  const imp = await db.one(`SELECT * FROM imports WHERE id = $1 AND org_id = $2 AND status = 'pratonton'`, [importId, orgId]);
  if (!imp) throw new AppError(404, 'Import tidak dijumpai.');
  const results = await validateRows(db, orgId, imp.parsed_rows.rows, mapping);
  const recon = await reconcile(db, orgId, results);
  await db.query(`UPDATE imports SET mapping = $2, rows_ok = $3, rows_error = $4, error_report = $5, reconciliation = $6 WHERE id = $1`,
    [importId, JSON.stringify(mapping), results.filter((r) => r.status === 'ok').length, results.filter((r) => r.status === 'ralat').length, JSON.stringify(results.filter((r) => r.status === 'ralat').map((r) => ({ line: r.line, errors: r.errors }))), JSON.stringify(recon)]);
  return { results, recon };
}

export async function previewResults(db: Db, orgId: string, importId: string) {
  const imp = await db.one(`SELECT * FROM imports WHERE id = $1 AND org_id = $2`, [importId, orgId]);
  if (!imp) throw new AppError(404, 'Import tidak dijumpai.');
  const results = imp.status === 'pratonton' ? await validateRows(db, orgId, imp.parsed_rows.rows, imp.mapping) : [];
  return { imp, results };
}

/** Sahkan import dalam satu transaksi: baris sah di-upsert mengikut kunci rekod; import semula tidak menambah pendua. */
export async function commitImport(db: Db, actor: Actor, orgId: string, importId: string) {
  try {
    return await db.tx(async (t) => {
      const imp = await t.one(`SELECT * FROM imports WHERE id = $1 AND org_id = $2 FOR UPDATE`, [importId, orgId]);
      if (!imp) throw new AppError(404, 'Import tidak dijumpai.');
      if (imp.status !== 'pratonton') throw new AppError(409, 'Import ini telah diproses.');
      const results = await validateRows(t, orgId, imp.parsed_rows.rows, imp.mapping);
      const outs = await t.query(`SELECT id, code FROM outputs WHERE org_id = $1`, [orgId]);
      let ins = 0, upd = 0, same = 0; const errors: any[] = results.filter((r) => r.status === 'ralat').map((r) => ({ line: r.line, errors: r.errors }));
      for (const r of results.filter((x) => x.status === 'ok')) {
        const existing = await t.one(`SELECT r.*, (SELECT json_agg(json_build_object('o', a.output_id, 'p', a.percent::text)) FROM cost_allocations a WHERE a.record_id = r.id) AS allocs FROM financial_records r WHERE org_id = $1 AND natural_key = $2 AND is_current`, [orgId, r.key]);
        const i = r.input!;
        const wantAllocs = (r.allocations ?? []).map((a) => ({ outputId: outs.find((o: any) => o.code === a.outputCode)!.id, mode: 'peratus' as const, value: a.percent }));
        if (existing) {
          const sameAmount = d(existing.amount).equals(d(i.amount)) && d(existing.stock_adjustment).equals(d(i.stockAdjustment ?? 0)) && (existing.description ?? '') === (i.description ?? '') && (existing.labour_hours ?? null) == (i.labourHours ?? null);
          const curAllocs = (existing.allocs ?? []).map((a: any) => `${a.o}:${d(a.p).toFixed(6)}`).sort().join(',');
          const newAllocs = wantAllocs.map((a) => `${a.outputId}:${d(a.value).toFixed(6)}`).sort().join(',');
          if (sameAmount && (curAllocs === newAllocs || !wantAllocs.length)) { same++; continue; }
          if (existing.locked_approval_id) { errors.push({ line: r.line, errors: ['Rekod sepadan telah dikunci (diluluskan MPC). Gunakan “Mohon pindaan”.'] }); continue; }
          await upsertRecord(t, actor, orgId, i, { recordId: existing.id, importId });
          if (wantAllocs.length) await saveAllocations(t, actor, orgId, existing.id, wantAllocs);
          upd++;
        } else {
          const id = await upsertRecord(t, actor, orgId, i, { importId });
          if (wantAllocs.length) await saveAllocations(t, actor, orgId, id, wantAllocs);
          ins++;
        }
      }
      await t.query(`UPDATE imports SET status = 'diimport', rows_inserted = $2, rows_updated = $3, rows_unchanged = $4, rows_error = $5, error_report = $6, completed_at = now() WHERE id = $1`, [importId, ins, upd, same, errors.length, JSON.stringify(errors)]);
      await audit(t, actor, 'import.sahkan', { orgId, entityType: 'import', entityId: importId, detail: { inserted: ins, updated: upd, unchanged: same, errors: errors.length } });
      return { inserted: ins, updated: upd, unchanged: same, errors };
    });
  } catch (e) { throw translateDbError(e); }
}
