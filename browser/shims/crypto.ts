// Subset node:crypto untuk pelayar (SHA-256 dan scrypt melalui @noble/hashes; rawak melalui Web Crypto).
import { Buffer } from './buffer';
import { sha256 } from '@noble/hashes/sha2.js';
import { scrypt as nobleScrypt } from '@noble/hashes/scrypt.js';

const toBytes = (x: any): Uint8Array => typeof x === 'string' ? new TextEncoder().encode(x) : x instanceof Uint8Array ? x : new Uint8Array(x);
export function randomBytes(n: number) { const b = new Uint8Array(n); globalThis.crypto.getRandomValues(b); return Buffer.from(b); }
export function randomUUID() { return globalThis.crypto.randomUUID(); }
export function randomInt(min: number, max?: number) {
  if (max === undefined) { max = min; min = 0; }
  const range = max - min; const buf = new Uint32Array(1); globalThis.crypto.getRandomValues(buf);
  return min + (buf[0] % range);
}
export function createHash(alg: string) {
  if (alg !== 'sha256') throw new Error(`createHash(${alg}) tidak disokong dalam pelayar`);
  const parts: Uint8Array[] = [];
  const h = {
    update(x: any) { parts.push(toBytes(x)); return h; },
    digest(enc?: string) {
      const len = parts.reduce((a, p) => a + p.length, 0); const all = new Uint8Array(len); let o = 0;
      for (const p of parts) { all.set(p, o); o += p.length; }
      const out = Buffer.from(sha256(all));
      return enc ? out.toString(enc as any) : out;
    },
  };
  return h;
}
export function scrypt(pw: any, salt: any, len: number, opts: any, cb: (e: any, k?: Buffer) => void) {
  if (typeof opts === 'function') { cb = opts; opts = {}; }
  setTimeout(() => {
    try { cb(null, Buffer.from(nobleScrypt(toBytes(pw), toBytes(salt), { N: opts.N ?? 16384, r: opts.r ?? 8, p: opts.p ?? 1, dkLen: len }))); }
    catch (e) { cb(e); }
  }, 0);
}
export function timingSafeEqual(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i]; return d === 0;
}
export default { randomBytes, randomUUID, randomInt, createHash, scrypt, timingSafeEqual };
