/** @jsxImportSource hono/jsx */
// Dashboard prestasi (selepas log masuk):
//   Paparan 1  /dashboard                         — indeks output, input dan produktiviti nasional sahaja
//   Paparan 2  /dashboard/fungsi                   — 10 fungsi kerajaan (semua pengguna berdaftar)
//              /dashboard/fungsi/:cofog            — agensi/jabatan yang diukur (pengguna kerajaan)
//              /dashboard/fungsi/:cofog/agensi/:o  — indeks mengikut output + tab data mentah (berkawal)
//   Rujukan    /metodologi                         — awam
// Sumber data: data diluluskan MPC (rasmi) atau data demonstrasi berlabel (lihat config.dashboardSource).
import type { Hono } from 'hono';
import type { Env, C } from '../context.js';
import { pageCtx, requireUser, actor } from '../context.js';
import { AppError } from '../../db/index.js';
import { computeLiveScope, computeOfficialScope, type ScopeMeasures } from '../../services/measures.js';
import { aggregate } from '../../engine/aggregate.js';
import { d } from '../../engine/decimal.js';
import type { FunctionMeasure } from '../../engine/types.js';
import { rawAccess, detailOrgIds, canSeeDetail } from '../../services/access.js';
import { audit } from '../../services/audit.js';
import { Layout, Badge, Crumbs, Empty, Section } from '../ui.js';
import { idx, pct, rm, num, share, MEASURE_LABEL, VALUE_STATUS_LABEL, COMPONENT_LABEL } from '../format.js';
import { COFOG, cofogName } from '../../seed/reference.js';
import { config } from '../../config.js';
import { renderTrace, type DashScope } from './dashboard.js';

const DIVISIONS = COFOG.filter(([c]) => !c.includes('.'));
const BASE = config.baseYear;

// ---------------- Sumber data ----------------
type SourceKey = 'rasmi' | 'demo';
async function sourceKey(c: C): Promise<SourceKey> {
  const want = config.dashboardSource;
  if (want === 'rasmi' || want === 'demo') return want;
  const r = await c.get('db').one(`SELECT 1 AS x FROM result_snapshots s JOIN organisations o ON o.id = s.org_id WHERE o.space = 'rasmi' AND s.status = 'berkuat_kuasa' LIMIT 1`);
  return r ? 'rasmi' : 'demo';
}
async function sourceOrgIds(c: C, key: SourceKey) {
  const sql = key === 'rasmi' ? `SELECT id FROM organisations WHERE space = 'rasmi' ORDER BY name` : `SELECT id FROM organisations WHERE space = 'demo' ORDER BY demo_set NULLS FIRST, code`;
  return (await c.get('db').query<{ id: string }>(sql)).map((r) => r.id);
}
const bannerFor = (key: SourceKey) => key === 'demo' ? 'Data demonstrasi — Agensi XYZ, Agensi Demo Utara dan Agensi Demo Selatan (angka ilustrasi, bukan angka rasmi)' : null;
const statusFor = (key: SourceKey) => key === 'demo' ? 'Data demonstrasi · kelulusan simulasi' : 'Data diluluskan MPC · dikunci';

function scopeFor(key: SourceKey): DashScope {
  return {
    key: key === 'demo' ? 'demo' : 'rasmi', basePath: '/dashboard', rootLabel: 'Nasional', mode: key === 'demo' ? 'live' : 'official',
    banner: () => bannerFor(key), resolveOrgs: (c) => sourceOrgIds(c, key), title: () => 'Prestasi nasional',
  };
}

interface Loaded { key: SourceKey; s: ScopeMeasures; year: number }
async function load(c: C): Promise<Loaded> {
  const key = await sourceKey(c);
  const ids = await sourceOrgIds(c, key);
  const s = key === 'demo' ? await computeLiveScope(c.get('db'), ids) : await computeOfficialScope(c.get('db'), ids);
  const q = Number(c.req.query('tahun'));
  const year = s.years.includes(q) ? q : s.years[s.years.length - 1] ?? BASE;
  return { key, s, year };
}

async function access(c: C) { return detailOrgIds(c.get('db'), c.get('user')); }
const NO_RECORD = 'Rekod tidak dijumpai atau anda tiada akses.';

// ---------------- Pemformatan ----------------
const chg = (index: string | null | undefined) => (index ? pct(d(index).minus(100).toString(), true) : '—');
const qs = (year: number, extra = '') => `?tahun=${year}${extra}`;
type Siri = 'kuantiti' | 'kualiti';
const siriOf = (c: C): Siri => (c.req.query('siri') === 'kualiti' ? 'kualiti' : 'kuantiti');
const sxOf = (siri: Siri) => (siri === 'kualiti' ? '&siri=kualiti' : '');
/** Pilih siri: tanpa pelarasan kualiti (kuantiti) atau terlaras kualiti. Input sama bagi kedua-dua siri. */
const ser = (a: any, siri: Siri): { outputIndex: string | null; inputIndex: string | null; productivityIndex: string | null; qualityCoverage?: string | null } | undefined => a ? {
  outputIndex: siri === 'kualiti' ? (a.outputIndexQA ?? a.outputIndex) : a.outputIndex,
  inputIndex: a.inputIndex,
  productivityIndex: siri === 'kualiti' ? (a.productivityIndexQA ?? a.productivityIndex) : a.productivityIndex,
  qualityCoverage: a.qualityCoverage ?? null,
} : undefined;
const SiriSeg = ({ siri, href }: { siri: Siri; href: (x: Siri) => string }) => (
  <nav class="seg" aria-label="Siri">
    <a href={href('kuantiti')} aria-current={siri === 'kuantiti' ? 'true' : undefined}>Tanpa pelarasan kualiti</a>
    <a href={href('kualiti')} aria-current={siri === 'kualiti' ? 'true' : undefined}>Terlaras kualiti</a>
  </nav>
);

/** Bar mini perubahan produktiviti (±10%). SVG dengan atribut (tiada gaya sebaris — dipatuhi CSP). */
const MiniBar = ({ index }: { index: string | null | undefined }) => {
  if (!index) return <span class="muted">—</span>;
  const v = Number(d(index).minus(100).toFixed(4));
  const w = Math.min(Math.abs(v), 10) / 10 * 54;
  return (
    <svg class="minibar" width="110" height="14" viewBox="0 0 110 14" aria-hidden="true" focusable="false">
      <rect x="0" y="1" width="110" height="12" rx="2" class="mb-bg" />
      <rect x={(v >= 0 ? 55 : 55 - w).toFixed(2)} y="3" width={w.toFixed(2)} height="8" class={v < 0 ? 'mb-fill neg' : 'mb-fill'} />
      <line x1="55" x2="55" y1="0" y2="14" class="mb-mid" />
    </svg>
  );
};

const YearSeg = ({ years, year, href }: { years: number[]; year: number; href: (y: number) => string }) => (
  <nav class="seg" aria-label="Tahun">{years.map((y) => <a href={href(y)} aria-current={y === year ? 'true' : undefined}>{y}</a>)}</nav>
);

const Tiles = ({ a, year, mid }: { a: { outputIndex: string | null; inputIndex: string | null; productivityIndex: string | null } | undefined; year: number; mid?: boolean }) => {
  const base = year === BASE;
  const items: [string, string | null | undefined, string, boolean][] = [
    ['Indeks output', a?.outputIndex, 'Jumlah perkhidmatan yang dihasilkan', false],
    ['Indeks input', a?.inputIndex, `Sumber yang digunakan, pada harga tetap ${BASE}`, false],
    ['Indeks produktiviti', a?.productivityIndex, 'Output bagi setiap unit input', true],
  ];
  return (
    <div class={mid ? 'big-tiles mid-tiles' : 'big-tiles'}>
      {items.map(([label, v, sub, dark]) => (
        <div class={dark ? 'big-tile dark' : 'big-tile'} role="group" aria-label={label}>
          <span class="t-label">{label}</span>
          <span class="t-value">{idx(v)}</span>
          <span class="t-chg">{base ? `Tahun asas (${BASE} = 100)` : v ? `${chg(v)} berbanding ${BASE}` : 'Belum dapat dikira'}</span>
          <span class="t-sub">{sub}</span>
        </div>
      ))}
    </div>
  );
};

function headerBadge(key: SourceKey) {
  return <Badge tone={key === 'demo' ? 'demo' : 'lock'}>{statusFor(key)}</Badge>;
}

async function myOrgIds(c: C): Promise<Set<string>> {
  const u = c.get('user'); if (!u) return new Set();
  return new Set((await c.get('db').query<{ org_id: string }>(`SELECT org_id FROM memberships WHERE user_id = $1 AND is_active`, [u.id])).map((r) => r.org_id));
}

const RAW_BASIS: Record<string, string> = {
  mpc: 'MPC — akses data mentah semua agensi.',
  penyelaras: 'Pentadbir agensi — akses data mentah agensi sendiri sahaja.',
  geran: 'Pentadbir yang diberi akses oleh MPC — terhad kepada agensi yang ditetapkan.',
};

// ---------------- Laluan ----------------
export function mountPrestasi(app: Hono<Env>) {
  // ===== Paparan 1: Nasional =====
  app.get('/dashboard', async (c) => {
    requireUser(c);
    const { key, s, year } = await load(c);
    const siri = siriOf(c); const sx = sxOf(siri);
    const aRaw = s.aggregate.years[year];
    const a = ser(aRaw, siri);
    const view = c.req.query('paparan') === 'indeks' ? 'indeks' : 'perubahan';
    const fed = await c.get('db').one<{ operating_rm_million: string; status: string; source: string }>(`SELECT operating_rm_million, status, source FROM federal_expenditure WHERE year = $1`, [year]);
    const measuredNom = s.measures.reduce((acc, m) => acc.plus(d(m.years[year]?.input.totalNominal ?? 0)), d(0));
    const fedPct = fed && Number(fed.operating_rm_million) > 0 ? measuredNom.div(d(fed.operating_rm_million).times(1e6)).times(100) : null;
    const base = year === BASE;
    const rows: [string, string | null | undefined, boolean][] = [['Indeks output', a?.outputIndex, false], ['Indeks input', a?.inputIndex, false], ['Indeks produktiviti', a?.productivityIndex, true]];
    const vals = rows.map(([, v]) => (v ? Number(d(v).toFixed(4)) : 100));
    const maxChg = Math.max(8, Math.ceil(Math.max(...vals.map((v) => Math.abs(v - 100))) / 2) * 2);
    const lo = Math.min(98, Math.floor(Math.min(...vals) - 1)); const hi = Math.max(108, Math.ceil(Math.max(...vals) + 1));
    const pos = (v: number) => ((v - lo) / (hi - lo)) * 100;
    const ticks = view === 'perubahan' ? Array.from({ length: maxChg / 2 + 1 }, (_, i) => i * 2).map((t) => [`${t ? '+' : ''}${t}%`, (t / maxChg) * 100] as [string, number])
      : Array.from({ length: Math.floor((hi - lo) / 2) + 1 }, (_, i) => lo + i * 2).map((t) => [String(t), pos(t)] as [string, number]);
    return c.html(
      <Layout ctx={pageCtx(c)} title="Prestasi nasional" demo={bannerFor(key)}>
        <div class="dash-head">
          <div>
            <h1>Prestasi Produktiviti Perkhidmatan Awam Malaysia</h1>
            <p>{base ? `Tahun ${year} · tahun asas (${BASE} = 100)` : `Tahun ${year} berbanding ${BASE} · tahun asas ${BASE} = 100`} · {headerBadge(key)}</p>
          </div>
          <div class="seg-group">
            <SiriSeg siri={siri} href={(x) => `/dashboard${qs(year, (view === 'indeks' ? '&paparan=indeks' : '') + sxOf(x))}`} />
            <YearSeg years={s.years} year={year} href={(y) => `/dashboard${qs(y, (view === 'indeks' ? '&paparan=indeks' : '') + sx)}`} />
          </div>
        </div>
        {!s.measures.length ? <Empty>Belum ada data diluluskan MPC untuk dipaparkan.</Empty> : <>
          <Tiles a={a} year={year} />
          <section class="card" aria-labelledby="carta">
            <div class="card-head">
              <h2 id="carta">{view === 'perubahan' ? `Perubahan ${year} berbanding ${BASE}` : `Indeks ${BASE} dan ${year}`}</h2>
              <nav class="seg" aria-label="Jenis paparan">
                <a href={`/dashboard${qs(year, sx)}`} aria-current={view === 'perubahan' ? 'true' : undefined}>Perubahan (%)</a>
                <a href={`/dashboard${qs(year, '&paparan=indeks' + sx)}`} aria-current={view === 'indeks' ? 'true' : undefined}>Indeks ({BASE} = 100)</a>
              </nav>
            </div>
            {base ? <p class="muted">{BASE} ialah tahun asas. Semua indeks bernilai 100.00.</p> : (() => {
              const W = 900, RH = 54, TOP = 6, X0 = 230, X1 = 780, H = TOP + rows.length * RH + 30;
              const px = (frac: number) => X0 + frac * (X1 - X0);
              return (
                <svg class="chart-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${view === 'perubahan' ? 'Perubahan' : 'Indeks'} output, input dan produktiviti ${year} berbanding ${BASE}`}>
                  {rows.map(([label, v, prod], i) => {
                    const n = v ? Number(d(v).toFixed(4)) : null;
                    const y = TOP + i * RH;
                    return (
                      <g>
                        <title>{`${label} ${year}: ${idx(v)} (${BASE} = 100) · perubahan ${chg(v)}`}</title>
                        <text x="0" y={y + 32} class="c-label">{label}</text>
                        {n === null ? null : view === 'perubahan'
                          ? <rect x={X0} y={y + 14} height="24" rx="3" width={(Math.max(0, n - 100) / maxChg * (X1 - X0)).toFixed(2)} class={prod ? 'c-bar prod' : 'c-bar'} />
                          : <>
                            <line x1={px(pos(Math.min(100, n)) / 100).toFixed(2)} x2={px(pos(Math.max(100, n)) / 100).toFixed(2)} y1={y + 26} y2={y + 26} class="c-link" />
                            <circle cx={px(pos(100) / 100).toFixed(2)} cy={y + 26} r="8" class="c-dot base" />
                            <circle cx={px(pos(n) / 100).toFixed(2)} cy={y + 26} r="10" class={prod ? 'c-dot prod' : 'c-dot'} />
                          </>}
                        <text x={W} y={y + 32} class="c-val" text-anchor="end">{view === 'perubahan' ? chg(v) : idx(v)}</text>
                      </g>
                    );
                  })}
                  <line x1={view === 'perubahan' ? X0 : px(pos(100) / 100)} x2={view === 'perubahan' ? X0 : px(pos(100) / 100)} y1={TOP} y2={TOP + rows.length * RH} class="c-zero" />
                  {ticks.map(([t, p]) => <text x={px(p / 100).toFixed(2)} y={H - 6} class="c-tick" text-anchor="middle">{t}</text>)}
                </svg>
              );
            })()}
          </section>
          <div class="dash-meta">
            <span>
              <strong>Agregat agensi yang diukur</strong> · {s.aggregate.cofogDivisions} fungsi · {s.aggregate.uniqueAgencies} agensi/jabatan · {s.aggregate.outputs} output · {statusFor(key)}
              {fed && fedPct ? <><br />Liputan: input diukur {rm(measuredNom.toString())} = {fedPct.lessThan(0.01) ? '<0.01' : fedPct.toFixed(2)}% daripada perbelanjaan mengurus Kerajaan Persekutuan {year} (RM{Number(fed.operating_rm_million).toLocaleString('ms-MY')} juta, {fed.status}; {fed.source}).</> : null}
              {siri === 'kualiti' && year !== BASE ? <><br />Pelarasan kualiti meliputi {share(aRaw?.qualityCoverage ?? '0')} nilai output; output tanpa data kualiti tidak dilaraskan.</> : null}
            </span>
            <a class="btn btn-cta" href={`/dashboard/fungsi${qs(year, sx)}`}>Lihat prestasi mengikut fungsi →</a>
          </div>
        </>}
      </Layout>,
    );
  });

  // ===== Paparan 2: Mengikut fungsi =====
  app.get('/dashboard/fungsi', async (c) => {
    requireUser(c);
    const acc = await access(c);
    const { key, s, year } = await load(c);
    const siri = siriOf(c); const sx = sxOf(siri);
    const byDiv = new Map<string, FunctionMeasure[]>();
    for (const m of s.measures) { const k = m.cofogDivision ?? '—'; if (!byDiv.has(k)) byDiv.set(k, []); byDiv.get(k)!.push(m); }
    const nat = ser(s.aggregate.years[year], siri);
    const linkable = (ms: FunctionMeasure[]) => ms.some((m) => canSeeDetail(acc, m.orgId));
    const anyLink = [...byDiv.values()].some(linkable);
    return c.html(
      <Layout ctx={pageCtx(c)} title="Prestasi mengikut fungsi" demo={bannerFor(key)}>
        <Crumbs items={[['Nasional', `/dashboard${qs(year, sx)}`], ['Mengikut fungsi', null]]} />
        <div class="dash-head">
          <div>
            <h1>Prestasi produktiviti mengikut fungsi</h1>
            <p>10 fungsi kerajaan · indeks output, input dan produktiviti · tahun {year} ({BASE} = 100) · {headerBadge(key)}</p>
          </div>
          <div class="seg-group">
            <SiriSeg siri={siri} href={(x) => `/dashboard/fungsi${qs(year, sxOf(x))}`} />
            <YearSeg years={s.years} year={year} href={(y) => `/dashboard/fungsi${qs(y, sx)}`} />
          </div>
        </div>
        {acc === 'semua' ? null : anyLink
          ? <div class="flash flash-info" role="note">ℹ Fungsi yang boleh diklik mengandungi data agensi anda. Butiran agensi lain hanya untuk MPC.</div>
          : <div class="flash flash-info" role="note">ℹ Paparan ini sama untuk semua pengguna berdaftar. Butiran agensi tersedia kepada pentadbir agensi (agensi sendiri) dan MPC.</div>}
        <div class="tbl-wrap"><table>
          <caption>Fungsi kerajaan — {year} (asas {BASE}) · {siri === 'kualiti' ? 'siri terlaras kualiti' : 'siri tanpa pelarasan kualiti'}</caption>
          <thead><tr><th scope="col">Kod</th><th scope="col">Fungsi</th><th scope="col" class="n">Agensi</th><th scope="col" class="n">Output</th><th scope="col" class="n">Indeks output</th><th scope="col" class="n">Indeks input</th><th scope="col" class="n">Produktiviti</th><th scope="col">Perubahan produktiviti</th><th scope="col">Jenis ukuran</th></tr></thead>
          <tbody>
            <tr class="row-total"><td>—</td><th scope="row">Jumlah nasional</th><td class="n">{s.aggregate.uniqueAgencies}</td><td class="n">{s.aggregate.outputs}</td><td class="n">{idx(nat?.outputIndex)}</td><td class="n">{idx(nat?.inputIndex)}</td><td class="n">{idx(nat?.productivityIndex)}</td><td><MiniBar index={nat?.productivityIndex} />{chg(nat?.productivityIndex)}</td><td></td></tr>
            {DIVISIONS.map(([code, name]) => {
              const ms = byDiv.get(code);
              if (!ms) return <tr class="row-empty"><td>{code}</td><th scope="row">{name}</th><td colspan={7} class="muted">Tiada data dalam skop ini</td></tr>;
              const ag = aggregate(ms, s.years, BASE);
              const a = ser(ag.years[year], siri);
              return (
                <tr>
                  <td>{code}</td>
                  <th scope="row">{linkable(ms) ? <a href={`/dashboard/fungsi/${code}${qs(year, sx)}`}>{name}</a> : name}</th>
                  <td class="n">{ag.uniqueAgencies}</td><td class="n">{ag.outputs}</td>
                  <td class="n">{idx(a?.outputIndex)}</td><td class="n">{idx(a?.inputIndex)}</td><td class="n strong">{idx(a?.productivityIndex)}</td>
                  <td><MiniBar index={a?.productivityIndex} />{chg(a?.productivityIndex)}</td>
                  <td>{ms.some((m) => m.measureKind === 'proksi') ? <Badge tone="warn">Proksi</Badge> : <Badge tone="ok">Langsung</Badge>}</td>
                </tr>
              );
            })}
          </tbody>
        </table></div>
        <p class="muted small">Indeks fungsi dan nasional dikira daripada jumlah nilai output dan input yang dipadankan, bukan purata indeks. “Proksi” = ukuran tidak langsung; tafsir dengan berhati-hati. Penerangan fungsi dan kaedah: <a href="/metodologi">Rujukan metodologi</a></p>
      </Layout>,
    );
  });

  // ===== Agensi/jabatan dalam fungsi =====
  app.get('/dashboard/fungsi/:cofog', async (c) => {
    requireUser(c);
    const code = c.req.param('cofog') ?? '';
    const name = cofogName(code);
    if (!name || code.includes('.')) throw new AppError(404, 'Kod fungsi tidak sah.');
    const acc = await access(c);
    const { key, s, year } = await load(c);
    const siri = siriOf(c); const sx = sxOf(siri);
    const all = s.measures.filter((m) => m.cofogDivision === code);
    const ms = all.filter((m) => canSeeDetail(acc, m.orgId));
    if (all.length && !ms.length) throw new AppError(403, 'Butiran agensi dalam fungsi ini hanya untuk MPC dan pentadbir agensi yang terlibat. Indeks fungsi boleh dilihat di halaman Mengikut fungsi.', 'TIADA_AKSES');
    const ag = aggregate(all, s.years, BASE);
    const a = ser(ag.years[year], siri);
    const mine = await myOrgIds(c);
    return c.html(
      <Layout ctx={pageCtx(c)} title={`${code} ${name}`} demo={bannerFor(key)}>
        <Crumbs items={[['Nasional', `/dashboard${qs(year, sx)}`], ['Mengikut fungsi', `/dashboard/fungsi${qs(year, sx)}`], [`${code} ${name}`, null]]} />
        <div class="dash-head">
          <div>
            <h1>{code} {name}</h1>
            <p>{ag.uniqueAgencies} agensi/jabatan diukur · {ag.outputs} output · tahun {year} ({BASE} = 100) · {headerBadge(key)}</p>
          </div>
          <div class="seg-group">
            <SiriSeg siri={siri} href={(x) => `/dashboard/fungsi/${code}${qs(year, sxOf(x))}`} />
            <YearSeg years={s.years} year={year} href={(y) => `/dashboard/fungsi/${code}${qs(y, sx)}`} />
          </div>
        </div>
        {!all.length ? <Empty>Tiada agensi dalam fungsi ini bagi skop semasa.</Empty> : <>
          <Tiles a={a} year={year} mid />
          <Section title={acc === 'semua' ? 'Agensi atau jabatan yang diukur' : 'Agensi anda dalam fungsi ini'} id="agensi">
            <div class="tbl-wrap"><table>
              <caption>{acc === 'semua' ? `Semua agensi dalam ${name}` : `Agensi yang anda boleh akses dalam ${name}`} — {year}</caption>
              <thead><tr><th scope="col">Agensi / jabatan</th><th scope="col">Fungsi agensi</th><th scope="col" class="n">Output</th><th scope="col" class="n">Indeks output</th><th scope="col" class="n">Indeks input</th><th scope="col" class="n">Produktiviti</th><th scope="col">Perubahan</th></tr></thead>
              <tbody>{ms.map((m) => {
                const y = ser(m.years[year], siri);
                return <tr class={mine.has(m.orgId) ? 'row-mine' : ''}>
                  <th scope="row"><a href={`/dashboard/fungsi/${code}/agensi/${m.orgCode}${qs(year, sx)}`}>{m.orgName}</a>{mine.has(m.orgId) ? <> <Badge tone="info">Agensi anda</Badge></> : null}<div class="muted small">{m.orgCode}</div></th>
                  <td>{m.functionName}</td>
                  <td class="n">{m.outputs.filter((o) => o.role === 'utama').length}</td>
                  <td class="n">{idx(y?.outputIndex)}</td><td class="n">{idx(y?.inputIndex)}</td><td class="n strong">{idx(y?.productivityIndex)}</td>
                  <td><MiniBar index={y?.productivityIndex} />{chg(y?.productivityIndex)}</td>
                </tr>;
              })}</tbody>
            </table></div>
            <p class="muted small">{acc === 'semua' ? 'Agregat fungsi = jumlah nilai output dan input semua agensi di atas (bukan purata indeks). Satu agensi boleh muncul dalam beberapa fungsi agensi.' : `Agregat fungsi di atas merangkumi semua ${ag.uniqueAgencies} agensi yang diukur; butiran agensi lain hanya untuk MPC.`}</p>
          </Section>
        </>}
      </Layout>,
    );
  });

  // ===== Jabatan: indeks mengikut output + data mentah =====
  app.get('/dashboard/fungsi/:cofog/agensi/:org', async (c) => {
    requireUser(c);
    const code = c.req.param('cofog') ?? ''; const orgCode = c.req.param('org') ?? '';
    const name = cofogName(code);
    if (!name) throw new AppError(404, 'Kod fungsi tidak sah.');
    const acc = await access(c);
    const { key, s, year } = await load(c);
    const ms = s.measures.filter((m) => m.cofogDivision === code && m.orgCode === orgCode);
    if (!ms.length || !canSeeDetail(acc, ms[0].orgId)) throw new AppError(404, NO_RECORD, 'TIADA_AKSES');
    const org = { id: ms[0].orgId, name: ms[0].orgName, code: orgCode };
    const tab = c.req.query('tab') === 'mentah' ? 'mentah' : 'indeks';
    const siri = siriOf(c); const sx = sxOf(siri);
    const ra = await rawAccess(c.get('db'), c.get('user'), org.id);
    if (tab === 'mentah' && ra.allowed) await audit(c.get('db'), actor(c), 'data_mentah.papar', { orgId: org.id, detail: { fungsi: code, tahun: year, asas: ra.basis } });
    const ag = aggregate(ms, s.years, BASE);
    const mine = (await myOrgIds(c)).has(org.id);
    const here = `/dashboard/fungsi/${code}/agensi/${orgCode}`;
    return c.html(
      <Layout ctx={pageCtx(c)} title={`${org.name} — ${code}`} demo={bannerFor(key)}>
        <Crumbs items={[['Nasional', `/dashboard${qs(year, sx)}`], ['Mengikut fungsi', `/dashboard/fungsi${qs(year, sx)}`], [`${code} ${name}`, `/dashboard/fungsi/${code}${qs(year, sx)}`], [org.name, null]]} />
        <div class="dash-head">
          <div>
            <h1>{org.name}{mine ? <> <Badge tone="info">Agensi anda</Badge></> : null}</h1>
            <p>{code} {name} · {org.code} · {ag.outputs} output · tahun {year} ({BASE} = 100) · {headerBadge(key)}</p>
          </div>
          <div class="seg-group">
            <SiriSeg siri={siri} href={(x) => `${here}${qs(year, (tab === 'mentah' ? '&tab=mentah' : '') + sxOf(x))}`} />
            <YearSeg years={s.years} year={year} href={(y) => `${here}${qs(y, (tab === 'mentah' ? '&tab=mentah' : '') + sx)}`} />
          </div>
        </div>
        <Tiles a={ser(ag.years[year], siri)} year={year} mid />
        <nav class="tabs" aria-label="Butiran jabatan">
          <a href={`${here}${qs(year, sx)}`} aria-current={tab === 'indeks' ? 'page' : undefined}>Indeks mengikut output</a>
          <a href={`${here}${qs(year, '&tab=mentah' + sx)}`} aria-current={tab === 'mentah' ? 'page' : undefined}>{ra.allowed ? 'Data mentah' : 'Data mentah (terhad)'}</a>
        </nav>
        {tab === 'indeks' ? ms.map((m) => <OutputIndexTable m={m} year={year} canTrace={ra.allowed} here={here} siri={siri} />)
          : !ra.allowed ? (
            <div class="lockbox" role="note">
              <strong>Data mentah terhad</strong>
              <p>Data mentah {org.name} hanya boleh diakses oleh pentadbir agensi tersebut, pentadbir yang diberi akses oleh MPC untuk agensi itu, dan MPC.</p>
              <p class="muted small">Indeks mengikut output masih boleh dilihat dalam tab sebelah. Untuk akses data mentah, hubungi pentadbir agensi anda atau MPC.</p>
            </div>
          ) : <>
            <div class="rawnote" role="note">
              <span>{RAW_BASIS[ra.basis]} Setiap paparan dan muat turun data mentah direkodkan dalam log audit.</span>
              <a class="btn btn-sm" href={`${here}/data-mentah.csv${qs(year)}`}>Muat turun CSV</a>
            </div>
            {ms.map((m) => <RawTables m={m} years={s.years} year={year} here={here} />)}
          </>}
      </Layout>,
    );
  });

  // ===== Muat turun data mentah (CSV) =====
  app.get('/dashboard/fungsi/:cofog/agensi/:org/data-mentah.csv', async (c) => {
    requireUser(c);
    const code = c.req.param('cofog') ?? ''; const orgCode = c.req.param('org') ?? '';
    const acc = await access(c);
    const { key, s } = await load(c);
    const ms = s.measures.filter((m) => m.cofogDivision === code && m.orgCode === orgCode);
    if (!ms.length || !canSeeDetail(acc, ms[0].orgId)) throw new AppError(404, NO_RECORD, 'TIADA_AKSES');
    const ra = await rawAccess(c.get('db'), c.get('user'), ms[0].orgId);
    if (!ra.allowed) throw new AppError(403, 'Data mentah agensi ini terhad kepada pentadbir agensi dan MPC.', 'TIADA_AKSES');
    await audit(c.get('db'), actor(c), 'data_mentah.muat_turun', { orgId: ms[0].orgId, detail: { fungsi: code, asas: ra.basis } });
    const rows: string[][] = [['jenis', 'agensi', 'fungsi_agensi', 'kod_fungsi', 'tahun', 'output_atau_kod_objek', 'butiran', 'komponen', 'kuantiti', 'harga_semasa_rm', 'harga_asas_rm', 'dalam_input', 'ptj', 'vot', 'rujukan_sumber']];
    for (const m of ms) for (const y of s.years) {
      const yr = m.years[y]; if (!yr) continue;
      for (const o of m.outputs) {
        const r = yr.outputs.find((x) => x.outputId === o.id);
        rows.push(['kuantiti', m.orgName, m.functionName, m.cofogDivision ?? '', String(y), o.name, o.unit, '', r?.quantity ?? VALUE_STATUS_LABEL[r?.quantityStatus ?? 'tiada_rekod'], '', '', '', '', '', '']);
      }
      for (const l of yr.lines) rows.push(['kewangan', m.orgName, m.functionName, m.cofogDivision ?? '', String(y), l.kind === 'cfc' ? 'CFC' : (l.objectPath ?? [l.objectCode ?? '']).join(' > '), l.kind === 'cfc' ? String(l.detail?.keterangan ?? '') : (l.objectName ?? ''), COMPONENT_LABEL[l.component] ?? l.component, '', d(l.nominal).toFixed(2), l.base ? d(l.base).toFixed(2) : '', l.included ? 'ya' : 'tidak', l.ptjCode ?? '', l.votCode ?? '', l.sourceRef ?? '']);
    }
    const esc = (v: string) => /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
    const label = key === 'demo' ? '# Data demonstrasi (angka ilustrasi, bukan angka rasmi)\n' : '# Data diluluskan MPC\n';
    c.header('Content-Type', 'text/csv; charset=utf-8');
    c.header('Content-Disposition', `attachment; filename="data-mentah-${orgCode}-${code}.csv"`);
    return c.body('﻿' + label + rows.map((r) => r.map(esc).join(',')).join('\n') + '\n');
  });

  // ===== Jejak pengiraan (mengandungi rekod sumber — tertakluk kepada akses data mentah) =====
  app.get('/dashboard/fungsi/:cofog/agensi/:org/jejak', async (c) => {
    requireUser(c);
    const acc = await access(c);
    const key = await sourceKey(c);
    const code = c.req.param('cofog') ?? ''; const orgCode = c.req.param('org') ?? '';
    const space = key === 'demo' ? 'demo' : 'rasmi';
    const org = await c.get('db').one<{ id: string }>(`SELECT id FROM organisations WHERE space = $1 AND code = $2`, [space, orgCode]);
    if (!org || !canSeeDetail(acc, org.id)) throw new AppError(404, NO_RECORD, 'TIADA_AKSES');
    const ra = await rawAccess(c.get('db'), c.get('user'), org.id);
    if (!ra.allowed) throw new AppError(403, 'Jejak pengiraan mengandungi rekod sumber (data mentah) dan terhad kepada pentadbir agensi ini, pentadbir yang diberi akses oleh MPC, dan MPC.', 'TIADA_AKSES');
    await audit(c.get('db'), actor(c), 'data_mentah.jejak', { orgId: org.id, detail: { fungsi: code, asas: ra.basis } });
    return renderTrace(c, scopeFor(key));
  });
}

// ---------------- Komponen jadual ----------------
function OutputIndexTable({ m, year, canTrace, here, siri }: { m: FunctionMeasure; year: number; canTrace: boolean; here: string; siri: Siri }) {
  const yRaw = m.years[year]; const b = m.years[BASE];
  const y = yRaw ? { ...yRaw, ...ser(yRaw, siri) } : yRaw;
  const primary = m.outputs.filter((o) => o.role === 'utama');
  const single = primary.length === 1;
  return (
    <Section title={m.functionName} id={`fn-${m.functionId}`} actions={canTrace ? <a class="btn btn-sm" href={`${here}/jejak${qs(year)}&fungsi=${m.functionId}`}>Jejak pengiraan</a> : undefined}>
      <div class="tbl-wrap"><table>
        <caption>Indeks mengikut output yang dihasilkan — {year} ({BASE} = 100)</caption>
        <thead><tr><th scope="col">Output</th><th scope="col">Ukuran</th><th scope="col" class="n">Kuantiti {BASE}</th><th scope="col" class="n">Kuantiti {year}</th><th scope="col" class="n">Indeks output</th><th scope="col" class="n">Indeks input</th><th scope="col" class="n">Produktiviti</th><th scope="col" class="n">Wajaran</th><th scope="col">Kualiti</th>{canTrace ? <th scope="col"></th> : null}</tr></thead>
        <tbody>{m.outputs.map((o) => {
          const r = y?.outputs.find((x) => x.outputId === o.id); const r0 = b?.outputs.find((x) => x.outputId === o.id);
          const oi = r?.quantity && r0?.quantity && !d(r0.quantity).isZero() ? d(100).times(d(r.quantity)).div(d(r0.quantity)).toString() : null;
          const isPrimary = o.role === 'utama';
          return <tr>
            <th scope="row">{o.name}<div class="muted small">Unit: {o.unit}</div></th>
            <td>{o.measureType === 'proksi' ? <Badge tone="warn">Proksi</Badge> : <Badge tone="ok">{MEASURE_LABEL[o.measureType]}</Badge>}{!isPrimary ? <Badge>Sokongan</Badge> : null}</td>
            <td class="n">{r0?.quantity ? num(r0.quantity) : VALUE_STATUS_LABEL[r0?.quantityStatus ?? 'tiada_rekod']}</td>
            <td class="n">{r?.quantity ? num(r.quantity) : VALUE_STATUS_LABEL[r?.quantityStatus ?? 'tiada_rekod']}</td>
            <td class="n">{idx(oi)}</td>
            <td class="n">{single && isPrimary ? idx(y?.inputIndex) : <span class="muted" title="Input diukur pada peringkat fungsi">—</span>}</td>
            <td class="n strong">{single && isPrimary ? idx(y?.productivityIndex) : <span class="muted" title="Produktiviti diukur pada peringkat fungsi">—</span>}</td>
            <td class="n">{share(r?.weight ?? r0?.weight ?? null)}</td>
            <td class="small">{r?.qualityFactor ? <>faktor {d(r.qualityFactor).toFixed(3)}<div class="muted">nilai {num(r.qualityValue ?? '')}</div></> : r?.qualityValue ? <span class="muted">nilai {num(r.qualityValue)} · tiada pasangan</span> : <span class="muted">Tiada pelarasan</span>}</td>
            {canTrace ? <td><a href={`${here}/jejak${qs(year)}&fungsi=${m.functionId}&output=${o.id}`}>Jejak →</a></td> : null}
          </tr>;
        })}
          <tr class="row-total"><th scope="row" colspan={4}>Jumlah fungsi agensi</th><td class="n">{idx(y?.outputIndex)}</td><td class="n">{idx(y?.inputIndex)}</td><td class="n">{idx(y?.productivityIndex)}</td><td class="n">100.00%</td><td class="small">{year === BASE ? '—' : `liputan ${share(yRaw?.qualityCoverage ?? '0')}`}</td>{canTrace ? <td></td> : null}</tr>
        </tbody>
      </table></div>
      <p class="muted small">{!single ? 'Input diukur pada peringkat fungsi agensi (bukan setiap output), jadi indeks input dan produktiviti dipaparkan pada baris jumlah. ' : ''}Indeks output fungsi = Laspeyres berantai berwajaran kos seunit tahun sebelumnya. Input buruh: {yRaw?.labourMethod === 'pekerja' ? 'bilangan pekerja × kos seorang pekerja tahun asas' : yRaw?.labourMethod === 'jam' ? 'jam × kadar' : 'amaun ÷ deflator upah (bilangan pekerja belum diisi)'}.</p>
    </Section>
  );
}

function RawTables({ m, years, year, here }: { m: FunctionMeasure; years: number[]; year: number; here: string }) {
  const y = m.years[year];
  const lines = y?.lines ?? [];
  return (
    <Section title={`${m.functionName} — data mentah`} id={`raw-${m.functionId}`} actions={<a class="btn btn-sm" href={`${here}/jejak${qs(year)}&fungsi=${m.functionId}`}>Jejak pengiraan penuh →</a>}>
      <div class="tbl-wrap"><table>
        <caption>Kuantiti output</caption>
        <thead><tr><th scope="col">Output</th>{years.map((yy) => <th scope="col" class="n">{yy}</th>)}</tr></thead>
        <tbody>{m.outputs.map((o) => <tr><th scope="row">{o.name}<div class="muted small">{o.unit}</div></th>{years.map((yy) => { const r = m.years[yy]?.outputs.find((x) => x.outputId === o.id); return <td class="n">{r?.quantity ? num(r.quantity) : VALUE_STATUS_LABEL[r?.quantityStatus ?? 'tiada_rekod']}</td>; })}</tr>)}</tbody>
      </table></div>
      <div class="tbl-wrap"><table>
        <caption>Kewangan mengikut kod objek dan CFC — {year}</caption>
        <thead><tr><th scope="col">PTJ / Vot</th><th scope="col">Kod objek</th><th scope="col">Butiran</th><th scope="col">Komponen</th><th scope="col" class="n">Harga semasa</th><th scope="col" class="n">Harga {BASE}</th><th scope="col">Dalam input</th></tr></thead>
        <tbody>
          {lines.map((l) => <tr class={l.included ? '' : 'row-empty'}>
            <td>{l.ptjCode ?? '—'}<div class="muted small">{l.votCode}{l.fictional ? ' · rekaan' : ''}</div></td>
            <td class="mono">{l.kind === 'cfc' ? 'CFC' : (l.objectPath ?? [l.objectCode ?? '']).join(' › ')}</td>
            <td>{l.kind === 'cfc' ? String(l.detail?.keterangan ?? 'Penggunaan modal tetap') : l.objectName}{l.kind === 'baki_induk' ? <div class="muted small">Baki induk belum dipecahkan</div> : null}</td>
            <td>{l.kind === 'cfc' ? 'CFC' : (COMPONENT_LABEL[l.component] ?? l.component)}</td>
            <td class="n">{rm(l.nominal)}</td>
            <td class="n">{l.included ? rm(l.base) : '—'}</td>
            <td>{l.included ? 'Ya' : <span class="small">Tidak — {l.exclusionReason ?? 'di luar skop input'}</span>}</td>
          </tr>)}
          <tr class="row-total"><th scope="row" colspan={4}>Jumlah input fungsi</th><td class="n">{rm(y?.input.totalNominal)}</td><td class="n">{rm(y?.input.totalBase)}</td><td></td></tr>
        </tbody>
      </table></div>
      {lines.some((l) => l.fictional) ? <p class="muted small">◆ Kod PTJ/Vot bertanda “rekaan” ialah kod demonstrasi dan bukan kod peruntukan rasmi.</p> : null}
    </Section>
  );
}
