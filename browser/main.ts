// Cangkerang pelayar MyProduktiviti: menjalankan aplikasi Hono yang sama dengan PostgreSQL (PGlite/WASM) di dalam halaman.
// Pautan dan borang dipintas dan dihantar terus kepada app.fetch() — tiada pelayan, tiada data keluar dari pelayar.
import { PGlite } from '@electric-sql/pglite';
import { wrapPglite, setDb } from '../src/db/index';
import { migrate } from '../src/db/migrate';
import { seedAll } from '../src/seed/index';
import { loadCatalogue } from '../src/seed/katalog';
import { createApp } from '../src/web/app';
import { VFS } from './generated/vfs';

const ORIGIN = 'https://prototaip.myproduktiviti';
const IDB = 'idb://myproduktiviti-prototaip-v1';
let app: ReturnType<typeof createApp>;
let pgl: PGlite;
let storageMode = 'memori';
let current = '/';
const jar = new Map<string, string>();

const $ = (s: string) => document.querySelector(s) as HTMLElement | null;
const status = (t: string) => { const el = $('#muat-status'); if (el) el.textContent = t; };

function loadJar() { try { const s = sessionStorage.getItem('mp-jar'); if (s) for (const [k, v] of JSON.parse(s)) jar.set(k, v); } catch { /* tiada storan */ } }
function saveJar() { try { sessionStorage.setItem('mp-jar', JSON.stringify([...jar])); } catch { /* tiada storan */ } }
function storeCookies(res: Response) {
  const raw = res.headers.get('x-set-cookie'); if (!raw) return;
  for (const c of raw.split(',')) {
    const [kv, ...attrs] = c.trim().split(';'); const i = kv.indexOf('='); if (i < 1) continue;
    const k = kv.slice(0, i).trim(); const v = kv.slice(i + 1).trim();
    if (!v || attrs.some((a) => /max-age=0/i.test(a))) jar.delete(k); else jar.set(k, v);
  }
  saveJar();
}

async function request(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers); headers.set('x-cookie', [...jar].map(([k, v]) => `${k}=${v}`).join('; '));
  const res = await app.fetch(new Request(ORIGIN + path, { ...init, headers }));
  storeCookies(res);
  return res;
}

let downloadsP: Promise<any> | null = null;
function downloads(): Promise<any> {
  if (!downloadsP) downloadsP = Promise.race([(window as any).claude?.use?.('downloads') ?? Promise.resolve(null), new Promise((r) => setTimeout(() => r(null), 4000))]).catch(() => null);
  return downloadsP;
}

function panel(html: string) {
  document.querySelector('.shell-panel')?.remove();
  const d = document.createElement('div'); d.className = 'shell-panel'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', 'Fail'); d.innerHTML = html;
  document.body.appendChild(d);
  d.querySelector<HTMLButtonElement>('[data-tutup]')?.addEventListener('click', () => d.remove());
  d.querySelector<HTMLButtonElement>('[data-salin]')?.addEventListener('click', async (e) => {
    const ta = d.querySelector('textarea')!; try { await navigator.clipboard.writeText(ta.value); (e.target as HTMLElement).textContent = 'Disalin ✓'; } catch { ta.select(); }
  });
  (d.querySelector('button') as HTMLElement | null)?.focus();
}
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

async function handleFile(res: Response, path: string) {
  const cd = res.headers.get('content-disposition') ?? '';
  const filename = decodeURIComponent(cd.match(/filename="?([^";]+)"?/)?.[1] ?? path.split('/').pop()!.split('?')[0]);
  const blob = await res.blob();
  const dl = await downloads();
  if (dl) { try { await dl.save({ filename, data: blob }); return; } catch { /* ditolak — papar panel */ } }
  const ct = res.headers.get('content-type') ?? '';
  if (/text|csv|json/.test(ct)) {
    const text = (await blob.text()).replace(/^﻿/, '');
    panel(`<h2>${esc(filename)}</h2><p class="small muted">Muat turun tidak tersedia dalam paparan ini. Salin kandungan di bawah.</p><textarea readonly>${esc(text)}</textarea><div class="actions"><button class="btn btn-primary" data-salin>Salin</button><button class="btn" data-tutup>Tutup</button></div>`);
  } else {
    panel(`<h2>${esc(filename)}</h2><p>Fail binari (${Math.round(blob.size / 1024)} KB) tidak boleh dimuat turun dalam paparan ini.</p><div class="actions"><button class="btn" data-tutup>Tutup</button></div>`);
  }
}

function render(html: string, path: string) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  document.title = doc.title || 'MyProduktiviti';
  document.body.innerHTML = doc.body.innerHTML;
  const frag = path.split('#')[1];
  const target = frag ? document.getElementById(frag) : null;
  if (target) target.scrollIntoView(); else window.scrollTo(0, 0);
  ($('#kandungan') as HTMLElement | null)?.focus({ preventScroll: !!target });
}

async function navigate(path: string, init?: RequestInit, push = true) {
  if (path.startsWith('/__shell/tetap-semula')) return resetView();
  let res = await request(path.split('#')[0], init);
  let hops = 0; let finalPath = path;
  while (res.status >= 300 && res.status < 400 && res.headers.get('location') && hops++ < 6) {
    finalPath = res.headers.get('location')!.replace(ORIGIN, '');
    res = await request(finalPath.split('#')[0]);
  }
  const ct = res.headers.get('content-type') ?? '';
  if (!ct.includes('text/html')) return handleFile(res, finalPath);
  render(await res.text(), finalPath);
  if (push && finalPath !== current) { try { history.pushState({ p: finalPath }, ''); } catch { /* bingkai tidak membenarkan */ } }
  current = finalPath;
}

function resetView() {
  document.body.innerHTML = `<main id="kandungan" tabindex="-1" style="max-width:560px;margin:3rem auto;padding:1rem"><h1>Tetap semula prototaip</h1>
    <p>Semua data dalam prototaip ini (agensi yang dijemput, rekod, kelulusan) akan dipadam dan demo Agensi XYZ dimuatkan semula. Data hanya wujud dalam pelayar ini.</p>
    <div class="actions"><button class="btn btn-primary" id="ya-tetap">Ya, tetap semula</button><button class="btn" id="batal-tetap">Batal</button></div><p id="tetap-status" class="muted" role="status"></p></main>`;
  $('#batal-tetap')!.addEventListener('click', () => navigate(current, undefined, false));
  $('#ya-tetap')!.addEventListener('click', async () => {
    $('#tetap-status')!.textContent = 'Memadam dan memuatkan semula data demo…';
    await pgl.exec('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    const db = wrapPglite(pgl); setDb(db);
    await migrate(db); await seedAll(db); await loadCatalogue(db);
    app = createApp(db); jar.clear(); saveJar();
    await navigate('/');
  });
}

function bindEvents() {
  document.addEventListener('click', (e) => {
    const a = (e.target as HTMLElement).closest('a');
    if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey) return;
    const href = a.getAttribute('href') ?? '';
    if (href.startsWith('#')) {
      e.preventDefault();
      const el = document.getElementById(href.slice(1));
      if (el) { el.scrollIntoView(); if (el.tabIndex >= 0 || el.id === 'kandungan') el.focus({ preventScroll: true }); }
      return;
    }
    if (href.startsWith('/') && !href.startsWith('//')) { e.preventDefault(); navigate(href).catch(showError); }
  });
  document.addEventListener('submit', (e) => {
    const form = e.target as HTMLFormElement; e.preventDefault();
    const submitter = (e as SubmitEvent).submitter as HTMLButtonElement | null;
    let fd: FormData;
    try { fd = new FormData(form, submitter); } catch { fd = new FormData(form); if (submitter?.name) fd.append(submitter.name, submitter.value); }
    const action = form.getAttribute('action') || current.split('?')[0];
    const method = (form.getAttribute('method') || 'get').toLowerCase();
    if (method === 'get') {
      const qs = new URLSearchParams(); for (const [k, v] of fd) if (typeof v === 'string' && k !== '_csrf') qs.append(k, v);
      navigate(`${action}?${qs}`).catch(showError);
    } else if ((form.getAttribute('enctype') || '').includes('multipart')) {
      navigate(action, { method: 'POST', body: fd }).catch(showError);
    } else {
      const body = new URLSearchParams(); for (const [k, v] of fd) if (typeof v === 'string') body.append(k, v);
      navigate(action, { method: 'POST', body, headers: { 'content-type': 'application/x-www-form-urlencoded' } }).catch(showError);
    }
  }, true);
  window.addEventListener('popstate', (e) => { const p = (e.state && e.state.p) || '/'; navigate(p, undefined, false).catch(showError); });
}

function showError(err: any) {
  console.error(err);
  panel(`<h2>Ralat</h2><p>${esc(String(err?.message ?? err))}</p><div class="actions"><button class="btn" data-tutup>Tutup</button></div>`);
}

/** Fail sistem PostgreSQL dihantar sebagai teks gzip+base64 (jenis fail yang boleh disajikan); nyahkod di sini. */
async function decodeBundle(b64: string): Promise<Blob> {
  const bin = atob(b64.trim()); const bytes = new Uint8Array(bin.length);
  for (let k = 0; k < bin.length; k++) bytes[k] = bin.charCodeAt(k);
  if (typeof DecompressionStream === 'undefined') throw new Error('Pelayar ini tidak menyokong DecompressionStream (perlukan Chrome 80+, Safari 16.4+ atau Firefox 113+).');
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).blob();
}

const NAMED: Record<string, string> = { demo: '/demo', klinik: '/ujian/klinik', 'log-masuk': '/log-masuk', akaun: '/dev/akaun' };

async function boot() {
  const css = document.createElement('style'); css.textContent = VFS['/app/public/app.css'].text!; document.head.appendChild(css);
  loadJar();
  downloads();
  status('Memuat turun enjin pangkalan data PostgreSQL (≈15 MB, sekali sahaja)…');
  const [w, i, f] = await Promise.all(['./pglite.wasm', './initdb.wasm', './pglite-data.gz.b64.txt'].map((u) => fetch(u).then((r) => { if (!r.ok) throw new Error(`Gagal memuat ${u} (${r.status})`); return r; })));
  status('Menyediakan PostgreSQL dalam pelayar…');
  const [pgliteWasmModule, initdbWasmModule, fsBundle] = await Promise.all([w.arrayBuffer().then((b) => WebAssembly.compile(b)), i.arrayBuffer().then((b) => WebAssembly.compile(b)), f.text().then(decodeBundle)]);
  const opts = { pgliteWasmModule, initdbWasmModule, fsBundle, relaxedDurability: true };
  try {
    pgl = new PGlite(IDB, opts); await pgl.waitReady; storageMode = 'pelayar';
  } catch (e) {
    console.warn('[prototaip] IndexedDB tidak tersedia, guna memori:', e);
    pgl = new PGlite(opts); await pgl.waitReady; storageMode = 'memori';
  }
  const db = wrapPglite(pgl); setDb(db);
  status('Menjalankan migrasi skema…'); await migrate(db);
  status('Memuatkan data rujukan dan demo Agensi XYZ (larian pertama mengambil masa)…'); await seedAll(db);
  status('Memuatkan katalog agensi daripada buku Anggaran 2024…'); await loadCatalogue(db);
  app = createApp(db);
  bindEvents();
  const start = NAMED[location.hash.slice(1)] ?? '/';
  try { history.replaceState({ p: start }, ''); } catch { /* abaikan */ }
  await navigate(start, undefined, false);
  console.info('[prototaip] storan:', storageMode);
  if (storageMode === 'memori') console.info('Storan pelayar tidak tersedia: data prototaip hilang apabila halaman dimuat semula.');
}

boot().catch((e) => {
  console.error(e);
  const el = $('#muat'); if (!el) return;
  el.innerHTML = `<h1>Prototaip tidak dapat dimuatkan pada peranti ini</h1><p>${esc(String(e?.message ?? e))}</p>
    <p>Pelayar ini mungkin tidak menyokong WebAssembly yang diperlukan oleh PostgreSQL dalam pelayar. Cuba pelayar desktop terkini, atau buka <a href="./statik/index.html">pratonton statik demonstrasi</a> (baca sahaja).</p>`;
});
