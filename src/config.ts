// Konfigurasi aplikasi. Semua rahsia dibaca daripada pemboleh ubah persekitaran (pelayan sahaja).
import fs from 'node:fs';
import path from 'node:path';

function loadDotEnv() {
  const p = path.resolve(process.cwd(), '.env');
  if (!fs.existsSync(p)) return;
  for (const line of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m || line.trim().startsWith('#')) continue;
    if (process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^"(.*)"$/, '$1');
  }
}
loadDotEnv();

const env = (k: string, d = '') => process.env[k] ?? d;

export const config = {
  appEnv: env('APP_ENV', 'development') as 'development' | 'production' | 'test',
  port: Number(env('PORT', '3000')),
  baseUrl: env('BASE_URL', 'http://localhost:3000'),
  // DATABASE_URL kosong => PGlite (PostgreSQL WASM) dalam DATA_DIR/pg
  databaseUrl: env('DATABASE_URL'),
  dataDir: path.resolve(env('DATA_DIR', '.data')),
  inviteTtlHours: Number(env('INVITE_TTL_HOURS', '168')),
  otpTtlMinutes: Number(env('OTP_TTL_MINUTES', '10')),
  sessionTtlHours: Number(env('SESSION_TTL_HOURS', '12')),
  // 'setempat' (peti keluar dalam pangkalan data) atau 'smtp'
  emailAdapter: env('EMAIL_ADAPTER', 'setempat') as 'setempat' | 'smtp',
  smtpUrl: env('SMTP_URL'),
  emailFrom: env('EMAIL_FROM', 'MyProduktiviti <no-reply@localhost>'),
  // 'ujian' (respons ujian deterministik) atau 'anthropic'
  aiAdapter: env('AI_ADAPTER', 'ujian') as 'ujian' | 'anthropic',
  anthropicApiKey: env('ANTHROPIC_API_KEY'),
  anthropicModel: env('ANTHROPIC_MODEL', 'claude-sonnet-5-5'),
  aiTimeoutMs: Number(env('AI_TIMEOUT_MS', '45000')),
  devLogin: env('DEV_LOGIN', env('APP_ENV', 'development') === 'development' ? 'true' : 'false') === 'true',
  reportingYearMax: Number(env('REPORTING_YEAR_MAX', String(new Date().getFullYear()))),
  // Mod prototaip dalam pelayar: semua data kekal dalam pelayar pengguna; tiada pelayan
  sandbox: env('SANDBOX_PELAYAR') === 'true',
  // Sumber dashboard prestasi: 'rasmi' (data diluluskan MPC sahaja), 'demo' (data demonstrasi), atau
  // 'auto' (rasmi jika sudah ada data diluluskan, jika tidak demo berlabel). Produksi: rasmi.
  dashboardSource: env('DASHBOARD_SUMBER', env('APP_ENV', 'development') === 'production' ? 'rasmi' : 'auto') as 'rasmi' | 'demo' | 'auto',
  // Pautan ke ruang demonstrasi (data rekaan, tanpa log masuk) pada halaman log masuk
  demoLinkOnLogin: env('PAUTAN_DEMO', env('APP_ENV', 'development') === 'production' ? 'false' : 'true') === 'true',
  baseYear: 2022,
  firstYear: 2022,
  timezone: 'Asia/Kuala_Lumpur',
  maxUploadBytes: Number(env('MAX_UPLOAD_BYTES', String(10 * 1024 * 1024))),
};

export const isProd = () => config.appEnv === 'production';
