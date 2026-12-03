// Aliran definisi output: Cadangan sistem → Semakan agensi → Disahkan agensi → Semakan MPC → Diluluskan / Dikembalikan / Ditolak.
import type { Db } from '../db/index.js';
import { AppError, translateDbError } from '../db/index.js';
import { audit, type Actor } from './audit.js';
import { COFOG_VERSION, ATKINSON_CRITERIA } from '../seed/reference.js';

export const DEF_FIELDS = ['name', 'recipient', 'unit', 'completion_point', 'period', 'dedup_method', 'record_source', 'quality_check', 'measure_type', 'measure_role', 'cofog_code'] as const;

async function nextOutputCode(db: Db, orgId: string) {
  const org = await db.one(`SELECT code FROM organisations WHERE id = $1`, [orgId]);
  const n = await db.one<{ n: number }>(`SELECT count(*)::int + 1 AS n FROM outputs WHERE org_id = $1`, [orgId]);
  return `${org.code}-O${String(n!.n).padStart(3, '0')}`;
}

async function checkCofog(db: Db, code: string | null) {
  if (!code) return null;
  const r = await db.one(`SELECT code FROM cofog_codes WHERE version_id = $1 AND code = $2`, [COFOG_VERSION.id, code]);
  if (!r) throw new AppError(400, `Kod COFOG “${code}” tidak sah.`);
  return code;
}

export async function acceptSuggestionItem(db: Db, actor: Actor, orgId: string, suggestionId: string, index: number) {
  return db.tx(async (t) => {
    const s = await t.one(`SELECT * FROM ai_suggestions WHERE id = $1 AND org_id = $2 AND status = 'berjaya'`, [suggestionId, orgId]);
    if (!s) throw new AppError(404, 'Cadangan tidak dijumpai.');
    const it = s.validation?.accepted?.[index];
    if (!it) throw new AppError(400, 'Item cadangan tidak sah atau telah ditolak oleh semakan COFOG.');
    const existing = await t.one(`SELECT id FROM outputs WHERE ai_suggestion_id = $1 AND ai_item_index = $2`, [suggestionId, index]);
    if (existing) return existing.id as string; // idempoten
    await checkCofog(t, it.cofog_code);
    const svc = it.service ? await t.one(`SELECT id FROM services WHERE function_id = $1 AND name = $2`, [s.function_id, it.service]) : null;
    const out = await t.one(`INSERT INTO outputs(org_id, function_id, service_id, code, name, ai_suggestion_id, ai_item_index) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [orgId, s.function_id, svc?.id ?? null, await nextOutputCode(t, orgId), it.output_name, suggestionId, index]);
    const def = await t.one(`INSERT INTO output_definitions(org_id, output_id, version_no, name, recipient, unit, completion_point, period, dedup_method, record_source, quality_check, measure_type, measure_role, cofog_version_id, cofog_code, status, source, created_by)
      VALUES ($1,$2,1,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'cadangan_sistem','ai',$15) RETURNING id`,
      [orgId, out.id, it.output_name, it.recipient ?? '', it.unit, it.completion_point ?? '', it.period ?? 'Tahun kalendar (1 Jan – 31 Dis)', it.dedup_method ?? '', it.record_sources ?? '', it.quality_check ?? '', it.measure_type, it.measure_role, COFOG_VERSION.id, it.cofog_code, actor.id]);
    for (const [n] of ATKINSON_CRITERIA) {
      await t.query(`INSERT INTO atkinson_assessments(org_id, definition_id, criterion, ai_note) VALUES ($1,$2,$3,$4)`, [orgId, def.id, n, it.atkinson?.[String(n)] ?? '']);
    }
    await t.query(`UPDATE agency_functions SET cofog_version_id = $2, cofog_code = $3 WHERE id = $1 AND cofog_code IS NULL`, [s.function_id, COFOG_VERSION.id, it.cofog_code]);
    await audit(t, actor, 'output.cipta_daripada_ai', { orgId, entityType: 'output', entityId: out.id, detail: { suggestionId, index } });
    return out.id as string;
  });
}

export async function createManualOutput(db: Db, actor: Actor, orgId: string, functionId: string, f: Record<string, string>) {
  if (!f.name?.trim() || !f.unit?.trim()) throw new AppError(400, 'Nama output dan unit wajib diisi.');
  return db.tx(async (t) => {
    const fn = await t.one(`SELECT * FROM agency_functions WHERE id = $1 AND org_id = $2`, [functionId, orgId]);
    if (!fn) throw new AppError(404, 'Fungsi tidak dijumpai.');
    const cofog = await checkCofog(t, f.cofog_code || fn.cofog_code);
    const out = await t.one(`INSERT INTO outputs(org_id, function_id, code, name) VALUES ($1,$2,$3,$4) RETURNING id`, [orgId, functionId, await nextOutputCode(t, orgId), f.name.trim()]);
    const def = await t.one(`INSERT INTO output_definitions(org_id, output_id, version_no, name, recipient, unit, completion_point, dedup_method, record_source, quality_check, measure_type, measure_role, cofog_version_id, cofog_code, status, source, created_by)
      VALUES ($1,$2,1,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'semakan_agensi','manual',$14) RETURNING id`,
      [orgId, out.id, f.name.trim(), f.recipient ?? '', f.unit.trim(), f.completion_point ?? '', f.dedup_method ?? '', f.record_source ?? '', f.quality_check ?? '', f.measure_type || 'langsung', f.measure_role || 'utama', cofog ? COFOG_VERSION.id : null, cofog, actor.id]);
    for (const [n] of ATKINSON_CRITERIA) await t.query(`INSERT INTO atkinson_assessments(org_id, definition_id, criterion) VALUES ($1,$2,$3)`, [orgId, def.id, n]);
    await audit(t, actor, 'output.cipta_manual', { orgId, entityType: 'output', entityId: out.id });
    return out.id as string;
  });
}

export async function latestDefinition(db: Db, outputId: string) {
  return db.one(`SELECT * FROM output_definitions WHERE output_id = $1 ORDER BY version_no DESC LIMIT 1`, [outputId]);
}

export async function updateDefinition(db: Db, actor: Actor, orgId: string, defId: string, f: Record<string, string>, rowVersion: number) {
  try {
    return await db.tx(async (t) => {
      const d = await t.one(`SELECT * FROM output_definitions WHERE id = $1 AND org_id = $2 FOR UPDATE`, [defId, orgId]);
      if (!d) throw new AppError(404, 'Definisi tidak dijumpai.');
      if (d.is_locked) throw new AppError(409, 'Definisi diluluskan telah dikunci. Wujudkan versi baharu untuk perubahan.');
      if (['semakan_mpc', 'ditolak'].includes(d.status)) throw new AppError(409, 'Definisi sedang disemak MPC atau telah ditolak.');
      if (d.row_version !== rowVersion) throw new AppError(409, 'Definisi telah dikemas kini oleh pengguna lain. Muat semula halaman.', 'SERENTAK');
      const cofog = await checkCofog(t, f.cofog_code || null);
      await t.query(`UPDATE output_definitions SET name=$2, recipient=$3, unit=$4, completion_point=$5, period=$6, dedup_method=$7, record_source=$8, quality_check=$9, measure_type=$10, measure_role=$11, cofog_version_id=$12, cofog_code=$13, comparability_note=$14,
        status = 'semakan_agensi', agency_verified_by = NULL, agency_verified_at = NULL, row_version = row_version + 1 WHERE id = $1`,
        [defId, f.name, f.recipient ?? '', f.unit, f.completion_point ?? '', f.period ?? '', f.dedup_method ?? '', f.record_source ?? '', f.quality_check ?? '', f.measure_type, f.measure_role || 'utama', cofog ? COFOG_VERSION.id : null, cofog, f.comparability_note || null]);
      await t.query(`UPDATE outputs SET name = $2 WHERE id = $1`, [d.output_id, f.name]);
      await audit(t, actor, 'definisi.kemas_kini', { orgId, entityType: 'output_definition', entityId: defId });
    });
  } catch (e) { throw translateDbError(e); }
}

export async function transitionDefinition(db: Db, actor: Actor, orgId: string | null, defId: string, action: 'sahkan' | 'hantar' | 'lulus' | 'kembali' | 'tolak', reason = '') {
  try {
    return await db.tx(async (t) => {
      const d = await t.one(`SELECT * FROM output_definitions WHERE id = $1 ${orgId ? 'AND org_id = $2' : ''} FOR UPDATE`, orgId ? [defId, orgId] : [defId]);
      if (!d) throw new AppError(404, 'Definisi tidak dijumpai.');
      const need = (states: string[]) => { if (!states.includes(d.status)) throw new AppError(409, `Tindakan tidak sah bagi status semasa (${d.status}).`); };
      if (action === 'sahkan') {
        need(['cadangan_sistem', 'semakan_agensi', 'dikembalikan']);
        if (!d.cofog_code) throw new AppError(400, 'Pilih kod COFOG sebelum mengesahkan definisi.');
        if (!d.unit || !d.completion_point || !d.record_source) throw new AppError(400, 'Lengkapkan unit, titik siap dan sumber rekod sebelum pengesahan.');
        await t.query(`UPDATE output_definitions SET status = 'disahkan_agensi', agency_verified_by = $2, agency_verified_at = now(), row_version = row_version + 1 WHERE id = $1`, [defId, actor.id]);
      } else if (action === 'hantar') {
        need(['disahkan_agensi']);
        await t.query(`UPDATE output_definitions SET status = 'semakan_mpc', row_version = row_version + 1 WHERE id = $1`, [defId]);
      } else {
        need(['semakan_mpc']);
        if (action !== 'lulus' && !reason.trim()) throw new AppError(400, 'Alasan wajib bagi mengembalikan atau menolak.');
        const status = action === 'lulus' ? 'diluluskan' : action === 'kembali' ? 'dikembalikan' : 'ditolak';
        await t.query(`UPDATE output_definitions SET status = $2, decided_by = $3, decided_at = now(), decision_reason = $4, is_locked = $5, row_version = row_version + 1 WHERE id = $1`, [defId, status, actor.id, reason || null, status === 'diluluskan']);
      }
      await audit(t, actor, `definisi.${action}`, { orgId: d.org_id, entityType: 'output_definition', entityId: defId, detail: { reason } });
    });
  } catch (e) { throw translateDbError(e); }
}

/** Perubahan unit/skop/peraturan kiraan bagi definisi diluluskan mewujudkan versi baharu. */
export async function newDefinitionVersion(db: Db, actor: Actor, orgId: string, outputId: string, reason: string) {
  if (!reason.trim()) throw new AppError(400, 'Nyatakan sebab perubahan definisi.');
  return db.tx(async (t) => {
    const cur = await t.one(`SELECT * FROM output_definitions WHERE output_id = $1 AND org_id = $2 ORDER BY version_no DESC LIMIT 1`, [outputId, orgId]);
    if (!cur) throw new AppError(404, 'Output tidak dijumpai.');
    if (cur.status !== 'diluluskan') throw new AppError(409, 'Versi baharu hanya diwujudkan daripada definisi yang diluluskan.');
    const nd = await t.one(`INSERT INTO output_definitions(org_id, output_id, version_no, name, recipient, unit, completion_point, period, dedup_method, record_source, quality_check, measure_type, measure_role, cofog_version_id, cofog_code, status, source, change_reason, comparability_note, created_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,'semakan_agensi','manual',$16,$17,$18) RETURNING id`,
      [orgId, outputId, cur.version_no + 1, cur.name, cur.recipient, cur.unit, cur.completion_point, cur.period, cur.dedup_method, cur.record_source, cur.quality_check, cur.measure_type, cur.measure_role, cur.cofog_version_id, cur.cofog_code, reason, 'Perubahan definisi — semak kebolehbandingan siri sebelum digabungkan.', actor.id]);
    const atk = await t.query(`SELECT * FROM atkinson_assessments WHERE definition_id = $1`, [cur.id]);
    for (const a of atk) await t.query(`INSERT INTO atkinson_assessments(org_id, definition_id, criterion, status, evidence, comment, ai_note) VALUES ($1,$2,$3,$4,$5,$6,$7)`, [orgId, nd.id, a.criterion, a.status, a.evidence, a.comment, a.ai_note]);
    await audit(t, actor, 'definisi.versi_baharu', { orgId, entityType: 'output_definition', entityId: nd.id, detail: { reason, from: cur.id } });
    return nd.id as string;
  });
}

export async function saveAtkinson(db: Db, actor: Actor, orgId: string, defId: string, rows: { criterion: number; status: string | null; evidence: string; comment: string }[], verify: boolean) {
  return db.tx(async (t) => {
    const d = await t.one(`SELECT * FROM output_definitions WHERE id = $1 AND org_id = $2`, [defId, orgId]);
    if (!d) throw new AppError(404, 'Definisi tidak dijumpai.');
    if (d.is_locked) throw new AppError(409, 'Penilaian bagi definisi yang dikunci tidak boleh diubah.');
    for (const r of rows) {
      const st = r.status && ['disokong', 'sebahagian', 'belum_mencukupi'].includes(r.status) ? r.status : null;
      if (verify && st === 'disokong' && !r.evidence.trim()) throw new AppError(400, `Kriteria ${r.criterion}: status “Disokong bukti” memerlukan bukti.`);
      await t.query(`INSERT INTO atkinson_assessments(org_id, definition_id, criterion, status, evidence, comment) VALUES ($1,$2,$3,$4,$5,$6)
        ON CONFLICT (definition_id, criterion) DO UPDATE SET status = EXCLUDED.status, evidence = EXCLUDED.evidence, comment = EXCLUDED.comment, updated_at = now(),
        verified_by = ${verify ? '$7' : 'NULL'}, verified_at = ${verify ? 'now()' : 'NULL'}`, verify ? [orgId, defId, r.criterion, st, r.evidence, r.comment, actor.id] : [orgId, defId, r.criterion, st, r.evidence, r.comment]);
    }
    await audit(t, actor, verify ? 'atkinson.sahkan' : 'atkinson.simpan', { orgId, entityType: 'output_definition', entityId: defId });
  });
}

export async function saveQuantity(db: Db, actor: Actor, orgId: string, outputId: string, year: number, valueStatus: string, value: string, source: string) {
  if (!['nilai', 'belum_diisi', 'tidak_tersedia', 'tidak_berkenaan'].includes(valueStatus)) throw new AppError(400, 'Status nilai tidak sah.');
  if (year < 2022) throw new AppError(400, 'Kuantiti hanya boleh diisi mulai 2022.');
  let v: string | null = null;
  if (valueStatus === 'nilai') {
    const cleaned = value.replace(/,/g, '').trim();
    if (cleaned === '' || !/^\d+(\.\d+)?$/.test(cleaned)) throw new AppError(400, `Kuantiti ${year} mesti nombor bukan negatif (gunakan status lain jika tiada nilai).`);
    v = cleaned;
  }
  try {
    return await db.tx(async (t) => {
      const def = await t.one(`SELECT d.* FROM output_definitions d JOIN outputs o ON o.id = d.output_id WHERE o.id = $1 AND o.org_id = $2 AND d.status <> 'ditolak' ORDER BY d.version_no DESC LIMIT 1`, [outputId, orgId]);
      if (!def) throw new AppError(404, 'Calon output tidak dijumpai atau definisi ditolak.');
      const cur = await t.one(`SELECT * FROM quantities WHERE output_id = $1 AND year = $2 AND is_current FOR UPDATE`, [outputId, year]);
      if (cur?.locked_approval_id) throw new AppError(409, 'Rekod ini telah diluluskan MPC dan dikunci. Gunakan “Mohon pindaan”.', 'DIKUNCI');
      if (cur) {
        if (cur.value === v && cur.value_status === valueStatus && cur.source === source) return cur.id;
        await t.query(`UPDATE quantities SET value = $2, value_status = $3, source = $4, officer_id = $5, definition_id = $6, unit = $7, entry_status = 'draf', row_version = row_version + 1, updated_at = now() WHERE id = $1`, [cur.id, v, valueStatus, source, actor.id, def.id, def.unit]);
        await audit(t, actor, 'kuantiti.kemas_kini', { orgId, entityType: 'quantity', entityId: cur.id, detail: { year, from: cur.value, to: v, status: valueStatus } });
        return cur.id;
      }
      const r = await t.one(`INSERT INTO quantities(org_id, output_id, definition_id, year, value, value_status, unit, source, officer_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`, [orgId, outputId, def.id, year, v, valueStatus, def.unit, source, actor.id]);
      await audit(t, actor, 'kuantiti.cipta', { orgId, entityType: 'quantity', entityId: r.id, detail: { year, value: v, status: valueStatus } });
      return r.id;
    });
  } catch (e) { throw translateDbError(e); }
}
