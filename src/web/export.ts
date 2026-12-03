// Eksport pratonton statik demonstrasi (HTML + CSS + CSV) yang boleh dibuka tanpa pelayan.
// Semua halaman dijana oleh aplikasi sebenar daripada rekod sumber; borang dan log masuk dinyahaktifkan.
import fs from 'node:fs';
import path from 'node:path';
import type { Db } from '../db/index.js';
import { createApp } from './app.js';

const slug = (u: string) => {
  const s = u.replace(/^\//, '').replace(/[?&=]/g, '_').replace(/[^A-Za-z0-9_.-]+/g, '-').replace(/asas_2022/g, '').replace(/_+$/g, '');
  return (s || 'index') + (u.endsWith('.csv') ? '' : '.html');
};

export async function exportDemo(db: Db, dir: string) {
  const app = createApp(db);
  const out = path.resolve(dir);
  fs.mkdirSync(out, { recursive: true });
  const queue: string[] = [];
  const seen = new Set<string>();
  const norm = (u: string) => u.replace(/&amp;/g, '&').replace(/&asas=2022/, '').replace(/\?asas=2022&/, '?');
  for (const y of [2022, 2023]) { queue.push(`/demo?tahun=${y}`, `/ujian/klinik?tahun=${y}`); }
  const allowed = (u: string) => (u.startsWith('/demo') || u.startsWith('/ujian/klinik')) && !u.includes('#');
  const pages = new Map<string, string>();
  while (queue.length) {
    const u = queue.shift()!;
    if (seen.has(u)) continue; seen.add(u);
    const res = await app.request(u);
    if (res.status !== 200) continue;
    const text = await res.text();
    pages.set(u, text);
    if (u.endsWith('.csv') || u.includes('eksport.csv')) continue;
    for (const m of text.matchAll(/href="([^"]+)"/g)) {
      const t = norm(m[1]);
      if (allowed(t) && !seen.has(t)) queue.push(t);
    }
  }
  const files = new Map([...pages.keys()].map((u) => [u, u === '/demo?tahun=2023' ? 'index.html' : u.includes('eksport.csv') ? `eksport-${u.includes('ujian') ? 'ujian' : 'demo'}-${u.match(/tahun=(\d+)/)?.[1] ?? ''}.csv` : slug(u)]));
  for (const [u, html] of pages) {
    const f = files.get(u)!;
    if (f.endsWith('.csv')) { fs.writeFileSync(path.join(out, f), html); continue; }
    let h = html.replace(/href="([^"]+)"/g, (_m, href) => {
      if (href === '/static/app.css') return 'href="app.css"';
      const t = norm(href);
      if (files.has(t)) return `href="${files.get(t)}"`;
      if (href.startsWith('#')) return `href="${href}"`;
      return 'href="#" aria-disabled="true" title="Tidak tersedia dalam pratonton statik"';
    });
    // Pemilih tahun -> pautan statik
    h = h.replace(/<form method="get" action="([^"]+)" class="yearpicker">[\s\S]*?<\/form>/g, (_m, action) => {
      const links = [2022, 2023].map((y) => { const t = `${action}?tahun=${y}`; return files.has(t) ? `<a class="btn btn-sm" href="${files.get(t)}">${y}</a>` : ''; }).join(' ');
      return `<div class="yearpicker"><span class="label">Tahun pelaporan</span> ${links} <span class="muted">Tahun asas: 2022 = 100</span></div>`;
    });
    h = h.replace(/<form method="post"[\s\S]*?<\/form>/g, '');
    h = h.replace('<main id="kandungan" tabindex="-1">', '<main id="kandungan" tabindex="-1"><div class="flash flash-info" role="note">ℹ Pratonton statik demonstrasi — dijana daripada aplikasi MyProduktiviti. Borang, log masuk dan ruang operasi tidak aktif dalam pratonton ini.</div>');
    fs.writeFileSync(path.join(out, f), h);
  }
  fs.copyFileSync(path.resolve('public/app.css'), path.join(out, 'app.css'));
  return out;
}
