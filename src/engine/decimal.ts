// Aritmetik perpuluhan berketepatan tinggi. RM dibundarkan ke sen hanya apabila disimpan/dipaparkan;
// indeks disimpan pada ketepatan penuh.
import Decimal from 'decimal.js';

export const Dec = Decimal.clone({ precision: 60, rounding: Decimal.ROUND_HALF_UP });
export type D = InstanceType<typeof Dec>;

export const ZERO = new Dec(0);
export const HUNDRED = new Dec(100);

export function d(x: unknown): D {
  if (x instanceof Dec) return x as D;
  if (x === null || x === undefined || x === '') return new Dec(0);
  return new Dec(String(x));
}
export function dn(x: unknown): D | null {
  if (x === null || x === undefined || x === '') return null;
  return new Dec(String(x));
}
/** Bundar ke sen (RM). */
export const sen = (x: D) => x.toDecimalPlaces(2, Dec.ROUND_HALF_UP);
export const sum = (xs: D[]) => xs.reduce((a, b) => a.plus(b), new Dec(0));

/**
 * Agih jumlah (dalam sen) kepada baldi mengikut nilai mentah supaya jumlah selepas pembundaran
 * sama tepat dengan jumlah asal (kaedah baki terbesar).
 */
export function distributeExact(total: D, raw: D[]): D[] {
  const cents = sen(total).times(100);
  const rawCents = raw.map((r) => r.times(100));
  const floors = rawCents.map((r) => r.floor());
  let remainder = cents.minus(sum(floors)).toNumber();
  const order = rawCents
    .map((r, i) => ({ i, frac: r.minus(r.floor()) }))
    .sort((a, b) => (b.frac.comparedTo(a.frac) || a.i - b.i));
  const out = floors.slice();
  let k = 0;
  while (remainder > 0 && order.length) {
    out[order[k % order.length].i] = out[order[k % order.length].i].plus(1);
    remainder -= 1; k += 1;
  }
  while (remainder < 0 && order.length) {
    const idx = order[order.length - 1 - (k % order.length)].i;
    out[idx] = out[idx].minus(1);
    remainder += 1; k += 1;
  }
  return out.map((c) => c.div(100));
}

/** Nilai -> teks (untuk JSON/petikan) tanpa kehilangan ketepatan. */
export const s = (x: D | null | undefined) => (x === null || x === undefined ? null : x.toString());
