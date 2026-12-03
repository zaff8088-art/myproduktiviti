// Enjin pengiraan deterministik: input, kos seunit, indeks output Laspeyres, indeks input, produktiviti.
import { d, dn, D, Dec, ZERO, HUNDRED, sen, sum, s } from './decimal.js';
import { computeAllocation, distributeShared } from './allocation.js';
import { computeGroupCfc } from './cfc.js';
import type {
  EngineContext, FunctionData, FunctionMeasure, FunctionYearResult, TraceLine, ERecord, ComponentResult,
  OutputYearResult, Note, Component,
} from './types.js';

const fmtRm = (x: D) => 'RM' + x.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

export const STATUS_TEXT: Record<string, string> = {
  lengkap: 'Lengkap',
  output_tidak_lengkap: 'Kuantiti output tidak lengkap',
  skop_tidak_sepadan: 'Skop output dan input tidak sepadan',
  input_tidak_lengkap: 'Input tidak lengkap',
  penyebut_sifar: 'Penyebut sifar',
  tiada_data: 'Tiada data',
  deflator_hilang: 'Deflator hilang',
  anggaran_separa: 'Anggaran separa',
  belum_dapat_dianggarkan: 'CFC belum dapat dianggarkan',
  tiada: 'Tiada rekod',
};

// ---------------- Pembantu kod objek ----------------
export function objectPath(ctx: EngineContext, code: string): string[] {
  const out: string[] = []; let c: string | null = code; let guard = 0;
  while (c && guard++ < 10) { out.unshift(c); c = ctx.objectCodes.get(c)?.parent ?? null; }
  return out;
}
function topComponent(ctx: EngineContext, code: string): Component {
  const p = objectPath(ctx, code);
  const top = ctx.objectCodes.get(p[0]);
  return (ctx.objectCodes.get(code)?.component ?? top?.component ?? 'lain') as Component;
}
function categoryOf(ctx: EngineContext, code: string): string {
  const p = objectPath(ctx, code); // [Objek Am, Objek Sebagai, ...]
  return p.length >= 2 ? p[1] : '*';
}

// ---------------- Deflator ----------------
export function makeDeflatorLookup(ctx: EngineContext) {
  const m = new Map<string, D>();
  for (const x of ctx.deflators) m.set(`${x.component}|${x.category}|${x.year}`, d(x.index));
  return (component: 'buruh' | 'bekalan' | 'cfc', category: string, year: number): { idx: D; category: string } | null => {
    const exact = m.get(`${component}|${category}|${year}`);
    if (exact) return { idx: exact, category };
    const gen = m.get(`${component}|*|${year}`);
    return gen ? { idx: gen, category: '*' } : null;
  };
}

// ---------------- Garis input kewangan (dengan kawalan induk/anak) ----------------
interface Line extends TraceLine { _nominal: D; _specific: Map<string, D>; _shared: D; _unalloc: D; _hours: D | null; _labourCat: string | null }

export function buildFinancialLines(ctx: EngineContext, records: ERecord[]): { lines: Line[]; notes: Note[]; budget: D } {
  const notes: Note[] = [];
  const actual = records.filter((r) => r.amountType === 'sebenar');
  const budget = sum(records.filter((r) => r.amountType === 'anggaran').map((r) => d(r.amount)));
  const groups = new Map<string, ERecord[]>();
  for (const r of actual) {
    const k = [r.ptjCode, r.votCode, r.programme, r.activity, r.functionId ?? '-'].join('|');
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(r);
  }
  const lines: Line[] = [];
  for (const recs of groups.values()) {
    const byCode = new Map<string, ERecord[]>();
    for (const r of recs) { if (!byCode.has(r.objectCode)) byCode.set(r.objectCode, []); byCode.get(r.objectCode)!.push(r); }
    const nearestParent = (r: ERecord): ERecord | null => {
      const p = objectPath(ctx, r.objectCode); p.pop();
      for (let i = p.length - 1; i >= 0; i--) { const hit = byCode.get(p[i]); if (hit?.length) return hit[0]; }
      return null;
    };
    const children = new Map<string, ERecord[]>();
    const tops: ERecord[] = [];
    for (const r of recs) {
      const par = nearestParent(r);
      if (par) { if (!children.has(par.id)) children.set(par.id, []); children.get(par.id)!.push(r); }
      else tops.push(r);
    }
    const emit = (r: ERecord, flags: string[] = []) => { lines.push(recordLine(ctx, r, flags)); };
    const walk = (r: ERecord) => {
      const kids = children.get(r.id) ?? [];
      if (!kids.length) {
        const oc = ctx.objectCodes.get(r.objectCode);
        const hasChildCodes = [...ctx.objectCodes.values()].some((x) => x.parent === r.objectCode);
        emit(r, oc && oc.level <= 2 && hasChildCodes ? ['pecahan_belum_tersedia'] : []);
        return;
      }
      const kidSum = sum(kids.map((k) => d(k.amount)));
      const parentAmt = d(r.amount);
      if (kidSum.greaterThan(parentAmt)) {
        notes.push({ code: 'rekonsiliasi_gagal', message: `Pecahan anak bagi ${r.objectCode} (${fmtRm(kidSum)}) melebihi jumlah induk (${fmtRm(parentAmt)}). Jumlah induk digunakan; pecahan diabaikan.` });
        emit(r, ['rekonsiliasi_gagal']);
        return;
      }
      for (const k of kids) walk(k);
      const rem = parentAmt.minus(kidSum);
      if (rem.greaterThan(0)) {
        // Baki induk yang belum dipecahkan: dikekalkan sebagai gunasama (bukan pemberian).
        const comp = topComponent(ctx, r.objectCode);
        const l = recordLine(ctx, { ...r, amount: rem.toString(), allocations: [], stockAdjustment: '0' }, ['baki_induk_belum_dipecahkan']);
        l.kind = 'baki_induk';
        if (comp === 'pemberian') { l._unalloc = l._nominal; l._shared = ZERO; }
        lines.push(l);
      }
      notes.push({ code: 'induk_kawalan', message: `Jumlah induk ${r.objectCode} ${fmtRm(parentAmt)} digunakan sebagai jumlah kawalan; pecahan anak ${fmtRm(kidSum)}.` });
    };
    for (const t of tops) walk(t);
  }
  return { lines, notes, budget };
}

function recordLine(ctx: EngineContext, r: ERecord, extraFlags: string[]): Line {
  const comp = topComponent(ctx, r.objectCode);
  const oc = ctx.objectCodes.get(r.objectCode);
  const flags = [...new Set([...(r.reviewFlags ?? []), ...(oc?.flags ?? []), ...extraFlags])];
  let included = r.includeInInput;
  let exclusionReason = r.exclusionReason ?? undefined;
  if (comp === 'aset') { included = false; exclusionReason = exclusionReason ?? 'Perolehan aset (30000) — input aset diukur melalui CFC, bukan harga pemerolehan.'; }
  if (comp === 'pemberian') { included = false; exclusionReason = exclusionReason ?? 'Pemberian/pindahan (40000) — direkod tetapi di luar input produktiviti.'; }
  if (comp === 'lain' && included) flags.push('perbelanjaan_lain_semak_klasifikasi');
  // Amaun digunakan = pembelian + pelarasan stok (bekalan sahaja)
  const nominal = sen(d(r.amount).plus(comp === 'bekalan' || comp === 'lain' ? d(r.stockAdjustment) : ZERO));
  // Tanpa pelarasan stok: guna agihan asal (RM atau %). Dengan pelarasan stok: peratus khusus × amaun digunakan.
  const unchanged = nominal.equals(sen(d(r.amount)));
  const alloc = computeAllocation(nominal, r.allocations.map((a) => (unchanged && a.mode === 'rm'
    ? { outputId: a.outputId, mode: 'rm' as const, value: a.amount }
    : { outputId: a.outputId, mode: 'peratus' as const, value: a.percent })));
  const specific = new Map<string, D>();
  for (const it of alloc.items) specific.set(it.outputId, it.amount);
  let shared = alloc.shared; let unalloc = ZERO;
  if (comp === 'pemberian') { unalloc = shared; shared = ZERO; } // jangan tukar baki 40000 kepada gunasama
  const path = objectPath(ctx, r.objectCode);
  return {
    kind: 'kewangan', recordId: r.id, ptjCode: r.ptjCode, ptjName: r.ptjName, votCode: r.votCode, votName: r.votName,
    programme: r.programme, activity: r.activity, objectCode: r.objectCode, objectPath: path, objectName: oc?.name ?? '',
    component: comp, category: categoryOf(ctx, r.objectCode), nominal: nominal.toString(),
    deflatorBase: null, deflatorYear: null, base: null, included, exclusionReason,
    specific: {}, shared: '0', unallocated: '0', flags, fictional: r.fictional, sourceRef: r.sourceRef, locked: r.locked,
    _nominal: nominal, _specific: specific, _shared: shared, _unalloc: unalloc,
    _hours: dn(r.labourHours), _labourCat: r.labourCategory,
  };
}

// ---------------- Pengiraan bagi satu fungsi agensi ----------------
export function computeFunctionMeasure(ctx: EngineContext, data: FunctionData): FunctionMeasure {
  const { baseYear } = ctx;
  const defl = makeDeflatorLookup(ctx);
  const outputs = data.outputs.map((o) => ({ ...o, isProxy: o.measureType === 'proksi' }));
  const indexOutputs = outputs.filter((o) => o.role === 'utama' && o.measureType !== 'belum_dapat_diukur');
  const qty = new Map<string, { value: D | null; status: string }>();
  for (const q of data.quantities) qty.set(`${q.outputId}|${q.year}`, { value: dn(q.value), status: q.status });

  // Kaedah buruh (keutamaan): (1) bilangan pekerja × kos seorang pekerja tahun asas — ukuran langsung seperti ONS;
  // (2) jam × kadar tahun asas jika semua baris buruh mempunyai jam dan kadar; (3) amaun ÷ deflator upah.
  const wf = new Map<number, D>();
  for (const w of data.workforce ?? []) wf.set(w.year, (wf.get(w.year) ?? ZERO).plus(d(w.headcount)));
  const H0 = wf.get(baseYear) ?? null;
  let L0 = ZERO;
  if (H0 && H0.greaterThan(0)) {
    const { lines: bl } = buildFinancialLines(ctx, data.records.filter((r) => r.year === baseYear && r.functionId === data.fn.id));
    for (const l of bl) if (l.included && l.component === 'buruh') L0 = L0.plus(l._nominal);
  }
  const usePekerja = !!H0 && H0.greaterThan(0) && L0.greaterThan(0);
  const rateMap = new Map(ctx.labourRates.filter((r) => r.baseYear === baseYear).map((r) => [r.category, d(r.ratePerHour)]));
  const labourRecs = data.records.filter((r) => r.amountType === 'sebenar' && r.includeInInput && topComponent(ctx, r.objectCode) === 'buruh' && r.functionId === data.fn.id);
  const labourMethod: 'pekerja' | 'jam' | 'deflator' = usePekerja ? 'pekerja'
    : labourRecs.length > 0 && labourRecs.every((r) => r.labourHours && r.labourCategory && rateMap.has(r.labourCategory))
      && ctx.years.every((y) => labourRecs.some((r) => r.year === y) || !data.records.some((x) => x.year === y))
      ? 'jam' : 'deflator';
  const costPerHead = usePekerja ? L0.div(H0!) : null;

  const years: Record<number, FunctionYearResult> = {};
  const c0 = new Map<string, { c: D; basis: 'kos_penuh' | 'kos_khusus_sementara' }>();

  const computeYear = (year: number): FunctionYearResult => {
    const notes: Note[] = [];
    const recs = data.records.filter((r) => r.year === year && r.functionId === data.fn.id);
    const { lines, notes: lineNotes, budget } = buildFinancialLines(ctx, recs);
    notes.push(...lineNotes);
    const comp: Record<'buruh' | 'bekalan' | 'cfc', { nominal: D; base: D | null; missing: boolean; method: string; partial: boolean; any: boolean }> = {
      buruh: { nominal: ZERO, base: ZERO, missing: false, method: labourMethod === 'pekerja' ? 'Bilangan pekerja × kos seorang pekerja tahun asas' : labourMethod === 'jam' ? 'Jam mengikut kategori × kadar kos buruh tahun asas' : 'Amaun ÷ deflator upah', partial: false, any: false },
      bekalan: { nominal: ZERO, base: ZERO, missing: false, method: 'Amaun ÷ deflator mengikut kategori', partial: false, any: false },
      cfc: { nominal: ZERO, base: ZERO, missing: false, method: 'CFC daripada daftar aset', partial: false, any: false },
    };
    let excludedNominal = ZERO; let transfers = ZERO;
    const specificByOutput = new Map<string, D>();
    let sharedTotal = ZERO;
    const addSpec = (o: string, v: D) => specificByOutput.set(o, (specificByOutput.get(o) ?? ZERO).plus(v));

    // Bilangan pekerja: input buruh pada harga asas = H(t) × kos seorang pekerja tahun asas, diagih mengikut baris buruh
    const Ht = usePekerja ? (wf.get(year) ?? null) : null;
    const labourNomT = lines.filter((l) => l.included && l.component === 'buruh').reduce((a, l) => a.plus(l._nominal), ZERO);
    const labourBaseT = Ht && costPerHead ? Ht.times(costPerHead) : null;
    if (usePekerja && !Ht && labourNomT.greaterThan(0)) notes.push({ code: 'pekerja_tiada', message: `Bilangan pekerja ${year} tiada — input buruh tahun ini dideflasi dengan deflator upah.` });
    for (const l of lines) {
      l.specific = Object.fromEntries([...l._specific].map(([k, v]) => [k, v.toString()]));
      l.shared = l._shared.toString(); l.unallocated = l._unalloc.toString();
      if (!l.included) {
        excludedNominal = excludedNominal.plus(l._nominal);
        if (l.component === 'pemberian') transfers = transfers.plus(l._nominal);
        continue;
      }
      const key: 'buruh' | 'bekalan' = l.component === 'buruh' ? 'buruh' : 'bekalan';
      const c = comp[key]; c.any = true;
      c.nominal = c.nominal.plus(l._nominal);
      if (key === 'buruh' && labourBaseT && labourNomT.greaterThan(0)) {
        const b = l._nominal.times(labourBaseT).div(labourNomT);
        l.base = b.toString(); l.method = `${Ht} pekerja × RM${sen(costPerHead!)} seorang (kos ${baseYear}), diagih mengikut amaun baris`;
        l.detail = { pekerja: Ht!.toString(), pekerja_asas: H0!.toString(), kos_seorang_asas: sen(costPerHead!).toString() };
        c.base = c.base ? c.base.plus(b) : null;
      } else if (key === 'buruh' && labourMethod === 'jam') {
        const rate = rateMap.get(l._labourCat!)!;
        const b = l._hours!.times(rate);
        l.base = b.toString(); l.method = `${l._hours} jam × RM${rate} (kadar ${l._labourCat}, ${baseYear})`;
        l.detail = { jam: l._hours!.toString(), kadar: rate.toString(), kategori: l._labourCat };
        c.base = c.base ? c.base.plus(b) : null;
      } else {
        const i0 = defl(key, l.category, baseYear); const it = defl(key, l.category, year);
        if (!i0 || !it) { c.missing = true; c.base = null; l.base = null; l.flags.push('deflator_hilang'); }
        else {
          const b = l._nominal.times(i0.idx).div(it.idx);
          l.base = b.toString(); l.deflatorBase = i0.idx.toString(); l.deflatorYear = it.idx.toString(); l.deflatorCategory = it.category;
          if (c.base) c.base = c.base.plus(b);
        }
      }
      for (const [o, v] of l._specific) addSpec(o, v);
      sharedTotal = sharedTotal.plus(l._shared);
    }

    // CFC
    const cfcLines: TraceLine[] = [];
    for (const g of data.assets.filter((a) => a.functionId === data.fn.id)) {
      const r = computeGroupCfc(g, year, ctx.cfcRates, data.cfcRecords, (y, cat) => defl('cfc', cat, y)?.idx ?? null, baseYear);
      if (r.method === 'tiada_cfc') {
        cfcLines.push({ kind: 'cfc', assetGroupId: g.id, component: 'cfc', category: g.assetClass, nominal: '0', base: '0', deflatorBase: null, deflatorYear: null, included: false, exclusionReason: r.note, specific: {}, shared: '0', unallocated: '0', flags: ['tiada_cfc'], method: r.method, detail: { kelas: g.assetClass, keterangan: g.description }, fictional: g.fictional, sourceRef: g.sourceRef, ptjCode: g.ptjCode, votCode: g.votCode, objectCode: g.objectCode ?? undefined });
        continue;
      }
      if (r.profile.qtyMonths.isZero() && r.method !== 'cfc_tersedia') continue;
      comp.cfc.any = true;
      if (r.status === 'belum_dapat_dianggarkan') {
        comp.cfc.partial = true;
        notes.push({ code: 'cfc_belum_dapat_dianggarkan', message: `${g.description}: ${r.note}` });
        cfcLines.push({ kind: 'cfc', assetGroupId: g.id, component: 'cfc', category: g.assetClass, nominal: '0', base: null, deflatorBase: null, deflatorYear: null, included: true, specific: {}, shared: '0', unallocated: '0', flags: ['cfc_belum_dapat_dianggarkan'], method: r.method, detail: { kelas: g.assetClass, keterangan: g.description, bilangan_purata: r.profile.avgQty.toString() }, fictional: g.fictional, sourceRef: g.sourceRef, ptjCode: g.ptjCode, votCode: g.votCode, objectCode: g.objectCode ?? undefined });
        continue;
      }
      comp.cfc.nominal = comp.cfc.nominal.plus(r.nominal);
      if (r.base === null) { comp.cfc.missing = true; comp.cfc.base = null; }
      else if (comp.cfc.base) comp.cfc.base = comp.cfc.base.plus(r.base);
      for (const [o, v] of r.specific) addSpec(o, v);
      sharedTotal = sharedTotal.plus(r.shared);
      const i0 = defl('cfc', g.assetClass, baseYear); const it = defl('cfc', g.assetClass, year);
      cfcLines.push({
        kind: 'cfc', assetGroupId: g.id, component: 'cfc', category: g.assetClass, nominal: r.nominal.toString(),
        deflatorBase: r.needsDeflation ? s(i0?.idx) : null, deflatorYear: r.needsDeflation ? s(it?.idx) : null,
        base: s(r.base), included: true,
        specific: Object.fromEntries([...r.specific].map(([k, v]) => [k, v.toString()])), shared: r.shared.toString(), unallocated: '0',
        flags: r.needsDeflation ? [] : ['harga_tetap_tanpa_deflasi'], method: r.method,
        detail: {
          kelas: g.assetClass, keterangan: g.description, unit: g.unit, bilangan_awal_tahun: r.profile.startQty.toString(),
          bilangan_akhir_tahun: r.profile.endQty.toString(), unit_bulan: r.profile.qtyMonths.toString(),
          kadar_cfc_tahunan_seunit: s(r.annualRatePerUnit), sumber: r.source, ...r.rateDetail,
        },
        fictional: g.fictional, sourceRef: g.sourceRef, ptjCode: g.ptjCode, votCode: g.votCode, objectCode: g.objectCode ?? undefined,
      });
    }
    // Rekod CFC peringkat fungsi tanpa kumpulan aset
    for (const cr of data.cfcRecords.filter((x) => !x.assetGroupId && x.year === year && x.functionId === data.fn.id)) {
      comp.cfc.any = true;
      const nominal = d(cr.amount);
      comp.cfc.nominal = comp.cfc.nominal.plus(nominal);
      let base: D | null = nominal;
      if (cr.priceBasis === 'semasa') {
        const i0 = defl('cfc', '*', baseYear); const it = defl('cfc', '*', year);
        base = i0 && it ? nominal.times(i0.idx).div(it.idx) : null;
      }
      if (base === null) { comp.cfc.missing = true; comp.cfc.base = null; } else if (comp.cfc.base) comp.cfc.base = comp.cfc.base.plus(base);
      sharedTotal = sharedTotal.plus(nominal);
      cfcLines.push({ kind: 'cfc', component: 'cfc', category: '*', nominal: nominal.toString(), base: s(base), deflatorBase: null, deflatorYear: null, included: true, specific: {}, shared: nominal.toString(), unallocated: '0', flags: [], method: 'cfc_tersedia', detail: { sumber: cr.source } });
    }

    const components = {} as Record<'buruh' | 'bekalan' | 'cfc', ComponentResult>;
    let inputStatus = 'lengkap';
    for (const k of ['buruh', 'bekalan', 'cfc'] as const) {
      const c = comp[k];
      let st: ComponentResult['status'] = 'lengkap';
      if (!c.any) st = 'tiada';
      else if (c.missing) st = 'deflator_hilang';
      else if (c.partial) st = 'anggaran_separa';
      if (st === 'deflator_hilang') inputStatus = 'deflator_hilang';
      else if (st === 'anggaran_separa' && inputStatus === 'lengkap') inputStatus = 'anggaran_separa';
      const i0 = defl(k, '*', baseYear); const it = defl(k, '*', year);
      components[k] = { nominal: c.nominal.toString(), base: c.missing ? null : s(c.base), method: c.method, status: st, deflatorBase: s(i0?.idx), deflatorYear: s(it?.idx) };
    }
    const totalNominal = comp.buruh.nominal.plus(comp.bekalan.nominal).plus(comp.cfc.nominal);
    const anyMissing = (['buruh', 'bekalan', 'cfc'] as const).some((k) => comp[k].missing);
    const totalBase = anyMissing ? null : (comp.buruh.base ?? ZERO).plus(comp.bekalan.base ?? ZERO).plus(comp.cfc.base ?? ZERO);
    if (!comp.buruh.any && !comp.bekalan.any && !comp.cfc.any) inputStatus = 'tiada';

    // Lapisan B: asas agihan baki gunasama (analisis kos penuh sahaja)
    const priority = ['jam_kerja', 'jam_mesin', 'keluasan', 'kos_rujukan'] as const;
    let basisType: string | null = null;
    let sharedAlloc = new Map<string, D>();
    const bases = data.bases.filter((b) => b.year === year && b.functionId === data.fn.id);
    for (const bt of priority) {
      const bs = bases.filter((b) => b.basisType === bt);
      if (!bs.length) continue;
      const drivers = bs.map((b) => {
        if (bt === 'kos_rujukan') {
          const q = qty.get(`${b.outputId}|${year}`);
          return { outputId: b.outputId, driver: q?.value && b.referenceCost ? q.value.times(d(b.referenceCost)) : ZERO };
        }
        return { outputId: b.outputId, driver: d(b.driverValue) };
      });
      if (sum(drivers.map((x) => x.driver)).isZero()) continue;
      basisType = bt; sharedAlloc = distributeShared(sen(sharedTotal), drivers);
      break;
    }

    // Kos seunit setiap output
    const outRes: OutputYearResult[] = outputs.map((o) => {
      const q = qty.get(`${o.id}|${year}`);
      const qv = q?.status === 'nilai' ? q.value : null;
      const spec = specificByOutput.get(o.id) ?? ZERO;
      let full: D | null = null; let sharedA: D | null = null;
      if (sharedTotal.isZero()) { full = spec; sharedA = ZERO; }
      else if (basisType) { sharedA = sharedAlloc.get(o.id) ?? ZERO; full = spec.plus(sharedA); }
      let ucs: D | null = null; let ucf: D | null = null;
      let ucStatus: OutputYearResult['unitCostStatus'] = 'belum_dapat_ditentukan';
      if (qv && qv.greaterThan(0)) {
        if (!spec.isZero()) ucs = spec.div(qv);
        if (full && !full.isZero()) { ucf = full.div(qv); ucStatus = 'ditentukan'; }
        else if (ucs) ucStatus = 'kos_khusus_sahaja';
      }
      return {
        outputId: o.id, year, quantity: s(qv), quantityStatus: (q?.status as any) ?? 'tiada_rekod',
        specificCost: spec.toString(), sharedAllocated: s(sharedA), fullCost: s(full),
        unitCostSpecific: s(ucs), unitCostFull: s(ucf), unitCostStatus: ucStatus,
        c0: null, c0Basis: null, valueAtBaseCost: null, weight: null, includedInIndex: false, exclusionReason: null,
      };
    });
    return {
      year,
      input: { components, totalNominal: totalNominal.toString(), totalBase: s(totalBase), status: inputStatus, excludedNominal: excludedNominal.toString(), transfersNominal: transfers.toString(), budgetNominal: budget.toString() },
      outputs: outRes, sharedTotal: sen(sharedTotal).toString(), specificTotal: sum([...specificByOutput.values()]).toString(), basisType,
      outputValueAtBase: null, baseValueMatched: null, outputIndex: null, inputIndex: null, productivityIndex: null,
      outputGrowth: null, inputGrowth: null, productivityGrowth: null, coverageShare: null,
      status: 'tiada_data', notes, lines: [...lines.map(stripPrivate), ...cfcLines],
    };
  };

  for (const y of ctx.years) years[y] = computeYear(y);

  // c(j,0): kos seunit tahun asas (kos penuh; jika tiada asas agihan, kos khusus sebagai wajaran sementara)
  const by = years[baseYear];
  if (by) {
    for (const o of by.outputs) {
      if (o.unitCostFull) c0.set(o.outputId, { c: d(o.unitCostFull), basis: 'kos_penuh' });
      else if (o.unitCostSpecific) c0.set(o.outputId, { c: d(o.unitCostSpecific), basis: 'kos_khusus_sementara' });
    }
  }
  // Wajaran output asas w(j,0) = q0·c0 / Σ q0·c0
  const baseVals = new Map<string, D>();
  for (const o of indexOutputs) {
    const q0 = qty.get(`${o.id}|${baseYear}`);
    const c = c0.get(o.id);
    if (q0?.status === 'nilai' && q0.value && c) baseVals.set(o.id, q0.value.times(c.c));
  }
  const totalBaseVal = sum([...baseVals.values()]);

  for (const y of ctx.years) {
    const r = years[y];
    const notes = r.notes;
    let matchedBase = ZERO; let matchedT = ZERO; let allMatched = indexOutputs.length > 0; let matchedCount = 0;
    for (const o of r.outputs) {
      const def = outputs.find((x) => x.id === o.outputId)!;
      const c = c0.get(o.outputId);
      if (c) { o.c0 = c.c.toString(); o.c0Basis = c.basis; }
      const bv = baseVals.get(o.outputId);
      if (bv && !totalBaseVal.isZero()) o.weight = bv.div(totalBaseVal).toString();
      if (def.role !== 'utama') { o.exclusionReason = 'Ukuran sokongan — tidak dimasukkan dalam indeks.'; continue; }
      if (def.measureType === 'belum_dapat_diukur') { o.exclusionReason = 'Belum dapat diukur.'; allMatched = false; continue; }
      if (!c) { o.exclusionReason = 'Kos seunit belum dapat ditentukan.'; allMatched = false; continue; }
      const q0 = qty.get(`${o.outputId}|${baseYear}`); const qt = qty.get(`${o.outputId}|${y}`);
      if (!(q0?.status === 'nilai' && q0.value)) { o.exclusionReason = `Kuantiti tahun asas: ${labelQ(q0?.status)}.`; allMatched = false; continue; }
      if (!(qt?.status === 'nilai' && qt.value)) { o.exclusionReason = `Kuantiti ${y}: ${labelQ(qt?.status)} (tidak dianggap sifar).`; allMatched = false; continue; }
      o.valueAtBaseCost = qt.value.times(c.c).toString();
      o.includedInIndex = true; matchedCount += 1;
      matchedBase = matchedBase.plus(q0.value.times(c.c));
      matchedT = matchedT.plus(qt.value.times(c.c));
      if (c.basis === 'kos_khusus_sementara') notes.push({ code: 'wajaran_sementara', message: `Wajaran sementara bagi “${def.name}”: kos khusus seunit tahun asas digunakan kerana baki gunasama tiada asas agihan.` });
    }
    r.outputValueAtBase = matchedT.toString(); r.baseValueMatched = matchedBase.toString();
    r.coverageShare = totalBaseVal.isZero() ? null : matchedBase.div(totalBaseVal).toString();
    const outIdx = matchedBase.isZero() ? null : HUNDRED.times(matchedT).div(matchedBase);
    r.outputIndex = s(outIdx);
    const baseIn = by?.input.totalBase ? d(by.input.totalBase) : null;
    const curIn = r.input.totalBase ? d(r.input.totalBase) : null;
    let inIdx: D | null = null;
    if (baseIn && curIn && !baseIn.isZero()) inIdx = HUNDRED.times(curIn).div(baseIn);
    r.inputIndex = s(inIdx);
    if (!indexOutputs.length) { r.status = 'tiada_data'; notes.push({ code: 'tiada_output', message: 'Tiada output utama yang boleh diukur.' }); }
    else if (!outIdx) { r.status = matchedCount > 0 ? 'penyebut_sifar' : 'output_tidak_lengkap'; notes.push({ code: r.status, message: 'Indeks output belum tersedia — kuantiti atau kos seunit tahun asas tidak lengkap.' }); }
    else if (!inIdx) {
      r.status = baseIn && baseIn.isZero() ? 'penyebut_sifar' : 'input_tidak_lengkap';
      notes.push({ code: r.status, message: r.status === 'penyebut_sifar' ? 'Input tahun asas bernilai sifar — indeks input tidak dapat dikira.' : `Indeks input belum tersedia (${STATUS_TEXT[by?.input.status ?? ''] ?? '-'} / ${STATUS_TEXT[r.input.status] ?? r.input.status}).` });
    } else if (!allMatched) {
      r.status = 'skop_tidak_sepadan';
      notes.push({ code: 'skop_tidak_sepadan', message: 'Sebahagian output utama tiada kuantiti/kos seunit, sedangkan input meliputi semua output fungsi. Indeks produktiviti tidak dipaparkan; indeks output dipaparkan dengan liputan.' });
    } else {
      r.status = 'lengkap';
      r.productivityIndex = HUNDRED.times(outIdx).div(inIdx).toString();
    }
  }
  // Indeks Laspeyres berantai (wajaran tahun sebelumnya, seperti ONS) dan siri terlaras kualiti.
  // Pasangan pertama (tahun asas → tahun 1) memberi hasil yang sama dengan Laspeyres asas tetap.
  const ys = [...ctx.years].sort((a, b) => a - b);
  const qmap = new Map<string, { v: D; dir: string }>();
  for (const q of data.quality ?? []) if (d(q.value).greaterThan(0)) qmap.set(`${q.outputId}|${q.year}`, { v: d(q.value), dir: q.direction });
  const unitCost = (y: number, oid: string) => {
    const o = years[y]?.outputs.find((x) => x.outputId === oid);
    return o?.unitCostFull ? d(o.unitCostFull) : o?.unitCostSpecific ? d(o.unitCostSpecific) : null;
  };
  const b0 = years[baseYear];
  let Iout: D | null = b0?.outputIndex ? HUNDRED : null; let IoutQ: D | null = Iout; let Iin: D | null = b0?.inputIndex ? HUNDRED : null;
  if (b0) {
    b0.outputIndexQA = b0.outputIndex; b0.productivityIndexQA = b0.productivityIndex; b0.chain = null; b0.labourMethod = labourMethod;
    for (const o of b0.outputs) { const q = qmap.get(`${o.outputId}|${baseYear}`); o.qualityValue = q ? q.v.toString() : null; o.qualityFactor = null; }
  }
  for (let i = ys.indexOf(baseYear) + 1; i > 0 && i < ys.length; i++) {
    const y = ys[i]; const p = ys[i - 1]; const r = years[y]; const rp = years[p];
    r.labourMethod = labourMethod;
    let outPrev = ZERO; let outCur = ZERO; let outCurQ = ZERO; let qCov = ZERO;
    for (const o of indexOutputs) {
      const qp = qty.get(`${o.id}|${p}`); const qc = qty.get(`${o.id}|${y}`); const c = unitCost(p, o.id);
      const or = r.outputs.find((x) => x.outputId === o.id);
      const Qc = qmap.get(`${o.id}|${y}`); const Qp = qmap.get(`${o.id}|${p}`);
      if (or) { or.qualityValue = Qc ? Qc.v.toString() : null; or.qualityFactor = null; }
      if (!(qp?.status === 'nilai' && qp.value && qc?.status === 'nilai' && qc.value && c && c.greaterThan(0))) continue;
      const vp = qp.value.times(c); const vc = qc.value.times(c);
      outPrev = outPrev.plus(vp); outCur = outCur.plus(vc);
      let qf: D | null = null;
      if (Qp && Qc) { qf = Qc.dir === 'rendah_lebih_baik' ? Qp.v.div(Qc.v) : Qc.v.div(Qp.v); qCov = qCov.plus(vp); }
      outCurQ = outCurQ.plus(qf ? vc.times(qf) : vc);
      if (or) or.qualityFactor = s(qf);
    }
    let inPrev = ZERO; let inCur = ZERO; let inOk = true;
    for (const k of ['buruh', 'bekalan', 'cfc'] as const) {
      const cp = rp.input.components[k]; const cc = r.input.components[k];
      const Np = d(cp?.nominal ?? 0); const Vp = cp?.base ? d(cp.base) : null; const Vc = cc?.base ? d(cc.base) : null;
      if (Np.isZero()) {
        if (Vc && !Vc.isZero()) r.notes.push({ code: 'komponen_baharu', message: `Komponen input ${k} tiada pada ${p} — tidak diberi wajaran dalam pasangan ${p}–${y} (masuk mulai pasangan berikutnya).` });
        continue;
      }
      if (!Vp || !Vc || Vp.isZero()) { inOk = false; continue; }
      inPrev = inPrev.plus(Np); inCur = inCur.plus(Np.times(Vc).div(Vp));
    }
    r.chain = { prevYear: p, outPrev: outPrev.toString(), outCur: outCur.toString(), outCurQ: outCurQ.toString(), inPrev: inPrev.toString(), inCur: inCur.toString(), qualityCovered: qCov.toString() };
    Iout = Iout && !outPrev.isZero() ? Iout.times(outCur).div(outPrev) : null;
    IoutQ = IoutQ && !outPrev.isZero() ? IoutQ.times(outCurQ).div(outPrev) : null;
    Iin = Iin && inOk && !inPrev.isZero() ? Iin.times(inCur).div(inPrev) : null;
    r.outputIndex = r.outputIndex ? s(Iout) : null;
    r.inputIndex = r.inputIndex ? s(Iin) : null;
    r.outputIndexQA = r.outputIndex ? s(IoutQ) : null;
    r.qualityCoverage = outPrev.isZero() ? null : qCov.div(outPrev).toString();
    if (r.status === 'lengkap' && Iout && Iin && IoutQ) {
      r.productivityIndex = HUNDRED.times(Iout).div(Iin).toString();
      r.productivityIndexQA = HUNDRED.times(IoutQ).div(Iin).toString();
    } else { r.productivityIndex = null; r.productivityIndexQA = null; }
  }
  // Pertumbuhan tahunan
  for (let i = 1; i < ys.length; i++) {
    const cur = years[ys[i]]; const prev = years[ys[i - 1]];
    cur.outputGrowth = growth(cur.outputIndex, prev.outputIndex);
    cur.inputGrowth = growth(cur.inputIndex, prev.inputIndex);
    cur.productivityGrowth = growth(cur.productivityIndex, prev.productivityIndex);
    cur.productivityGrowthQA = growth(cur.productivityIndexQA ?? null, prev.productivityIndexQA ?? null);
  }
  const main = indexOutputs;
  const measureKind = main.some((o) => o.measureType === 'proksi') ? 'proksi' : main.length ? 'langsung' : 'belum_dapat_diukur';
  return {
    orgId: data.org.id, orgCode: data.org.code, orgName: data.org.name, space: data.org.space,
    functionId: data.fn.id, functionName: data.fn.name, cofogCode: data.fn.cofogCode, cofogDivision: data.fn.cofogCode ? data.fn.cofogCode.slice(0, 2) : null,
    cofogName: data.fn.cofogName ?? null, baseYear, outputs, measureKind, labourMethod, years,
    deflatorVersion: ctx.deflatorVersion, cfcRateVersion: ctx.cfcRateVersion,
  };
}

/** Pertumbuhan tahunan (%) = 100 × [I(t) ÷ I(t−1) − 1] */
export function growth(cur: string | null, prev: string | null): string | null {
  if (!cur || !prev) return null;
  const p = d(prev); if (p.isZero()) return null;
  return HUNDRED.times(d(cur).div(p).minus(1)).toString();
}

function labelQ(st?: string) {
  return ({ belum_diisi: 'belum diisi', tidak_tersedia: 'tidak tersedia', tidak_berkenaan: 'tidak berkenaan' } as Record<string, string>)[st ?? ''] ?? 'tiada rekod';
}

function stripPrivate(l: Line): TraceLine {
  const { _nominal, _specific, _shared, _unalloc, _hours, _labourCat, ...rest } = l;
  return rest;
}

export { Dec };
