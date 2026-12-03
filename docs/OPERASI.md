# Operasi, sandaran dan pemulihan

## Penempatan (cadangan)
1. PostgreSQL 14+ terurus dengan sandaran automatik dan pemulihan titik masa.
2. `.env` produksi: `APP_ENV=production`, `DATABASE_URL`, `BASE_URL` (HTTPS), `DEV_LOGIN=false`, `EMAIL_ADAPTER=smtp` + `SMTP_URL`, `AI_ADAPTER=anthropic` + `ANTHROPIC_API_KEY` (atau `ujian` jika AI tidak diluluskan), `DATA_DIR` pada storan persendirian yang disandarkan.
3. `npm ci && npm run migrate && npm start` di belakang proksi terbalik HTTPS. Semakan kesihatan: `GET /healthz`.
4. Akaun MPC pertama: tetapkan `SEED_ADMIN_PASSWORD`/`SEED_APPROVER_PASSWORD` untuk seed pertama, kemudian tukar.

## Sandaran
```bash
npm run backup                 # atau: bash scripts/sandaran.sh /laluan/sandaran
```
* PostgreSQL: `pg_dump --format=custom`. PGlite: arkib `DATA_DIR/pg` (hentikan pelayan dahulu).
* Fail bukti: arkib `DATA_DIR/fail`.
* Fail `SHA256SUMS` dijana untuk pengesahan integriti.

## Pemulihan
```bash
DATABASE_URL=postgres://.../sasaran npm run restore -- /laluan/sandaran/myproduktiviti-YYYYMMDD-HHMMSS
npm run migrate
```
Skrip mengesahkan `SHA256SUMS` dan meminta pengesahan “PULIH” sebelum menggantikan data. Pemboleh ubah persekitaran yang ditetapkan secara eksplisit mengatasi `.env`.

**Diuji:** sandaran pangkalan data pembangunan dipulihkan ke pangkalan data kosong; bilangan kuantiti (28), petikan hasil (22), log audit (76) dan cincangan gabungan semua `content_hash` petikan hasil sepadan tepat.

## Pemantauan dan ralat
* Ralat 5xx dilog ke konsol pelayan (`[ralat]`); ralat pengguna dipaparkan dalam Bahasa Melayu tanpa butiran dalaman.
* Ralat trigger kunci diterjemah kepada mesej “Rekod ini telah diluluskan MPC dan dikunci. Gunakan ‘Mohon pindaan’.”
* Log audit: `/mpc/audit` (300 terkini) atau jadual `audit_log`.

## Tetap semula demo
`npm run demo:reset` atau butang Pentadbir MPC. Hanya ruang `demo` dan `ujian` disentuh.
