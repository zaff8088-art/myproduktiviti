declare const __SEED_SYS_EMEL__: string;
declare const __SEED_SYS_NAMA__: string;
declare const __SEED_SYS_HASH__: string;
// Shim `process` untuk pelayar: pemboleh ubah persekitaran mod prototaip.
export const process = {
  env: {
    APP_ENV: 'development', SANDBOX_PELAYAR: 'true', DEV_LOGIN: 'true', EMAIL_ADAPTER: 'setempat', AI_ADAPTER: 'ujian',
    BASE_URL: 'https://prototaip.myproduktiviti', DATA_DIR: '/app/.data',
    SEED_ADMIN_PASSWORD: 'pentadbir-demo', SEED_APPROVER_PASSWORD: 'pelulus-demo', SEED_AWAM_PASSWORD: 'awam-demo-1234', SEED_JABATAN_PASSWORD: 'jabatan-demo-1234',
    // Pentadbir sistem MPC: disuntik semasa binaan daripada .env setempat (tidak disimpan dalam kod sumber)
    SEED_PENTADBIR_SISTEM_EMEL: __SEED_SYS_EMEL__, SEED_PENTADBIR_SISTEM_NAMA: __SEED_SYS_NAMA__, SEED_PENTADBIR_SISTEM_HASH: __SEED_SYS_HASH__,
  } as Record<string, string | undefined>,
  cwd: () => '/app',
  platform: 'browser', version: 'v22.0.0', versions: {} as Record<string, string>,
  nextTick: (fn: (...a: any[]) => void, ...a: any[]) => queueMicrotask(() => fn(...a)),
  on: () => {}, exit: () => {}, emitWarning: () => {},
};
