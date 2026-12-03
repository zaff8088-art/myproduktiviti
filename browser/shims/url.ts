// fileURLToPath: dalam pelayar hanya digunakan oleh migrate.ts untuk mencari direktori migrasi.
export function fileURLToPath(_u: any) { return '/app/src/db/migrate.js'; }
export function pathToFileURL(p: string) { return new URL('file://' + p); }
export default { fileURLToPath, pathToFileURL };
