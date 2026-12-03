// Ujian enjin: Laspeyres berantai (3 tahun), input buruh mengikut bilangan pekerja, dan pelarasan kualiti.
import { describe, it, expect } from 'vitest';
import { computeFunctionMeasure } from '../src/engine/measure.js';
import { aggregate } from '../src/engine/aggregate.js';
import { d } from '../src/engine/decimal.js';
import { demoContext } from '../src/seed/toEngine.js';
import type { FunctionData, EngineContext } from '../src/engine/types.js';

const r2 = (x: string | null | undefined) => (x == null ? null : d(x).toFixed(2));
const YEARS = [2022, 2023, 2024];

function ctx3(): EngineContext {
  const c = demoContext(YEARS);
  return { ...c, deflators: [...c.deflators, ...(['buruh', 'bekalan', 'cfc'] as const).map((component) => ({ component, category: '*', year: 2024, index: '121', source: 'ujian' }))] };
}
const rec = (id: string, year: number, out: string, amt: string) => ({
  id, orgId: 'o', year, functionId: 'f', ptjCode: 'P', ptjName: '', votCode: 'B/P.42', votName: '', programme: '', activity: '', objectCode: '11000',
  amountType: 'sebenar' as const, amount: amt, stockAdjustment: '0', labourCategory: null, labourHours: null, includeInInput: true, exclusionReason: null,
  reviewFlags: [], allocations: [{ outputId: out, mode: 'peratus' as const, amount: amt, percent: '100' }], fictional: true, sourceRef: '', description: '', locked: false,
});
function fd(extra: Partial<FunctionData> = {}): FunctionData {
  const q = (o: string, vals: number[]) => vals.map((v, i) => ({ outputId: o, year: YEARS[i], value: String(v), status: 'nilai' as const }));
  return {
    org: { id: 'o', code: 'O', name: 'O', space: 'ujian' }, fn: { id: 'f', orgId: 'o', name: 'F', cofogCode: '07.2' },
    outputs: ['a', 'b'].map((id) => ({ id, code: id, orgId: 'o', functionId: 'f', name: id, unit: 'u', measureType: 'langsung' as const, role: 'utama' as const, definitionId: id, definitionVersion: 1, definitionStatus: 'diluluskan' })),
    quantities: [...q('a', [100, 110, 120]), ...q('b', [100, 100, 130])],
    // kos seunit nominal: a 100 → 120 → 133.10; b 100 → 110 → 111.69
    records: [rec('a22', 2022, 'a', '10000'), rec('b22', 2022, 'b', '10000'), rec('a23', 2023, 'a', '13200'), rec('b23', 2023, 'b', '11000'), rec('a24', 2024, 'a', '15972'), rec('b24', 2024, 'b', '14520')],
    assets: [], cfcRecords: [], bases: [], ...extra,
  };
}

describe('Laspeyres berantai (wajaran kos seunit tahun sebelumnya)', () => {
  const m = computeFunctionMeasure(ctx3(), fd());
  it('pasangan pertama sama dengan asas tetap; tahun ketiga dirantai', () => {
    expect(r2(m.years[2023].outputIndex)).toBe('105.00');
    // 105 × (120×120 + 130×110) ÷ (110×120 + 100×110) = 105 × 28,700 ÷ 24,200
    expect(r2(m.years[2024].outputIndex)).toBe('124.52');
    expect(r2(m.years[2024].chain!.outCur)).toBe('28700.00');
    expect(r2(m.years[2024].chain!.outPrev)).toBe('24200.00');
    // Asas tetap (kos 2022) akan memberi 125.00 — rantaian mengemas kini wajaran
    expect(r2(m.years[2024].outputValueAtBase)).toBe('25000.00');
  });
  it('input dideflasi dan dirantai; produktiviti = output ÷ input', () => {
    expect(r2(m.years[2023].inputIndex)).toBe('110.00');
    expect(r2(m.years[2024].inputIndex)).toBe('126.00');
    expect(r2(m.years[2024].productivityIndex)).toBe('98.83');
    expect(m.labourMethod).toBe('deflator');
  });
  it('agregat berantai sama dengan fungsi tunggal', () => {
    const agg = aggregate([m], YEARS, 2022);
    expect(r2(agg.years[2024].outputIndex)).toBe('124.52');
    expect(r2(agg.years[2024].inputIndex)).toBe('126.00');
    expect(r2(agg.years[2024].productivityIndex)).toBe('98.83');
  });
});

describe('Input buruh mengikut bilangan pekerja (tanpa jam)', () => {
  it('buruh pada harga asas = bilangan pekerja × kos seorang pekerja tahun asas', () => {
    const m = computeFunctionMeasure(ctx3(), fd({ workforce: [{ year: 2022, headcount: '100' }, { year: 2023, headcount: '105' }, { year: 2024, headcount: '115' }] }));
    expect(m.labourMethod).toBe('pekerja');
    expect(r2(m.years[2023].input.totalBase)).toBe('21000.00'); // 105 × RM200
    expect(r2(m.years[2023].inputIndex)).toBe('105.00');
    expect(r2(m.years[2024].inputIndex)).toBe('115.00');
    const line = m.years[2024].lines.find((l) => l.kind === 'kewangan' && l.included)!;
    expect(line.detail?.pekerja).toBe('115');
  });
  it('tahun tanpa bilangan pekerja kembali kepada deflator dengan catatan', () => {
    const m = computeFunctionMeasure(ctx3(), fd({ workforce: [{ year: 2022, headcount: '100' }, { year: 2023, headcount: '105' }] }));
    expect(r2(m.years[2024].input.totalBase)).toBe('25200.00');
    expect(m.years[2024].notes.some((n) => n.code === 'pekerja_tiada')).toBe(true);
  });
});

describe('Pelarasan kualiti setiap output (kosong = tiada pelarasan)', () => {
  const quality = [
    { outputId: 'a', year: 2022, value: '80', direction: 'tinggi_lebih_baik' as const },
    { outputId: 'a', year: 2023, value: '88', direction: 'tinggi_lebih_baik' as const },
    { outputId: 'b', year: 2022, value: '10', direction: 'rendah_lebih_baik' as const },
    { outputId: 'b', year: 2023, value: '8', direction: 'rendah_lebih_baik' as const },
  ];
  const m = computeFunctionMeasure(ctx3(), fd({ quality }));
  it('faktor kualiti: tinggi lebih baik = Q(t)/Q(t−1); rendah lebih baik = Q(t−1)/Q(t)', () => {
    const o = m.years[2023].outputs;
    expect(r2(o.find((x) => x.outputId === 'a')!.qualityFactor)).toBe('1.10');
    expect(r2(o.find((x) => x.outputId === 'b')!.qualityFactor)).toBe('1.25');
    // (110×100×1.10 + 100×100×1.25) ÷ 20,000 = 1.23
    expect(r2(m.years[2023].outputIndexQA)).toBe('123.00');
    expect(r2(m.years[2023].outputIndex)).toBe('105.00'); // siri kuantiti tidak berubah
    expect(r2(m.years[2023].qualityCoverage)).toBe('1.00');
  });
  it('tiada data kualiti bagi 2024 → tiada pelarasan bagi pasangan 2023–2024', () => {
    expect(m.years[2024].outputs.every((x) => x.qualityFactor === null)).toBe(true);
    expect(r2(m.years[2024].qualityCoverage)).toBe('0.00');
    expect(r2(m.years[2024].outputIndexQA)).toBe('145.87'); // 123 × 28,700 ÷ 24,200
    const agg = aggregate([m], YEARS, 2022);
    expect(r2(agg.years[2023].productivityIndexQA)).toBe(r2(m.years[2023].productivityIndexQA));
  });
  it('tanpa sebarang data kualiti, siri terlaras kualiti = siri kuantiti', () => {
    const q0 = computeFunctionMeasure(ctx3(), fd());
    expect(q0.years[2024].outputIndexQA).toBe(q0.years[2024].outputIndex);
  });
});
