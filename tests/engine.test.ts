// Ujian berangka enjin pengiraan (tanpa pangkalan data).
import { describe, it, expect } from 'vitest';
import { computeFunctionMeasure } from '../src/engine/measure.js';
import { aggregate } from '../src/engine/aggregate.js';
import { computeAllocation, distributeShared } from '../src/engine/allocation.js';
import { computeGroupCfc, qtyProfile } from '../src/engine/cfc.js';
import { d } from '../src/engine/decimal.js';
import { buildXyzDataset, buildClinicDataset, XYZ_TABLE } from '../src/seed/datasets.js';
import { datasetToFunctionData, demoContext } from '../src/seed/toEngine.js';
import type { EAssetGroup, FunctionData } from '../src/engine/types.js';

const r2 = (x: string | null) => (x === null ? null : d(x).toFixed(2));

describe('Seksyen 8 — Agensi XYZ, 10 fungsi COFOG', () => {
  const ctx = demoContext();
  const ds = buildXyzDataset();
  const measures = datasetToFunctionData(ds).map((f) => computeFunctionMeasure(ctx, f));
  const agg = aggregate(measures, [2022, 2023], 2022);

  it('bilangan agensi, fungsi dan output', () => {
    expect(agg.uniqueAgencies).toBe(1);
    expect(agg.functionUnits).toBe(10);
    expect(agg.outputs).toBe(10);
    expect(agg.cofogDivisions).toBe(10);
  });
  it('nilai output dan input tahun asas = RM1,140,000; output 2023 = RM1,215,000; input 2023 = RM1,174,000', () => {
    const y = agg.years[2023];
    expect(d(y.baseOutputValue!).toFixed(2)).toBe('1140000.00');
    expect(d(y.baseInput!).toFixed(2)).toBe('1140000.00');
    expect(d(y.outputValue!).toFixed(2)).toBe('1215000.00');
    expect(d(y.inputBase!).toFixed(2)).toBe('1174000.00');
  });
  it('indeks agregat 106.58 / 102.98 / 103.49', () => {
    const y = agg.years[2023];
    expect(r2(y.outputIndex)).toBe('106.58');
    expect(r2(y.inputIndex)).toBe('102.98');
    expect(r2(y.productivityIndex)).toBe('103.49');
    expect(r2(agg.years[2022].productivityIndex)).toBe('100.00');
  });
  it('indeks produktiviti mengikut COFOG 01–10', () => {
    const expected = ['102.94', '100.00', '100.96', '103.77', '104.76', '100.99', '107.32', '101.94', '102.91', '103.85'];
    const got = XYZ_TABLE.map(([cof]) => r2(measures.find((m) => m.cofogDivision === cof)!.years[2023].productivityIndex));
    expect(got).toEqual(expected);
  });
  it('kos seunit asas diperoleh semula daripada rekod kewangan dan aset', () => {
    for (const [cof, , , , c] of XYZ_TABLE) {
      const m = measures.find((x) => x.cofogDivision === cof)!;
      expect(d(m.years[2022].outputs[0].unitCostFull!).toFixed(2)).toBe(d(c).toFixed(2));
    }
  });
  it('fungsi 02 ditanda proksi; yang lain langsung', () => {
    expect(measures.find((m) => m.cofogDivision === '02')!.measureKind).toBe('proksi');
    expect(measures.filter((m) => m.measureKind === 'langsung').length).toBe(9);
    expect(r2(agg.years[2023].coverage.proksi)).toBe('8.77');
    expect(r2(agg.years[2023].coverage.langsung)).toBe('91.23');
  });
  it('laluan wajib 07: 10,000 → 11,000; output +10.00%, input +2.50%, produktiviti +7.32%', () => {
    const m = measures.find((x) => x.cofogDivision === '07')!;
    const y = m.years[2023];
    expect(y.outputs[0].quantity).toBe('11000');
    expect(m.years[2022].outputs[0].quantity).toBe('10000');
    expect(r2(y.outputGrowth)).toBe('10.00');
    expect(r2(y.inputGrowth)).toBe('2.50');
    expect(r2(y.productivityGrowth)).toBe('7.32');
  });
  it('pindahan tunai RM1 juta (40000) direkod tetapi tidak menaikkan input fungsi 10', () => {
    const m = measures.find((x) => x.cofogDivision === '10')!;
    expect(d(m.years[2023].input.transfersNominal).toFixed(2)).toBe('1000000.00');
    expect(d(m.years[2023].input.totalBase!).toFixed(2)).toBe('104000.00');
  });
  it('perolehan aset 30000 dikecualikan; input aset melalui CFC sahaja', () => {
    const m = measures.find((x) => x.cofogDivision === '01')!;
    const y = m.years[2023];
    expect(d(y.input.excludedNominal).toFixed(2)).toBe('2200.00');
    expect(d(y.input.components.cfc.base!).toFixed(2)).toBe('10200.00');
  });
  it('enjin memperoleh semula amaun harga asas melalui deflasi (2023 nominal = asas × 1.10)', () => {
    const m = measures.find((x) => x.cofogDivision === '07')!;
    expect(d(m.years[2023].input.totalNominal).toFixed(2)).toBe('270600.00');
    expect(d(m.years[2023].input.totalBase!).toFixed(2)).toBe('246000.00');
  });
});

describe('Seksyen 9 — senario klinik tiga output', () => {
  const ctx = demoContext();
  const [fd] = datasetToFunctionData(buildClinicDataset());
  const m = computeFunctionMeasure(ctx, fd);
  const y22 = m.years[2022]; const y23 = m.years[2023];
  const byName = (n: string) => m.outputs.find((o) => o.name === n)!.id;
  const out = (y: typeof y22, n: string) => y.outputs.find((o) => o.outputId === byName(n))!;

  it('kos khusus, baki gunasama dan kos penuh tahun asas', () => {
    expect(d(out(y22, 'Konsultasi').specificCost).toFixed(2)).toBe('215000.00');
    expect(d(out(y22, 'Vaksinasi').specificCost).toFixed(2)).toBe('123000.00');
    expect(d(out(y22, 'Saringan').specificCost).toFixed(2)).toBe('62000.00');
    expect(d(y22.sharedTotal).toFixed(2)).toBe('50000.00');
    expect(d(out(y22, 'Konsultasi').fullCost!).toFixed(2)).toBe('240000.00');
    expect(d(out(y22, 'Vaksinasi').fullCost!).toFixed(2)).toBe('138000.00');
    expect(d(out(y22, 'Saringan').fullCost!).toFixed(2)).toBe('72000.00');
    expect(d(y22.input.totalBase!).toFixed(2)).toBe('450000.00');
  });
  it('wajaran 53.33% / 30.67% / 16.00% dan indeks output 105.33', () => {
    expect((d(out(y22, 'Konsultasi').weight!).times(100)).toFixed(2)).toBe('53.33');
    expect((d(out(y22, 'Vaksinasi').weight!).times(100)).toFixed(2)).toBe('30.67');
    expect((d(out(y22, 'Saringan').weight!).times(100)).toFixed(2)).toBe('16.00');
    expect(d(y23.outputValueAtBase!).toFixed(2)).toBe('474000.00');
    expect(r2(y23.outputIndex)).toBe('105.33');
  });
  it('input harga asas RM465,000; indeks input 103.33; produktiviti 101.94', () => {
    expect(d(y23.input.components.buruh.base!).toFixed(2)).toBe('315000.00');
    expect(d(y23.input.components.bekalan.base!).toFixed(2)).toBe('120000.00');
    expect(d(y23.input.components.cfc.base!).toFixed(2)).toBe('30000.00');
    expect(d(y23.input.totalBase!).toFixed(2)).toBe('465000.00');
    expect(r2(y23.inputIndex)).toBe('103.33');
    expect(r2(y23.productivityIndex)).toBe('101.94');
  });
});

describe('Ujian penerimaan 6–10 (enjin)', () => {
  it('6. RM120,000 dengan 40/25/15% → 48k/30k/18k + 24k gunasama; mod RM sama', () => {
    const p = computeAllocation('120000', [{ outputId: 'a', mode: 'peratus', value: '40' }, { outputId: 'b', mode: 'peratus', value: '25' }, { outputId: 'c', mode: 'peratus', value: '15' }]);
    expect(p.errors).toEqual([]);
    expect(p.items.map((i) => i.amount.toFixed(2))).toEqual(['48000.00', '30000.00', '18000.00']);
    expect(p.shared.toFixed(2)).toBe('24000.00');
    expect(p.sharedPercent.toFixed(2)).toBe('20.00');
    const r = computeAllocation('120000', [{ outputId: 'a', mode: 'rm', value: '48000' }, { outputId: 'b', mode: 'rm', value: '30000' }, { outputId: 'c', mode: 'rm', value: '18000' }]);
    expect(r.items.map((i) => i.amount.toFixed(2))).toEqual(['48000.00', '30000.00', '18000.00']);
    expect(r.shared.toFixed(2)).toBe('24000.00');
  });
  it('6b. amaun melebihi jumlah atau peratus melebihi 100% dihalang; pembundaran sama hingga ke sen', () => {
    expect(computeAllocation('100', [{ outputId: 'a', mode: 'peratus', value: '60' }, { outputId: 'b', mode: 'peratus', value: '50' }]).errors.length).toBeGreaterThan(0);
    expect(computeAllocation('100', [{ outputId: 'a', mode: 'rm', value: '101' }]).errors.length).toBeGreaterThan(0);
    const x = computeAllocation('100.01', [{ outputId: 'a', mode: 'peratus', value: '33.333333' }, { outputId: 'b', mode: 'peratus', value: '33.333333' }, { outputId: 'c', mode: 'peratus', value: '33.333334' }]);
    expect(x.items.reduce((s, i) => s.plus(i.amount), d(0)).plus(x.shared).toFixed(2)).toBe('100.01');
  });
  it('7. RM12,000 utiliti 100% gunasama kekal RM12,000 dalam jumlah input selepas anggaran agihan', () => {
    const ctx = demoContext([2022]);
    const fd: FunctionData = {
      org: { id: 'o', code: 'O', name: 'O', space: 'ujian' }, fn: { id: 'f', orgId: 'o', name: 'F', cofogCode: '07.2' },
      outputs: ['a', 'b'].map((id) => ({ id, code: id, orgId: 'o', functionId: 'f', name: id, unit: 'u', measureType: 'langsung' as const, role: 'utama' as const, definitionId: id, definitionVersion: 1, definitionStatus: 'diluluskan' })),
      quantities: [{ outputId: 'a', year: 2022, value: '100', status: 'nilai' }, { outputId: 'b', year: 2022, value: '100', status: 'nilai' }],
      records: [{ id: 'r', orgId: 'o', year: 2022, functionId: 'f', ptjCode: 'P', ptjName: '', votCode: 'V', votName: '', programme: '', activity: '', objectCode: '23000', amountType: 'sebenar', amount: '12000', stockAdjustment: '0', labourCategory: null, labourHours: null, includeInInput: true, exclusionReason: null, reviewFlags: [], allocations: [], fictional: true, sourceRef: '', description: '', locked: false }],
      assets: [], cfcRecords: [],
      bases: [{ year: 2022, functionId: 'f', basisType: 'keluasan', outputId: 'a', driverValue: '70', referenceCost: null, source: 'ujian' }, { year: 2022, functionId: 'f', basisType: 'keluasan', outputId: 'b', driverValue: '30', referenceCost: null, source: 'ujian' }],
    };
    const m = computeFunctionMeasure(ctx, fd);
    expect(d(m.years[2022].input.totalBase!).toFixed(2)).toBe('12000.00');
    const full = m.years[2022].outputs.map((o) => d(o.fullCost!));
    expect(full.map((x) => x.toFixed(2))).toEqual(['8400.00', '3600.00']);
    expect(full[0].plus(full[1]).toFixed(2)).toBe('12000.00');
    const sh = distributeShared(d('0.03'), [{ outputId: 'a', driver: d(1) }, { outputId: 'b', driver: d(1) }]);
    expect(d(sh.get('a')!).plus(sh.get('b')!).toFixed(2)).toBe('0.03');
  });
  it('8. induk RM120,000 dan anak RM120,000 → RM120,000 keseluruhan', () => {
    const ctx = demoContext([2022]);
    const rec = (id: string, code: string, amt: string) => ({ id, orgId: 'o', year: 2022, functionId: 'f', ptjCode: 'P', ptjName: '', votCode: 'V', votName: '', programme: 'X', activity: 'Y', objectCode: code, amountType: 'sebenar' as const, amount: amt, stockAdjustment: '0', labourCategory: null, labourHours: null, includeInInput: true, exclusionReason: null, reviewFlags: [], allocations: [], fictional: true, sourceRef: '', description: '', locked: false });
    const fd: FunctionData = {
      org: { id: 'o', code: 'O', name: 'O', space: 'ujian' }, fn: { id: 'f', orgId: 'o', name: 'F', cofogCode: '01.1' },
      outputs: [], quantities: [], assets: [], cfcRecords: [], bases: [],
      records: [rec('p', '20000', '120000'), rec('c1', '23000', '50000'), rec('c2', '27000', '70000')],
    };
    const m = computeFunctionMeasure(ctx, fd);
    expect(d(m.years[2022].input.totalNominal).toFixed(2)).toBe('120000.00');
    // hanya induk: "Pecahan belum tersedia"
    const fd2 = { ...fd, records: [rec('p', '20000', '120000')] };
    const m2 = computeFunctionMeasure(ctx, fd2);
    expect(m2.years[2022].lines[0].flags).toContain('pecahan_belum_tersedia');
    expect(d(m2.years[2022].input.totalNominal).toFixed(2)).toBe('120000.00');
  });
  it('9. sepuluh kereta, khusus 2/3/1, baki 4 gunasama; RM10,000 setahun → CFC RM100,000; separuh tahun dan pelupusan', () => {
    const g: EAssetGroup = {
      id: 'g', orgId: 'o', functionId: 'f', ptjCode: '', votCode: '', objectCode: '35000', assetClass: 'kenderaan', description: 'Kereta', unit: 'unit',
      openingQty: '10', acquisitionYear: null, replacementCostPerUnit: '100000', revaluationYear: null, usefulLifeYears: '10', landValue: '0', priceBasis: 'tetap', sourceRef: 'ujian', fictional: true,
      movements: [], allocations: [{ year: 2022, outputId: 'a', qty: '2' }, { year: 2022, outputId: 'b', qty: '3' }, { year: 2022, outputId: 'c', qty: '1' }],
    };
    const r = computeGroupCfc(g, 2022, [], [], () => d(100), 2022);
    expect(r.nominal.toFixed(2)).toBe('100000.00');
    expect(r.specific.get('a')!.toFixed(2)).toBe('20000.00');
    expect(r.specific.get('b')!.toFixed(2)).toBe('30000.00');
    expect(r.specific.get('c')!.toFixed(2)).toBe('10000.00');
    expect(r.shared.toFixed(2)).toBe('40000.00');
    // separuh tahun: 1 kereta ditambah bulan 7 -> 6 bulan
    const half = computeGroupCfc({ ...g, openingQty: '0', allocations: [], movements: [{ year: 2022, month: 7, kind: 'tambah', qty: '1' }] }, 2022, [], [], () => d(100), 2022);
    expect(half.nominal.toFixed(2)).toBe('5000.00');
    // pelupusan 2 kereta pada awal Julai -> 10×12 − 2×6 = 108 unit-bulan -> RM90,000
    const disp = computeGroupCfc({ ...g, movements: [{ year: 2022, month: 7, kind: 'lupus', qty: '2' }] }, 2022, [], [], () => d(100), 2022);
    expect(disp.nominal.toFixed(2)).toBe('90000.00');
    expect(qtyProfile({ ...g, movements: [{ year: 2022, month: 7, kind: 'lupus', qty: '2' }] }, 2023).startQty.toString()).toBe('8');
    // tanah dan pelaburan kewangan tidak menghasilkan CFC
    expect(computeGroupCfc({ ...g, assetClass: 'tanah' }, 2022, [], [], () => d(100), 2022).nominal.toFixed(2)).toBe('0.00');
  });
  it('10. RM50,000 kos memproses 1,000 permohonan → RM50 setiap permohonan; pindahan RM1 juta tidak menaikkan input', () => {
    const ctx = demoContext([2022]);
    const rec = (id: string, code: string, amt: string, allocs: any[]) => ({ id, orgId: 'o', year: 2022, functionId: 'f', ptjCode: 'P', ptjName: '', votCode: 'V', votName: '', programme: '', activity: '', objectCode: code, amountType: 'sebenar' as const, amount: amt, stockAdjustment: '0', labourCategory: null, labourHours: null, includeInInput: true, exclusionReason: null, reviewFlags: [], allocations: allocs, fictional: true, sourceRef: '', description: '', locked: false });
    const fd: FunctionData = {
      org: { id: 'o', code: 'O', name: 'O', space: 'ujian' }, fn: { id: 'f', orgId: 'o', name: 'F', cofogCode: '10.7' },
      outputs: [{ id: 'a', code: 'a', orgId: 'o', functionId: 'f', name: 'Permohonan', unit: 'permohonan', measureType: 'langsung', role: 'utama', definitionId: 'a', definitionVersion: 1, definitionStatus: 'diluluskan' }],
      quantities: [{ outputId: 'a', year: 2022, value: '1000', status: 'nilai' }], assets: [], cfcRecords: [], bases: [],
      records: [rec('r1', '11000', '50000', [{ outputId: 'a', mode: 'peratus', amount: '50000', percent: '100' }]), rec('r2', '42000', '1000000', [])],
    };
    const m = computeFunctionMeasure(ctx, fd);
    expect(d(m.years[2022].input.totalBase!).toFixed(2)).toBe('50000.00');
    expect(d(m.years[2022].outputs[0].unitCostFull!).toFixed(2)).toBe('50.00');
    expect(d(m.years[2022].input.transfersNominal).toFixed(2)).toBe('1000000.00');
  });
});

describe('Ujian penerimaan 12 — status data', () => {
  const ctx = demoContext();
  const ds = buildXyzDataset();
  const base = datasetToFunctionData(ds);
  it('kuantiti belum diisi tidak dianggap sifar dan tidak menghalang fungsi lain', () => {
    const fds = base.map((f) => f.fn.cofogCode === '03.2' ? { ...f, quantities: f.quantities.map((q) => q.year === 2023 ? { ...q, value: null, status: 'belum_diisi' as const } : q) } : f);
    const ms = fds.map((f) => computeFunctionMeasure(ctx, f));
    const m3 = ms.find((m) => m.cofogDivision === '03')!;
    expect(m3.years[2023].productivityIndex).toBeNull();
    expect(m3.years[2023].status).toBe('output_tidak_lengkap');
    const agg = aggregate(ms, [2022, 2023], 2022);
    expect(agg.years[2023].functionsIncluded).toBe(9);
    expect(agg.years[2023].productivityIndex).not.toBeNull();
    expect(r2(ms.find((m) => m.cofogDivision === '07')!.years[2023].productivityIndex)).toBe('107.32');
  });
  it('sifar ialah nilai sah (bukan hilang)', () => {
    const fds = base.map((f) => f.fn.cofogCode === '05.1' ? { ...f, quantities: f.quantities.map((q) => q.year === 2023 ? { ...q, value: '0' } : q) } : f);
    const m = computeFunctionMeasure(ctx, fds.find((f) => f.fn.cofogCode === '05.1')!);
    expect(r2(m.years[2023].outputIndex)).toBe('0.00');
    expect(m.years[2023].status).toBe('lengkap');
  });
  it('deflator hilang menghasilkan status input_tidak_lengkap', () => {
    const c2 = { ...ctx, deflators: ctx.deflators.filter((x) => !(x.component === 'bekalan' && x.year === 2023)) };
    const m = computeFunctionMeasure(c2, base[0]);
    expect(m.years[2023].status).toBe('input_tidak_lengkap');
    expect(m.years[2023].input.components.bekalan.status).toBe('deflator_hilang');
    expect(m.years[2023].outputIndex).not.toBeNull();
  });
  it('penyebut sifar dan kos seunit belum dapat ditentukan', () => {
    const f = base[0];
    const fdZero = { ...f, quantities: f.quantities.map((q) => q.year === 2022 ? { ...q, value: '0' } : q) };
    const m = computeFunctionMeasure(ctx, fdZero);
    expect(m.years[2023].outputIndex).toBeNull();
    // semua kos gunasama tanpa asas -> kos seunit belum dapat ditentukan
    const fdShared = { ...f, records: f.records.map((r) => ({ ...r, allocations: [] })), assets: f.assets.map((a) => ({ ...a, allocations: [] })) };
    const m2 = computeFunctionMeasure(ctx, fdShared);
    expect(m2.years[2022].outputs[0].unitCostStatus).toBe('belum_dapat_ditentukan');
    expect(m2.years[2023].productivityIndex).toBeNull();
  });
});
