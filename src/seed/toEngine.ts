// Tukar Dataset tulen kepada input enjin (untuk ujian enjin tanpa pangkalan data).
import type { Dataset } from './datasets.js';
import type { EngineContext, FunctionData } from '../engine/types.js';
import { objectCodeMap, DEMO_DEFLATORS, DEMO_CFC_RATES, cofogName } from './reference.js';

export function demoContext(years = [2022, 2023]): EngineContext {
  return {
    baseYear: 2022, years, objectCodes: objectCodeMap(),
    deflators: DEMO_DEFLATORS.map((x) => ({ ...x, source: 'demo' })), labourRates: [],
    cfcRates: DEMO_CFC_RATES.map((r) => ({ assetClass: r.asset_class, year: r.year, unit: r.unit, replacementCostPerUnit: r.rc, usefulLifeYears: r.life, priceBasis: 'semasa' as const, source: 'demo' })),
    deflatorVersion: 'DEMO-ILUSTRASI-2022', cfcRateVersion: 'DEMO-KADAR-CFC-2022',
  };
}

export function datasetToFunctionData(ds: Dataset): FunctionData[] {
  const org = { id: ds.org.id, code: ds.org.code, name: ds.org.name, space: ds.space };
  return ds.functions.map((f) => {
    const outputs = ds.outputs.filter((o) => o.functionId === f.id);
    const oids = new Set(outputs.map((o) => o.id));
    return {
      org,
      fn: { id: f.id, orgId: org.id, name: f.name, cofogCode: f.cofogCode, cofogName: cofogName(f.cofogCode.slice(0, 2)) },
      outputs: outputs.map((o) => ({ id: o.id, code: o.code, orgId: org.id, functionId: f.id, name: o.name, unit: o.unit, measureType: o.measureType, role: o.role, definitionId: o.definitionId, definitionVersion: 1, definitionStatus: 'diluluskan' })),
      quantities: ds.quantities.filter((q) => oids.has(q.outputId)).map((q) => ({ outputId: q.outputId, year: q.year, value: q.value, status: 'nilai' as const })),
      records: ds.records.filter((r) => r.functionId === f.id).map((r) => ({
        id: r.id, orgId: org.id, year: r.year, functionId: r.functionId, ptjCode: r.ptjCode, ptjName: r.ptjName, votCode: r.votCode, votName: r.votName,
        programme: r.programme, activity: r.activity, objectCode: r.objectCode, amountType: 'sebenar' as const, amount: r.amount, stockAdjustment: '0',
        labourCategory: null, labourHours: null, includeInInput: r.includeInInput ?? true, exclusionReason: r.exclusionReason ?? null, reviewFlags: [],
        allocations: r.allocations, fictional: true, sourceRef: r.sourceRef, description: r.description, locked: false,
      })),
      assets: ds.assets.filter((a) => a.functionId === f.id).map((a) => ({
        id: a.id, orgId: org.id, functionId: a.functionId, ptjCode: a.ptjCode, votCode: a.votCode, objectCode: a.objectCode, assetClass: a.assetClass,
        description: a.description, unit: a.unit, openingQty: a.openingQty, acquisitionYear: null, replacementCostPerUnit: null, revaluationYear: null,
        usefulLifeYears: null, landValue: '0', priceBasis: 'semasa' as const, sourceRef: a.sourceRef, fictional: true,
        movements: a.movements.map((m) => ({ year: m.year, month: m.month, kind: m.kind, qty: m.qty })),
        allocations: a.allocations.map((x) => ({ year: x.year, outputId: x.outputId, qty: x.qty })),
      })),
      cfcRecords: [],
      bases: ds.bases.filter((b) => b.functionId === f.id).map((b) => ({ year: b.year, functionId: b.functionId, basisType: b.basisType, outputId: b.outputId, driverValue: b.driver, referenceCost: null, source: b.source })),
      workforce: (ds.workforce ?? []).filter((w) => w.functionId === f.id).map((w) => ({ year: w.year, headcount: w.headcount, source: w.source })),
      quality: (ds.quality ?? []).filter((q) => oids.has(q.outputId)).flatMap((q) => q.values.map((v) => ({ outputId: q.outputId, year: v.year, value: v.value, direction: q.direction, indicator: q.name }))),
    };
  });
}
