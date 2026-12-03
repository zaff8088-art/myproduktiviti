// Agihan kos khusus (Lapisan A) dan anggaran agihan baki gunasama (Lapisan B).
import { d, D, Dec, ZERO, HUNDRED, sen, sum, distributeExact } from './decimal.js';

export interface AllocInput { outputId: string; mode: 'rm' | 'peratus'; value: string | number | D }
export interface AllocResult {
  items: { outputId: string; mode: 'rm' | 'peratus'; amount: D; percent: D }[];
  specificTotal: D; shared: D; sharedPercent: D; errors: string[];
}

/**
 * Kos khusus output = jumlah dalam skop × peratus khusus output.
 * Baki gunasama = jumlah dalam skop − jumlah semua agihan khusus.
 * Baki % gunasama = 100% − jumlah semua peratus khusus.
 * Pembundaran ke sen menggunakan kaedah baki terbesar supaya jumlah sama tepat dengan rekod kewangan.
 */
export function computeAllocation(totalIn: string | number | D, allocs: AllocInput[]): AllocResult {
  const total = sen(d(totalIn));
  const errors: string[] = [];
  if (total.isNegative()) errors.push('Jumlah rekod tidak boleh negatif.');
  const seen = new Set<string>();
  for (const a of allocs) {
    if (seen.has(a.outputId)) errors.push('Output yang sama diagihkan lebih daripada sekali.');
    seen.add(a.outputId);
    if (d(a.value).isNegative()) errors.push('Nilai agihan tidak boleh negatif.');
  }
  const rmItems = allocs.filter((a) => a.mode === 'rm');
  const pctItems = allocs.filter((a) => a.mode === 'peratus');
  const fixed = sum(rmItems.map((a) => sen(d(a.value))));
  const pctTotal = sum(pctItems.map((a) => d(a.value)));
  const rmPctTotal = total.isZero() ? ZERO : fixed.div(total).times(100);
  if (pctTotal.plus(rmPctTotal).greaterThan(HUNDRED.plus('0.0000001'))) errors.push('Jumlah peratus agihan melebihi 100%.');
  if (fixed.greaterThan(total)) errors.push('Jumlah agihan RM melebihi jumlah rekod.');
  const rawPct = pctItems.map((a) => total.times(d(a.value)).div(100));
  const rawShared = total.minus(fixed).minus(sum(rawPct));
  if (rawShared.lessThan('-0.005')) errors.push('Jumlah agihan melebihi jumlah rekod.');
  if (errors.length) {
    return { items: [], specificTotal: ZERO, shared: total, sharedPercent: HUNDRED, errors };
  }
  const buckets = distributeExact(total.minus(fixed), [...rawPct, Dec.max(rawShared, ZERO)]);
  const items: AllocResult['items'] = [];
  let pi = 0;
  for (const a of allocs) {
    if (a.mode === 'rm') {
      const amt = sen(d(a.value));
      items.push({ outputId: a.outputId, mode: 'rm', amount: amt, percent: total.isZero() ? ZERO : amt.div(total).times(100) });
    } else {
      items.push({ outputId: a.outputId, mode: 'peratus', amount: buckets[pi], percent: d(a.value) });
      pi += 1;
    }
  }
  const shared = buckets[buckets.length - 1];
  const specificTotal = sum(items.map((i) => i.amount));
  const sharedPercent = HUNDRED.minus(sum(items.map((i) => i.percent)));
  return { items, specificTotal, shared, sharedPercent, errors };
}

export interface BasisInput { outputId: string; driver: D }
/** Agih baki gunasama mengikut pemacu (Lapisan B). Jumlah kekal sama hingga ke sen. */
export function distributeShared(shared: D, drivers: BasisInput[]): Map<string, D> {
  const tot = sum(drivers.map((x) => x.driver));
  const out = new Map<string, D>();
  if (tot.isZero()) return out;
  const parts = distributeExact(shared, drivers.map((x) => shared.times(x.driver).div(tot)));
  drivers.forEach((x, i) => out.set(x.outputId, parts[i]));
  return out;
}

export { ZERO };
