// Memuatkan rekod sumber daripada pangkalan data dan menjalankan enjin. Semua angka paparan berasal dari sini.
import type { Db } from '../db/index.js';
import { computeFunctionMeasure } from '../engine/measure.js';
import { aggregate } from '../engine/aggregate.js';
import { buildFinancialLines, makeDeflatorLookup } from '../engine/measure.js';
import { d, ZERO } from '../engine/decimal.js';
import type { EngineContext, FunctionData, FunctionMeasure, EObjectCode, AggregateMeasure } from '../engine/types.js';
import { config } from '../config.js';

export async function loadObjectCodes(db: Db, chartVersion: string): Promise<Map<string, EObjectCode>> {
  const rows = await db.query(`SELECT code, level, parent_code, name, component, flags, verification FROM object_codes WHERE chart_version_id = $1`, [chartVersion]);
  return new Map(rows.map((r: any) => [r.code, { code: r.code, level: r.level, parent: r.parent_code, name: r.name, component: r.component, flags: r.flags ?? [], verification: r.verification }]));
}

export async function buildContext(db: Db, org: any, years: number[]): Promise<EngineContext> {
  const deflators = org.deflator_version_id ? await db.query(`SELECT component, category, year, index_value, source FROM deflators WHERE version_id = $1`, [org.deflator_version_id]) : [];
  const labour = org.deflator_version_id ? await db.query(`SELECT category, base_year, rate_per_hour, source FROM labour_rates WHERE version_id = $1`, [org.deflator_version_id]) : [];
  const rates = org.cfc_rate_version_id ? await db.query(`SELECT asset_class, year, unit, replacement_cost_per_unit, useful_life_years, price_basis, source FROM cfc_rates WHERE version_id = $1`, [org.cfc_rate_version_id]) : [];
  return {
    baseYear: config.baseYear, years,
    objectCodes: await loadObjectCodes(db, org.chart_version_id),
    deflators: deflators.map((x: any) => ({ component: x.component, category: x.category, year: x.year, index: x.index_value, source: x.source })),
    labourRates: labour.map((x: any) => ({ category: x.category, baseYear: x.base_year, ratePerHour: x.rate_per_hour, source: x.source })),
    cfcRates: rates.map((x: any) => ({ assetClass: x.asset_class, year: x.year, unit: x.unit, replacementCostPerUnit: x.replacement_cost_per_unit, usefulLifeYears: x.useful_life_years, priceBasis: x.price_basis, source: x.source })),
    deflatorVersion: org.deflator_version_id, cfcRateVersion: org.cfc_rate_version_id,
  };
}

export interface LoadOptions {
  /** 'semua' = draf + dihantar (paparan agensi/demo); 'diluluskan' = hanya definisi diluluskan (untuk petikan rasmi) */
  definitions?: 'semua' | 'diluluskan';
  functionIds?: string[];
}

export async function yearsWithData(db: Db, orgIds: string[]): Promise<number[]> {
  if (!orgIds.length) return [config.baseYear];
  const rows = await db.query<{ year: number }>(
    `SELECT DISTINCT year FROM (SELECT year FROM quantities WHERE org_id = ANY($1) AND is_current UNION SELECT year FROM financial_records WHERE org_id = ANY($1) AND is_current) x ORDER BY year`, [orgIds]);
  const ys = new Set<number>([config.baseYear, ...rows.map((r) => r.year)]);
  return [...ys].filter((y) => y >= config.baseYear).sort((a, b) => a - b);
}

/** Muatkan data enjin bagi semua fungsi sesebuah organisasi. */
export async function loadOrgFunctionData(db: Db, orgId: string, opts: LoadOptions = {}): Promise<{ org: any; data: FunctionData[]; agencyWideRecords: any[] }> {
  const org = await db.one(`SELECT * FROM organisations WHERE id = $1`, [orgId]);
  if (!org) throw new Error('Organisasi tidak dijumpai');
  const fnRows = await db.query(`SELECT f.*, c.name_ms AS cofog_name FROM agency_functions f LEFT JOIN cofog_codes c ON c.version_id = f.cofog_version_id AND c.code = left(f.cofog_code, 2) WHERE f.org_id = $1 ${opts.functionIds ? 'AND f.id = ANY($2)' : ''} ORDER BY f.sort_order, f.created_at`, opts.functionIds ? [orgId, opts.functionIds] : [orgId]);
  const outRows = await db.query(`
    SELECT o.*, d.id AS definition_id, d.version_no, d.status AS def_status, d.measure_type, d.measure_role, d.unit, d.name AS def_name, d.is_simulated
    FROM outputs o
    JOIN LATERAL (SELECT * FROM output_definitions x WHERE x.output_id = o.id ${opts.definitions === 'diluluskan' ? "AND x.status = 'diluluskan'" : "AND x.status <> 'ditolak'"} ORDER BY x.version_no DESC LIMIT 1) d ON true
    WHERE o.org_id = $1 ORDER BY o.sort_order, o.code`, [orgId]);
  const qRows = await db.query(`SELECT q.*, d.version_no FROM quantities q JOIN output_definitions d ON d.id = q.definition_id WHERE q.org_id = $1 AND q.is_current`, [orgId]);
  const recRows = await db.query(`SELECT * FROM financial_records WHERE org_id = $1 AND is_current ORDER BY year, ptj_code, vot_code, object_code`, [orgId]);
  const allocRows = await db.query(`SELECT a.* FROM cost_allocations a JOIN financial_records r ON r.id = a.record_id WHERE r.org_id = $1 AND r.is_current`, [orgId]);
  const assetRows = await db.query(`SELECT * FROM asset_groups WHERE org_id = $1 AND is_current`, [orgId]);
  const mvRows = await db.query(`SELECT * FROM asset_movements WHERE org_id = $1`, [orgId]);
  const aaRows = await db.query(`SELECT * FROM asset_allocations WHERE org_id = $1`, [orgId]);
  const cfcRows = await db.query(`SELECT * FROM cfc_records WHERE org_id = $1`, [orgId]);
  const basisRows = await db.query(`SELECT * FROM allocation_bases WHERE org_id = $1`, [orgId]);
  const wfRows = await db.query(`SELECT * FROM workforce WHERE org_id = $1`, [orgId]);
  const qvRows = await db.query(`SELECT v.output_id, v.year, v.value, i.direction, i.name FROM quality_values v JOIN quality_indicators i ON i.output_id = v.output_id WHERE v.org_id = $1`, [orgId]);

  const allocBy = new Map<string, any[]>();
  for (const a of allocRows) { if (!allocBy.has(a.record_id)) allocBy.set(a.record_id, []); allocBy.get(a.record_id)!.push(a); }
  const mapRecord = (r: any) => ({
    id: r.id, orgId: r.org_id, year: r.year, functionId: r.scope_function_id, ptjCode: r.ptj_code, ptjName: r.ptj_name, votCode: r.vot_code, votName: r.vot_name,
    programme: r.programme, activity: r.activity, objectCode: r.object_code, amountType: r.amount_type, amount: r.amount, stockAdjustment: r.stock_adjustment,
    labourCategory: r.labour_category, labourHours: r.labour_hours, includeInInput: r.include_in_input, exclusionReason: r.exclusion_reason, reviewFlags: r.review_flags ?? [],
    allocations: (allocBy.get(r.id) ?? []).map((a) => ({ outputId: a.output_id, mode: a.mode, amount: a.amount, percent: a.percent })),
    fictional: r.fictional_codes, sourceRef: r.source_ref, description: r.description, locked: !!r.locked_approval_id,
  });
  const orgE = { id: org.id, code: org.code, name: org.name, space: org.space };
  const data: FunctionData[] = fnRows.map((f: any) => {
    const outs = outRows.filter((o: any) => o.function_id === f.id);
    const oids = new Set(outs.map((o: any) => o.id));
    const defIds = new Set(outs.map((o: any) => o.definition_id));
    return {
      org: orgE,
      fn: { id: f.id, orgId: org.id, name: f.name, cofogCode: f.cofog_code, cofogName: f.cofog_name },
      outputs: outs.map((o: any) => ({ id: o.id, code: o.code, orgId: org.id, functionId: f.id, name: o.def_name ?? o.name, unit: o.unit, measureType: o.measure_type, role: o.measure_role, definitionId: o.definition_id, definitionVersion: o.version_no, definitionStatus: o.def_status, definitionSimulated: o.is_simulated })),
      quantities: qRows.filter((q: any) => oids.has(q.output_id) && (opts.definitions !== 'diluluskan' || defIds.has(q.definition_id))).map((q: any) => ({ outputId: q.output_id, year: q.year, value: q.value, status: q.value_status, definitionVersion: q.version_no, entryStatus: q.entry_status, locked: !!q.locked_approval_id, source: q.source })),
      records: recRows.filter((r: any) => r.scope_function_id === f.id).map(mapRecord),
      assets: assetRows.filter((a: any) => a.scope_function_id === f.id).map((a: any) => ({
        id: a.id, orgId: a.org_id, functionId: a.scope_function_id, ptjCode: a.ptj_code, votCode: a.vot_code, objectCode: a.object_code, assetClass: a.asset_class,
        description: a.description, unit: a.unit, openingQty: a.opening_qty, acquisitionYear: a.acquisition_year, replacementCostPerUnit: a.replacement_cost_per_unit,
        revaluationYear: a.revaluation_year, usefulLifeYears: a.useful_life_years, landValue: a.land_value, priceBasis: a.price_basis, sourceRef: a.source_ref, fictional: a.fictional_codes,
        movements: mvRows.filter((m: any) => m.asset_group_id === a.id).map((m: any) => ({ year: m.year, month: m.month, kind: m.kind, qty: m.qty })),
        allocations: aaRows.filter((x: any) => x.asset_group_id === a.id).map((x: any) => ({ year: x.year, outputId: x.output_id, qty: x.qty })),
      })),
      cfcRecords: cfcRows.filter((c: any) => c.scope_function_id === f.id).map((c: any) => ({ id: c.id, orgId: c.org_id, functionId: c.scope_function_id, assetGroupId: c.asset_group_id, year: c.year, amount: c.amount, priceBasis: c.price_basis, source: c.source })),
      bases: basisRows.filter((b: any) => b.scope_function_id === f.id).map((b: any) => ({ year: b.year, functionId: b.scope_function_id, basisType: b.basis_type, outputId: b.output_id, driverValue: b.driver_value, referenceCost: b.reference_cost, source: b.source })),
      workforce: wfRows.filter((w: any) => w.function_id === f.id).map((w: any) => ({ year: w.year, headcount: String(w.headcount), source: w.source })),
      quality: qvRows.filter((q: any) => oids.has(q.output_id)).map((q: any) => ({ outputId: q.output_id, year: q.year, value: String(q.value), direction: q.direction, indicator: q.name })),
    };
  });
  const agencyWideRecords = recRows.filter((r: any) => r.scope_function_id === null).map(mapRecord);
  return { org, data, agencyWideRecords };
}

export interface ScopeMeasures { orgs: any[]; measures: FunctionMeasure[]; aggregate: AggregateMeasure; years: number[]; agencyWide: Map<string, Record<number, { base: string | null; nominal: string; functionsTotal: number }>> }

/** Kira ukuran secara langsung daripada rekod sumber (demo, ujian, dan paparan draf agensi). */
export async function computeLiveScope(db: Db, orgIds: string[], opts: LoadOptions = {}): Promise<ScopeMeasures> {
  const years = await yearsWithData(db, orgIds);
  const measures: FunctionMeasure[] = []; const orgs: any[] = [];
  const agencyWide = new Map<string, Record<number, { base: string | null; nominal: string; functionsTotal: number }>>();
  for (const id of orgIds) {
    const { org, data, agencyWideRecords } = await loadOrgFunctionData(db, id, opts);
    orgs.push(org);
    const ctx = await buildContext(db, org, years);
    for (const fd of data) measures.push(computeFunctionMeasure(ctx, fd));
    if (agencyWideRecords.length) agencyWide.set(org.id, agencyWideInputs(ctx, agencyWideRecords, years, data.length));
  }
  return { orgs, measures, years, agencyWide, aggregate: aggregate(measures, years, config.baseYear, { agencyWideInput: agencyWide }) };
}

/** Input rentas fungsi (peringkat agensi) pada harga asas — dikira sekali dalam skop gabungan. */
export function agencyWideInputs(ctx: EngineContext, records: any[], years: number[], functionsTotal: number) {
  const defl = makeDeflatorLookup(ctx);
  const out: Record<number, { base: string | null; nominal: string; functionsTotal: number }> = {};
  for (const y of years) {
    const { lines } = buildFinancialLines(ctx, records.filter((r) => r.year === y));
    let nominal = ZERO; let base: ReturnType<typeof d> | null = ZERO;
    for (const l of lines) {
      if (!l.included) continue;
      const comp = l.component === 'buruh' ? 'buruh' : 'bekalan';
      nominal = nominal.plus(d(l.nominal));
      const i0 = defl(comp, l.category, ctx.baseYear); const it = defl(comp, l.category, y);
      if (!i0 || !it || base === null) base = null; else base = base.plus(d(l.nominal).times(i0.idx).div(it.idx));
    }
    out[y] = { base: base ? base.toString() : null, nominal: nominal.toString(), functionsTotal };
  }
  return out;
}

/** Ukuran rasmi: dibina daripada petikan hasil yang diluluskan MPC sahaja. */
export async function computeOfficialScope(db: Db, orgIds: string[]): Promise<ScopeMeasures> {
  const snaps = orgIds.length ? await db.query(`SELECT s.*, o.name AS org_name, o.code AS org_code FROM result_snapshots s JOIN organisations o ON o.id = s.org_id WHERE s.status = 'berkuat_kuasa' AND s.org_id = ANY($1) ORDER BY s.year`, [orgIds]) : [];
  const orgs = orgIds.length ? await db.query(`SELECT * FROM organisations WHERE id = ANY($1) ORDER BY name`, [orgIds]) : [];
  const years = [...new Set<number>([config.baseYear, ...snaps.map((s: any) => s.year)])].sort((a, b) => a - b);
  const byFn = new Map<string, FunctionMeasure>();
  for (const s of snaps) {
    const fm: FunctionMeasure = s.results.measure;
    const key = `${s.org_id}|${s.function_id}`;
    const existing = byFn.get(key);
    // Gabungkan tahun: setiap tahun diambil daripada petikan tahun itu sendiri
    if (!existing) byFn.set(key, { ...fm, years: { [s.year]: fm.years[s.year], [config.baseYear]: fm.years[config.baseYear] } });
    else { existing.years[s.year] = fm.years[s.year]; if (!existing.years[config.baseYear]) existing.years[config.baseYear] = fm.years[config.baseYear]; }
  }
  // Tahun asas mesti datang daripada petikan tahun asas sendiri jika wujud
  for (const s of snaps.filter((x: any) => x.year === config.baseYear)) {
    const fm = byFn.get(`${s.org_id}|${s.function_id}`); if (fm) fm.years[config.baseYear] = s.results.measure.years[config.baseYear];
  }
  const measures = [...byFn.values()];
  for (const m of measures) for (const y of years) if (!m.years[y]) m.years[y] = emptyYear(y);
  return { orgs, measures, years, agencyWide: new Map(), aggregate: aggregate(measures, years, config.baseYear) };
}

function emptyYear(y: number): any {
  return { year: y, input: { components: {}, totalNominal: '0', totalBase: null, status: 'tiada', excludedNominal: '0', transfersNominal: '0', budgetNominal: '0' }, outputs: [], sharedTotal: '0', specificTotal: '0', basisType: null, outputValueAtBase: null, baseValueMatched: null, outputIndex: null, inputIndex: null, productivityIndex: null, outputGrowth: null, inputGrowth: null, productivityGrowth: null, coverageShare: null, status: 'tiada_data', notes: [{ code: 'belum_diluluskan', message: 'Tiada petikan hasil diluluskan MPC bagi tahun ini.' }], lines: [] };
}
