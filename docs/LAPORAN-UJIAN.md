# Laporan ujian — hasil sebenar

Tarikh larian: 22 Nov 2026 (Asia/Kuala_Lumpur) — termasuk dashboard versi 2 dan kaedah versi 3 (indeks berantai, buruh mengikut bilangan pekerja, pelarasan kualiti, carta dan Vot buku Anggaran Perbelanjaan Persekutuan 2024, liputan Tinjauan Ekonomi). Persekitaran: Linux, Node.js 22.23, PostgreSQL 16.15, PGlite 0.5.17 (PostgreSQL 18), Google Chrome melalui Playwright.
Output mentah: `docs/hasil-ujian/` (`vitest-pglite.txt`, `vitest-postgresql16.txt`, `e2e-chrome.txt`, `e2e-laporan.json`).

## Ringkasan

| Suite | Bilangan | Hasil |
|---|---|---|
| Ujian berangka enjin (`tests/engine.test.ts`) | 23 | **23 lulus** |
| Ujian penerimaan HTTP (`tests/acceptance.test.ts`) — PGlite | 14 | **14 lulus** |
| Ujian dashboard, peranan, akses, bilangan pekerja, data kualiti dan pentadbir sistem bernama (`tests/dashboard.test.ts`) — PGlite | 12 | **12 lulus** |
| Ujian enjin berantai, buruh mengikut pekerja dan pelarasan kualiti (`tests/rantaian.test.ts`) | 8 | **8 lulus** |
| Katalog agensi buku Anggaran 2024, jemputan agensi pra-daftar, aliran cadangan → agensi → MPC, metodologi berujukan (`tests/katalog.test.ts`) | 4 | **4 lulus** |
| Semua suite — PostgreSQL 16 | 61 | **61 lulus** |
| Perjalanan pengguna dalam Chrome (`e2e/perjalanan_pengguna.py`) | 25 langkah | **25 lulus** |
| Prototaip dalam pelayar (Chrome): log masuk → nasional → fungsi → data mentah | — | Lulus |
| Semakan jenis TypeScript (`tsc --noEmit`) | — | Tiada ralat |
| Sandaran → pemulihan ke DB kosong (PostgreSQL) | — | Bilangan rekod dan cincangan petikan hasil sepadan |
| Eksport pratonton statik | 106 fail | Dijana; pautan relatif |

## Pemetaan kepada ujian penerimaan (seksyen 11)

| # | Keperluan | Bukti | Status |
|---|---|---|---|
| 1 | Pemasangan baharu memaparkan demo XYZ, 10 fungsi, 1 agensi, angka kawalan | Ujian 1, 1b (HTTP); enjin seksyen 8; e2e “Demo A” | Lulus |
| 2 | Seed dan import berulang tanpa pendua | Ujian 2 (seed ×2); import CSV ×2 → 0 baharu, 6 tidak berubah | Lulus |
| 3 | Jemputan sekali guna; luput/batal/ganti ditolak | Ujian 3 (termasuk pratonton tidak menggunakan token, e-mel tidak sepadan, OTP salah, tukar penyelaras) | Lulus |
| 4 | Draf kuantiti 2022 sebelum definisi diluluskan; draf tidak masuk laporan rasmi | Ujian 4&5; e2e “keadaan kosong” | Lulus |
| 5 | Cadangan AI dengan alasan & bukti; kod tidak sah ditolak; fungsi kabur → soalan | Ujian 4&5 (termasuk kegagalan AI + cuba semula tanpa pendua) | Lulus (adapter ujian) |
| 6 | 40/25/15% → 48k/30k/18k + 24k; mod RM sama; tanpa pengesahan baki | Enjin 6, 6b; HTTP ujian 6 (+ >100% ditolak, perubahan serentak ditolak) | Lulus |
| 7 | RM12,000 utiliti 100% gunasama kekal RM12,000 | Enjin 7 | Lulus |
| 8 | Induk RM120,000 + anak RM120,000 → RM120,000 | Enjin 8; HTTP (import induk 40k + anak) | Lulus |
| 9 | 10 kereta 2/3/1 → 4 gunasama; CFC RM100,000; separuh tahun; pelupusan | Enjin 9 | Lulus |
| 10 | RM1 juta pindahan tidak menaikkan input; RM50,000 ÷ 1,000 = RM50 | Enjin 10; enjin seksyen 8 (fungsi 10) | Lulus |
| 11 | Indeks dan wajaran seksyen 8 dan 9, sebelum pembundaran | Enjin seksyen 8 & 9; HTTP ujian 11 | Lulus |
| 12 | Data kosong, sifar, deflator hilang, penyebut sifar | Enjin “status data” (4 ujian) | Lulus |
| 13 | Agensi A tidak boleh membaca/mengubah agensi B (URL, API, eksport, fail, AI) | Ujian 13 (+ CSRF, tanpa log masuk, MPC baca-sahaja, demo baca-sahaja) | Lulus |
| 14 | Rekod terkunci: suntingan & import ditolak; pindaan versi baharu; rujukan baharu tidak mengubah laporan | Ujian 14 (borang, API, import, SQL terus, trigger; pindaan; deflator baharu) | Lulus |
| 15 | Navigasi empat peringkat mengekalkan penapis; telusur hingga sumber | Ujian 15, 1b; e2e laluan wajib | Lulus |
| 16 | Desktop & mudah alih, papan kekunci, keadaan kosong/memuatkan/ralat/berjaya | e2e: 1366×900 dan 390×844 tanpa limpahan mendatar; pautan langkau & fokus kelihatan; log masuk dengan papan kekunci sahaja; keadaan kosong, ralat, berjaya | **Sebahagian** — lihat nota |

**Nota ujian 16:** Halaman dipaparkan pada pelayan, jadi tiada keadaan “memuatkan” sisi klien selain status AI *menunggu* (“Cadangan sedang dijana…”), yang wujud dalam kod tetapi tidak dicetuskan dalam e2e kerana adapter ujian bersifat segerak. Audit aksesibiliti automatik (cth. axe-core) dan ujian pembaca skrin belum dijalankan.

## Kaedah versi 3 — bukti

| Keperluan | Bukti | Status |
|---|---|---|
| Indeks berantai tahunan; pasangan pertama = asas tetap (angka kawalan kekal) | `rantaian.test.ts` (105.00 → 124.52; agregat = fungsi tunggal); semua 23 ujian enjin asal lulus tanpa perubahan nilai | Lulus |
| Buruh = bilangan pekerja × kos seorang tahun asas; tiada data → deflasi + nota | `rantaian.test.ts` (100/105/115 pekerja → indeks input 105/115; `pekerja_tiada`) | Lulus |
| Data kualiti: penyelaras sahaja; pegawai 403; kosong = tiada pelarasan; arah dikunci | `dashboard.test.ts`; e2e langkah “isi bilangan pekerja … data kualiti” | Lulus |
| Siri terlaras kualiti dan liputan pelarasan | HTTP: nasional demo 106.97 / 103.88, liputan 9.82%; e2e: 108.00 → 118.80, liputan 100% | Lulus |
| Label “Agregat agensi yang diukur” dan liputan berbanding perbelanjaan mengurus Persekutuan | HTTP dan e2e | Lulus |
| Data pekerja dan kualiti dikunci selepas kelulusan (trigger) | `dashboard.test.ts` (UPDATE terus → `SKOP_DIKUNCI`) | Lulus |
| Katalog: 35 agensi, 312 fungsi, 365 calon output berstatus cadangan sistem; idempoten; sumber rekod wajib sebelum pengesahan; MPC meluluskan | `katalog.test.ts`; e2e langkah “muat katalog” | Lulus |
| Carta rasmi Lampiran C menjadi lalai agensi baharu; senarai Vot dalam borang kewangan dan `/mpc/rujukan` | `dashboard.test.ts` | Lulus |

## Takrif siap

* Demonstrasi tanpa input data, semua 10 fungsi COFOG, telusur satu angka hingga formula dan rekod sumber — **disahkan** (HTTP + Chrome).
* Ruang operasi: jemputan → pendaftaran → cadangan AI → pengesahan agensi → kelulusan MPC → pengukuran → laporan terkunci, dengan hak akses dan jejak audit — **disahkan** dalam ujian HTTP 3–14 dan e2e Chrome 20 langkah (dengan adapter AI ujian dan peti keluar e-mel setempat).

## Isu yang ditemui dan dibetulkan semasa pengujian
1. Ujian “PGlite” sebenarnya menggunakan `DATABASE_URL` daripada `.env` → pemilihan pangkalan data ujian diperbetulkan.
2. Kod organisasi auto dipotong kepada 24 aksara dan bertembung bagi nama panjang yang serupa → akhiran unik ditambah; nama organisasi pendua ditolak.
3. Skrip pemulihan membiarkan `.env` mengatasi `DATABASE_URL` eksplisit → kini pemboleh ubah sedia ada diutamakan.
4. Status “penyebut sifar” tersalah label apabila tiada output dipadankan → diperbetulkan.
5. Borang bilangan pekerja dan data kualiti memadam nilai bagi medan yang tidak dihantar (contoh: penyerahan separa) → kini hanya medan yang dihantar diproses; medan dihantar kosong bermaksud padam.

## Tidak diuji (tiada kelayakan)
* Penyedia AI sebenar (`AI_ADAPTER=anthropic`).
* Penghantaran e-mel sebenar (`EMAIL_ADAPTER=smtp`).
* Prestasi pada skala nasional dan ujian beban.
