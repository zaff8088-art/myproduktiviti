// Sesi, CSRF, mesej kilat dan kawalan akses pelayan.
import type { Context, MiddlewareHandler } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import type { Db } from '../db/index.js';
import { AppError } from '../db/index.js';
import { config, isProd } from '../config.js';
import { randomToken, sha256 } from '../services/passwords.js';
import type { PageCtx, ViewUser } from './ui.js';
import type { Actor } from '../services/audit.js';

export type Env = { Variables: { db: Db; user: ViewUser | null; csrf: string; body: Record<string, any> | null; flash: PageCtx['flash'] } };
export type C = Context<Env>;

const SESSION_COOKIE = 'mp_sesi';
const CSRF_COOKIE = 'mp_csrf';
const FLASH_COOKIE = 'mp_kilat';

export function sessionMiddleware(): MiddlewareHandler<Env> {
  return async (c, next) => {
    const db = c.get('db');
    let user: ViewUser | null = null;
    const sid = getCookie(c, SESSION_COOKIE);
    if (sid) {
      const row = await db.one(`SELECT u.id, u.name, u.email, u.role FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id_hash = $1 AND s.expires_at > now() AND u.is_active`, [sha256(sid)]);
      if (row) {
        const orgs = await db.query(`SELECT o.id, o.name, o.code, m.role FROM memberships m JOIN organisations o ON o.id = m.org_id WHERE m.user_id = $1 AND m.is_active AND o.space = 'rasmi' ORDER BY o.name`, [row.id]);
        const admin = await db.one(`SELECT 1 AS x FROM memberships WHERE user_id = $1 AND is_active AND role = 'penyelaras' LIMIT 1`, [row.id]);
        user = { ...row, orgs, deptAdmin: !!admin };
      }
    }
    c.set('user', user);
    let csrf = getCookie(c, CSRF_COOKIE);
    if (!csrf) {
      csrf = randomToken(24);
      setCookie(c, CSRF_COOKIE, csrf, { httpOnly: true, sameSite: 'Strict', secure: isProd(), path: '/' });
    }
    c.set('csrf', csrf);
    const flashRaw = getCookie(c, FLASH_COOKIE);
    if (flashRaw && c.req.method === 'GET') {
      try { c.set('flash', JSON.parse(decodeURIComponent(flashRaw))); } catch { c.set('flash', null); }
      deleteCookie(c, FLASH_COOKIE, { path: '/' });
    } else c.set('flash', null);
    c.set('body', null);
    await next();
  };
}

/** Semua POST mesti membawa token CSRF yang sepadan dengan kuki (double-submit) dan asal yang sama. */
export function csrfMiddleware(): MiddlewareHandler<Env> {
  return async (c, next) => {
    if (c.req.method === 'POST') {
      const origin = c.req.header('origin');
      if (origin && origin !== 'null') {
        const host = c.req.header('host');
        try { if (new URL(origin).host !== host) throw new AppError(403, 'Permintaan rentas asal ditolak.'); } catch (e) { if (e instanceof AppError) throw e; }
      }
      const ct = c.req.header('content-type') ?? '';
      let body: Record<string, any> = {};
      if (ct.includes('application/json')) body = await c.req.json().catch(() => ({}));
      else body = await c.req.parseBody({ all: true }) as Record<string, any>;
      c.set('body', body);
      const token = (body._csrf as string) ?? c.req.header('x-csrf');
      if (!token || token !== c.get('csrf')) throw new AppError(403, 'Token keselamatan borang tidak sah atau tamat. Muat semula halaman dan cuba lagi.', 'CSRF');
    }
    await next();
  };
}

export async function createSession(c: C, userId: string) {
  const db = c.get('db');
  const token = randomToken(32);
  await db.query(`INSERT INTO sessions(id_hash, user_id, expires_at) VALUES ($1,$2, now() + ($3 || ' hours')::interval)`, [sha256(token), userId, String(config.sessionTtlHours)]);
  await db.query(`UPDATE users SET last_login_at = now() WHERE id = $1`, [userId]);
  setCookie(c, SESSION_COOKIE, token, { httpOnly: true, sameSite: 'Lax', secure: isProd(), path: '/', maxAge: config.sessionTtlHours * 3600 });
  // putar token CSRF selepas log masuk
  const csrf = randomToken(24);
  setCookie(c, CSRF_COOKIE, csrf, { httpOnly: true, sameSite: 'Strict', secure: isProd(), path: '/' });
  c.set('csrf', csrf);
}

export async function destroySession(c: C) {
  const sid = getCookie(c, SESSION_COOKIE);
  if (sid) await c.get('db').query(`DELETE FROM sessions WHERE id_hash = $1`, [sha256(sid)]);
  deleteCookie(c, SESSION_COOKIE, { path: '/' });
}

export function flash(c: C, kind: 'ok' | 'ralat' | 'info', text: string) {
  setCookie(c, FLASH_COOKIE, encodeURIComponent(JSON.stringify({ kind, text })), { path: '/', httpOnly: true, sameSite: 'Lax', maxAge: 60 });
}

export function pageCtx(c: C): PageCtx {
  return { user: c.get('user'), csrf: c.get('csrf'), path: new URL(c.req.url).pathname, flash: c.get('flash'), devLogin: config.devLogin, outbox: config.emailAdapter === 'setempat' };
}

export const body = (c: C) => c.get('body') ?? {};
export const str = (c: C, k: string) => { const v = body(c)[k]; return typeof v === 'string' ? v.trim() : Array.isArray(v) ? String(v[0] ?? '').trim() : ''; };

export function actor(c: C): Actor {
  const u = c.get('user');
  return u ? { id: u.id, label: `${u.name} <${u.email}>`, role: u.role } : { id: null, label: 'pelawat' };
}

// ---------------- Kawalan akses ----------------
export function requireUser(c: C): ViewUser {
  const u = c.get('user');
  if (!u) throw new AppError(401, 'Sila log masuk untuk meneruskan.', 'PERLU_LOG_MASUK');
  return u;
}
export function requireRole(c: C, ...roles: string[]): ViewUser {
  const u = requireUser(c);
  if (!roles.includes(u.role)) throw new AppError(403, 'Anda tidak mempunyai akses kepada fungsi ini.', 'TIADA_AKSES');
  return u;
}
export const isMpc = (u: ViewUser | null) => !!u && (u.role === 'mpc_admin' || u.role === 'mpc_approver');

/**
 * Semak akses kepada organisasi. Ruang demo/ujian: baca sahaja untuk semua. Ruang rasmi: MPC boleh membaca semua;
 * pegawai agensi hanya organisasi sendiri. Tulis: hanya pegawai agensi bagi organisasi sendiri.
 */
export async function requireOrgAccess(c: C, orgId: string, mode: 'baca' | 'tulis'): Promise<any> {
  const db = c.get('db');
  const org = await db.one(`SELECT * FROM organisations WHERE id = $1`, [orgId]);
  if (!org) throw new AppError(404, 'Organisasi tidak dijumpai.');
  const u = c.get('user');
  if (org.space !== 'rasmi') {
    if (mode === 'baca') return org;
    throw new AppError(403, 'Data demonstrasi dan ruang ujian adalah baca sahaja.', 'BACA_SAHAJA');
  }
  if (!u) throw new AppError(401, 'Sila log masuk untuk meneruskan.', 'PERLU_LOG_MASUK');
  const member = u.orgs.find((o) => o.id === orgId);
  if (mode === 'baca' && (isMpc(u) || member)) return org;
  if (mode === 'tulis' && member && u.role === 'agency_officer') return org;
  // Tidak dedahkan kewujudan agensi lain
  throw new AppError(404, 'Rekod tidak dijumpai atau anda tiada akses.', 'TIADA_AKSES');
}

/** Agensi semasa bagi pegawai agensi (satu agensi; jika banyak, pilih melalui ?org=). */
export function currentAgencyId(c: C): string {
  const u = requireRole(c, 'agency_officer');
  const q = c.req.query('org');
  const o = q ? u.orgs.find((x) => x.id === q) : u.orgs[0];
  if (!o) throw new AppError(403, 'Akaun anda belum dikaitkan dengan mana-mana agensi.', 'TIADA_AKSES');
  return o.id;
}
