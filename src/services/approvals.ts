// Kelulusan data tahunan, petikan hasil rasmi, penguncian dan pindaan.
import crypto from 'node:crypto';
import type { Db } from '../db/index.js';
import { AppError, translateDbError } from '../db/index.js';
import { loadOrgFunctionData, buildContext } from './measures.js';
import { computeFunctionMeasure } from '../engine/measure.js';
import { computeAllocation } from '../engine/allocation.js';
import { audit, type Actor } from './audit.js';
import { config } from '../config.js';
import { d, sen } from '../engine/decimal.js';

function stableStringify(v: unknown): string {
  if (v instanceof Map) return stableStringify(Object.fromEntries(v));
  if (Array.isArray(v)) return '[' + v.map(stableStringify).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v as any).sort().map((k) => JSON.stringify(k) + ':' + stableStringify((v as any)[k])).join(',') + '}';
  return JSON.stringify(v);
}

/** Bina petikan hasil bagi (organisasi, fungsi, tahun) daripada rekod semasa dengan definisi diluluskan sahaja. */
export async function buildSnapshotPayload(db: Db, orgId: string, functionId: string, year: number) {
  const years: number[] = []; for (let y = config.baseYear; y <= year; y++) years.push(y);
  const { org, data } = await loadOrgFunctionData(db, orgId, { definitions: 'diluluskan', functionIds: [functionId] });
  const fd = data[0];
  if (!fd) throw new AppError(404, 'Fungsi tidak dijumpai.');
  const ctx = await buildContext(db, org, years);
  const measure = computeFunctionMeasure(ctx, fd);
  const inputs = {
    functionData: fd,
    context: { baseYear: ctx.baseYear, years: ctx.years, deflatorVersion: ctx.deflatorVersion, cfcRateVersion: ctx.cfcRateVersion, chartVersion: org.chart_version_id, deflators: ctx.deflators, labourRates: ctx.labourRates, cfcRates: ctx.cfcRates, objectCodes: [...ctx.objectCodes.values()] },
  };
  const results = { measure, computedAt: new Date().toISOString(), engine: 'myproduktiviti-enjin-1' };
  const hash = crypto.createHash('sha256').update(stableStringify({ inputs, measure })).digest('hex');
  return { inputs, results, hash, measure };
}

export async function lockScope(db: Db, orgId: string, functionId: string, year: number, approvalId: string) {
  const p = [approvalId, orgId, functionId, year];
  await db.query(`UPDATE quantities SET locked_approval_id = $1 WHERE org_id = $2 AND year = $4 AND is_current AND locked_approval_id IS NULL AND output_id IN (SELECT id FROM outputs WHERE function_id = $3)`, p);
  await db.query(`UPDATE financial_records SET locked_approval_id = $1 WHERE org_id = $2 AND scope_function_id = $3 AND year = $4 AND is_current AND locked_approval_id IS NULL`, p);
  await db.query(`UPDATE cost_allocations SET locked_approval_id = $1 WHERE org_id = $2 AND locked_approval_id IS NULL AND record_id IN (SELECT id FROM financial_records WHERE org_id = $2 AND scope_function_id = $3 AND year = $4)`, p);
  await db.query(`UPDATE allocation_bases SET locked_approval_id = $1 WHERE org_id = $2 AND scope_function_id = $3 AND year = $4 AND locked_approval_id IS NULL`, p);
  await db.query(`UPDATE cfc_records SET locked_approval_id = $1 WHERE org_id = $2 AND scope_function_id = $3 AND year = $4 AND locked_approval_id IS NULL`, p);
  await db.query(`UPDATE asset_groups SET locked_approval_id = $1 WHERE org_id = $2 AND scope_function_id = $3 AND is_current AND locked_approval_id IS NULL`, [approvalId, orgId, functionId]);
  await db.query(`UPDATE asset_movements SET locked_approval_id = $1 WHERE org_id = $2 AND year = $4 AND locked_approval_id IS NULL AND asset_group_id IN (SELECT id FROM asset_groups WHERE scope_function_id = $3)`, p);
  await db.query(`UPDATE asset_allocations SET locked_approval_id = $1 WHERE org_id = $2 AND year = $4 AND locked_approval_id IS NULL AND asset_group_id IN (SELECT id FROM asset_groups WHERE scope_function_id = $3)`, p);
  // Definisi yang digunakan dikunci (sudah dikunci semasa kelulusan definisi)
}

export async function submitAnnual(db: Db, actor: Actor, orgId: string, functionId: string, year: number, note = '') {
  return db.tx(async (t) => {
    const fn = await t.one(`SELECT * FROM agency_functions WHERE id = $1 AND org_id = $2`, [functionId, orgId]);
    if (!fn) throw new AppError(404, 'Fungsi tidak dijumpai.');
    const approved = await t.one<{ n: number }>(`SELECT count(*)::int AS n FROM output_definitions d JOIN outputs o ON o.id = d.output_id WHERE o.function_id = $1 AND d.status = 'diluluskan'`, [functionId]);
    if (!approved?.n) throw new AppError(400, 'Sekurang-kurangnya satu definisi output mesti diluluskan MPC sebelum data tahunan dihantar.');
    const open = await t.one(`SELECT id, status FROM annual_approvals WHERE org_id = $1 AND function_id = $2 AND year = $3 AND status IN ('semakan_mpc','diluluskan')`, [orgId, functionId, year]);
    if (open) throw new AppError(409, open.status === 'diluluskan' ? 'Data tahun ini telah diluluskan dan dikunci.' : 'Data tahun ini sedang disemak MPC.');
    const row = await t.one(`INSERT INTO annual_approvals(org_id, function_id, year, status, submitted_by, submission_note) VALUES ($1,$2,$3,'semakan_mpc',$4,$5) RETURNING *`, [orgId, functionId, year, actor.id, note]);
    await t.query(`UPDATE quantities SET entry_status = 'dihantar' WHERE org_id = $1 AND year = $2 AND is_current AND locked_approval_id IS NULL AND output_id IN (SELECT id FROM outputs WHERE function_id = $3)`, [orgId, year, functionId]);
    await audit(t, actor, 'data_tahunan.hantar', { orgId, entityType: 'annual_approval', entityId: row.id, detail: { functionId, year } });
    return row;
  });
}

export async function decideAnnual(db: Db, actor: Actor, approvalId: string, decision: 'diluluskan' | 'dikembalikan' | 'ditolak', reason: string, opts: { simulated?: boolean } = {}) {
  if (decision !== 'diluluskan' && !reason.trim()) throw new AppError(400, 'Alasan wajib bagi keputusan mengembalikan atau menolak.');
  try {
    return await db.tx(async (t) => {
      const a = await t.one(`SELECT * FROM annual_approvals WHERE id = $1 FOR UPDATE`, [approvalId]);
      if (!a) throw new AppError(404, 'Permohonan kelulusan tidak dijumpai.');
      if (a.status !== 'semakan_mpc') throw new AppError(409, 'Permohonan ini telah diputuskan.');
      if (decision !== 'diluluskan') {
        await t.query(`UPDATE annual_approvals SET status = $2, decided_by = $3, decided_at = now(), reason = $4 WHERE id = $1`, [approvalId, decision, actor.id, reason]);
        await t.query(`UPDATE quantities SET entry_status = 'draf' WHERE org_id = $1 AND year = $2 AND is_current AND locked_approval_id IS NULL AND output_id IN (SELECT id FROM outputs WHERE function_id = $3)`, [a.org_id, a.year, a.function_id]);
        await audit(t, actor, `data_tahunan.${decision}`, { orgId: a.org_id, entityType: 'annual_approval', entityId: approvalId, detail: { reason } });
        return { status: decision };
      }
      if (a.year !== config.baseYear) {
        const baseOk = await t.one(`SELECT 1 AS x FROM annual_approvals WHERE org_id = $1 AND function_id = $2 AND year = $3 AND status = 'diluluskan'`, [a.org_id, a.function_id, config.baseYear]);
        if (!baseOk) throw new AppError(409, `Data tahun asas ${config.baseYear} bagi fungsi ini mesti diluluskan dahulu supaya asas indeks dibekukan.`);
      }
      const payload = await buildSnapshotPayload(t, a.org_id, a.function_id, a.year);
      const ver = await t.one<{ v: number }>(`SELECT COALESCE(max(version_no),0)+1 AS v FROM result_snapshots WHERE org_id = $1 AND function_id = $2 AND year = $3`, [a.org_id, a.function_id, a.year]);
      const snap = await t.one(`INSERT INTO result_snapshots(org_id, function_id, year, base_year, version_no, status, inputs, results, content_hash, approval_id, approved_by, is_simulated)
        VALUES ($1,$2,$3,$4,$5,'berkuat_kuasa',$6,$7,$8,$9,$10,$11) RETURNING id`,
        [a.org_id, a.function_id, a.year, config.baseYear, ver!.v, JSON.stringify(payload.inputs), JSON.stringify(payload.results), payload.hash, approvalId, actor.id, !!opts.simulated]);
      await lockScope(t, a.org_id, a.function_id, a.year, approvalId);
      await t.query(`UPDATE annual_approvals SET status = 'diluluskan', decided_by = $2, decided_at = now(), reason = $3, snapshot_id = $4, is_simulated = $5 WHERE id = $1`, [approvalId, actor.id, reason || null, snap.id, !!opts.simulated]);
      await audit(t, actor, 'data_tahunan.diluluskan', { orgId: a.org_id, entityType: 'annual_approval', entityId: approvalId, detail: { snapshotId: snap.id, hash: payload.hash, simulated: !!opts.simulated } });
      return { status: 'diluluskan', snapshotId: snap.id };
    });
  } catch (e) { throw translateDbError(e); }
}

// ---------------- Pindaan ----------------
export async function requestAmendment(db: Db, actor: Actor, orgId: string, entityType: 'kuantiti' | 'kewangan', entityId: string, proposed: any, reason: string, evidenceFileId: string | null) {
  if (!reason.trim()) throw new AppError(400, 'Sebab pindaan wajib diisi.');
  return db.tx(async (t) => {
    let fnId: string; let year: number; let locked: string | null;
    if (entityType === 'kuantiti') {
      const q = await t.one(`SELECT q.*, o.function_id FROM quantities q JOIN outputs o ON o.id = q.output_id WHERE q.id = $1 AND q.org_id = $2 AND q.is_current`, [entityId, orgId]);
      if (!q) throw new AppError(404, 'Rekod kuantiti tidak dijumpai.');
      fnId = q.function_id; year = q.year; locked = q.locked_approval_id;
      if (!['nilai', 'belum_diisi', 'tidak_tersedia', 'tidak_berkenaan'].includes(proposed.value_status)) throw new AppError(400, 'Status nilai tidak sah.');
      if (proposed.value_status === 'nilai' && (proposed.value === '' || proposed.value === null || d(proposed.value).isNegative())) throw new AppError(400, 'Nilai kuantiti tidak sah.');
    } else {
      const r = await t.one(`SELECT * FROM financial_records WHERE id = $1 AND org_id = $2 AND is_current`, [entityId, orgId]);
      if (!r) throw new AppError(404, 'Rekod kewangan tidak dijumpai.');
      if (!r.scope_function_id) throw new AppError(400, 'Pindaan rekod rentas fungsi belum disokong.');
      fnId = r.scope_function_id; year = r.year; locked = r.locked_approval_id;
      if (!proposed.amount || d(proposed.amount).isNegative()) throw new AppError(400, 'Amaun tidak sah.');
    }
    if (!locked) throw new AppError(400, 'Rekod ini belum dikunci — sunting terus tanpa pindaan.');
    const snap = await t.one(`SELECT * FROM result_snapshots WHERE org_id = $1 AND function_id = $2 AND year = $3 AND status = 'berkuat_kuasa'`, [orgId, fnId, year]);
    const appr = await t.one(`SELECT * FROM annual_approvals WHERE org_id = $1 AND function_id = $2 AND year = $3 AND status = 'diluluskan'`, [orgId, fnId, year]);
    if (!snap || !appr) throw new AppError(409, 'Petikan hasil rasmi tidak dijumpai.');
    const pend = await t.one(`SELECT 1 AS x FROM amendments WHERE entity_id = $1 AND status = 'menunggu'`, [entityId]);
    if (pend) throw new AppError(409, 'Terdapat permohonan pindaan yang masih menunggu bagi rekod ini.');
    const row = await t.one(`INSERT INTO amendments(org_id, function_id, year, approval_id, snapshot_id, entity_type, entity_id, proposed, reason, evidence_file_id, status, requested_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'menunggu',$11) RETURNING *`, [orgId, fnId, year, appr.id, snap.id, entityType, entityId, JSON.stringify(proposed), reason, evidenceFileId, actor.id]);
    await audit(t, actor, 'pindaan.mohon', { orgId, entityType: 'amendment', entityId: row.id, detail: { entityType, entityId, proposed, reason } });
    return row;
  });
}

export async function decideAmendment(db: Db, actor: Actor, amendmentId: string, decision: 'diluluskan' | 'ditolak', reason: string) {
  if (decision === 'ditolak' && !reason.trim()) throw new AppError(400, 'Alasan wajib bagi penolakan.');
  try {
    return await db.tx(async (t) => {
      const am = await t.one(`SELECT * FROM amendments WHERE id = $1 FOR UPDATE`, [amendmentId]);
      if (!am) throw new AppError(404, 'Pindaan tidak dijumpai.');
      if (am.status !== 'menunggu') throw new AppError(409, 'Pindaan ini telah diputuskan.');
      if (decision === 'ditolak') {
        await t.query(`UPDATE amendments SET status = 'ditolak', decided_by = $2, decided_at = now(), decision_reason = $3 WHERE id = $1`, [amendmentId, actor.id, reason]);
        await audit(t, actor, 'pindaan.ditolak', { orgId: am.org_id, entityType: 'amendment', entityId: amendmentId, detail: { reason } });
        return { status: 'ditolak' };
      }
      await t.query(`SELECT set_config('myprod.pindaan_id', $1, true)`, [amendmentId]);
      const p = am.proposed;
      let newId: string;
      if (am.entity_type === 'kuantiti') {
        const old = await t.one(`SELECT * FROM quantities WHERE id = $1`, [am.entity_id]);
        await t.query(`UPDATE quantities SET is_current = false WHERE id = $1`, [old.id]);
        const ins = await t.one(`INSERT INTO quantities(org_id, output_id, definition_id, year, value, value_status, unit, source, officer_id, entry_status, version_no, is_current, locked_approval_id)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'dihantar',$10,true,$11) RETURNING id`,
          [old.org_id, old.output_id, old.definition_id, old.year, p.value_status === 'nilai' ? p.value : null, p.value_status, old.unit, p.source || old.source, am.requested_by, old.version_no + 1, old.locked_approval_id]);
        newId = ins.id;
        await t.query(`UPDATE quantities SET superseded_by = $2 WHERE id = $1`, [old.id, newId]);
      } else {
        const old = await t.one(`SELECT * FROM financial_records WHERE id = $1`, [am.entity_id]);
        const allocs = await t.query(`SELECT * FROM cost_allocations WHERE record_id = $1`, [old.id]);
        await t.query(`UPDATE financial_records SET is_current = false WHERE id = $1`, [old.id]);
        const amount = sen(d(p.amount));
        const alloc = computeAllocation(amount, allocs.map((a: any) => ({ outputId: a.output_id, mode: 'peratus' as const, value: a.percent })));
        const { id: _i, created_at: _c, updated_at: _u, superseded_by: _s, ...rest } = old;
        const ins = await t.one(`INSERT INTO financial_records(org_id, year, chart_version_id, ptj_code, ptj_name, vot_code, vot_name, programme, activity, object_code, source_account_code, scope_function_id, amount_type, amount, stock_adjustment, labour_category, labour_hours, include_in_input, exclusion_reason, review_flags, shared_amount, unallocated_amount, description, source_ref, natural_key, import_id, fictional_codes, version_no, is_current, locked_approval_id, created_by)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,true,$29,$30) RETURNING id`,
          [rest.org_id, rest.year, rest.chart_version_id, rest.ptj_code, rest.ptj_name, rest.vot_code, rest.vot_name, rest.programme, rest.activity, rest.object_code, rest.source_account_code, rest.scope_function_id, rest.amount_type, amount.toFixed(2), rest.stock_adjustment, rest.labour_category, rest.labour_hours, rest.include_in_input, rest.exclusion_reason, rest.review_flags, alloc.shared.toFixed(2), '0', rest.description, p.source_ref || rest.source_ref, rest.natural_key, rest.import_id, rest.fictional_codes, rest.version_no + 1, rest.locked_approval_id, am.requested_by]);
        newId = ins.id;
        for (const it of alloc.items) {
          await t.query(`INSERT INTO cost_allocations(org_id, record_id, output_id, mode, amount, percent, locked_approval_id) VALUES ($1,$2,$3,'peratus',$4,$5,$6)`, [old.org_id, newId, it.outputId, it.amount.toFixed(2), it.percent.toString(), old.locked_approval_id]);
        }
        await t.query(`UPDATE financial_records SET superseded_by = $2 WHERE id = $1`, [old.id, newId]);
      }
      // Petikan hasil versi baharu; versi asal dikekalkan sebagai 'digantikan'
      await t.query(`UPDATE result_snapshots SET status = 'digantikan' WHERE id = $1`, [am.snapshot_id]);
      const payload = await buildSnapshotPayload(t, am.org_id, am.function_id, am.year);
      const ver = await t.one<{ v: number }>(`SELECT COALESCE(max(version_no),0)+1 AS v FROM result_snapshots WHERE org_id = $1 AND function_id = $2 AND year = $3`, [am.org_id, am.function_id, am.year]);
      const snap = await t.one(`INSERT INTO result_snapshots(org_id, function_id, year, base_year, version_no, status, inputs, results, content_hash, approval_id, amendment_id, approved_by)
        VALUES ($1,$2,$3,$4,$5,'berkuat_kuasa',$6,$7,$8,$9,$10,$11) RETURNING id`,
        [am.org_id, am.function_id, am.year, config.baseYear, ver!.v, JSON.stringify(payload.inputs), JSON.stringify(payload.results), payload.hash, am.approval_id, amendmentId, actor.id]);
      await t.query(`UPDATE amendments SET status = 'diluluskan', decided_by = $2, decided_at = now(), decision_reason = $3, new_entity_id = $4, new_snapshot_id = $5 WHERE id = $1`, [amendmentId, actor.id, reason || null, newId, snap.id]);
      await audit(t, actor, 'pindaan.diluluskan', { orgId: am.org_id, entityType: 'amendment', entityId: amendmentId, detail: { newEntityId: newId, newSnapshotId: snap.id, previousSnapshotId: am.snapshot_id } });
      return { status: 'diluluskan', newEntityId: newId, snapshotId: snap.id };
    });
  } catch (e) { throw translateDbError(e); }
}
