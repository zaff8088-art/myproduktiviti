// Penggunaan modal tetap (CFC) daripada daftar aset.
import { d, D, Dec, ZERO } from './decimal.js';
import type { EAssetGroup, ECfcRate, ECfcRecord } from './types.js';

export const NO_CFC_CLASSES = new Set(['tanah', 'kewangan']);

export interface QtyProfile { startQty: D; endQty: D; qtyMonths: D; avgQty: D; maxQty: D }

/**
 * Bilangan/keluasan dalam penggunaan bagi tahun Y.
 * Stok pembukaan 1 Jan 2022 + pergerakan tahun terdahulu. Dalam tahun Y:
 *  tambah/pindah masuk pada bulan m digunakan (13 − m) bulan;
 *  lupus/pindah keluar pada bulan m tidak digunakan bagi (13 − m) bulan.
 */
export function qtyProfile(g: EAssetGroup, year: number): QtyProfile {
  const sign = (k: string) => (k === 'tambah' || k === 'pindah_masuk' ? 1 : -1);
  let start = d(g.openingQty);
  for (const m of g.movements) if (m.year < year) start = start.plus(d(m.qty).times(sign(m.kind)));
  let qm = start.times(12);
  let cur = start; let max = start;
  const inYear = g.movements.filter((m) => m.year === year).sort((a, b) => a.month - b.month);
  for (const m of inYear) {
    qm = qm.plus(d(m.qty).times(sign(m.kind)).times(13 - m.month));
    cur = cur.plus(d(m.qty).times(sign(m.kind)));
    if (cur.greaterThan(max)) max = cur;
  }
  if (qm.isNegative()) qm = ZERO;
  return { startQty: start, endQty: cur, qtyMonths: qm, avgQty: qm.div(12), maxQty: max };
}

export interface CfcGroupResult {
  assetGroupId: string; year: number;
  method: 'cfc_tersedia' | 'daftar_aset' | 'kadar_rujukan_mpc' | 'tiada_cfc' | 'belum_dapat_dianggarkan';
  status: 'lengkap' | 'belum_dapat_dianggarkan' | 'tiada_cfc';
  profile: QtyProfile;
  annualRatePerUnit: D | null;   // harga semasa tahun berkenaan (atau harga tetap)
  nominal: D;                    // harga semasa
  base: D | null;                // harga tahun asas
  priceBasis: 'semasa' | 'tetap';
  needsDeflation: boolean;
  specific: Map<string, D>; shared: D;
  source: string; note: string;
  rateDetail: Record<string, string | number | null>;
}

export function computeGroupCfc(
  g: EAssetGroup, year: number, rates: ECfcRate[], records: ECfcRecord[],
  deflIdx: (year: number, category: string) => D | null, baseYear: number,
): CfcGroupResult {
  const profile = qtyProfile(g, year);
  const empty = (method: CfcGroupResult['method'], status: CfcGroupResult['status'], note: string): CfcGroupResult => ({
    assetGroupId: g.id, year, method, status, profile, annualRatePerUnit: null, nominal: ZERO, base: status === 'tiada_cfc' ? ZERO : null,
    priceBasis: 'semasa', needsDeflation: false, specific: new Map(), shared: ZERO, source: '', note, rateDetail: {},
  });
  if (NO_CFC_CLASSES.has(g.assetClass)) {
    return empty('tiada_cfc', 'tiada_cfc', g.assetClass === 'tanah' ? 'Tanah tidak menghasilkan CFC.' : 'Pinjaman dan pelaburan kewangan tidak menghasilkan CFC.');
  }
  let nominal: D; let rate: D | null = null; let method: CfcGroupResult['method']; let source = '';
  let priceBasis: 'semasa' | 'tetap' = 'semasa'; let base: D | null = null; let note = '';
  const rateDetail: Record<string, string | number | null> = {};
  const recs = records.filter((r) => r.assetGroupId === g.id && r.year === year);
  if (recs.length) {
    // Kaedah 1: CFC tersedia dan bersumber
    nominal = recs.reduce((a, r) => a.plus(d(r.amount)), ZERO);
    priceBasis = recs[0].priceBasis; method = 'cfc_tersedia';
    source = recs.map((r) => r.source).join('; ');
    rateDetail['amaun_cfc'] = nominal.toString();
  } else if (g.replacementCostPerUnit && g.usefulLifeYears && d(g.usefulLifeYears).greaterThan(0)) {
    // Kaedah 2: daftar aset agensi (kos penggantian/penilaian semula dan hayat guna)
    method = 'daftar_aset';
    priceBasis = g.priceBasis;
    const valYear = g.revaluationYear ?? g.acquisitionYear ?? baseYear;
    let rc = d(g.replacementCostPerUnit);
    if (priceBasis === 'semasa') {
      const iT = deflIdx(year, g.assetClass); const iV = deflIdx(valYear, g.assetClass);
      if (!iT || !iV) {
        return { ...empty('daftar_aset', 'belum_dapat_dianggarkan', `Indeks harga CFC bagi ${valYear}/${year} tiada — kos penggantian tidak dapat dibawa ke harga semasa.`) };
      }
      rc = rc.times(iT).div(iV);
      rateDetail['indeks_tahun_nilai'] = iV.toString(); rateDetail['tahun_nilai'] = valYear;
    }
    rate = rc.div(d(g.usefulLifeYears));
    nominal = profile.qtyMonths.times(rate).div(12);
    source = g.sourceRef || 'Buku Daftar Aset Agensi';
    rateDetail['kos_penggantian_seunit'] = rc.toString(); rateDetail['hayat_guna'] = g.usefulLifeYears;
  } else {
    // Kaedah 3: kuantiti/keluasan × kadar rujukan MPC mengikut kelas dan tahun
    const r = rates.find((x) => x.assetClass === g.assetClass && x.year === year && x.unit === g.unit);
    if (!r) {
      return empty('belum_dapat_dianggarkan', 'belum_dapat_dianggarkan', `Kadar rujukan MPC bagi kelas “${g.assetClass}” (${g.unit}) tahun ${year} tiada. CFC belum dapat dianggarkan.`);
    }
    method = 'kadar_rujukan_mpc'; priceBasis = r.priceBasis;
    rate = d(r.replacementCostPerUnit).div(d(r.usefulLifeYears)); // Kadar CFC seunit = kos penggantian seunit ÷ hayat guna
    nominal = profile.qtyMonths.times(rate).div(12);                // CFC = kuantiti × kadar × bulan ÷ 12
    source = r.source;
    rateDetail['kos_penggantian_seunit'] = r.replacementCostPerUnit; rateDetail['hayat_guna'] = r.usefulLifeYears;
  }
  let needsDeflation = priceBasis === 'semasa';
  if (!needsDeflation) base = nominal; // kadar sudah pada harga tetap — jangan deflasi dua kali
  else {
    const i0 = deflIdx(baseYear, g.assetClass); const it = deflIdx(year, g.assetClass);
    if (i0 && it) base = nominal.times(i0).div(it);
    else { base = null; note = 'Deflator CFC tiada.'; }
  }
  // Agihan bilangan khusus mengikut output; baki menjadi gunasama.
  const specific = new Map<string, D>();
  const allocs = g.allocations.filter((a) => a.year === year);
  const avg = profile.avgQty;
  let specTot = ZERO;
  for (const a of allocs) {
    if (avg.isZero()) break;
    const share = Dec.min(d(a.qty), avg).div(avg);
    const amt = nominal.times(share);
    specific.set(a.outputId, amt); specTot = specTot.plus(amt);
  }
  if (specTot.greaterThan(nominal)) {
    // had: agihan tidak boleh melebihi jumlah
    const scale = nominal.div(specTot);
    for (const [k, v] of specific) specific.set(k, v.times(scale));
    specTot = nominal;
  }
  return {
    assetGroupId: g.id, year, method, status: 'lengkap', profile, annualRatePerUnit: rate, nominal, base, priceBasis,
    needsDeflation, specific, shared: nominal.minus(specTot), source, note, rateDetail,
  };
}

/** Rekod CFC tersedia tanpa kumpulan aset (peringkat fungsi). */
export function standaloneCfc(records: ECfcRecord[], year: number) {
  return records.filter((r) => !r.assetGroupId && r.year === year);
}
