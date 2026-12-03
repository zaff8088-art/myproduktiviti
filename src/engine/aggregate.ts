// Agregat: Laspeyres berantai — setiap pasangan tahun (t−1, t) digabung melalui nilai output pada kos seunit
// tahun t−1 dan input pada wajaran nominal tahun t−1, kemudian dirantai. TIDAK mengambil purata indeks fungsi.
// Pasangan pertama (tahun asas → tahun 1) sama dengan Laspeyres asas tetap.
import { d, D, ZERO, HUNDRED, sum, s } from './decimal.js';
import { growth } from './measure.js';
import type { AggregateMeasure, AggregateYear, FunctionMeasure, Note } from './types.js';

export interface AggregateOptions {
  /** Input rentas fungsi (peringkat agensi) pada harga asas mengikut tahun — dikira sekali dalam skop gabungan. */
  agencyWideInput?: Map<string, Record<number, { base: string | null; nominal?: string; functionsTotal: number }>>;
  groupBy?: 'fungsi' | 'cofog' | 'agensi';
}

export function aggregate(measures: FunctionMeasure[], years: number[], baseYear: number, opts: AggregateOptions = {}): AggregateMeasure {
  const ys = [...years].sort((a, b) => a - b);
  const out: AggregateMeasure = {
    baseYear,
    uniqueAgencies: new Set(measures.map((m) => m.orgId)).size,
    functionUnits: measures.length,
    cofogDivisions: new Set(measures.map((m) => m.cofogDivision).filter(Boolean)).size,
    outputs: measures.reduce((a, m) => a + m.outputs.filter((o) => o.role === 'utama').length, 0),
    years: {},
  };
  const groupKey = (m: FunctionMeasure) => opts.groupBy === 'agensi' ? m.orgId : opts.groupBy === 'cofog' ? (m.cofogDivision ?? '-') : m.functionId;
  const groupLabel = (m: FunctionMeasure) => opts.groupBy === 'agensi' ? m.orgName : opts.groupBy === 'cofog' ? (m.cofogDivision ?? '-') : `${m.cofogCode ?? ''} ${m.functionName}`.trim();

  let Iout: D | null = null; let IoutQ: D | null = null; let Iin: D | null = null;
  const pairOf = (m: FunctionMeasure, y: number, p: number) => {
    const c = m.years[y]?.chain;
    if (c && c.prevYear === p) return { outPrev: d(c.outPrev), outCur: d(c.outCur), outCurQ: d(c.outCurQ), inPrev: d(c.inPrev), inCur: d(c.inCur), qCov: d(c.qualityCovered) };
    // Petikan lama tanpa data rantaian: guna nilai pada kos tahun asas (sama dengan rantaian bagi pasangan tahun asas)
    const vp = d(m.years[p].outputValueAtBase ?? 0); const vc = d(m.years[y].outputValueAtBase ?? 0);
    return { outPrev: vp, outCur: vc, outCurQ: vc, inPrev: d(m.years[p].input.totalBase ?? 0), inCur: d(m.years[y].input.totalBase ?? 0), qCov: ZERO };
  };
  for (const y of ys) {
    const notes: Note[] = [];
    const prevY = ys[ys.indexOf(y) - 1];
    const isBase = y === baseYear || prevY === undefined || y < baseYear;
    const included = isBase
      ? measures.filter((m) => m.years[y]?.status === 'lengkap' && m.years[baseYear]?.status === 'lengkap')
      : measures.filter((m) => m.years[y]?.status === 'lengkap' && m.years[prevY]?.status === 'lengkap');
    let V_t = ZERO; let V_0 = ZERO; let IN_t = ZERO; let IN_0 = ZERO; let VQ_t = ZERO; let QC = ZERO;
    for (const m of included) {
      if (isBase) {
        V_t = V_t.plus(d(m.years[y].outputValueAtBase)); V_0 = V_0.plus(d(m.years[y].baseValueMatched));
        IN_t = IN_t.plus(d(m.years[y].input.totalBase)); IN_0 = IN_0.plus(d(m.years[baseYear].input.totalBase));
      } else {
        const pr = pairOf(m, y, prevY);
        V_t = V_t.plus(pr.outCur); V_0 = V_0.plus(pr.outPrev); VQ_t = VQ_t.plus(pr.outCurQ); QC = QC.plus(pr.qCov);
        IN_t = IN_t.plus(pr.inCur); IN_0 = IN_0.plus(pr.inPrev);
      }
    }
    if (isBase) VQ_t = V_t;
    // Kos rentas fungsi: dimasukkan sekali sahaja, dan hanya jika semua fungsi agensi itu disertakan.
    for (const [orgId, byYear] of opts.agencyWideInput ?? []) {
      const ref = isBase ? baseYear : prevY;
      const yrRec = byYear[y]; const refRec = byYear[ref];
      if (!yrRec || !refRec) continue;
      const orgIncluded = included.filter((m) => m.orgId === orgId).length;
      if (orgIncluded === yrRec.functionsTotal && yrRec.base && refRec.base) {
        if (isBase) { IN_t = IN_t.plus(d(yrRec.base)); IN_0 = IN_0.plus(d(refRec.base)); }
        else if (!d(refRec.base).isZero()) {
          const np = d(refRec.nominal ?? refRec.base);
          IN_0 = IN_0.plus(np); IN_t = IN_t.plus(np.times(d(yrRec.base)).div(d(refRec.base)));
        }
        notes.push({ code: 'kos_rentas_fungsi', message: 'Kos rentas fungsi dikira sekali dalam skop gabungan agensi.' });
      } else if (yrRec.base && !d(yrRec.base).isZero()) {
        notes.push({ code: 'kos_rentas_fungsi_dikecualikan', message: 'Kos rentas fungsi dikecualikan kerana tidak semua fungsi agensi mempunyai ukuran lengkap.' });
      }
    }
    let outIdx: D | null; let inIdx: D | null; let outIdxQ: D | null;
    if (isBase) {
      outIdx = V_0.isZero() ? null : HUNDRED.times(V_t).div(V_0);
      inIdx = IN_0.isZero() ? null : HUNDRED.times(IN_t).div(IN_0);
      outIdxQ = outIdx;
    } else {
      outIdx = Iout && !V_0.isZero() ? Iout.times(V_t).div(V_0) : null;
      outIdxQ = IoutQ && !V_0.isZero() ? IoutQ.times(VQ_t).div(V_0) : null;
      inIdx = Iin && !IN_0.isZero() ? Iin.times(IN_t).div(IN_0) : null;
    }
    Iout = outIdx; IoutQ = outIdxQ; Iin = inIdx;
    const prodIdx = outIdx && inIdx ? HUNDRED.times(outIdx).div(inIdx) : null;
    const prodIdxQ = outIdxQ && inIdx ? HUNDRED.times(outIdxQ).div(inIdx) : null;

    // Liputan mengikut nilai tahun asas: langsung / proksi / belum tersedia
    let cov = { langsung: ZERO, proksi: ZERO, belum: ZERO };
    for (const m of measures) {
      const b = m.years[baseYear];
      const val = b?.baseValueMatched && !d(b.baseValueMatched).isZero() ? d(b.baseValueMatched) : d(b?.input.totalBase ?? 0);
      if (included.includes(m)) { if (m.measureKind === 'proksi') cov.proksi = cov.proksi.plus(val); else cov.langsung = cov.langsung.plus(val); }
      else cov.belum = cov.belum.plus(val);
    }
    const covTot = cov.langsung.plus(cov.proksi).plus(cov.belum);
    const pct = (x: D) => (covTot.isZero() ? '0' : HUNDRED.times(x).div(covTot).toString());
    if (included.length < measures.length) notes.push({ code: 'liputan_separa', message: `${measures.length - included.length} daripada ${measures.length} fungsi belum mempunyai ukuran lengkap dan dikecualikan daripada output dan input agregat.` });

    // Sumbangan kepada perubahan agregat (mata peratusan) berbanding tahun sebelumnya — daripada pasangan berantai
    const contributions: AggregateYear['contributions'] = [];
    if (!isBase) {
      const groups = new Map<string, { label: string; dv: D; din: D; vt: D; vp: D }>();
      for (const m of included) {
        const pr = pairOf(m, y, prevY);
        const k = groupKey(m);
        const g = groups.get(k) ?? { label: groupLabel(m), dv: ZERO, din: ZERO, vt: ZERO, vp: ZERO };
        g.dv = g.dv.plus(pr.outCur.minus(pr.outPrev)); g.din = g.din.plus(pr.inCur.minus(pr.inPrev));
        g.vt = g.vt.plus(pr.outCur); g.vp = g.vp.plus(pr.outPrev);
        groups.set(k, g);
      }
      for (const [k, g] of groups) {
        contributions.push({
          key: k, label: g.label,
          outputContributionPp: V_0.isZero() ? null : HUNDRED.times(g.dv).div(V_0).toString(),
          inputContributionPp: IN_0.isZero() ? null : HUNDRED.times(g.din).div(IN_0).toString(),
          outputGrowth: g.vp.isZero() ? null : HUNDRED.times(g.vt.div(g.vp).minus(1)).toString(),
        });
      }
    }
    out.years[y] = {
      year: y, functionsIncluded: included.length, functionsTotal: measures.length,
      outputValue: s(V_t), baseOutputValue: s(V_0), inputBase: s(IN_t), baseInput: s(IN_0),
      outputIndex: s(outIdx), inputIndex: s(inIdx), productivityIndex: s(prodIdx),
      outputGrowth: null, inputGrowth: null, productivityGrowth: null,
      outputIndexQA: s(outIdxQ), productivityIndexQA: s(prodIdxQ), productivityGrowthQA: null,
      qualityCoverage: isBase || V_0.isZero() ? null : QC.div(V_0).toString(),
      coverage: { langsung: pct(cov.langsung), proksi: pct(cov.proksi), belum_tersedia: pct(cov.belum) },
      status: prodIdx ? (included.length === measures.length ? 'lengkap' : 'liputan_separa') : 'belum_tersedia', notes, contributions,
    };
  }
  for (let i = 1; i < ys.length; i++) {
    const c = out.years[ys[i]]; const p = out.years[ys[i - 1]];
    c.outputGrowth = growth(c.outputIndex, p.outputIndex);
    c.inputGrowth = growth(c.inputIndex, p.inputIndex);
    c.productivityGrowth = growth(c.productivityIndex, p.productivityIndex);
    c.productivityGrowthQA = growth(c.productivityIndexQA ?? null, p.productivityIndexQA ?? null);
  }
  return out;
}
