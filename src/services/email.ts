// Adapter e-mel: 'setempat' (peti keluar dalam DB, TIDAK dihantar ke luar) atau 'smtp' (produksi melalui SMTP_URL).
import type { Db } from '../db/index.js';
import { config } from '../config.js';

export interface EmailMessage { to: string; subject: string; text: string; kind: string; relatedId?: string | null }

export async function sendEmail(db: Db, msg: EmailMessage): Promise<{ adapter: string; status: string }> {
  if (config.emailAdapter === 'smtp') {
    if (!config.smtpUrl) {
      await record(db, msg, 'smtp', 'gagal', 'SMTP_URL tidak dikonfigurasi');
      return { adapter: 'smtp', status: 'gagal' };
    }
    try {
      const nodemailer = await import('nodemailer');
      const t = nodemailer.createTransport(config.smtpUrl);
      await t.sendMail({ from: config.emailFrom, to: msg.to, subject: msg.subject, text: msg.text });
      await record(db, msg, 'smtp', 'dihantar', null);
      return { adapter: 'smtp', status: 'dihantar' };
    } catch (e: any) {
      await record(db, msg, 'smtp', 'gagal', String(e?.message ?? e));
      return { adapter: 'smtp', status: 'gagal' };
    }
  }
  await record(db, msg, 'setempat', 'dalam_peti_keluar_setempat', null);
  return { adapter: 'setempat', status: 'dalam_peti_keluar_setempat' };
}

async function record(db: Db, msg: EmailMessage, adapter: string, status: string, error: string | null) {
  await db.query(`INSERT INTO email_outbox(adapter, to_email, subject, body_text, kind, related_id, delivery_status, error) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [adapter, msg.to, msg.subject, msg.text, msg.kind, msg.relatedId ?? null, status, error]);
}
