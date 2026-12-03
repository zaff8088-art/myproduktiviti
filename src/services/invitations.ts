// Aliran jemputan agensi: token rawak sekali guna (disimpan sebagai cincangan), tempoh luput boleh dikonfigurasi,
// pengesahan identiti melalui kod sekali guna ke e-mel penerima, hantar semula/batal/ganti penyelaras.
import type { Db } from '../db/index.js';
import { AppError } from '../db/index.js';
import { config } from '../config.js';
import { randomToken, sha256, randomOtp, hashPassword } from './passwords.js';
import { sendEmail } from './email.js';
import { audit, type Actor } from './audit.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function inviteText(orgName: string, name: string, link: string, expires: Date, forAgency: boolean) {
  return [
    forAgency ? `Makluman kepada ${orgName}:` : `Salam sejahtera ${name},`,
    '',
    forAgency
      ? `${name} telah dijemput sebagai penyelaras MyProduktiviti bagi ${orgName}. Hanya penerima yang dinamakan boleh menerima jemputan (pengesahan kod dihantar ke e-mel penerima).`
      : `Perbadanan Produktiviti Malaysia (MPC) menjemput anda sebagai penyelaras MyProduktiviti bagi ${orgName}.`,
    '',
    `Pautan jemputan: ${link}`,
    `Tamat tempoh: ${expires.toLocaleString('ms-MY', { timeZone: config.timezone })}`,
    '',
    'Membuka pautan tidak menggunakan jemputan. Jemputan hanya diterima selepas anda mengesahkan identiti dan menekan “Terima jemputan”.',
  ].join('\n');
}

async function issue(db: Db, actor: Actor, inv: { orgId: string; orgName: string; coordinatorName: string; email: string; agencyEmail: string | null }) {
  const token = randomToken(32);
  const expires = new Date(Date.now() + config.inviteTtlHours * 3600_000);
  const row = await db.one(`INSERT INTO invitations(org_id, org_name, coordinator_name, email, agency_email, token_hash, status, expires_at, created_by)
    VALUES ($1,$2,$3,$4,$5,$6,'aktif',$7,$8) RETURNING *`, [inv.orgId, inv.orgName, inv.coordinatorName, inv.email.toLowerCase(), inv.agencyEmail, sha256(token), expires, actor.id]);
  const link = `${config.baseUrl}/jemputan/${token}`;
  await sendEmail(db, { to: inv.email, subject: `Jemputan MyProduktiviti — ${inv.orgName}`, text: inviteText(inv.orgName, inv.coordinatorName, link, expires, false), kind: 'jemputan', relatedId: row.id });
  if (inv.agencyEmail) await sendEmail(db, { to: inv.agencyEmail, subject: `Makluman jemputan MyProduktiviti — ${inv.orgName}`, text: inviteText(inv.orgName, inv.coordinatorName, link, expires, true), kind: 'jemputan_makluman_agensi', relatedId: row.id });
  return { row, token };
}

export async function createInvitation(db: Db, actor: Actor, input: { orgName: string; coordinatorName: string; email: string; agencyEmail?: string; orgCode?: string }) {
  if (!input.orgName.trim() || !input.coordinatorName.trim()) throw new AppError(400, 'Nama organisasi dan penyelaras wajib diisi.');
  if (!EMAIL_RE.test(input.email)) throw new AppError(400, 'E-mel penyelaras tidak sah.');
  if (input.agencyEmail && !EMAIL_RE.test(input.agencyEmail)) throw new AppError(400, 'E-mel rasmi agensi tidak sah.');
  return db.tx(async (t) => {
    const settings = Object.fromEntries((await t.query(`SELECT key, value FROM app_settings WHERE key LIKE 'rasmi.%'`)).map((r: any) => [r.key, r.value]));
    const explicit = input.orgCode?.trim().toUpperCase();
    const sameName = await t.one(`SELECT id, catalogue_source FROM organisations WHERE space = 'rasmi' AND lower(name) = lower($1)`, [input.orgName.trim()]);
    if (sameName?.catalogue_source) throw new AppError(409, `“${input.orgName.trim()}” telah dipra-daftar daripada katalog buku Anggaran. Gunakan “Jemput penyelaras” di halaman Agensi & akses.`);
    if (sameName) throw new AppError(409, `Organisasi “${input.orgName.trim()}” sudah wujud. Gunakan “Tukar penyelaras” atau “Hantar semula” pada jemputan sedia ada.`);
    let code = (explicit || input.orgName.toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24)) || 'AGENSI';
    if (await t.one(`SELECT id FROM organisations WHERE space = 'rasmi' AND code = $1`, [code])) {
      if (explicit) throw new AppError(409, `Kod organisasi “${code}” sudah wujud.`);
      const base = code.slice(0, 20); let n = 2;
      while (await t.one(`SELECT id FROM organisations WHERE space = 'rasmi' AND code = $1`, [`${base}-${n}`])) n++;
      code = `${base}-${n}`;
    }
    const org = await t.one(`INSERT INTO organisations(space, code, name, official_email, deflator_version_id, cfc_rate_version_id, chart_version_id) VALUES ('rasmi',$1,$2,$3,$4,$5,$6) RETURNING *`,
      [code, input.orgName.trim(), input.agencyEmail || null, settings['rasmi.deflator_version'], settings['rasmi.cfc_rate_version'], settings['rasmi.chart_version']]);
    const res = await issue(t, actor, { orgId: org.id, orgName: org.name, coordinatorName: input.coordinatorName.trim(), email: input.email.trim(), agencyEmail: input.agencyEmail?.trim() || null });
    await audit(t, actor, 'jemputan.cipta', { orgId: org.id, space: 'rasmi', entityType: 'invitation', entityId: res.row.id, detail: { email: input.email } });
    return { org, ...res };
  });
}

/** Jemput penyelaras bagi agensi pra-daftar (contoh: daripada katalog buku Anggaran) yang belum mempunyai penyelaras. */
export async function inviteExistingOrg(db: Db, actor: Actor, orgId: string, input: { coordinatorName: string; email: string; agencyEmail?: string }) {
  if (!input.coordinatorName?.trim()) throw new AppError(400, 'Nama penyelaras wajib diisi.');
  if (!EMAIL_RE.test(input.email ?? '')) throw new AppError(400, 'E-mel penyelaras tidak sah.');
  if (input.agencyEmail && !EMAIL_RE.test(input.agencyEmail)) throw new AppError(400, 'E-mel rasmi agensi tidak sah.');
  return db.tx(async (t) => {
    const org = await t.one(`SELECT * FROM organisations WHERE id = $1 AND space = 'rasmi' FOR UPDATE`, [orgId]);
    if (!org) throw new AppError(404, 'Agensi tidak dijumpai.');
    if (await t.one(`SELECT 1 AS x FROM memberships WHERE org_id = $1 AND is_active`, [orgId])) throw new AppError(409, 'Agensi ini sudah mempunyai pengguna aktif. Gunakan “Tukar penyelaras” pada jemputan sedia ada.');
    if (await t.one(`SELECT 1 AS x FROM invitations WHERE org_id = $1 AND status = 'aktif'`, [orgId])) throw new AppError(409, 'Jemputan aktif sudah wujud bagi agensi ini. Gunakan “Hantar semula”.');
    if (input.agencyEmail) await t.query(`UPDATE organisations SET official_email = $2 WHERE id = $1`, [orgId, input.agencyEmail.trim()]);
    const res = await issue(t, actor, { orgId, orgName: org.name, coordinatorName: input.coordinatorName.trim(), email: input.email.trim(), agencyEmail: input.agencyEmail?.trim() || null });
    await audit(t, actor, 'jemputan.cipta', { orgId, space: 'rasmi', entityType: 'invitation', entityId: res.row.id, detail: { email: input.email, praDaftar: true } });
    return { org, ...res };
  });
}

/** Hantar semula: jemputan lama diganti (pautan lama dinyahaktifkan) dengan token baharu. Boleh menukar penyelaras. */
export async function reissueInvitation(db: Db, actor: Actor, invitationId: string, change?: { coordinatorName: string; email: string }) {
  if (change && !EMAIL_RE.test(change.email)) throw new AppError(400, 'E-mel penyelaras baharu tidak sah.');
  return db.tx(async (t) => {
    const old = await t.one(`SELECT * FROM invitations WHERE id = $1 FOR UPDATE`, [invitationId]);
    if (!old) throw new AppError(404, 'Jemputan tidak dijumpai.');
    if (old.status === 'diterima' && !change) throw new AppError(409, 'Jemputan telah diterima.');
    if (old.status === 'aktif') await t.query(`UPDATE invitations SET status = 'diganti', status_reason = $2 WHERE id = $1`, [old.id, change ? 'Penyelaras ditukar' : 'Dihantar semula']);
    const res = await issue(t, actor, { orgId: old.org_id, orgName: old.org_name, coordinatorName: change?.coordinatorName ?? old.coordinator_name, email: change?.email ?? old.email, agencyEmail: old.agency_email });
    if (old.status !== 'diterima') await t.query(`UPDATE invitations SET replaced_by = $2 WHERE id = $1 AND replaced_by IS NULL`, [old.id, res.row.id]);
    // Pertukaran penyelaras selepas penerimaan: akses penyelaras lama ditamatkan apabila penyelaras baharu menerima jemputan.
    await audit(t, actor, change ? 'jemputan.tukar_penyelaras' : 'jemputan.hantar_semula', { orgId: old.org_id, space: 'rasmi', entityType: 'invitation', entityId: res.row.id, detail: { previous: old.id, email: change?.email ?? old.email } });
    return res;
  });
}

export async function cancelInvitation(db: Db, actor: Actor, invitationId: string, reason: string) {
  await db.tx(async (t) => {
    const r = await t.one(`UPDATE invitations SET status = 'dibatalkan', status_reason = $2 WHERE id = $1 AND status = 'aktif' RETURNING *`, [invitationId, reason || 'Dibatalkan oleh MPC']);
    if (!r) throw new AppError(409, 'Hanya jemputan aktif boleh dibatalkan.');
    await audit(t, actor, 'jemputan.batal', { orgId: r.org_id, space: 'rasmi', entityType: 'invitation', entityId: r.id, detail: { reason } });
  });
}

/** Cari jemputan sah bagi token. Tidak mengubah apa-apa (pratonton selamat). */
export async function findInvitation(db: Db, token: string) {
  const inv = await db.one(`SELECT * FROM invitations WHERE token_hash = $1`, [sha256(token)]);
  if (!inv) return { inv: null, problem: 'Pautan jemputan tidak sah.' };
  if (inv.status === 'aktif' && new Date(inv.expires_at) < new Date()) {
    await db.query(`UPDATE invitations SET status = 'luput' WHERE id = $1 AND status = 'aktif'`, [inv.id]);
    inv.status = 'luput';
  }
  const problems: Record<string, string> = { diterima: 'Jemputan ini telah digunakan.', dibatalkan: 'Jemputan ini telah dibatalkan oleh MPC.', diganti: 'Jemputan ini telah diganti dengan pautan baharu. Gunakan e-mel jemputan terkini.', luput: 'Jemputan ini telah luput. Minta MPC menghantar semula.' };
  return { inv, problem: inv.status === 'aktif' ? null : problems[inv.status] ?? 'Jemputan tidak aktif.' };
}

export async function sendOtp(db: Db, token: string, email: string) {
  const { inv, problem } = await findInvitation(db, token);
  if (!inv || problem) throw new AppError(400, problem ?? 'Pautan jemputan tidak sah.');
  if (inv.email.toLowerCase() !== email.trim().toLowerCase()) throw new AppError(403, 'E-mel tidak sepadan dengan penerima jemputan.');
  const otp = randomOtp();
  await db.query(`UPDATE invitations SET otp_hash = $2, otp_expires_at = now() + ($3 || ' minutes')::interval, otp_attempts = 0 WHERE id = $1 AND status = 'aktif'`, [inv.id, sha256(`${inv.id}:${otp}`), String(config.otpTtlMinutes)]);
  await sendEmail(db, { to: inv.email, subject: 'Kod pengesahan jemputan MyProduktiviti', text: `Kod pengesahan anda: ${otp}\nSah selama ${config.otpTtlMinutes} minit. Jangan kongsi kod ini.`, kind: 'kod_pengesahan', relatedId: inv.id });
  return inv;
}

/** Terima jemputan: sekali guna, dalam transaksi dengan kunci baris. */
export async function acceptInvitation(db: Db, token: string, input: { email: string; otp: string; name: string; password: string }) {
  if (input.password.length < 10) throw new AppError(400, 'Kata laluan mesti sekurang-kurangnya 10 aksara.');
  return db.tx(async (t) => {
    const inv = await t.one(`SELECT * FROM invitations WHERE token_hash = $1 FOR UPDATE`, [sha256(token)]);
    if (!inv) throw new AppError(400, 'Pautan jemputan tidak sah.');
    if (inv.status !== 'aktif') throw new AppError(409, inv.status === 'diterima' ? 'Jemputan ini telah digunakan.' : 'Jemputan ini tidak lagi aktif.');
    if (new Date(inv.expires_at) < new Date()) { await t.query(`UPDATE invitations SET status = 'luput' WHERE id = $1`, [inv.id]); throw new AppError(409, 'Jemputan ini telah luput.'); }
    if (inv.email.toLowerCase() !== input.email.trim().toLowerCase()) throw new AppError(403, 'E-mel tidak sepadan dengan penerima jemputan.');
    if (!inv.otp_hash || !inv.otp_expires_at || new Date(inv.otp_expires_at) < new Date()) throw new AppError(400, 'Kod pengesahan tiada atau telah tamat. Minta kod baharu.');
    if (inv.otp_attempts >= 5) throw new AppError(429, 'Terlalu banyak cubaan kod. Minta kod baharu.');
    if (sha256(`${inv.id}:${input.otp.trim()}`) !== inv.otp_hash) {
      await t.query(`UPDATE invitations SET otp_attempts = otp_attempts + 1 WHERE id = $1`, [inv.id]);
      throw new AppError(400, 'Kod pengesahan tidak sah.');
    }
    let user = await t.one(`SELECT * FROM users WHERE lower(email) = lower($1)`, [inv.email]);
    if (user && user.role !== 'agency_officer') throw new AppError(409, 'E-mel ini digunakan oleh akaun MPC.');
    if (!user) user = await t.one(`INSERT INTO users(email, name, password_hash, role) VALUES ($1,$2,$3,'agency_officer') RETURNING *`, [inv.email, input.name.trim() || inv.coordinator_name, await hashPassword(input.password)]);
    else await t.query(`UPDATE users SET password_hash = $2, is_active = true WHERE id = $1`, [user.id, await hashPassword(input.password)]);
    // Penyelaras baharu menggantikan penyelaras terdahulu (jika ada)
    await t.query(`UPDATE memberships SET is_active = false WHERE org_id = $1 AND role = 'penyelaras' AND user_id <> $2`, [inv.org_id, user.id]);
    await t.query(`INSERT INTO memberships(user_id, org_id, role) VALUES ($1,$2,'penyelaras') ON CONFLICT (user_id, org_id) DO UPDATE SET is_active = true, role = 'penyelaras'`, [user.id, inv.org_id]);
    await t.query(`UPDATE invitations SET status = 'diterima', accepted_by = $2, accepted_at = now(), otp_hash = NULL WHERE id = $1`, [inv.id, user.id]);
    await audit(t, { id: user.id, label: user.email }, 'jemputan.terima', { orgId: inv.org_id, space: 'rasmi', entityType: 'invitation', entityId: inv.id });
    return { user, orgId: inv.org_id };
  });
}
