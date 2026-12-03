# Akses dan keselamatan

## Penguatkuasaan pada pelayan
Semua skrin, API, import, eksport, lampiran, analitik dan panggilan AI melalui `requireOrgAccess()` / `requireRole()` (`src/web/context.ts`):
* Ruang demo/ujian: baca sahaja untuk semua; sebarang tulis ditolak (403).
* Ruang rasmi: MPC membaca semua agensi; pegawai agensi hanya agensi sendiri. Tulis hanya oleh pegawai agensi bagi agensi sendiri.
* Rekod agensi lain dijawab **404** (kewujudan tidak didedahkan).
* Kunci kelulusan dikuatkuasakan sekali lagi oleh trigger pangkalan data (lapisan kedua).

Diuji (ujian 13): agensi A tidak dapat membaca/mengubah agensi B melalui URL, API baca/tulis, eksport CSV, muat turun fail bukti, panggilan AI, borang kuantiti dan padam rekod.

## Peranan dashboard prestasi dan data mentah (versi 2)
Dikuatkuasakan pada pelayan dalam `src/services/access.ts` dan `src/web/routes/prestasi.tsx`:
* **Paparan awal sama untuk semua pengguna berdaftar** (termasuk orang awam): indeks nasional dan 10 fungsi.
* **Pegawai agensi** (keahlian `pegawai`): + indeks agensi dan output bagi agensi sendiri; tiada data mentah.
* **Pentadbir agensi** (keahlian `penyelaras`): + indeks dan data mentah (kuantiti, kewangan mengikut kod objek, CFC, CSV, jejak pengiraan) agensi sendiri sahaja.
* **Pentadbir dilantik MPC** (`data_access_grants`): seperti pentadbir agensi, bagi agensi yang ditetapkan sahaja; boleh ditarik balik. Akaun awam dan akaun MPC tidak boleh diberi geran.
* **MPC** (pentadbir dan pelulus): semua peringkat bagi semua agensi.
* Agensi lain tidak disenaraikan; URL agensi tanpa akses dijawab **404**. Orang awam/pengguna tanpa agensi yang membuka senarai agensi dalam fungsi → 403. Laporan rasmi, ruang agensi dan ruang MPC kekal mengikut peranan.
* Setiap paparan/muat turun data mentah (`data_mentah.papar`, `data_mentah.muat_turun`, `data_mentah.jejak`) dan setiap geran (`akses_data_mentah.beri` / `.tarik_balik`) diaudit.
* Peranan kemasukan data (pegawai) kekal bekerja dengan data jabatan sendiri melalui ruang agensi; tab data mentah dashboard mengikut peraturan di atas.

## Pendaftaran awam dan set semula kata laluan
* Akaun awam diwujudkan tidak aktif; aktif hanya selepas pautan pengesahan e-mel (token 256-bit, cincangan SHA-256, 24 jam, sekali guna; GET hanya pratonton, pengaktifan melalui POST).
* Respons tidak mendedahkan sama ada e-mel sudah berdaftar (pemilik e-mel dimaklumkan melalui e-mel).
* Set semula kata laluan: token 60 minit sekali guna; semua sesi pengguna dipadam selepas tukar.
* Had kadar: 5 permintaan sejam bagi setiap e-mel (dalam memori proses).

## Pengesahan
* Kata laluan: scrypt (N=16384, r=8, p=1) dengan garam rawak; perbandingan masa malar.
* Sesi: token rawak 256-bit dalam kuki `HttpOnly`, `SameSite=Lax`, `Secure` dalam produksi; disimpan sebagai SHA-256; tamat mengikut `SESSION_TTL_HOURS`.
* Had cubaan log masuk: 5 kegagalan → kunci 15 minit (dalam memori proses; gunakan stor kongsi untuk berbilang instans).
* CSRF: token double-submit (kuki `SameSite=Strict`) pada setiap POST + semakan `Origin`.
* Pengepala: CSP `default-src 'self'` (tiada skrip sebaris), `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer` (token jemputan tidak bocor melalui Referer), `nosniff`, `Cache-Control: no-store`.

## Jemputan
Token sekali guna, disimpan sebagai cincangan; GET hanya pratonton; penerimaan memerlukan e-mel sepadan + kod sekali guna (6 digit, 10 minit, maksimum 5 cubaan) dan dilakukan dalam transaksi dengan kunci baris (`FOR UPDATE`).

## Fail persendirian
Bukti disimpan di `DATA_DIR/fail/` dengan nama UUID (bukan nama asal), kebenaran 600, di luar direktori awam; dimuat turun hanya melalui `/fail/:id` selepas semakan akses; setiap muat turun diaudit. Jenis dibenarkan: PDF, imej, XLSX, CSV, DOCX, TXT; had saiz `MAX_UPLOAD_BYTES`.

## Akses demo setempat
`/dev/akaun` dan `/dev/peti-keluar` hanya aktif apabila `DEV_LOGIN=true`/`EMAIL_ADAPTER=setempat` **dan** permintaan dari loopback. Tetapkan `APP_ENV=production`, `DEV_LOGIN=false`, `EMAIL_ADAPTER=smtp` dalam produksi.

## Perubahan serentak
Medan `row_version` (kunci optimistik) pada organisasi, fungsi, definisi dan rekod kewangan; konflik → 409 dengan arahan muat semula. Import, kelulusan, pindaan dan penguncian berjalan dalam satu transaksi (tiada kegagalan separa).
