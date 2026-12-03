// Penyimpanan fail persendirian (bukti). Fail disimpan di luar direktori awam dan hanya dimuat turun melalui laluan berkawal akses.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { Db } from '../db/index.js';
import { AppError } from '../db/index.js';
import { config } from '../config.js';
import { audit, type Actor } from './audit.js';

const ALLOWED = /\.(pdf|png|jpe?g|xlsx|csv|docx|txt)$/i;

export async function storeEvidence(db: Db, actor: Actor, orgId: string, entityType: string, entityId: string, file: File) {
  if (!file || typeof file === 'string' || !file.name) throw new AppError(400, 'Tiada fail dipilih.');
  if (!ALLOWED.test(file.name)) throw new AppError(400, 'Jenis fail tidak dibenarkan (PDF, imej, XLSX, CSV, DOCX, TXT).');
  if (file.size > config.maxUploadBytes) throw new AppError(400, 'Fail melebihi had saiz.');
  const buf = Buffer.from(await file.arrayBuffer());
  const key = crypto.randomUUID();
  const dir = path.join(config.dataDir, 'fail');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, key), buf, { mode: 0o600 });
  const sha = crypto.createHash('sha256').update(buf).digest('hex');
  const r = await db.one(`INSERT INTO evidence_files(org_id, entity_type, entity_id, filename, storage_key, mime, size_bytes, sha256, uploaded_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
    [orgId, entityType, entityId, path.basename(file.name), key, file.type || 'application/octet-stream', buf.length, sha, actor.id]);
  await audit(db, actor, 'fail.muat_naik', { orgId, entityType, entityId, detail: { file: file.name, sha } });
  return r.id as string;
}

export function readEvidence(storageKey: string): Buffer {
  const p = path.join(config.dataDir, 'fail', storageKey);
  if (!/^[0-9a-f-]{36}$/.test(storageKey) || !fs.existsSync(p)) throw new AppError(404, 'Fail tidak dijumpai.');
  return fs.readFileSync(p);
}
