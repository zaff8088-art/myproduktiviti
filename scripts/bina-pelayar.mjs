// Bina prototaip dalam pelayar: aplikasi yang sama + PGlite (PostgreSQL WASM), tanpa pelayan.
// Penggunaan: node scripts/bina-pelayar.mjs   → browser-dist/
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const envLocal = {};
try {
  for (const ln of fs.readFileSync(path.join(process.cwd(), '.env'), 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(ln);
    if (m) envLocal[m[1]] = m[2].replace(/^"(.*)"$/, '$1');
  }
} catch { /* tiada .env: akaun bernama tidak dicipta dalam prototaip */ }

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const out = path.join(root, 'browser-dist');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

// 1. Sistem fail maya: migrasi, CSS, templat import
const vfs = {};
for (const f of fs.readdirSync(path.join(root, 'migrations')).filter((f) => f.endsWith('.sql'))) vfs[`/app/migrations/${f}`] = { text: fs.readFileSync(path.join(root, 'migrations', f), 'utf8') };
vfs['/app/public/app.css'] = { text: fs.readFileSync(path.join(root, 'public/app.css'), 'utf8') };
for (const f of fs.readdirSync(path.join(root, 'templates'))) {
  const p = path.join(root, 'templates', f);
  vfs[`/app/templates/${f}`] = f.endsWith('.csv') ? { text: fs.readFileSync(p, 'utf8') } : { b64: fs.readFileSync(p).toString('base64') };
}
// Logo rasmi (jika dibekalkan dalam public/brand/) dan dokumen metodologi teknikal
const brandDir = path.join(root, 'public/brand');
if (fs.existsSync(brandDir)) for (const f of fs.readdirSync(brandDir).filter((f) => /\.(svg|png)$/i.test(f))) vfs[`/app/public/brand/${f}`] = { b64: fs.readFileSync(path.join(brandDir, f)).toString('base64') };
vfs['/app/docs/FORMULA-DAN-ANDAIAN.md'] = { text: fs.readFileSync(path.join(root, 'docs/FORMULA-DAN-ANDAIAN.md'), 'utf8') };
fs.mkdirSync(path.join(root, 'browser/generated'), { recursive: true });
fs.writeFileSync(path.join(root, 'browser/generated/vfs.ts'), `// Dijana oleh scripts/bina-pelayar.mjs — jangan sunting\nexport const VFS: Record<string, { text?: string; b64?: string }> = ${JSON.stringify(vfs)};\n`);

// 2. Himpunan JavaScript
const shim = (f) => path.join(root, 'browser/shims', f);
const require_ = (m) => createRequire(path.join(root, 'package.json')).resolve(m);
await build({
  entryPoints: [path.join(root, 'browser/main.ts')],
  bundle: true, format: 'esm', platform: 'browser', target: 'es2022', minify: true, legalComments: 'none',
  outfile: path.join(out, 'app.js'),
  jsx: 'automatic', jsxImportSource: 'hono/jsx',
  // Padanan nama modul yang TEPAT (bukan awalan) kepada shim pelayar
  plugins: [{
    name: 'shim-tepat',
    setup(b) {
      const map = {
        'node:fs': shim('fs.ts'), fs: shim('fs.ts'), 'node:crypto': shim('crypto.ts'), 'node:url': shim('url.ts'), 'node:util': shim('util.ts'),
        'node:path': require_('path-browserify'), path: require_('path-browserify'), pg: shim('pg.ts'), nodemailer: shim('empty.ts'),
        'hono/cookie': shim('cookie.ts'), exceljs: require_('exceljs/dist/exceljs.min.js'), 'csv-parse/sync': require_('csv-parse/browser/esm/sync'),
      };
      b.onResolve({ filter: /.*/ }, (a) => (Object.hasOwn(map, a.path) ? { path: map[a.path] } : undefined));
    },
  }],
  inject: [shim('process.ts'), shim('buffer.ts')],
  define: {
    'process.env.NODE_ENV': '"production"', global: 'globalThis',
    // Akaun pentadbir sistem bernama: dibaca daripada .env setempat semasa binaan; tiada nilai dalam kod sumber.
    __SEED_SYS_EMEL__: JSON.stringify(envLocal.SEED_PENTADBIR_SISTEM_EMEL ?? ''),
    __SEED_SYS_NAMA__: JSON.stringify(envLocal.SEED_PENTADBIR_SISTEM_NAMA ?? ''),
    __SEED_SYS_HASH__: JSON.stringify(envLocal.SEED_PENTADBIR_SISTEM_HASH ?? ''),
  },
  external: ['module', 'worker_threads', 'fs/promises', 'node:fs/promises', 'zlib', 'stream', 'os', 'child_process', 'node:module', 'node:worker_threads', 'node:zlib', 'node:stream', 'node:os', 'node:child_process', 'node:buffer', 'url', 'util', 'crypto'],
  logLevel: 'warning',
});

// 3. Aset PGlite dan halaman
const pg = path.join(root, 'node_modules/@electric-sql/pglite/dist');
for (const f of ['pglite.wasm', 'initdb.wasm']) fs.copyFileSync(path.join(pg, f), path.join(out, f));
// .data tidak boleh disajikan oleh hos artifak: hantar sebagai teks gzip+base64
const zlib = await import('node:zlib');
fs.writeFileSync(path.join(out, 'pglite-data.gz.b64.txt'), zlib.gzipSync(fs.readFileSync(path.join(pg, 'pglite.data')), { level: 9 }).toString('base64'));
fs.copyFileSync(path.join(root, 'browser/index.html'), path.join(out, 'index.html'));
const kb = (f) => Math.round(fs.statSync(path.join(out, f)).size / 1024);
console.log(`[pelayar] browser-dist/: app.js ${kb('app.js')} KB, pglite.wasm ${kb('pglite.wasm')} KB, pglite-data.gz.b64.txt ${kb('pglite-data.gz.b64.txt')} KB, initdb.wasm ${kb('initdb.wasm')} KB`);
