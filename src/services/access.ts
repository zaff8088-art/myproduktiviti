// Kawalan akses dashboard prestasi dan data mentah.
// - Orang awam: indeks nasional dan 10 fungsi sahaja.
// - Pengguna kerajaan (pegawai agensi, MPC): indeks semua peringkat (agensi dan output).
// - Data mentah: MPC (semua), penyelaras/pentadbir jabatan (jabatan sendiri), dan pentadbir yang diberi akses oleh MPC (jabatan ditetapkan).
import type { Db } from '../db/index.js';
import { AppError } from '../db/index.js';
import { audit, type Actor } from './audit.js';

export interface AccessUser { id: string; role: string }

export const isMpcRole = (u: AccessUser | null) => !!u && (u.role === 'mpc_admin' || u.role === 'mpc_approver');
export const isPublic = (u: AccessUser | null) => !!u && u.role === 'public';
export const isGovUser = (u: AccessUser | null) => !!u && u.role !== 'public';

export type RawAccess = { allowed: true; basis: 'mpc' | 'penyelaras' | 'geran' } | { allowed: false };

export async function rawAccess(db: Db, u: AccessUser | null, orgId: string): Promise<RawAccess> {
  if (!u || isPublic(u)) return { allowed: false };
  if (isMpcRole(u)) return { allowed: true, basis: 'mpc' };
  const m = await db.one(`SELECT 1 AS x FROM memberships WHERE user_id = $1 AND org_id = $2 AND is_active AND role = 'penyelaras'`, [u.id, orgId]);
  if (m) return { allowed: true, basis: 'penyelaras' };
  const g = await db.one(`SELECT 1 AS x FROM data_access_grants WHERE user_id = $1 AND org_id = $2 AND revoked_at IS NULL`, [u.id, orgId]);
  if (g) return { allowed: true, basis: 'geran' };
  return { allowed: false };
}

export async function grantRawAccess(db: Db, actor: Actor, userId: string, orgId: string, note: string) {
  const u = await db.one<{ id: string; role: string; email: string }>(`SELECT id, role, email FROM users WHERE id = $1 AND is_active`, [userId]);
  if (!u) throw new AppError(404, 'Pengguna tidak dijumpai atau tidak aktif.');
  if (u.role === 'public') throw new AppError(400, 'Akaun orang awam tidak boleh diberi akses data mentah.');
  if (u.role === 'mpc_admin' || u.role === 'mpc_approver') throw new AppError(400, 'Pengguna MPC sudah mempunyai akses kepada semua jabatan.');
  const org = await db.one<{ id: string; name: string }>(`SELECT id, name FROM organisations WHERE id = $1`, [orgId]);
  if (!org) throw new AppError(404, 'Jabatan tidak dijumpai.');
  const exists = await db.one(`SELECT id FROM data_access_grants WHERE user_id = $1 AND org_id = $2 AND revoked_at IS NULL`, [userId, orgId]);
  if (exists) throw new AppError(409, 'Pengguna ini sudah mempunyai akses data mentah bagi jabatan tersebut.');
  const row = await db.one<{ id: string }>(`INSERT INTO data_access_grants(user_id, org_id, granted_by, note) VALUES ($1,$2,$3,$4) RETURNING id`, [userId, orgId, actor.id, note]);
  await audit(db, actor, 'akses_data_mentah.beri', { orgId, entityType: 'data_access_grant', entityId: row!.id, detail: { pengguna: u.email, jabatan: org.name } });
  return row!.id;
}

export async function revokeRawAccess(db: Db, actor: Actor, grantId: string) {
  const g = await db.one<{ id: string; org_id: string; user_id: string }>(`SELECT id, org_id, user_id FROM data_access_grants WHERE id = $1 AND revoked_at IS NULL`, [grantId]);
  if (!g) throw new AppError(404, 'Akses tidak dijumpai atau telah ditarik balik.');
  await db.query(`UPDATE data_access_grants SET revoked_at = now(), revoked_by = $2 WHERE id = $1`, [grantId, actor.id]);
  await audit(db, actor, 'akses_data_mentah.tarik_balik', { orgId: g.org_id, entityType: 'data_access_grant', entityId: g.id });
}

/**
 * Akses butiran agensi (indeks agensi dan output) dalam dashboard:
 * MPC — semua agensi; pegawai/pentadbir agensi — agensi sendiri; pentadbir dilantik MPC — agensi yang ditetapkan.
 * Pengguna lain (termasuk orang awam) — paparan nasional dan fungsi sahaja.
 */
export async function detailOrgIds(db: Db, u: AccessUser | null): Promise<'semua' | Set<string>> {
  if (!u || isPublic(u)) return new Set();
  if (isMpcRole(u)) return 'semua';
  const rows = await db.query<{ org_id: string }>(`SELECT org_id FROM memberships WHERE user_id = $1 AND is_active
    UNION SELECT org_id FROM data_access_grants WHERE user_id = $1 AND revoked_at IS NULL`, [u.id]);
  return new Set(rows.map((r) => r.org_id));
}
export const canSeeDetail = (access: 'semua' | Set<string>, orgId: string) => access === 'semua' || access.has(orgId);
