// API JSON (v1). Akses dikuatkuasakan pada pelayan dengan peraturan yang sama seperti skrin.
import type { Hono } from 'hono';
import { type Env, requireOrgAccess, requireUser, isMpc, str, actor } from '../context.js';
import { AppError } from '../../db/index.js';
import { computeLiveScope, computeOfficialScope } from '../../services/measures.js';
import { saveQuantity } from '../../services/definitions.js';
import { d } from '../../engine/decimal.js';

const r2 = (x: string | null | undefined) => (x ? d(x).toFixed(2) : null);

export function mountApi(app: Hono<Env>) {
  // Ringkasan ruang demo/ujian (awam, baca sahaja)
  app.get('/api/v1/ruang/:ruang/ringkasan', async (c) => {
    const space = c.req.param('ruang');
    if (!['demo', 'ujian'].includes(space)) throw new AppError(404, 'Ruang tidak dijumpai.');
    const ids = (await c.get('db').query(`SELECT id FROM organisations WHERE space = $1 AND demo_set IS NULL`, [space])).map((r: any) => r.id);
    const s = await computeLiveScope(c.get('db'), ids);
    return c.json({
      label: space === 'demo' ? 'Data demonstrasi — Agensi XYZ' : 'Ruang ujian — senario klinik',
      agensi_unik: s.aggregate.uniqueAgencies, fungsi: s.aggregate.functionUnits, output: s.aggregate.outputs,
      tahun: Object.fromEntries(s.years.map((y) => { const a = s.aggregate.years[y]; return [y, { indeks_output: r2(a.outputIndex), indeks_input: r2(a.inputIndex), indeks_produktiviti: r2(a.productivityIndex), liputan: a.coverage }]; })),
      fungsi_cofog: s.measures.map((m) => ({ cofog: m.cofogCode, fungsi: m.functionName, jenis: m.measureKind, indeks_produktiviti: Object.fromEntries(s.years.map((y) => [y, r2(m.years[y].productivityIndex)])) })),
    });
  });

  // Ukuran agensi (rasmi: hanya ahli agensi atau MPC)
  app.get('/api/v1/agensi/:orgId/ukuran', async (c) => {
    const org = await requireOrgAccess(c, c.req.param('orgId'), 'baca');
    const mode = c.req.query('mod') === 'rasmi' ? 'rasmi' : 'draf';
    const s = mode === 'rasmi' || (org.space === 'rasmi' && isMpc(c.get('user')) && c.req.query('mod') !== 'draf') ? await computeOfficialScope(c.get('db'), [org.id]) : await computeLiveScope(c.get('db'), [org.id]);
    return c.json({ agensi: org.name, ruang: org.space, mod: mode, tahun: s.years, fungsi: s.measures.map((m) => ({ id: m.functionId, nama: m.functionName, cofog: m.cofogCode, tahun: Object.fromEntries(s.years.map((y) => [y, { status: m.years[y]?.status, indeks_output: r2(m.years[y]?.outputIndex), indeks_input: r2(m.years[y]?.inputIndex), indeks_produktiviti: r2(m.years[y]?.productivityIndex) }])) })) });
  });

  // Kemas kini kuantiti melalui API (tertakluk kepada kunci, CSRF dan akses tulis)
  app.post('/api/v1/agensi/:orgId/kuantiti', async (c) => {
    requireUser(c);
    const org = await requireOrgAccess(c, c.req.param('orgId'), 'tulis');
    const out = await c.get('db').one(`SELECT id FROM outputs WHERE id = $1 AND org_id = $2`, [str(c, 'output_id'), org.id]);
    if (!out) throw new AppError(404, 'Output tidak dijumpai.');
    const id = await saveQuantity(c.get('db'), actor(c), org.id, out.id, Number(str(c, 'year')), str(c, 'value_status') || 'nilai', str(c, 'value'), str(c, 'source'));
    return c.json({ ok: true, id });
  });
}
