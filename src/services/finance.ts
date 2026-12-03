// Rekod kewangan mengikut Agensi → Tahun → PTJ → Vot → Program/Aktiviti → Kod objek → Skop fungsi, dan agihan khusus/gunasama.
import type { Db } from '../db/index.js';
import { AppError, translateDbError } from '../db/index.js';
import { computeAllocation } from '../engine/allocation.js';
import { d, sen } from '../engine/decimal.js';
import { audit, type Actor } from './audit.js';

export interface RecordInput {
  year: number; ptjCode: string; ptjName?: string; votCode: string; votName?: string; programme?: string; activity?: string;
  objectCode?: string; sourceAccountCode?: string; functionId: string | null; amountType?: 'anggaran' | 'sebenar'; amount: string;
  stockAdjustment?: string; labourCategory?: string; labourHours?: string; includeInInput?: boolean; exclusionReason?: string; description?: string; sourceRef?: string;
}

export const naturalKey = (r: RecordInput & { objectCode: string }) =>
  [r.year, r.ptjCode, r.votCode, r.programme ?? '', r.activity ?? '', r.objectCode, r.functionId ?? '-', r.amountType ?? 'sebenar', r.sourceRef ?? ''].join('|');

export async function resolveObjectCode(db: Db, chart: string, objectCode?: string, sourceCode?: string): Promise<{ code: string; component: string; flags: string[]; level: number }> {
  let code = objectCode?.trim();
  if (!code && sourceCode) {
    const m = await db.one(`SELECT object_code FROM account_mappings WHERE chart_version_id = $1 AND source_code = $2`, [chart, sourceCode.trim()]);
    if (!m) throw new AppError(400, `Kod akaun asal “${sourceCode}” tiada padanan dalam carta ${chart}.`);
    code = m.object_code;
  }
  if (!code) throw new AppError(400, 'Kod objek wajib diisi.');
  const oc = await db.one(`SELECT code, component, flags, level FROM object_codes WHERE chart_version_id = $1 AND code = $2`, [chart, code]);
  if (!oc) throw new AppError(400, `Kod objek “${code}” tidak sah bagi carta akaun ${chart}.`);
  return oc;
}

export function validateRecordInput(r: RecordInput) {
  const errs: string[] = [];
  if (!Number.isInteger(r.year) || r.year < 2022 || r.year > 2100) errs.push('Tahun mesti 2022 atau selepasnya.');
  if (!r.ptjCode?.trim()) errs.push('PTJ wajib diisi.');
  if (!r.votCode?.trim()) errs.push('Vot wajib diisi.');
  const amt = (r.amount ?? '').replace(/,/g, '').trim();
  if (!/^\d+(\.\d{1,2})?$/.test(amt)) errs.push('Amaun mesti nombor RM bukan negatif dengan sehingga 2 tempat perpuluhan.');
  if (r.stockAdjustment && !/^-?\d+(\.\d{1,2})?$/.test(r.stockAdjustment.replace(/,/g, '').trim())) errs.push('Pelarasan stok tidak sah.');
  if (r.labourHours && !/^\d+(\.\d+)?$/.test(r.labourHours.trim())) errs.push('Jam kerja tidak sah.');
  return errs;
}

export async function upsertRecord(db: Db, actor: Actor, orgId: string, input: RecordInput, opts: { recordId?: string; rowVersion?: number; importId?: string } = {}) {
  const errs = validateRecordInput(input);
  if (errs.length) throw new AppError(400, errs.join(' '));
  try {
    return await db.tx(async (t) => {
      const org = await t.one(`SELECT * FROM organisations WHERE id = $1`, [orgId]);
      const oc = await resolveObjectCode(t, org.chart_version_id, input.objectCode, input.sourceAccountCode);
      if (input.functionId) {
        const fn = await t.one(`SELECT id FROM agency_functions WHERE id = $1 AND org_id = $2`, [input.functionId, orgId]);
        if (!fn) throw new AppError(400, 'Skop fungsi tidak sah.');
      }
      const amount = sen(d(input.amount.replace(/,/g, ''))).toFixed(2);
      const stock = input.stockAdjustment ? sen(d(input.stockAdjustment.replace(/,/g, ''))).toFixed(2) : '0.00';
      const flags = [...(oc.flags ?? [])];
      let include = input.includeInInput ?? true; let excl = input.exclusionReason || null;
      if (oc.component === 'aset') { include = false; excl = excl ?? 'Perolehan aset — input aset melalui CFC.'; }
      if (oc.component === 'pemberian') { include = false; excl = excl ?? 'Pemberian/pindahan — di luar input produktiviti.'; flags.push('perlu_semakan_pindahan'); }
      const nk = naturalKey({ ...input, objectCode: oc.code });
      const values = [orgId, input.year, org.chart_version_id, input.ptjCode.trim(), input.ptjName ?? '', input.votCode.trim(), input.votName ?? '', input.programme ?? '', input.activity ?? '', oc.code, input.sourceAccountCode || null,
        input.functionId, input.amountType ?? 'sebenar', amount, stock, input.labourCategory || null, input.labourHours || null, include, excl, flags, input.description ?? '', input.sourceRef ?? '', nk, opts.importId ?? null, actor.id];
      let id: string;
      const existing = opts.recordId
        ? await t.one(`SELECT * FROM financial_records WHERE id = $1 AND org_id = $2 AND is_current FOR UPDATE`, [opts.recordId, orgId])
        : await t.one(`SELECT * FROM financial_records WHERE org_id = $1 AND natural_key = $2 AND is_current FOR UPDATE`, [orgId, nk]);
      if (opts.recordId && !existing) throw new AppError(404, 'Rekod tidak dijumpai.');
      if (existing) {
        if (existing.locked_approval_id) throw new AppError(409, 'Rekod ini telah diluluskan MPC dan dikunci. Gunakan “Mohon pindaan”.', 'DIKUNCI');
        if (opts.rowVersion !== undefined && existing.row_version !== opts.rowVersion) throw new AppError(409, 'Rekod telah dikemas kini oleh pengguna lain. Muat semula halaman.', 'SERENTAK');
        await t.query(`UPDATE financial_records SET year=$2, chart_version_id=$3, ptj_code=$4, ptj_name=$5, vot_code=$6, vot_name=$7, programme=$8, activity=$9, object_code=$10, source_account_code=$11, scope_function_id=$12, amount_type=$13, amount=$14, stock_adjustment=$15,
          labour_category=$16, labour_hours=$17, include_in_input=$18, exclusion_reason=$19, review_flags=$20, description=$21, source_ref=$22, natural_key=$23, import_id=COALESCE($24, import_id), row_version = row_version + 1, updated_at = now() WHERE id = $1`,
          [existing.id, ...values.slice(1, 24)]);
        id = existing.id;
        await recomputeShared(t, id);
        await audit(t, actor, 'kewangan.kemas_kini', { orgId, entityType: 'financial_record', entityId: id, detail: { amount, objectCode: oc.code } });
      } else {
        const r = await t.one(`INSERT INTO financial_records(org_id, year, chart_version_id, ptj_code, ptj_name, vot_code, vot_name, programme, activity, object_code, source_account_code, scope_function_id, amount_type, amount, stock_adjustment,
          labour_category, labour_hours, include_in_input, exclusion_reason, review_flags, description, source_ref, natural_key, import_id, created_by, shared_amount, unallocated_amount)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25, CASE WHEN $26 THEN 0 ELSE $14::numeric END, CASE WHEN $26 THEN $14::numeric ELSE 0 END) RETURNING id`,
          [...values, oc.component === 'pemberian']);
        id = r.id;
        await audit(t, actor, 'kewangan.cipta', { orgId, entityType: 'financial_record', entityId: id, detail: { amount, objectCode: oc.code } });
      }
      return id;
    });
  } catch (e) { throw translateDbError(e); }
}

/** Kira semula baki gunasama selepas jumlah rekod berubah (agihan RM kekal; agihan % dikira semula). */
export async function recomputeShared(db: Db, recordId: string) {
  const r = await db.one(`SELECT r.*, oc.component FROM financial_records r JOIN object_codes oc ON oc.chart_version_id = r.chart_version_id AND oc.code = r.object_code WHERE r.id = $1`, [recordId]);
  const allocs = await db.query(`SELECT * FROM cost_allocations WHERE record_id = $1`, [recordId]);
  const res = computeAllocation(r.amount, allocs.map((a: any) => ({ outputId: a.output_id, mode: a.mode, value: a.mode === 'rm' ? a.amount : a.percent })));
  if (res.errors.length) throw new AppError(400, `Agihan sedia ada tidak lagi sah selepas perubahan amaun: ${res.errors.join(' ')} Kemas kini agihan dahulu.`);
  for (const it of res.items) await db.query(`UPDATE cost_allocations SET amount = $3, percent = $4 WHERE record_id = $1 AND output_id = $2`, [recordId, it.outputId, it.amount.toFixed(2), it.percent.toDecimalPlaces(8).toString()]);
  const transfer = r.component === 'pemberian';
  await db.query(`UPDATE financial_records SET shared_amount = $2, unallocated_amount = $3 WHERE id = $1`, [recordId, transfer ? '0' : res.shared.toFixed(2), transfer ? res.shared.toFixed(2) : '0']);
  return res;
}

/**
 * Simpan agihan khusus. Baki gunasama direkod automatik tanpa pengesahan tambahan.
 * Amaun melebihi jumlah atau peratus melebihi 100% dihalang.
 */
export async function saveAllocations(db: Db, actor: Actor, orgId: string, recordId: string, allocs: { outputId: string; mode: 'rm' | 'peratus'; value: string }[], rowVersion?: number) {
  try {
    return await db.tx(async (t) => {
      const r = await t.one(`SELECT r.*, oc.component FROM financial_records r JOIN object_codes oc ON oc.chart_version_id = r.chart_version_id AND oc.code = r.object_code WHERE r.id = $1 AND r.org_id = $2 AND r.is_current FOR UPDATE OF r`, [recordId, orgId]);
      if (!r) throw new AppError(404, 'Rekod tidak dijumpai.');
      if (r.locked_approval_id) throw new AppError(409, 'Rekod ini telah diluluskan MPC dan dikunci. Gunakan “Mohon pindaan”.', 'DIKUNCI');
      if (rowVersion !== undefined && r.row_version !== rowVersion) throw new AppError(409, 'Rekod telah dikemas kini oleh pengguna lain. Muat semula halaman.', 'SERENTAK');
      const clean = allocs.filter((a) => a.value !== '' && !d(a.value.replace(/,/g, '')).isZero()).map((a) => ({ ...a, value: a.value.replace(/,/g, '') }));
      const valid = await t.query(`SELECT id FROM outputs WHERE org_id = $1 ${r.scope_function_id ? 'AND function_id = $2' : ''}`, r.scope_function_id ? [orgId, r.scope_function_id] : [orgId]);
      const ok = new Set(valid.map((v: any) => v.id));
      for (const a of clean) if (!ok.has(a.outputId)) throw new AppError(400, 'Output bukan dalam skop rekod ini.');
      const res = computeAllocation(r.amount, clean.map((a) => ({ outputId: a.outputId, mode: a.mode, value: a.value })));
      if (res.errors.length) throw new AppError(400, res.errors.join(' '));
      await t.query(`DELETE FROM cost_allocations WHERE record_id = $1`, [recordId]);
      for (const it of res.items) await t.query(`INSERT INTO cost_allocations(org_id, record_id, output_id, mode, amount, percent) VALUES ($1,$2,$3,$4,$5,$6)`, [orgId, recordId, it.outputId, it.mode, it.amount.toFixed(2), it.percent.toDecimalPlaces(8).toString()]);
      const transfer = r.component === 'pemberian';
      await t.query(`UPDATE financial_records SET shared_amount = $2, unallocated_amount = $3, row_version = row_version + 1, updated_at = now() WHERE id = $1`, [recordId, transfer ? '0' : res.shared.toFixed(2), transfer ? res.shared.toFixed(2) : '0']);
      await audit(t, actor, 'agihan.simpan', { orgId, entityType: 'financial_record', entityId: recordId, detail: { items: res.items.map((i) => ({ o: i.outputId, rm: i.amount.toFixed(2) })), shared: res.shared.toFixed(2) } });
      return res;
    });
  } catch (e) { throw translateDbError(e); }
}

export async function bulkShared(db: Db, actor: Actor, orgId: string, recordIds: string[]) {
  let n = 0;
  for (const id of recordIds) { await saveAllocations(db, actor, orgId, id, []); n++; }
  return n;
}

export async function deleteRecord(db: Db, actor: Actor, orgId: string, recordId: string) {
  try {
    await db.tx(async (t) => {
      const r = await t.one(`SELECT * FROM financial_records WHERE id = $1 AND org_id = $2 AND is_current`, [recordId, orgId]);
      if (!r) throw new AppError(404, 'Rekod tidak dijumpai.');
      await t.query(`DELETE FROM financial_records WHERE id = $1`, [recordId]);
      await audit(t, actor, 'kewangan.padam', { orgId, entityType: 'financial_record', entityId: recordId, detail: { amount: r.amount, objectCode: r.object_code } });
    });
  } catch (e) { throw translateDbError(e); }
}

export async function saveBases(db: Db, actor: Actor, orgId: string, functionId: string, year: number, basisType: string, drivers: { outputId: string; value: string; refCost?: string }[], source: string) {
  if (!['jam_kerja', 'jam_mesin', 'keluasan', 'kos_rujukan'].includes(basisType)) throw new AppError(400, 'Jenis asas agihan tidak sah.');
  if (!source.trim()) throw new AppError(400, 'Nyatakan sumber asas agihan.');
  if (basisType === 'kos_rujukan' && /dikira|kos penuh/i.test(source)) throw new AppError(400, 'Kos rujukan mesti bebas — jangan gunakan kos penuh yang sedang dikira sebagai pemacu.');
  try {
    await db.tx(async (t) => {
      await t.query(`DELETE FROM allocation_bases WHERE org_id = $1 AND scope_function_id = $2 AND year = $3 AND basis_type = $4`, [orgId, functionId, year, basisType]);
      for (const x of drivers) {
        if (x.value === '' && !x.refCost) continue;
        const v = x.value.replace(/,/g, '') || '0';
        if (!/^\d+(\.\d+)?$/.test(v)) throw new AppError(400, 'Nilai pemacu tidak sah.');
        await t.query(`INSERT INTO allocation_bases(org_id, year, scope_function_id, basis_type, output_id, driver_value, reference_cost, source) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [orgId, year, functionId, basisType, x.outputId, v, x.refCost || null, source]);
      }
      await audit(t, actor, 'asas_agihan.simpan', { orgId, entityType: 'allocation_basis', entityId: functionId, detail: { year, basisType } });
    });
  } catch (e) { throw translateDbError(e); }
}
