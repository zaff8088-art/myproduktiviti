// Daftar aset (kumpulan aset setara), pergerakan, agihan bilangan khusus mengikut output, dan rekod CFC bersumber.
import type { Db } from '../db/index.js';
import { AppError, translateDbError } from '../db/index.js';
import { audit, type Actor } from './audit.js';
import { ASSET_CLASSES } from '../seed/reference.js';
import { qtyProfile } from '../engine/cfc.js';
import { d } from '../engine/decimal.js';

const num = (s: string | undefined, label: string, allowEmpty = true) => {
  const v = (s ?? '').replace(/,/g, '').trim();
  if (!v) { if (allowEmpty) return null; throw new AppError(400, `${label} wajib diisi.`); }
  if (!/^\d+(\.\d+)?$/.test(v)) throw new AppError(400, `${label} tidak sah.`);
  return v;
};

export async function createAssetGroup(db: Db, actor: Actor, orgId: string, f: Record<string, string>) {
  if (!ASSET_CLASSES.some(([c]) => c === f.asset_class)) throw new AppError(400, 'Kelas aset tidak sah.');
  if (!f.description?.trim()) throw new AppError(400, 'Keterangan kumpulan aset wajib diisi.');
  const unit = f.asset_class === 'bangunan' ? 'm2' : (f.unit === 'm2' ? 'm2' : 'unit');
  try {
    return await db.tx(async (t) => {
      const org = await t.one(`SELECT * FROM organisations WHERE id = $1`, [orgId]);
      if (f.function_id) { const fn = await t.one(`SELECT id FROM agency_functions WHERE id = $1 AND org_id = $2`, [f.function_id, orgId]); if (!fn) throw new AppError(400, 'Skop fungsi tidak sah.'); }
      if (f.object_code) { const oc = await t.one(`SELECT code, component FROM object_codes WHERE chart_version_id = $1 AND code = $2`, [org.chart_version_id, f.object_code]); if (!oc || oc.component !== 'aset') throw new AppError(400, 'Kod objek aset (30000) tidak sah.'); }
      const nk = [f.function_id || '-', f.asset_class, f.description.trim(), f.ptj_code ?? '', f.vot_code ?? ''].join('|');
      const r = await t.one(`INSERT INTO asset_groups(org_id, scope_function_id, ptj_code, vot_code, chart_version_id, object_code, asset_class, description, unit, opening_qty, building_count, acquisition_year, acquisition_cost_per_unit, replacement_cost_per_unit, revaluation_year, useful_life_years, land_value, price_basis, source_ref, natural_key, created_by)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21) RETURNING id`,
        [orgId, f.function_id || null, f.ptj_code ?? '', f.vot_code ?? '', org.chart_version_id, f.object_code || null, f.asset_class, f.description.trim(), unit,
          num(f.opening_qty, 'Stok pembukaan 2022') ?? '0', f.building_count ? Number(f.building_count) : null, f.acquisition_year ? Number(f.acquisition_year) : null,
          num(f.acquisition_cost_per_unit, 'Kos perolehan'), num(f.replacement_cost_per_unit, 'Kos penggantian'), f.revaluation_year ? Number(f.revaluation_year) : null,
          num(f.useful_life_years, 'Hayat guna'), num(f.land_value, 'Nilai tanah') ?? '0', f.price_basis === 'tetap' ? 'tetap' : 'semasa', f.source_ref || 'Buku Daftar Aset Agensi', nk, actor.id]);
      await audit(t, actor, 'aset.cipta', { orgId, entityType: 'asset_group', entityId: r.id, detail: { class: f.asset_class } });
      return r.id as string;
    });
  } catch (e) { throw translateDbError(e); }
}

export async function addMovement(db: Db, actor: Actor, orgId: string, groupId: string, f: Record<string, string>) {
  const year = Number(f.year); const month = Number(f.month);
  if (!(year >= 2022) || !(month >= 1 && month <= 12)) throw new AppError(400, 'Tahun/bulan tidak sah.');
  if (!['tambah', 'lupus', 'pindah_masuk', 'pindah_keluar'].includes(f.kind)) throw new AppError(400, 'Jenis pergerakan tidak sah.');
  const qty = num(f.qty, 'Bilangan', false)!;
  try {
    await db.tx(async (t) => {
      const g = await t.one(`SELECT * FROM asset_groups WHERE id = $1 AND org_id = $2 AND is_current`, [groupId, orgId]);
      if (!g) throw new AppError(404, 'Kumpulan aset tidak dijumpai.');
      if ((f.kind === 'lupus' || f.kind === 'pindah_keluar')) {
        const mv = await t.query(`SELECT year, month, kind, qty FROM asset_movements WHERE asset_group_id = $1`, [groupId]);
        const prof = qtyProfile({ openingQty: g.opening_qty, movements: [...mv, { year, month, kind: f.kind, qty }] } as any, year);
        if (prof.endQty.isNegative()) throw new AppError(400, 'Pelupusan/pindahan melebihi bilangan dalam penggunaan.');
      }
      await t.query(`INSERT INTO asset_movements(org_id, asset_group_id, year, month, kind, qty, note) VALUES ($1,$2,$3,$4,$5,$6,$7)`, [orgId, groupId, year, month, f.kind, qty, f.note ?? '']);
      await audit(t, actor, 'aset.pergerakan', { orgId, entityType: 'asset_group', entityId: groupId, detail: { year, month, kind: f.kind, qty } });
    });
  } catch (e) { throw translateDbError(e); }
}

/** Agensi hanya mengisi bilangan/keluasan khusus mengikut output; baki menjadi gunasama tanpa pengesahan. */
export async function saveAssetAllocations(db: Db, actor: Actor, orgId: string, groupId: string, year: number, allocs: { outputId: string; qty: string }[]) {
  try {
    await db.tx(async (t) => {
      const g = await t.one(`SELECT * FROM asset_groups WHERE id = $1 AND org_id = $2 AND is_current`, [groupId, orgId]);
      if (!g) throw new AppError(404, 'Kumpulan aset tidak dijumpai.');
      const mv = await t.query(`SELECT year, month, kind, qty FROM asset_movements WHERE asset_group_id = $1`, [groupId]);
      const prof = qtyProfile({ openingQty: g.opening_qty, movements: mv } as any, year);
      const clean = allocs.filter((a) => a.qty !== '' && Number(a.qty) > 0);
      let total = d(0);
      for (const a of clean) { if (!/^\d+(\.\d+)?$/.test(a.qty)) throw new AppError(400, 'Bilangan agihan tidak sah.'); total = total.plus(d(a.qty)); }
      if (total.greaterThan(prof.maxQty)) throw new AppError(400, `Jumlah bilangan khusus (${total}) melebihi bilangan dalam penggunaan (${prof.maxQty}).`);
      const valid = await t.query(`SELECT id FROM outputs WHERE org_id = $1 ${g.scope_function_id ? 'AND function_id = $2' : ''}`, g.scope_function_id ? [orgId, g.scope_function_id] : [orgId]);
      const ok = new Set(valid.map((v: any) => v.id));
      for (const a of clean) if (!ok.has(a.outputId)) throw new AppError(400, 'Output bukan dalam skop aset ini.');
      await t.query(`DELETE FROM asset_allocations WHERE asset_group_id = $1 AND year = $2`, [groupId, year]);
      for (const a of clean) await t.query(`INSERT INTO asset_allocations(org_id, asset_group_id, year, output_id, qty) VALUES ($1,$2,$3,$4,$5)`, [orgId, groupId, year, a.outputId, a.qty]);
      await audit(t, actor, 'aset.agihan', { orgId, entityType: 'asset_group', entityId: groupId, detail: { year, total: total.toString() } });
    });
  } catch (e) { throw translateDbError(e); }
}

export async function addCfcRecord(db: Db, actor: Actor, orgId: string, groupId: string, f: Record<string, string>) {
  const year = Number(f.year);
  const amount = num(f.amount, 'Amaun CFC', false)!;
  if (!f.source?.trim()) throw new AppError(400, 'CFC tersedia mesti mempunyai sumber.');
  try {
    await db.tx(async (t) => {
      const g = await t.one(`SELECT * FROM asset_groups WHERE id = $1 AND org_id = $2 AND is_current`, [groupId, orgId]);
      if (!g) throw new AppError(404, 'Kumpulan aset tidak dijumpai.');
      await t.query(`INSERT INTO cfc_records(org_id, asset_group_id, scope_function_id, year, amount, price_basis, source) VALUES ($1,$2,$3,$4,$5,$6,$7)`, [orgId, groupId, g.scope_function_id, year, amount, f.price_basis === 'tetap' ? 'tetap' : 'semasa', f.source.trim()]);
      await audit(t, actor, 'aset.cfc_tersedia', { orgId, entityType: 'asset_group', entityId: groupId, detail: { year, amount } });
    });
  } catch (e) { throw translateDbError(e); }
}
