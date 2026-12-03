// Pendaftaran orang awam (pengesahan melalui pautan e-mel) dan set semula kata laluan.
// Token disimpan sebagai cincangan SHA-256, sekali guna dan bertempoh. Respons tidak mendedahkan sama ada e-mel wujud.
import type { Db } from '../db/index.js';
import { AppError } from '../db/index.js';
import { config } from '../config.js';
import { hashPassword, randomToken, sha256 } from './passwords.js';
import { sendEmail } from './email.js';
import { audit } from './audit.js';

export const PASSWORD_MIN = 10;
const VERIFY_TTL_HOURS = 24;
const RESET_TTL_MINUTES = 60;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validatePassword(pw: string, confirm: string) {
  if (pw.length < PASSWORD_MIN) throw new AppError(400, `Kata laluan mesti sekurang-kurangnya ${PASSWORD_MIN} aksara.`);
  if (pw !== confirm) throw new AppError(400, 'Pengesahan kata laluan tidak sepadan.');
}

async function issueToken(db: Db, userId: string, purpose: 'daftar_awam' | 'set_semula', ttlMinutes: number) {
  const token = randomToken(32);
  await db.query(`UPDATE email_tokens SET used_at = now() WHERE user_id = $1 AND purpose = $2 AND used_at IS NULL`, [userId, purpose]);
  await db.query(`INSERT INTO email_tokens(user_id, purpose, token_hash, expires_at) VALUES ($1,$2,$3, now() + ($4 || ' minutes')::interval)`, [userId, purpose, sha256(token), String(ttlMinutes)]);
  return token;
}

export async function registerPublic(db: Db, input: { name: string; email: string; password: string; confirm: string; consent: boolean }) {
  const name = input.name.trim(); const email = input.email.trim().toLowerCase();
  if (!name) throw new AppError(400, 'Sila isi nama.');
  if (!EMAIL_RE.test(email)) throw new AppError(400, 'Alamat e-mel tidak sah.');
  if (!input.consent) throw new AppError(400, 'Sila bersetuju dengan Notis Privasi untuk mendaftar.');
  validatePassword(input.password, input.confirm);
  const existing = await db.one<{ id: string; role: string; is_active: boolean; email_verified_at: string | null }>(`SELECT id, role, is_active, email_verified_at FROM users WHERE lower(email) = $1`, [email]);
  if (existing && (existing.is_active || existing.role !== 'public')) {
    // Akaun sudah wujud: maklumkan pemilik e-mel sahaja (tiada pendedahan pada skrin)
    await sendEmail(db, { to: email, kind: 'daftar_awam_wujud', subject: 'MyProduktiviti — akaun anda sudah wujud', relatedId: existing.id,
      text: `Seseorang cuba mendaftar akaun MyProduktiviti dengan e-mel ini, tetapi akaun sudah wujud.\n\nJika anda terlupa kata laluan, set semula di:\n${config.baseUrl}/lupa-kata-laluan\n\nJika bukan anda, abaikan e-mel ini.` });
    await audit(db, { id: null, label: email }, 'daftar_awam.wujud');
    return;
  }
  const hash = await hashPassword(input.password);
  let userId: string;
  if (existing) {
    await db.query(`UPDATE users SET name = $2, password_hash = $3 WHERE id = $1`, [existing.id, name, hash]);
    userId = existing.id;
  } else {
    userId = (await db.one<{ id: string }>(`INSERT INTO users(email, name, password_hash, role, is_active) VALUES ($1,$2,$3,'public', false) RETURNING id`, [email, name, hash]))!.id;
  }
  const token = await issueToken(db, userId, 'daftar_awam', VERIFY_TTL_HOURS * 60);
  await sendEmail(db, { to: email, kind: 'daftar_awam', subject: 'MyProduktiviti — sahkan pendaftaran akaun awam', relatedId: userId,
    text: `Terima kasih kerana mendaftar di MyProduktiviti.\n\nKlik pautan ini untuk mengaktifkan akaun anda (sah ${VERIFY_TTL_HOURS} jam, sekali guna):\n${config.baseUrl}/daftar/sahkan/${token}\n\nAkaun awam boleh melihat indeks output, input dan produktiviti bagi peringkat nasional dan 10 fungsi kerajaan.\n\nJika anda tidak mendaftar, abaikan e-mel ini.` });
  await audit(db, { id: userId, label: email }, 'daftar_awam.diminta');
}

async function findToken(db: Db, token: string, purpose: 'daftar_awam' | 'set_semula') {
  const row = await db.one<{ id: string; user_id: string; expires_at: string; used_at: string | null; email: string; name: string }>(
    `SELECT t.id, t.user_id, t.expires_at, t.used_at, u.email, u.name FROM email_tokens t JOIN users u ON u.id = t.user_id WHERE t.token_hash = $1 AND t.purpose = $2`, [sha256(token), purpose]);
  if (!row) throw new AppError(404, 'Pautan tidak sah.');
  if (row.used_at) throw new AppError(409, 'Pautan ini telah digunakan.');
  if (new Date(row.expires_at).getTime() < Date.now()) throw new AppError(410, 'Pautan ini telah luput. Sila mohon semula.');
  return row;
}

export async function peekVerification(db: Db, token: string) { return findToken(db, token, 'daftar_awam'); }

export async function activatePublic(db: Db, token: string): Promise<string> {
  return db.tx(async (t) => {
    const row = await findToken(t, token, 'daftar_awam');
    await t.query(`UPDATE email_tokens SET used_at = now() WHERE id = $1`, [row.id]);
    await t.query(`UPDATE users SET is_active = true, email_verified_at = now() WHERE id = $1 AND role = 'public'`, [row.user_id]);
    await audit(t, { id: row.user_id, label: row.email }, 'daftar_awam.disahkan');
    return row.user_id;
  });
}

export async function requestPasswordReset(db: Db, emailRaw: string) {
  const email = emailRaw.trim().toLowerCase();
  if (!EMAIL_RE.test(email)) throw new AppError(400, 'Alamat e-mel tidak sah.');
  const u = await db.one<{ id: string }>(`SELECT id FROM users WHERE lower(email) = $1 AND is_active`, [email]);
  if (!u) { await audit(db, { id: null, label: email }, 'set_semula.e_mel_tiada'); return; }
  const token = await issueToken(db, u.id, 'set_semula', RESET_TTL_MINUTES);
  await sendEmail(db, { to: email, kind: 'set_semula', subject: 'MyProduktiviti — set semula kata laluan', relatedId: u.id,
    text: `Kami menerima permintaan untuk set semula kata laluan akaun MyProduktiviti anda.\n\nKlik pautan ini dalam tempoh ${RESET_TTL_MINUTES} minit (sekali guna):\n${config.baseUrl}/set-semula/${token}\n\nJika anda tidak membuat permintaan ini, abaikan e-mel ini; kata laluan anda tidak berubah.` });
  await audit(db, { id: u.id, label: email }, 'set_semula.diminta');
}

export async function peekReset(db: Db, token: string) { return findToken(db, token, 'set_semula'); }

export async function resetPassword(db: Db, token: string, pw: string, confirm: string) {
  validatePassword(pw, confirm);
  const hash = await hashPassword(pw);
  await db.tx(async (t) => {
    const row = await findToken(t, token, 'set_semula');
    await t.query(`UPDATE email_tokens SET used_at = now() WHERE id = $1`, [row.id]);
    await t.query(`UPDATE users SET password_hash = $2 WHERE id = $1`, [row.user_id, hash]);
    await t.query(`DELETE FROM sessions WHERE user_id = $1`, [row.user_id]);
    await audit(t, { id: row.user_id, label: row.email }, 'set_semula.selesai');
  });
}
