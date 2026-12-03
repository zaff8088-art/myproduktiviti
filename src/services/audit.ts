import type { Db } from '../db/index.js';

export interface Actor { id: string | null; label: string; role?: string }
export const SYSTEM: Actor = { id: null, label: 'sistem' };

export async function audit(db: Db, actor: Actor, action: string, opts: { orgId?: string | null; space?: string | null; entityType?: string; entityId?: string | null; detail?: unknown } = {}) {
  await db.query(
    `INSERT INTO audit_log(actor_id, actor_label, space, org_id, action, entity_type, entity_id, detail) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [actor.id, actor.label, opts.space ?? null, opts.orgId ?? null, action, opts.entityType ?? null, opts.entityId ?? null, JSON.stringify(opts.detail ?? {})],
  );
}
