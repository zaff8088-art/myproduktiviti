// Sistem fail maya dalam memori. Dipra-isi dengan migrasi, CSS dan templat semasa binaan.
import { Buffer } from './buffer';
import { VFS } from '../generated/vfs';

const files = new Map<string, Uint8Array>();
for (const [p, v] of Object.entries(VFS)) files.set(p, v.b64 ? Buffer.from(v.b64, 'base64') : new TextEncoder().encode(v.text ?? ''));
const norm = (p: string) => p.replace(/\/+/g, '/').replace(/\/$/, '');

export function existsSync(p: string) { p = norm(p); return files.has(p) || [...files.keys()].some((k) => k.startsWith(p + '/')); }
export function statSync(p: string) { p = norm(p); const isFile = files.has(p); return { isDirectory: () => !isFile && existsSync(p), isFile: () => isFile, size: files.get(p)?.length ?? 0 }; }
export function readFileSync(p: string, enc?: any) {
  const v = files.get(norm(p)); if (!v) { const e: any = new Error(`ENOENT: ${p}`); e.code = 'ENOENT'; throw e; }
  const e2 = typeof enc === 'string' ? enc : enc?.encoding;
  return e2 ? new TextDecoder().decode(v) : Buffer.from(v);
}
export function writeFileSync(p: string, data: any) { files.set(norm(p), typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data)); }
export function appendFileSync(p: string, data: any) { const old = files.get(norm(p)) ?? new Uint8Array(); const add = typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data); const n = new Uint8Array(old.length + add.length); n.set(old); n.set(add, old.length); files.set(norm(p), n); }
export function mkdirSync() { /* tiada direktori sebenar */ }
export function readdirSync(dir: string) { const d = norm(dir) + '/'; return [...new Set([...files.keys()].filter((k) => k.startsWith(d)).map((k) => k.slice(d.length).split('/')[0]))].sort(); }
export function copyFileSync(a: string, b: string) { files.set(norm(b), files.get(norm(a))!); }
export default { existsSync, statSync, readFileSync, writeFileSync, appendFileSync, mkdirSync, readdirSync, copyFileSync };
