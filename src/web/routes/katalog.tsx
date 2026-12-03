/** @jsxImportSource hono/jsx */
// Ruang agensi: rujukan buku Anggaran Perbelanjaan Persekutuan 2024 — aktiviti, klasifikasi (fungsi / sokongan / program
// khusus / pindahan), perjawatan diluluskan dan KPI rujukan. Fungsi dan calon output ialah cadangan sistem untuk disahkan.
import type { Hono } from 'hono';
import { type Env, pageCtx, requireOrgAccess, currentAgencyId } from '../context.js';
import { Layout, Section, Empty, Crumbs, Badge } from '../ui.js';
import { num, rm } from '../format.js';
import { KATALOG } from '../../seed/katalog.js';

const KIND_LABEL: Record<string, string> = { perkhidmatan: 'Fungsi perkhidmatan', sokongan: 'Sokongan / pengurusan', program_khusus: 'Program khusus', pindahan: 'Pindahan (40000)' };
const KIND_TONE: Record<string, 'ok' | 'info' | 'neutral' | 'warn'> = { perkhidmatan: 'ok', sokongan: 'neutral', program_khusus: 'info', pindahan: 'warn' };
const KPI_LABEL: Record<string, string> = { kualiti: 'Calon penunjuk kualiti', keberhasilan: 'Keberhasilan (outcome)', kuantiti: 'Kuantiti', ekonomi: 'Ekonomi — bukan output', lain: 'Lain' };

export function mountKatalog(app: Hono<Env>) {
  app.get('/agensi/katalog', async (c) => {
    const orgId = currentAgencyId(c);
    const org = await requireOrgAccess(c, orgId, 'baca');
    const db = c.get('db');
    const items = await db.query(`SELECT i.*, f.name AS fn_name FROM catalogue_items i LEFT JOIN agency_functions f ON f.id = i.function_id WHERE i.org_id = $1 ORDER BY i.budget_code`, [orgId]);
    const kpis = await db.query(`SELECT * FROM kpi_references WHERE org_id = $1 ORDER BY level DESC, programme NULLS FIRST, text`, [orgId]);
    const counts = items.reduce((m: Record<string, number>, i: any) => { m[i.kind] = (m[i.kind] ?? 0) + 1; return m; }, {});
    const progs = [...new Set(items.map((i: any) => i.programme as string))];
    return c.html(
      <Layout ctx={pageCtx(c)} title="Rujukan buku Anggaran">
        <Crumbs items={[['Ruang agensi', '/agensi'], ['Rujukan buku Anggaran 2024', null]]} />
        <h1>Rujukan buku Anggaran Perbelanjaan Persekutuan 2024</h1>
        {!items.length ? <Empty>Agensi ini tidak dimuatkan daripada katalog buku Anggaran.</Empty> : <>
          <p>{org.vot_code} · {org.name}{org.controlling_officer ? ` · Pegawai Pengawal: ${org.controlling_officer}` : ''}{org.approved_posts != null ? ` · Perjawatan diluluskan 2024: ${num(String(org.approved_posts))}` : ''}</p>
          <div class="callout"><p><strong>Cara guna.</strong> Aktiviti perkhidmatan telah dicadangkan sebagai fungsi, dengan kod COFOG dan calon output (status “Cadangan sistem”). Semak setiap cadangan: ubah nama, unit dan titik siap; tolak yang tidak sesuai; tambah output lain. Kemudian sahkan dan hantar kepada MPC.</p>
            <p class="small">Aktiviti sokongan, program khusus dan pindahan tidak dijadikan fungsi: kosnya dipetakan kepada fungsi perkhidmatan (sokongan, program khusus) atau berada di luar input (pindahan 40000). KPI dalam buku kebanyakannya keberhasilan (peratus); yang bercirikan masa atau pematuhan piagam boleh digunakan dalam slot data kualiti. Sumber: <a href={KATALOG.url} target="_blank" rel="noopener noreferrer">{KATALOG.source}</a>.</p></div>
          <p class="small">{Object.entries(counts).map(([k, n]) => <span class="mr"><Badge tone={KIND_TONE[k]}>{KIND_LABEL[k]}</Badge> {n} </span>)}</p>
          {progs.map((p) => (
            <Section title={p} id={`p-${items.find((i: any) => i.programme === p)!.budget_code}`}>
              <div class="tbl-wrap"><table>
                <thead><tr><th>Butiran</th><th>Aktiviti</th><th>Klasifikasi</th><th>COFOG</th><th class="num">Peruntukan 2024</th><th class="num">Perjawatan</th></tr></thead>
                <tbody>{items.filter((i: any) => i.programme === p).map((i: any) => (
                  <tr><td class="mono">{i.budget_code}</td>
                    <th scope="row">{i.function_id ? <a href={`/agensi/fungsi/${i.function_id}`}>{i.name}</a> : i.name}
                      {i.fungsi ? <details><summary class="small">Fungsi (buku, ms. {i.source_page ?? '—'})</summary><p class="small">{i.fungsi}</p></details> : null}</th>
                    <td><Badge tone={KIND_TONE[i.kind]}>{KIND_LABEL[i.kind]}</Badge><div class="small muted">{i.reason}</div></td>
                    <td class="small">{i.cofog_code}<div class="muted">{i.cofog_reason}</div></td>
                    <td class="num">{i.alloc_2024 != null ? rm(String(i.alloc_2024)) : '—'}</td>
                    <td class="num">{i.posts_2024 != null ? num(String(i.posts_2024)) : '—'}</td></tr>
                ))}</tbody>
              </table></div>
            </Section>
          ))}
          <Section title="KPI dalam buku Anggaran (rujukan)" id="kpi">
            {!kpis.length ? <Empty>Tiada KPI.</Empty> : <div class="tbl-wrap"><table>
              <thead><tr><th>Penunjuk</th><th>Peringkat</th><th>Klasifikasi</th><th class="num">2022 sebenar</th><th class="num">2024 sasaran</th></tr></thead>
              <tbody>{kpis.map((k: any) => <tr><th scope="row">{k.text}<div class="small muted">{k.outcome ? `Outcome: ${k.outcome}` : ''} · ms. {k.source_page ?? '—'}</div></th>
                <td class="small">{k.level === 'kementerian' ? 'Kementerian' : `Program: ${k.programme ?? ''}`}</td>
                <td class="small"><strong>{KPI_LABEL[k.kind]}</strong><div class="muted">{k.note}</div></td>
                <td class="num">{k.v2022}</td><td class="num">{k.t2024}</td></tr>)}</tbody>
            </table></div>}
          </Section>
        </>}
      </Layout>,
    );
  });
}
