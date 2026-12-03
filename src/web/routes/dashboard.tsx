/** @jsxImportSource hono/jsx */
// Dashboard empat peringkat: (1) ringkasan, (2) fungsi COFOG, (3) agensi dalam fungsi, (4) jejak pengiraan.
import type { Hono } from 'hono';
import type { Env, C } from '../context.js';
import { pageCtx, requireUser, isMpc, currentAgencyId } from '../context.js';
import { AppError } from '../../db/index.js';
import { computeLiveScope, computeOfficialScope, type ScopeMeasures } from '../../services/measures.js';
import { aggregate } from '../../engine/aggregate.js';
import { d } from '../../engine/decimal.js';
import { STATUS_TEXT } from '../../engine/measure.js';
import type { FunctionMeasure, FunctionYearResult, TraceLine } from '../../engine/types.js';
import { Layout, Badge, Kpi, Crumbs, Section, Empty, TrendChart, Formula, statusTone } from '../ui.js';
import { rm, idx, pct, share, num, pp, dt, MEASURE_LABEL, DEF_STATUS_LABEL, VALUE_STATUS_LABEL, COMPONENT_LABEL, FLAG_LABEL, CFC_METHOD_LABEL, BASIS_LABEL } from '../format.js';
import { COFOG, cofogName } from '../../seed/reference.js';
import { config } from '../../config.js';

export interface DashScope {
  key: 'demo' | 'ujian' | 'rasmi' | 'draf';
  basePath: string;
  rootLabel: string;
  banner: (c: C) => string | null;
  resolveOrgs: (c: C) => Promise<string[]>;
  mode: 'live' | 'official';
  title: (s: ScopeMeasures) => string;
}

const DIVISIONS = COFOG.filter(([c]) => !c.includes('.'));

async function approvalMap(c: C, orgIds: string[]) {
  if (!orgIds.length) return new Map<string, any>();
  const rows = await c.get('db').query(`SELECT DISTINCT ON (a.org_id, a.function_id, a.year) a.*, s.version_no AS snap_version, s.content_hash, s.id AS eff_snapshot
    FROM annual_approvals a LEFT JOIN result_snapshots s ON s.org_id = a.org_id AND s.function_id = a.function_id AND s.year = a.year AND s.status = 'berkuat_kuasa'
    WHERE a.org_id = ANY($1) ORDER BY a.org_id, a.function_id, a.year, a.submitted_at DESC`, [orgIds]);
  return new Map(rows.map((r: any) => [`${r.org_id}|${r.function_id}|${r.year}`, r]));
}

function ApprovalBadge({ a }: { a: any }) {
  if (!a) return <Badge tone="warn">Draf — belum dihantar</Badge>;
  if (a.status === 'diluluskan') return <Badge tone="lock" title={a.content_hash ? `Petikan hasil ${a.content_hash.slice(0, 12)}` : undefined}>Diluluskan MPC · Dikunci{a.is_simulated ? ' (simulasi)' : ''}{a.snap_version > 1 ? ` · versi ${a.snap_version}` : ''}</Badge>;
  if (a.status === 'semakan_mpc') return <Badge tone="info">Semakan MPC</Badge>;
  return <Badge tone={statusTone(a.status)}>{a.status === 'dikembalikan' ? 'Dikembalikan untuk pindaan' : 'Ditolak'}</Badge>;
}

const kindBadge = (m: FunctionMeasure, scope: DashScope) => m.measureKind === 'proksi'
  ? <Badge tone="warn">{scope.key === 'demo' ? 'Proksi demo' : 'Proksi'}</Badge>
  : m.measureKind === 'langsung' ? <Badge tone="ok">Langsung</Badge> : <Badge tone="bad">Belum dapat diukur</Badge>;

const statusBadge = (st: string) => <Badge tone={statusTone(st)}>{STATUS_TEXT[st] ?? st}</Badge>;

export async function loadScope(c: C, scope: DashScope) {
  const orgIds = await scope.resolveOrgs(c);
  const s = scope.mode === 'live' ? await computeLiveScope(c.get('db'), orgIds) : await computeOfficialScope(c.get('db'), orgIds);
  const yrs = s.years;
  const q = Number(c.req.query('tahun'));
  const year = yrs.includes(q) ? q : yrs[yrs.length - 1];
  const approvals = await approvalMap(c, orgIds);
  return { s, year, approvals };
}

export async function renderTrace(c: C, scope: DashScope) {
  const B = scope.basePath;
  const qs = (year: number) => `?tahun=${year}&asas=${config.baseYear}`;
  const load = (c: C) => loadScope(c, scope);
  const { s, year, approvals } = await load(c);
  const code = c.req.param('cofog') ?? ''; const orgCode = c.req.param('org') ?? '';
  const fnId = c.req.query('fungsi'); const outputId = c.req.query('output');
  const m = s.measures.find((x) => x.cofogDivision === code && x.orgCode === orgCode && (!fnId || x.functionId === fnId));
  if (!m) throw new AppError(404, 'Rekod tidak dijumpai.');
  const y = m.years[year]; const b = m.years[config.baseYear];
  const prev = s.years[s.years.indexOf(year) - 1];
  const p = prev ? m.years[prev] : null;
  const out = outputId ? m.outputs.find((o) => o.id === outputId) : null;
  if (outputId && !out) throw new AppError(404, 'Output tidak dijumpai.');
  const appr = approvals.get(`${m.orgId}|${m.functionId}|${year}`);
  const name = cofogName(code);
  const lines = (y?.lines ?? []).filter((l) => !out || l.kind === 'cfc' || Object.keys(l.specific).includes(out.id) || d(l.shared).greaterThan(0) || !l.included);
  const outName = (id: string) => m.outputs.find((o) => o.id === id)?.name ?? id;
  return c.html(
    <Layout ctx={pageCtx(c)} title="Jejak pengiraan" demo={scope.banner(c)}>
      <Crumbs items={[[scope.rootLabel, `${B}${qs(year)}`], [`${code} ${name}`, `${B}/fungsi/${code}${qs(year)}`], [m.orgName, `${B}/fungsi/${code}/agensi/${orgCode}${qs(year)}`], [out ? out.name : 'Jejak pengiraan', null]]} />
      <h1>Jejak pengiraan{out ? `: ${out.name}` : ''}</h1>
      <p class="muted">{m.orgName} · {m.functionName} · Tahun pelaporan {year} · Tahun asas {config.baseYear} · Deflator: {m.deflatorVersion ?? '—'} · Kadar CFC: {m.cfcRateVersion ?? '—'}</p>
      <div class="status-row">{statusBadge(y?.status ?? 'tiada_data')} <ApprovalBadge a={appr} />{appr?.content_hash ? <span class="muted small"> Petikan hasil {appr.eff_snapshot?.slice(0, 8)} · cincangan {appr.content_hash.slice(0, 12)}…</span> : null}</div>

      {out ? (() => {
        const r = y?.outputs.find((x) => x.outputId === out.id); const r0 = b?.outputs.find((x) => x.outputId === out.id); const rp = p?.outputs.find((x) => x.outputId === out.id);
        const og = r?.quantity && rp?.quantity ? d(100).times(d(r.quantity).div(d(rp.quantity)).minus(1)).toString() : null;
        return <Section title="Output dipilih" id="output">
          <div class="kpis">
            <Kpi label="Kuantiti" value={`${num(rp?.quantity ?? r0?.quantity)} → ${num(r?.quantity)}`} sub={`${prev ?? config.baseYear} → ${year} · ${out.unit}`} />
            <Kpi label="Pertumbuhan output" value={pct(og, true)} sub="Output ini" />
            <Kpi label="Pertumbuhan input fungsi" value={pct(y?.inputGrowth, true)} sub="Input pada harga asas" />
            <Kpi label="Pertumbuhan produktiviti" value={pct(y?.productivityGrowth, true)} sub={`Indeks ${idx(y?.productivityIndex)}`} />
          </div>
          <dl class="dl">
            <dt>Definisi</dt><dd>versi {out.definitionVersion} · {DEF_STATUS_LABEL[out.definitionStatus] ?? out.definitionStatus}{out.definitionSimulated ? ' (simulasi)' : ''}</dd>
            <dt>Jenis ukuran</dt><dd>{out.measureType === 'proksi' ? (scope.key === 'demo' ? 'Proksi demo' : 'Proksi') : MEASURE_LABEL[out.measureType]} · {out.role === 'utama' ? 'Ukuran utama indeks' : 'Ukuran sokongan'}</dd>
            <dt>c(j,0) — kos seunit tahun asas</dt><dd>{rm(r?.c0)} {r?.c0Basis === 'kos_khusus_sementara' ? <Badge tone="warn">Wajaran sementara: kos khusus</Badge> : <span class="muted">= kos penuh {rm(r0?.fullCost)} ÷ {num(r0?.quantity)}</span>}</dd>
            <dt>w(j,0) — wajaran output asas</dt><dd>{share(r?.weight)}</dd>
            <dt>q(j,t) × c(j,0)</dt><dd>{num(r?.quantity)} × {rm(r?.c0)} = {rm(r?.valueAtBaseCost)}</dd>
            {r?.exclusionReason ? <><dt>Status indeks</dt><dd>{r.exclusionReason}</dd></> : null}
          </dl>
        </Section>;
      })() : null}

      <Section title="Formula dan nilai" id="formula">
        <Formula>
          <p>w(j,0) = [q(j,0) × c(j,0)] ÷ Σ[q(j,0) × c(j,0)]</p>
          <p>I<sub>output</sub>({year}) = 100 × Σ[q(j,t) × c(j,0)] ÷ Σ[q(j,0) × c(j,0)] = 100 × {rm(y?.outputValueAtBase)} ÷ {rm(y?.baseValueMatched)} = <strong>{idx(y?.outputIndex)}</strong></p>
          <p>Input pada harga asas = amaun harga semasa × indeks harga asas ÷ indeks harga semasa</p>
          <p>I<sub>input</sub>({year}) = 100 × {rm(y?.input.totalBase)} ÷ {rm(b?.input.totalBase)} = <strong>{idx(y?.inputIndex)}</strong></p>
          <p>I<sub>produktiviti</sub>({year}) = 100 × {idx(y?.outputIndex)} ÷ {idx(y?.inputIndex)} = <strong>{idx(y?.productivityIndex)}</strong></p>
          {prev ? <p>Pertumbuhan = 100 × [I<sub>p</sub>({year}) ÷ I<sub>p</sub>({prev}) − 1] = 100 × [{idx(y?.productivityIndex)} ÷ {idx(p?.productivityIndex)} − 1] = <strong>{pct(y?.productivityGrowth, true)}</strong></p> : null}
        </Formula>
        <p class="muted small">Pengiraan dibuat pada pelayan menggunakan angka sebelum pembundaran; paparan dibundarkan kepada 2 tempat perpuluhan. Siri sebelum pelarasan kualiti.</p>
      </Section>

      <Section title="Kuantiti, kos seunit asas dan wajaran" id="output-table">
        <div class="tbl-wrap"><table>
          <thead><tr><th>Output</th><th class="n">q({config.baseYear})</th><th class="n">q({year})</th><th class="n">c(j,0)</th><th class="n">q(0)·c(0)</th><th class="n">q(t)·c(0)</th><th class="n">w(j,0)</th><th>Dalam indeks</th></tr></thead>
          <tbody>{m.outputs.map((o) => { const r = y?.outputs.find((x) => x.outputId === o.id); const r0 = b?.outputs.find((x) => x.outputId === o.id);
            return <tr class={out && out.id === o.id ? 'row-hl' : ''}><th scope="row">{o.name}</th><td class="n">{r0?.quantity ? num(r0.quantity) : VALUE_STATUS_LABEL[r0?.quantityStatus ?? 'tiada_rekod']}</td><td class="n">{r?.quantity ? num(r.quantity) : VALUE_STATUS_LABEL[r?.quantityStatus ?? 'tiada_rekod']}</td><td class="n">{rm(r?.c0)}</td><td class="n">{r0?.quantity && r?.c0 ? rm(d(r0.quantity).times(d(r.c0)).toString()) : '—'}</td><td class="n">{rm(r?.valueAtBaseCost)}</td><td class="n">{share(r?.weight)}</td><td>{r?.includedInIndex ? <Badge tone="ok">Ya</Badge> : <Badge tone="warn">{r?.exclusionReason ?? 'Tidak'}</Badge>}</td></tr>; })}</tbody>
        </table></div>
        <h3>Kos tahun asas ({config.baseYear}) bagi c(j,0)</h3>
        <div class="tbl-wrap"><table>
          <thead><tr><th>Output</th><th class="n">Kos khusus</th><th class="n">Agihan gunasama</th><th class="n">Kos penuh</th><th class="n">Kuantiti</th><th class="n">Kos khusus seunit</th><th class="n">Kos penuh seunit</th></tr></thead>
          <tbody>{(b?.outputs ?? []).map((r) => <tr><th scope="row">{outName(r.outputId)}</th><td class="n">{rm(r.specificCost)}</td><td class="n">{rm(r.sharedAllocated)}</td><td class="n">{rm(r.fullCost)}</td><td class="n">{num(r.quantity)}</td><td class="n">{rm(r.unitCostSpecific)}</td><td class="n">{r.unitCostFull ? rm(r.unitCostFull) : <span class="muted">Kos seunit belum dapat ditentukan</span>}</td></tr>)}</tbody>
          <tfoot><tr><th>Baki gunasama</th><td colspan={6}>{rm(b?.sharedTotal)} · {b?.basisType ? `asas agihan: ${BASIS_LABEL[b.basisType]}` : d(b?.sharedTotal ?? 0).isZero() ? 'tiada' : 'tiada asas agihan'} · jumlah kos kekal {rm(b?.input.totalNominal)}</td></tr></tfoot>
        </table></div>
      </Section>

      <Section title={`Input ${year} mengikut komponen`} id="input"><InputTable y={y} b={b} year={year} /></Section>

      <Section title={`Sumber kewangan dan aset ${year}: PTJ → Vot → kod objek → subkod`} id="sumber">
        {lines.length ? <div class="tbl-wrap"><table class="trace">
          <thead><tr><th>PTJ / Vot</th><th>Program / Aktiviti</th><th>Kod objek</th><th>Komponen</th><th class="n">Harga semasa</th><th class="n">Indeks asas / semasa</th><th class="n">Harga asas</th><th>Agihan khusus</th><th class="n">Gunasama</th><th>Catatan</th></tr></thead>
          <tbody>{lines.map((l) => <TraceRow l={l} outName={outName} />)}</tbody>
        </table></div> : <Empty>Tiada rekod kewangan bagi tahun ini.</Empty>}
        {lines.some((l) => l.fictional) ? <p class="muted small">◆ Kod PTJ/Vot bertanda “rekaan” ialah kod demonstrasi dan bukan kod peruntukan rasmi.</p> : null}
      </Section>
      {y?.notes.length ? <Section title="Catatan pengiraan" id="nota"><ul class="notes">{y.notes.map((n) => <li>ℹ {n.message}</li>)}</ul></Section> : null}
    </Layout>,
  );
}

export function mountDashboard(app: Hono<Env>, scope: DashScope) {
  const load = (c: C) => loadScope(c, scope);
  const qs = (year: number) => `?tahun=${year}&asas=${config.baseYear}`;
  const B = scope.basePath;

  // ---------------- Peringkat 1 ----------------
  app.get(B, async (c) => {
    const { s, year, approvals } = await load(c);
    const ctx = pageCtx(c);
    const agg = s.aggregate.years[year];
    const prevYear = s.years[s.years.indexOf(year) - 1];
    const byDiv = new Map<string, FunctionMeasure[]>();
    for (const m of s.measures) { const k = m.cofogDivision ?? '—'; if (!byDiv.has(k)) byDiv.set(k, []); byDiv.get(k)!.push(m); }
    const divAgg = new Map([...byDiv].map(([k, ms]) => [k, aggregate(ms, s.years, config.baseYear)]));
    const totalBase = d(agg?.baseOutputValue ?? 0);
    const overall = aggregate(s.measures, s.years, config.baseYear, { groupBy: 'cofog' });
    const contrib = new Map((overall.years[year]?.contributions ?? []).map((x) => [x.key, x]));
    return c.html(
      <Layout ctx={ctx} title={scope.rootLabel} demo={scope.banner(c)}>
        <Crumbs items={[[scope.rootLabel, null]]} />
        <h1>{scope.title(s)}</h1>
        <YearPicker scope={scope} years={s.years} year={year} action={B} />
        {!s.measures.length ? <Empty>Tiada data dalam skop ini. {scope.key === 'rasmi' ? 'Laporan rasmi hanya memaparkan data tahunan yang telah diluluskan MPC.' : ''}</Empty> : <>
          <div class="kpis">
            <Kpi label={`Indeks produktiviti ${year}`} value={idx(agg?.productivityIndex)} sub={`Tahun asas ${config.baseYear} = 100`} />
            <Kpi label="Indeks output" value={idx(agg?.outputIndex)} sub="Laspeyres, wajaran kos seunit asas" />
            <Kpi label="Indeks input" value={idx(agg?.inputIndex)} sub="Input pada harga asas" />
            <Kpi label="Perubahan tahunan produktiviti" value={prevYear ? pct(agg?.productivityGrowth, true) : '—'} sub={prevYear ? `berbanding ${prevYear}` : 'Tahun asas'} />
            <Kpi label="Bilangan agensi unik" value={String(s.aggregate.uniqueAgencies)} sub={`${s.aggregate.functionUnits} fungsi agensi · ${s.aggregate.cofogDivisions} fungsi kerajaan · ${s.aggregate.outputs} output`} />
            <Kpi label="Liputan (nilai tahun asas)" value={`${pct(agg?.coverage.langsung)} langsung`} sub={`${pct(agg?.coverage.proksi)} proksi · ${pct(agg?.coverage.belum_tersedia)} belum tersedia`} />
          </div>
          {agg?.notes.length ? <ul class="notes">{agg.notes.map((n) => <li>ℹ {n.message}</li>)}</ul> : null}
          <Section title={`Trend sejak ${config.baseYear}`} id="trend">
            <TrendChart caption={`Indeks (${config.baseYear} = 100)`} series={[
              { label: 'Produktiviti', points: s.years.map((y) => ({ year: y, value: s.aggregate.years[y]?.productivityIndex ? Number(s.aggregate.years[y].productivityIndex) : null })) },
              { label: 'Output', points: s.years.map((y) => ({ year: y, value: s.aggregate.years[y]?.outputIndex ? Number(s.aggregate.years[y].outputIndex) : null })) },
              { label: 'Input', points: s.years.map((y) => ({ year: y, value: s.aggregate.years[y]?.inputIndex ? Number(s.aggregate.years[y].inputIndex) : null })) },
            ]} />
            <div class="tbl-wrap"><table>
              <caption>Indeks agregat mengikut tahun</caption>
              <thead><tr><th scope="col">Tahun</th><th scope="col" class="n">Output</th><th scope="col" class="n">Input</th><th scope="col" class="n">Produktiviti</th><th scope="col" class="n">Perubahan produktiviti</th><th scope="col" class="n">Fungsi dalam agregat</th></tr></thead>
              <tbody>{s.years.map((y) => { const a = s.aggregate.years[y]; return <tr><th scope="row">{y}</th><td class="n">{idx(a?.outputIndex)}</td><td class="n">{idx(a?.inputIndex)}</td><td class="n">{idx(a?.productivityIndex)}</td><td class="n">{pct(a?.productivityGrowth, true)}</td><td class="n">{a?.functionsIncluded}/{a?.functionsTotal}</td></tr>; })}</tbody>
            </table></div>
          </Section>
          <Section title="Prestasi mengikut fungsi" id="cofog" actions={<a class="btn btn-sm" href={`${B}/eksport.csv${qs(year)}`}>Eksport CSV</a>}>
            <p class="muted">Klik nama fungsi untuk melihat agensi penyumbang. Indeks agregat dikira daripada jumlah nilai output dan input yang sepadan — bukan purata indeks fungsi.</p>
            <div class="tbl-wrap"><table>
              <caption>Fungsi kerajaan — {year} (asas {config.baseYear})</caption>
              <thead><tr><th scope="col">Kod</th><th scope="col">Fungsi</th><th scope="col" class="n">Indeks output</th><th scope="col" class="n">Indeks input</th><th scope="col" class="n">Indeks produktiviti</th><th scope="col" class="n">Pertumbuhan produktiviti</th><th scope="col" class="n">Wajaran asas</th><th scope="col" class="n">Sumbangan kepada output agregat</th><th scope="col">Jenis ukuran</th><th scope="col">Status</th></tr></thead>
              <tbody>{DIVISIONS.map(([code, name]) => {
                const ms = byDiv.get(code);
                if (!ms) return <tr class="row-empty"><td>{code}</td><td>{name}</td><td colspan={8} class="muted">Tiada data dalam skop ini</td></tr>;
                const a = divAgg.get(code)!.years[year];
                const w = totalBase.isZero() || !a?.baseOutputValue ? null : d(a.baseOutputValue).div(totalBase).toString();
                const single = ms.length === 1 ? ms[0] : null;
                const status = single ? single.years[year]?.status : a?.status;
                return (
                  <tr>
                    <td>{code}</td>
                    <th scope="row"><a href={`${B}/fungsi/${code}${qs(year)}`}>{name}</a></th>
                    <td class="n">{idx(a?.outputIndex)}</td><td class="n">{idx(a?.inputIndex)}</td><td class="n strong">{idx(a?.productivityIndex)}</td>
                    <td class="n">{pct(a?.productivityGrowth, true)}</td><td class="n">{share(w)}</td>
                    <td class="n">{pp(contrib.get(code)?.outputContributionPp ?? null)}</td>
                    <td>{ms.some((m) => m.measureKind === 'proksi') ? <Badge tone="warn">{scope.key === 'demo' ? 'Proksi demo' : 'Proksi'}</Badge> : <Badge tone="ok">Langsung</Badge>}</td>
                    <td>{statusBadge(status ?? 'tiada_data')}{single ? <> <ApprovalBadge a={approvals.get(`${single.orgId}|${single.functionId}|${year}`)} /></> : null}</td>
                  </tr>
                );
              })}</tbody>
            </table></div>
            <p class="muted small">Pertumbuhan = perubahan indeks fungsi itu sendiri. Sumbangan = perubahan nilai output fungsi (pada kos seunit asas) sebagai mata peratusan kepada output agregat tahun sebelumnya.</p>
          </Section>
          <p><a class="btn" href={`${B}/jejak-agregat${qs(year)}`}>Jejak pengiraan agregat →</a></p>
        </>}
      </Layout>,
    );
  });

  // ---------------- Jejak agregat ----------------
  app.get(`${B}/jejak-agregat`, async (c) => {
    const { s, year } = await load(c);
    const agg = s.aggregate.years[year];
    const inc = s.measures.filter((m) => m.years[year]?.status === 'lengkap' && m.years[config.baseYear]?.status === 'lengkap');
    return c.html(
      <Layout ctx={pageCtx(c)} title="Jejak agregat" demo={scope.banner(c)}>
        <Crumbs items={[[scope.rootLabel, `${B}${qs(year)}`], ['Jejak pengiraan agregat', null]]} />
        <h1>Jejak pengiraan agregat — {year}</h1>
        <Formula>
          <p>I<sub>output</sub>(t) = 100 × Σ[q(j,t) × c(j,0)] ÷ Σ[q(j,0) × c(j,0)] = 100 × {rm(agg?.outputValue)} ÷ {rm(agg?.baseOutputValue)} = <strong>{idx(agg?.outputIndex)}</strong></p>
          <p>I<sub>input</sub>(t) = 100 × jumlah input(t) pada harga asas ÷ jumlah input tahun asas = 100 × {rm(agg?.inputBase)} ÷ {rm(agg?.baseInput)} = <strong>{idx(agg?.inputIndex)}</strong></p>
          <p>I<sub>produktiviti</sub>(t) = 100 × I<sub>output</sub> ÷ I<sub>input</sub> = <strong>{idx(agg?.productivityIndex)}</strong></p>
        </Formula>
        <div class="tbl-wrap"><table>
          <caption>Komponen setiap fungsi dalam agregat ({inc.length} daripada {s.measures.length})</caption>
          <thead><tr><th>Agensi</th><th>Kod</th><th>Fungsi</th><th class="n">Σ q(0)c(0)</th><th class="n">Σ q(t)c(0)</th><th class="n">Input asas</th><th class="n">Input {year} (harga asas)</th><th></th></tr></thead>
          <tbody>{s.measures.map((m) => {
            const y = m.years[year]; const b = m.years[config.baseYear]; const included = inc.includes(m);
            return <tr class={included ? '' : 'row-empty'}><td>{m.orgName}</td><td>{m.cofogCode}</td><td>{m.functionName}</td><td class="n">{rm(y?.baseValueMatched)}</td><td class="n">{rm(y?.outputValueAtBase)}</td><td class="n">{rm(b?.input.totalBase)}</td><td class="n">{rm(y?.input.totalBase)}</td>
              <td>{included ? <a href={`${B}/fungsi/${m.cofogDivision}/agensi/${m.orgCode}/jejak${qs(year)}&fungsi=${m.functionId}`}>Jejak</a> : statusBadge(y?.status ?? 'tiada_data')}</td></tr>;
          })}</tbody>
          <tfoot><tr><th colspan={3}>Jumlah</th><td class="n">{rm(agg?.baseOutputValue)}</td><td class="n">{rm(agg?.outputValue)}</td><td class="n">{rm(agg?.baseInput)}</td><td class="n">{rm(agg?.inputBase)}</td><td></td></tr></tfoot>
        </table></div>
      </Layout>,
    );
  });

  // ---------------- Peringkat 2: fungsi COFOG ----------------
  app.get(`${B}/fungsi/:cofog`, async (c) => {
    const { s, year, approvals } = await load(c);
    const code = c.req.param('cofog');
    const name = cofogName(code);
    if (!name) throw new AppError(404, 'Kod fungsi tidak sah.');
    const ms = s.measures.filter((m) => m.cofogDivision === code);
    const da = aggregate(ms, s.years, config.baseYear);
    const a = da.years[year];
    const overall = aggregate(s.measures, s.years, config.baseYear, { groupBy: 'fungsi' });
    const contrib = new Map((overall.years[year]?.contributions ?? []).map((x) => [x.key, x]));
    const divBase = d(a?.baseOutputValue ?? 0);
    return c.html(
      <Layout ctx={pageCtx(c)} title={`${code} ${name}`} demo={scope.banner(c)}>
        <Crumbs items={[[scope.rootLabel, `${B}${qs(year)}`], [`${code} ${name}`, null]]} />
        <h1>{code} {name}</h1>
        <YearPicker scope={scope} years={s.years} year={year} action={`${B}/fungsi/${code}`} />
        {!ms.length ? <Empty>Tiada agensi dalam fungsi ini bagi skop semasa.</Empty> : <>
          <div class="kpis">
            <Kpi label={`Indeks produktiviti ${year}`} value={idx(a?.productivityIndex)} sub={`Pertumbuhan ${pct(a?.productivityGrowth, true)}`} />
            <Kpi label="Indeks output" value={idx(a?.outputIndex)} sub={`Pertumbuhan ${pct(a?.outputGrowth, true)}`} />
            <Kpi label="Indeks input" value={idx(a?.inputIndex)} sub={`Pertumbuhan ${pct(a?.inputGrowth, true)}`} />
            <Kpi label="Agensi penyumbang" value={String(da.uniqueAgencies)} sub={`${da.functionUnits} fungsi agensi · ${da.outputs} output`} />
            <Kpi label="Wajaran dalam skop" value={share(d(s.aggregate.years[year]?.baseOutputValue ?? 0).isZero() ? null : divBase.div(d(s.aggregate.years[year].baseOutputValue!)).toString())} sub="Bahagian nilai output tahun asas" />
            <Kpi label="Liputan" value={`${pct(a?.coverage.langsung)} langsung`} sub={`${pct(a?.coverage.proksi)} proksi · ${pct(a?.coverage.belum_tersedia)} belum tersedia`} />
          </div>
          <Section title="Agensi penyumbang" id="agensi">
            <div class="tbl-wrap"><table>
              <caption>Agensi dan fungsi dalam {code} {name} — {year}</caption>
              <thead><tr><th>Agensi</th><th>Fungsi agensi</th><th>Kod</th><th class="n">Output</th><th class="n">Input</th><th class="n">Produktiviti</th><th class="n">Pertumbuhan produktiviti</th><th class="n">Wajaran dalam fungsi</th><th class="n">Sumbangan kepada output agregat</th><th>Ukuran</th><th>Status</th></tr></thead>
              <tbody>{ms.map((m) => {
                const y = m.years[year];
                const w = divBase.isZero() || !y?.baseValueMatched ? null : d(y.baseValueMatched).div(divBase).toString();
                return <tr>
                  <th scope="row"><a href={`${B}/fungsi/${code}/agensi/${m.orgCode}${qs(year)}`}>{m.orgName}</a></th>
                  <td>{m.functionName}</td><td>{m.cofogCode}</td>
                  <td class="n">{idx(y?.outputIndex)}</td><td class="n">{idx(y?.inputIndex)}</td><td class="n strong">{idx(y?.productivityIndex)}</td>
                  <td class="n">{pct(y?.productivityGrowth, true)}</td><td class="n">{share(w)}</td><td class="n">{pp(contrib.get(m.functionId)?.outputContributionPp ?? null)}</td>
                  <td>{kindBadge(m, scope)}</td><td>{statusBadge(y?.status ?? 'tiada_data')} <ApprovalBadge a={approvals.get(`${m.orgId}|${m.functionId}|${year}`)} /></td>
                </tr>;
              })}</tbody>
            </table></div>
            <p class="muted small">Kadar pertumbuhan ialah perubahan indeks agensi itu sendiri; sumbangan ialah kesannya terhadap output agregat seluruh skop (mata peratusan). Satu agensi boleh muncul dalam beberapa fungsi.</p>
          </Section>
        </>}
      </Layout>,
    );
  });

  // ---------------- Peringkat 3: agensi dalam fungsi ----------------
  app.get(`${B}/fungsi/:cofog/agensi/:org`, async (c) => {
    const { s, year, approvals } = await load(c);
    const code = c.req.param('cofog'); const orgCode = c.req.param('org');
    const ms = s.measures.filter((m) => m.cofogDivision === code && m.orgCode === orgCode);
    if (!ms.length) throw new AppError(404, 'Agensi tidak dijumpai dalam fungsi ini.');
    const name = cofogName(code);
    const prev = s.years[s.years.indexOf(year) - 1];
    return c.html(
      <Layout ctx={pageCtx(c)} title={`${ms[0].orgName} — ${code}`} demo={scope.banner(c)}>
        <Crumbs items={[[scope.rootLabel, `${B}${qs(year)}`], [`${code} ${name}`, `${B}/fungsi/${code}${qs(year)}`], [ms[0].orgName, null]]} />
        <h1>{ms[0].orgName} <span class="muted">· {code} {name}</span></h1>
        <YearPicker scope={scope} years={s.years} year={year} action={`${B}/fungsi/${code}/agensi/${orgCode}`} />
        <p class="muted">Angka di halaman ini ditapis kepada fungsi {code} sahaja.</p>
        {ms.map((m) => {
          const y = m.years[year]; const b = m.years[config.baseYear]; const p = prev ? m.years[prev] : null;
          return (
            <Section title={`${m.cofogCode} · ${m.functionName}`} id={`fn-${m.functionId}`} actions={<a class="btn btn-sm" href={`${B}/fungsi/${code}/agensi/${orgCode}/jejak${qs(year)}&fungsi=${m.functionId}`}>Jejak pengiraan fungsi</a>}>
              <div class="kpis">
                <Kpi label="Indeks produktiviti" value={idx(y?.productivityIndex)} sub={`Pertumbuhan ${pct(y?.productivityGrowth, true)}`} />
                <Kpi label="Pertumbuhan output" value={pct(y?.outputGrowth, true)} sub={`Indeks ${idx(y?.outputIndex)}`} />
                <Kpi label="Pertumbuhan input" value={pct(y?.inputGrowth, true)} sub={`Indeks ${idx(y?.inputIndex)}`} />
                <Kpi label={`Input ${year} (harga asas)`} value={rm(y?.input.totalBase)} sub={`Harga semasa ${rm(y?.input.totalNominal)}`} />
              </div>
              <div class="status-row">{statusBadge(y?.status ?? 'tiada_data')} {kindBadge(m, scope)} <ApprovalBadge a={approvals.get(`${m.orgId}|${m.functionId}|${year}`)} /></div>
              {y?.notes.filter((n) => !['induk_kawalan'].includes(n.code)).length ? <ul class="notes">{y.notes.filter((n) => n.code !== 'induk_kawalan').map((n) => <li>ℹ {n.message}</li>)}</ul> : null}
              <div class="tbl-wrap"><table>
                <caption>Perkhidmatan dan output — kuantiti dan kos ({year})</caption>
                <thead><tr><th>Output</th><th>Ukuran</th><th class="n">Kuantiti {prev ?? config.baseYear}</th><th class="n">Kuantiti {year}</th><th class="n">Kos khusus</th><th class="n">Kos gunasama (anggaran agihan)</th><th class="n">Anggaran kos penuh</th><th class="n">Kos seunit</th><th class="n">Indeks output</th><th></th></tr></thead>
                <tbody>{m.outputs.map((o) => {
                  const r = y?.outputs.find((x) => x.outputId === o.id); const rp = (p ?? b)?.outputs.find((x) => x.outputId === o.id);
                  const oi = r?.quantity && b?.outputs.find((x) => x.outputId === o.id)?.quantity ? d(100).times(d(r.quantity)).div(d(b.outputs.find((x) => x.outputId === o.id)!.quantity!)).toString() : null;
                  return <tr>
                    <th scope="row"><a href={`${B}/fungsi/${code}/agensi/${orgCode}/jejak${qs(year)}&fungsi=${m.functionId}&output=${o.id}`}>{o.name}</a><div class="muted small">{o.unit} · definisi v{o.definitionVersion} · {DEF_STATUS_LABEL[o.definitionStatus] ?? o.definitionStatus}</div></th>
                    <td>{o.measureType === 'proksi' ? <Badge tone="warn">{scope.key === 'demo' ? 'Proksi demo' : 'Proksi'}</Badge> : <Badge tone="ok">{MEASURE_LABEL[o.measureType]}</Badge>}{o.role === 'sokongan' ? <Badge>Sokongan</Badge> : null}</td>
                    <td class="n">{rp?.quantity ? num(rp.quantity) : VALUE_STATUS_LABEL[rp?.quantityStatus ?? 'tiada_rekod']}</td>
                    <td class="n">{r?.quantity ? num(r.quantity) : VALUE_STATUS_LABEL[r?.quantityStatus ?? 'tiada_rekod']}</td>
                    <td class="n">{rm(r?.specificCost)}</td><td class="n">{rm(r?.sharedAllocated)}</td><td class="n">{rm(r?.fullCost)}</td>
                    <td class="n">{r?.unitCostFull ? rm(r.unitCostFull) : r?.unitCostSpecific ? <>{rm(r.unitCostSpecific)} <span class="muted small">(khusus)</span></> : <span class="muted">Kos seunit belum dapat ditentukan</span>}</td>
                    <td class="n">{idx(oi)}</td>
                    <td><a href={`${B}/fungsi/${code}/agensi/${orgCode}/jejak${qs(year)}&fungsi=${m.functionId}&output=${o.id}`}>Jejak →</a></td>
                  </tr>;
                })}</tbody>
                <tfoot><tr><th colspan={4}>Jumlah fungsi</th><td class="n">{rm(y?.specificTotal)}</td><td class="n">{rm(y?.sharedTotal)} <span class="muted small">baki gunasama</span></td><td colspan={4} class="muted small">{y?.basisType ? `Asas agihan: ${BASIS_LABEL[y.basisType]}` : d(y?.sharedTotal ?? 0).isZero() ? 'Tiada kos gunasama' : 'Tiada asas agihan — baki dikekalkan sebagai gunasama'}</td></tr></tfoot>
              </table></div>
              <InputTable y={y} b={b} year={year} />
            </Section>
          );
        })}
      </Layout>,
    );
  });

  // ---------------- Peringkat 4: jejak pengiraan ----------------
  app.get(`${B}/fungsi/:cofog/agensi/:org/jejak`, (c) => renderTrace(c, scope));

  // ---------------- Eksport CSV ----------------
  app.get(`${B}/eksport.csv`, async (c) => {
    const { s, year, approvals } = await load(c);
    const esc = (v: unknown) => { const t = String(v ?? ''); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
    const rows: string[][] = [];
    const label = scope.banner(c);
    if (label) rows.push([label]);
    rows.push([`${scope.title(s)} — tahun ${year}, asas ${config.baseYear}`]);
    rows.push(['agensi', 'kod_cofog', 'fungsi', 'output', 'q_asas', `q_${year}`, 'kos_seunit_asas_rm', 'indeks_output', 'indeks_input', 'indeks_produktiviti', 'pertumbuhan_produktiviti_pct', 'jenis_ukuran', 'status', 'kelulusan']);
    for (const m of s.measures) {
      const y = m.years[year]; const b = m.years[config.baseYear];
      const a = approvals.get(`${m.orgId}|${m.functionId}|${year}`);
      for (const o of m.outputs) {
        const r = y?.outputs.find((x) => x.outputId === o.id); const r0 = b?.outputs.find((x) => x.outputId === o.id);
        rows.push([m.orgName, m.cofogCode ?? '', m.functionName, o.name, r0?.quantity ?? '', r?.quantity ?? '', r?.c0 ? d(r.c0).toFixed(2) : '', y?.outputIndex ? d(y.outputIndex).toFixed(2) : '', y?.inputIndex ? d(y.inputIndex).toFixed(2) : '', y?.productivityIndex ? d(y.productivityIndex).toFixed(2) : '', y?.productivityGrowth ? d(y.productivityGrowth).toFixed(2) : '', o.measureType === 'proksi' && scope.key === 'demo' ? 'proksi demo' : o.measureType, y?.status ?? '', a ? `${a.status}${a.is_simulated ? ' (simulasi)' : ''}` : 'draf']);
      }
    }
    const agg = s.aggregate.years[year];
    rows.push(['AGREGAT', '', '', '', '', '', '', agg?.outputIndex ? d(agg.outputIndex).toFixed(2) : '', agg?.inputIndex ? d(agg.inputIndex).toFixed(2) : '', agg?.productivityIndex ? d(agg.productivityIndex).toFixed(2) : '', agg?.productivityGrowth ? d(agg.productivityGrowth).toFixed(2) : '', '', agg?.status ?? '', '']);
    c.header('Content-Type', 'text/csv; charset=utf-8');
    c.header('Content-Disposition', `attachment; filename="myproduktiviti-${scope.key}-${year}.csv"`);
    return c.body('﻿' + rows.map((r) => r.map(esc).join(',')).join('\r\n'));
  });
}

function YearPicker({ scope, years, year, action }: { scope: DashScope; years: number[]; year: number; action: string }) {
  return (
    <form method="get" action={action} class="yearpicker">
      <label for="tahun">Tahun pelaporan</label>
      <select id="tahun" name="tahun">{years.map((y) => <option value={String(y)} selected={y === year}>{y}</option>)}</select>
      <input type="hidden" name="asas" value={String(config.baseYear)} />
      <button class="btn btn-sm" type="submit">Papar</button>
      <span class="muted">Tahun asas: {config.baseYear} = 100</span>
    </form>
  );
}

function InputTable({ y, b, year }: { y: FunctionYearResult | undefined; b: FunctionYearResult | undefined; year: number }) {
  if (!y) return <Empty>Tiada input.</Empty>;
  const comps = ['buruh', 'bekalan', 'cfc'] as const;
  return (
    <div class="tbl-wrap"><table>
      <caption>Input mengikut komponen — {year} (asas {config.baseYear})</caption>
      <thead><tr><th>Komponen</th><th class="n">Asas: harga semasa</th><th class="n">{year}: harga semasa</th><th class="n">Indeks harga asas / {year}</th><th class="n">{year}: harga asas</th><th>Kaedah</th><th>Status</th></tr></thead>
      <tbody>{comps.map((k) => { const c = y.input.components[k]; const c0 = b?.input.components[k]; if (!c) return null;
        return <tr><th scope="row">{COMPONENT_LABEL[k]}</th><td class="n">{rm(c0?.nominal)}</td><td class="n">{rm(c.nominal)}</td><td class="n">{c.deflatorBase && c.deflatorYear ? `${num(c.deflatorBase)} / ${num(c.deflatorYear)}` : '—'}</td><td class="n">{rm(c.base)}</td><td class="small">{c.method}</td><td>{statusBadge(c.status)}</td></tr>; })}</tbody>
      <tfoot>
        <tr><th>Jumlah input produktiviti</th><td class="n">{rm(b?.input.totalNominal)}</td><td class="n">{rm(y.input.totalNominal)}</td><td></td><td class="n strong">{rm(y.input.totalBase)}</td><td colspan={2}></td></tr>
        {d(y.input.excludedNominal).greaterThan(0) ? <tr><th>Direkod tetapi di luar input</th><td></td><td class="n">{rm(y.input.excludedNominal)}</td><td colspan={4} class="small">Termasuk pemberian/pindahan {rm(y.input.transfersNominal)} (40000) dan perolehan aset (30000). Amaun disimpan; tidak dijumlahkan sebagai input.</td></tr> : null}
        {d(y.input.budgetNominal).greaterThan(0) ? <tr><th>Anggaran peruntukan (bukan perbelanjaan sebenar)</th><td></td><td class="n">{rm(y.input.budgetNominal)}</td><td colspan={4} class="small">Dipaparkan berasingan; tidak digunakan dalam input.</td></tr> : null}
      </tfoot>
    </table></div>
  );
}

function TraceRow({ l, outName }: { l: TraceLine; outName: (id: string) => string }) {
  const specific = Object.entries(l.specific).filter(([, v]) => !d(v).isZero());
  if (l.kind === 'cfc') {
    const det = l.detail ?? {};
    return <tr class={l.included ? '' : 'row-empty'}>
      <td>{l.ptjCode ?? '—'}<div class="muted small">{l.votCode}{l.fictional ? ' · rekaan' : ''}</div></td>
      <td>{String(det.keterangan ?? '')}<div class="muted small">{String(det.kelas ?? '')}</div></td>
      <td>{l.objectCode ?? '30000'}<div class="muted small">Aset → CFC</div></td>
      <td>CFC</td>
      <td class="n">{rm(l.nominal)}</td>
      <td class="n">{l.deflatorBase && l.deflatorYear ? `${num(l.deflatorBase)} / ${num(l.deflatorYear)}` : '—'}</td>
      <td class="n">{rm(l.base)}</td>
      <td class="small">{specific.map(([k, v]) => <div>{outName(k)}: {rm(v)}</div>)}</td>
      <td class="n">{rm(l.shared)}</td>
      <td class="small">{CFC_METHOD_LABEL[l.method ?? ''] ?? l.method}{det.unit_bulan !== undefined ? <div>{num(String(det.bilangan_awal_tahun))} → {num(String(det.bilangan_akhir_tahun))} {String(det.unit ?? '')}; {num(String(det.unit_bulan))} unit-bulan × {rm(String(det.kadar_cfc_tahunan_seunit ?? ''))}/tahun ÷ 12</div> : null}{det.kos_penggantian_seunit ? <div>Kadar = {rm(String(det.kos_penggantian_seunit))} ÷ {num(String(det.hayat_guna))} tahun</div> : null}<div class="muted">{String(det.sumber ?? l.sourceRef ?? '')}</div>{l.exclusionReason ? <div>{l.exclusionReason}</div> : null}{l.flags.map((f) => <Badge tone="warn">{FLAG_LABEL[f] ?? f}</Badge>)}</td>
    </tr>;
  }
  return <tr class={l.included ? '' : 'row-empty'}>
    <td>{l.ptjCode}<div class="muted small">{l.votCode}{l.fictional ? ' · rekaan' : ''}</div></td>
    <td>{l.programme}<div class="muted small">{l.activity}</div></td>
    <td><span class="mono">{(l.objectPath ?? []).join(' › ')}</span><div class="muted small">{l.objectName}</div></td>
    <td>{COMPONENT_LABEL[l.component] ?? l.component}</td>
    <td class="n">{rm(l.nominal)}</td>
    <td class="n">{l.deflatorBase && l.deflatorYear ? `${num(l.deflatorBase)} / ${num(l.deflatorYear)}` : l.method ? 'jam × kadar' : '—'}</td>
    <td class="n">{l.included ? rm(l.base) : '—'}</td>
    <td class="small">{specific.map(([k, v]) => <div>{outName(k)}: {rm(v)}</div>)}</td>
    <td class="n">{rm(l.shared)}{d(l.unallocated).greaterThan(0) ? <div class="small">Belum diagih: {rm(l.unallocated)}</div> : null}</td>
    <td class="small">{l.kind === 'baki_induk' ? 'Baki induk belum dipecahkan. ' : ''}{l.exclusionReason ?? ''}{l.method ? <div>{l.method}</div> : null}{l.flags.map((f) => <Badge tone="warn">{FLAG_LABEL[f] ?? f}</Badge>)}<div class="muted">{l.sourceRef}</div></td>
  </tr>;
}

// ---------------- Definisi skop ----------------
export const DEMO_SCOPE: DashScope = {
  key: 'demo', basePath: '/demo', rootLabel: 'Ringkasan demonstrasi', mode: 'live',
  banner: () => 'Data demonstrasi — Agensi XYZ',
  resolveOrgs: async (c) => (await c.get('db').query<{ id: string }>(`SELECT id FROM organisations WHERE space = 'demo' AND demo_set IS NULL ORDER BY code`)).map((r) => r.id),
  title: (s) => `Ringkasan demonstrasi — ${s.orgs.map((o) => o.name).join(', ') || 'Agensi XYZ'} (${s.aggregate.uniqueAgencies} agensi · ${s.aggregate.cofogDivisions} fungsi)`,
};
export const CLINIC_SCOPE: DashScope = {
  key: 'ujian', basePath: '/ujian/klinik', rootLabel: 'Ruang ujian: senario klinik', mode: 'live',
  banner: () => 'Ruang ujian — senario klinik tiga output (berasingan daripada demo Agensi XYZ)',
  resolveOrgs: async (c) => (await c.get('db').query<{ id: string }>(`SELECT id FROM organisations WHERE space = 'ujian' ORDER BY code`)).map((r) => r.id),
  title: () => 'Senario klinik tiga output — ujian agihan gunasama dan Laspeyres',
};
export const OFFICIAL_SCOPE: DashScope = {
  key: 'rasmi', basePath: '/laporan', rootLabel: 'Laporan rasmi', mode: 'official',
  banner: () => null,
  resolveOrgs: async (c) => {
    const u = requireUser(c);
    if (u.role === 'public') throw new AppError(403, 'Laporan rasmi agensi tidak tersedia untuk akaun awam. Lihat prestasi nasional dan 10 fungsi di dashboard.', 'AKAUN_AWAM');
    if (isMpc(u)) return (await c.get('db').query<{ id: string }>(`SELECT id FROM organisations WHERE space = 'rasmi' ORDER BY name`)).map((r) => r.id);
    return u.orgs.map((o) => o.id);
  },
  title: (s) => s.orgs.length === 1 ? `Laporan rasmi — ${s.orgs[0].name} (data diluluskan MPC)` : `Ringkasan rintis — ${s.aggregate.uniqueAgencies} agensi dengan data diluluskan MPC`,
};
export const DRAFT_SCOPE: DashScope = {
  key: 'draf', basePath: '/agensi/pengukuran', rootLabel: 'Pengukuran draf agensi', mode: 'live',
  banner: () => 'Pengukuran draf — termasuk data belum diluluskan; bukan laporan rasmi',
  resolveOrgs: async (c) => [currentAgencyId(c)],
  title: (s) => `Pengukuran draf — ${s.orgs[0]?.name ?? ''}`,
};
