/** @jsxImportSource hono/jsx */
// Komponen paparan dikongsi. Teks dalam Bahasa Melayu; status sentiasa disertai teks dan simbol (bukan warna sahaja).
import type { Child, FC } from 'hono/jsx';
import fs from 'node:fs';
import path from 'node:path';
import { raw } from 'hono/html';
import { config } from '../config.js';

export interface ViewUser { id: string; name: string; email: string; role: string; orgs: { id: string; name: string; code: string; role: string }[]; deptAdmin?: boolean }
export interface PageCtx { user: ViewUser | null; csrf: string; path: string; flash?: { kind: 'ok' | 'ralat' | 'info'; text: string } | null; devLogin: boolean; outbox: boolean }

const brandFile = (stem: string) => ['svg', 'png'].map((ext) => path.resolve('public/brand', `${stem}.${ext}`)).find((f) => fs.existsSync(f));
const logoFile = brandFile('logo-mpc');
const jataFile = brandFile('jata-negara');

const ROLE_LABEL: Record<string, string> = { mpc_admin: 'Pentadbir MPC (pentadbir super)', mpc_approver: 'Pelulus MPC', agency_officer: 'Pegawai Agensi', public: 'Orang awam' };
export const roleLabel = (r: string) => ROLE_LABEL[r] ?? r;

/** Logo MPC dan Jata Negara: fail rasmi dalam public/brand/ (logo-mpc.svg|png, jata-negara.svg|png); jika tiada, tempat letak berlabel. */
/** Dalam prototaip pelayar, imej dibenam sebagai data URI (tiada pelayan fail statik). */
const brandSrc = (file: string) => config.sandbox
  ? `data:${file.endsWith('.svg') ? 'image/svg+xml' : 'image/png'};base64,${(fs.readFileSync(file) as any).toString('base64')}`
  : `/static/brand/${path.basename(file)}`;
export const LogoMpc: FC<{ big?: boolean }> = ({ big }) => logoFile
  ? <img src={brandSrc(logoFile)} alt="Logo Perbadanan Produktiviti Malaysia (MPC)" class={big ? 'brand-logo brand-logo-big' : 'brand-logo'} />
  : <span class={big ? 'brand-ph brand-ph-mpc brand-ph-big' : 'brand-ph brand-ph-mpc'} role="img" aria-label="Tempat logo MPC (fail rasmi belum dibekalkan)">LOGO MPC</span>;
export const Jata: FC<{ big?: boolean }> = ({ big }) => jataFile
  ? <img src={brandSrc(jataFile)} alt="Jata Negara Malaysia" class={big ? 'brand-jata brand-jata-big' : 'brand-jata'} />
  : <span class={big ? 'brand-ph brand-ph-jata brand-ph-big' : 'brand-ph brand-ph-jata'} role="img" aria-label="Tempat Jata Negara (fail rasmi belum dibekalkan)">JATA NEGARA</span>;

const isMpcUser = (u: ViewUser | null) => !!u && (u.role === 'mpc_admin' || u.role === 'mpc_approver');

const Head: FC<{ title: string }> = ({ title }) => (
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="referrer" content="no-referrer" />
    <title>{title} · MyProduktiviti</title>
    <link rel="stylesheet" href="/static/app.css" />
  </head>
);

const Flash: FC<{ ctx: PageCtx }> = ({ ctx }) => ctx.flash
  ? <div class={`flash flash-${ctx.flash.kind}`} role={ctx.flash.kind === 'ralat' ? 'alert' : 'status'}>{ctx.flash.kind === 'ok' ? '✓ ' : ctx.flash.kind === 'ralat' ? '✕ ' : 'ℹ '}{ctx.flash.text}</div>
  : null;

const SandboxBanner = () => config.sandbox ? <div class="sandbox-banner" role="note">Prototaip dalam pelayar · data disimpan dalam pelayar anda sahaja dan tidak dihantar ke mana-mana · <a href="/__shell/tetap-semula">Tetap semula</a></div> : null;

export const Layout: FC<{ ctx: PageCtx; title: string; demo?: string | null; children?: Child }> = ({ ctx, title, demo, children }) => {
  const u = ctx.user;
  const nav: [string, string][] = [['/dashboard', 'Nasional'], ['/dashboard/fungsi', 'Mengikut fungsi']];
  if (u?.role === 'agency_officer' && u.orgs.length) nav.push(['/agensi', 'Ruang agensi'], ['/laporan', 'Laporan rasmi']);
  if (isMpcUser(u)) nav.push(['/mpc', 'Ruang MPC'], ['/laporan', 'Laporan rasmi']);
  if (u?.role === 'mpc_admin') nav.push(['/mpc/jemputan', 'Jemputan'], ['/mpc/akses', 'Akses data mentah']);
  if (ctx.outbox && u && isMpcUser(u)) nav.push(['/dev/peti-keluar', 'Peti keluar setempat']);
  const current = (href: string) => href === '/dashboard' ? ctx.path === '/dashboard' : (ctx.path === href || ctx.path.startsWith(href + '/'));
  return (
    <html lang="ms">
      <Head title={title} />
      <body>
        <a class="skip" href="#kandungan">Langkau ke kandungan</a>
        <header class="topbar">
          <div class="brand">
            <a href="/" class="brand-link" aria-label="MyProduktiviti — laman utama">
              <span class="brand-text">
                <strong>MyProduktiviti</strong>
                <span>Sistem Pengukuran Produktiviti Perkhidmatan Awam Malaysia</span>
                <span class="org">{config.sandbox ? 'Prototaip — pratonton dalam pelayar (bukan sistem rasmi)' : 'Perbadanan Produktiviti Malaysia (MPC)'}</span>
              </span>
            </a>
          </div>
          <div class="brand-centre"><Jata /></div>
          <div class="brand-right"><LogoMpc /></div>
        </header>
        <nav class="mainnav" aria-label="Navigasi utama">
          <ul>{nav.map(([href, label]) => <li><a href={href} aria-current={current(href) ? 'page' : undefined}>{label}</a></li>)}</ul>
          <div class="nav-right">
            <a class="btn btn-sm btn-nav" href="/metodologi" aria-current={ctx.path === '/metodologi' ? 'page' : undefined}>Rujukan metodologi</a>
            {u ? (
              <form method="post" action="/log-keluar" class="inline who">
                <input type="hidden" name="_csrf" value={ctx.csrf} />
                <span class="who-name"><strong>{u.name}</strong><span>{u.role === 'agency_officer' && u.deptAdmin ? 'Pentadbir agensi' : roleLabel(u.role)}</span></span>
                <button class="btn btn-sm btn-nav" type="submit">Log keluar</button>
              </form>
            ) : <a class="btn btn-sm btn-nav" href="/log-masuk">Log masuk</a>}
          </div>
        </nav>
        <SandboxBanner />
        {demo ? <div class="demo-banner" role="note"><span aria-hidden="true">◆</span> {demo}</div> : null}
        <main id="kandungan" tabindex={-1}>
          <Flash ctx={ctx} />
          {children}
        </main>
        <footer class="foot">
          <p>MyProduktiviti{config.sandbox ? ' · Prototaip' : ' · Perbadanan Produktiviti Malaysia (MPC)'} · Mata wang RM · Masa dipaparkan dalam zon Asia/Kuala_Lumpur · <a href="/metodologi">Rujukan metodologi</a></p>
        </footer>
      </body>
    </html>
  );
};

/** Susun atur halaman log masuk dan pendaftaran: logo MPC dan Jata Negara di tengah, tanpa navigasi. */
export const AuthLayout: FC<{ ctx: PageCtx; title: string; children?: Child }> = ({ ctx, title, children }) => (
  <html lang="ms">
    <Head title={title} />
    <body class="auth-body">
      <a class="skip" href="#kandungan">Langkau ke kandungan</a>
      <SandboxBanner />
      <header class="topbar auth-top">
        <div></div>
        <div class="brand-centre"><Jata big /></div>
        <div class="brand-right"><LogoMpc big /></div>
      </header>
      <main id="kandungan" tabindex={-1} class="auth-main">
        <div class="auth-wrap">
          <div class="auth-title">
            <h1>MyProduktiviti</h1>
            <p>Sistem Pengukuran Produktiviti Perkhidmatan Awam Malaysia</p>
            <p class="auth-org">{config.sandbox ? 'Prototaip — bukan sistem rasmi' : 'Perbadanan Produktiviti Malaysia (MPC)'}</p>
          </div>
          <Flash ctx={ctx} />
          <div class="auth-card">{children}</div>
        </div>
      </main>
      <footer class="foot"><p>MyProduktiviti · Perbadanan Produktiviti Malaysia (MPC) · <a href="/metodologi">Rujukan metodologi</a></p></footer>
    </body>
  </html>
);

export const Csrf: FC<{ ctx: PageCtx }> = ({ ctx }) => <input type="hidden" name="_csrf" value={ctx.csrf} />;

type Tone = 'ok' | 'warn' | 'bad' | 'info' | 'lock' | 'neutral' | 'demo';
const TONE_ICON: Record<Tone, string> = { ok: '✓', warn: '◐', bad: '✕', info: 'ℹ', lock: '🔒', neutral: '•', demo: '◆' };
export const Badge: FC<{ tone?: Tone; children?: Child; title?: string }> = ({ tone = 'neutral', children, title }) => (
  <span class={`badge badge-${tone}`} title={title}><span aria-hidden="true">{TONE_ICON[tone]}</span> {children}</span>
);

export const statusTone = (s: string): Tone => {
  if (['lengkap', 'diluluskan', 'disokong', 'disahkan_agensi', 'diterima', 'berjaya', 'berkuat_kuasa'].includes(s)) return 'ok';
  if (['ditolak', 'gagal', 'rekonsiliasi_gagal', 'penyebut_sifar', 'dibatalkan', 'luput'].includes(s)) return 'bad';
  if (['semakan_mpc', 'semakan_agensi', 'cadangan_sistem', 'menunggu', 'aktif'].includes(s)) return 'info';
  return 'warn';
};

export const Kpi: FC<{ label: string; value: string; sub?: string; hint?: string }> = ({ label, value, sub, hint }) => (
  <div class="kpi" role="group" aria-label={label}>
    <div class="kpi-label">{label}</div>
    <div class="kpi-value">{value}</div>
    {sub ? <div class="kpi-sub">{sub}</div> : null}
    {hint ? <div class="kpi-hint">{hint}</div> : null}
  </div>
);

export const Crumbs: FC<{ items: [string, string | null][] }> = ({ items }) => (
  <nav aria-label="Laluan" class="crumbs">
    <ol>{items.map(([label, href], i) => <li>{href && i < items.length - 1 ? <a href={href}>{label}</a> : <span aria-current="page">{label}</span>}</li>)}</ol>
  </nav>
);

export const Section: FC<{ title: string; id?: string; children?: Child; actions?: Child }> = ({ title, id, children, actions }) => (
  <section class="card" aria-labelledby={id}>
    <div class="card-head"><h2 id={id}>{title}</h2>{actions ? <div class="card-actions">{actions}</div> : null}</div>
    {children}
  </section>
);

export const Field: FC<{ label: string; name: string; value?: string | number | null; type?: string; required?: boolean; hint?: string; textarea?: boolean; step?: string; min?: string; readonly?: boolean; placeholder?: string; inputmode?: string }> =
  ({ label, name, value, type = 'text', required, hint, textarea, step, min, readonly, placeholder, inputmode }) => {
    const id = `f-${name}`;
    return (
      <div class="field">
        <label for={id}>{label}{required ? <span class="req" aria-hidden="true"> *</span> : null}</label>
        {textarea
          ? <textarea id={id} name={name} required={required} rows={3} readonly={readonly} aria-describedby={hint ? `${id}-h` : undefined} placeholder={placeholder}>{value ?? ''}</textarea>
          : <input id={id} name={name} type={type} value={value ?? ''} required={required} step={step} min={min} readonly={readonly} aria-describedby={hint ? `${id}-h` : undefined} placeholder={placeholder} inputmode={inputmode as any} />}
        {hint ? <div class="hint" id={`${id}-h`}>{hint}</div> : null}
      </div>
    );
  };

export const Select: FC<{ label: string; name: string; value?: string | null; options: [string, string][]; required?: boolean; hint?: string; id?: string }> = ({ label, name, value, options, required, hint, id }) => {
  const fid = id ?? `f-${name}`;
  return (
    <div class="field">
      <label for={fid}>{label}{required ? <span class="req" aria-hidden="true"> *</span> : null}</label>
      <select id={fid} name={name} required={required}>{options.map(([v, l]) => <option value={v} selected={v === (value ?? '')}>{l}</option>)}</select>
      {hint ? <div class="hint">{hint}</div> : null}
    </div>
  );
};

export const Empty: FC<{ children?: Child }> = ({ children }) => <div class="empty" role="status"><span aria-hidden="true">○</span> {children}</div>;

/** Carta trend SVG ringkas dengan jadual alternatif (boleh dibaca tanpa carta). */
export const TrendChart: FC<{ series: { label: string; points: { year: number; value: number | null }[]; dash?: boolean }[]; caption: string }> = ({ series, caption }) => {
  const W = 600, H = 210, P = 36, PR = 96;
  const years = [...new Set(series.flatMap((s) => s.points.map((p) => p.year)))].sort();
  const vals = series.flatMap((s) => s.points.map((p) => p.value)).filter((v): v is number => v !== null);
  if (!vals.length || years.length < 1) return <Empty>Trend belum tersedia.</Empty>;
  const min = Math.min(95, Math.floor(Math.min(...vals) - 1)); const max = Math.max(105, Math.ceil(Math.max(...vals) + 1));
  const x = (yr: number) => years.length === 1 ? W / 2 : P + ((W - P - PR) * years.indexOf(yr)) / (years.length - 1);
  const y = (v: number) => H - P - ((H - 2 * P) * (v - min)) / (max - min);
  const colors = ['#231F20', '#C8141B', '#6B6B6B'];
  // Label hanya pada tahun terakhir, disusun supaya tidak bertindih
  const last = years[years.length - 1];
  const lab = series.map((s, i) => ({ i, label: s.label, v: s.points.find((p) => p.year === last)?.value ?? null })).filter((l) => l.v !== null) as { i: number; label: string; v: number }[];
  lab.sort((a, b) => b.v - a.v);
  const ly: number[] = []; lab.forEach((l, k) => { let yy = y(l.v) + 4; if (k > 0 && yy - ly[k - 1] < 14) yy = ly[k - 1] + 14; ly.push(yy); });
  return (
    <figure class="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={caption}>
        <line x1={P} y1={y(100)} x2={W - PR} y2={y(100)} class="axis-100" />
        <text x={4} y={y(100) + 4} class="axis-label">100</text>
        {years.map((yr) => <text x={x(yr)} y={H - 10} text-anchor="middle" class="axis-label">{yr}</text>)}
        {lab.map((l, k) => <text x={x(last) + 10} y={ly[k]} class="pt-label" fill={colors[l.i % 3]}>{l.v.toFixed(2)} {l.label.toLowerCase()}</text>)}
        {series.map((s, i) => {
          const pts = s.points.filter((p) => p.value !== null) as { year: number; value: number }[];
          return (
            <g>
              <polyline fill="none" stroke={colors[i % 3]} stroke-width="2.5" stroke-dasharray={i === 1 ? '6 4' : i === 2 ? '2 4' : undefined} points={pts.map((p) => `${x(p.year)},${y(p.value)}`).join(' ')} />
              {pts.map((p) => <circle cx={x(p.year)} cy={y(p.value)} r="4" fill={colors[i % 3]} />)}
            </g>
          );
        })}
      </svg>
      <figcaption>{caption} — {series.map((s, i) => <span class="legend"><span class={`legend-mark lm-${i}`} aria-hidden="true"></span>{s.label}</span>)}</figcaption>
    </figure>
  );
};

export const Formula: FC<{ children?: Child }> = ({ children }) => <div class="formula">{children}</div>;

export const json = (x: unknown) => raw(JSON.stringify(x));
