# MyProduktiviti

**Sistem Pengukuran Produktiviti Perkhidmatan Awam Malaysia**
Perbadanan Produktiviti Malaysia (MPC)

Aplikasi web TypeScript + PostgreSQL untuk mengukur produktiviti perkhidmatan awam mengikut fungsi COFOG: pendaftaran fungsi dan output agensi (dengan cadangan AI), input kewangan mengikut Vot/kod objek/output, CFC aset, enjin indeks Laspeyres berantai tahunan (amalan ONS), buruh mengikut bilangan pekerja, pelarasan kualiti pilihan, kelulusan MPC dengan penguncian, pindaan berversi dan dashboard empat peringkat hingga jejak pengiraan.

---

## Cara paling ringkas membuka demonstrasi

Prasyarat: **Node.js 20+** (diuji pada Node 22). Tiada pemasangan pangkalan data diperlukan.

```bash
npm install
npm run dev
```

Buka **http://localhost:3000** → pilih **“Lihat demonstrasi Agensi XYZ”**.

Pemasangan pertama menjalankan migrasi, memuatkan data rujukan, demo Agensi XYZ (10 fungsi COFOG, 2022–2023) dan senario klinik (ruang ujian) secara automatik. Tanpa `DATABASE_URL`, aplikasi menggunakan **PGlite** (PostgreSQL yang dijalankan dalam proses) dan menyimpan data di `.data/`.

Pratonton statik tanpa pelayan: `npm run export:demo` → buka `eksport-demo/index.html`.

## Prototaip dalam pelayar (tanpa pelayan)

`npm run bina:pelayar` menghasilkan `browser-dist/`: aplikasi yang sama (enjin, skrin, PostgreSQL melalui PGlite/WebAssembly) berjalan sepenuhnya dalam pelayar. Data kekal dalam pelayar pengguna (IndexedDB, atau memori jika tidak tersedia); AI menggunakan respons ujian dan e-mel ke peti keluar setempat. Dilabel “Prototaip — bukan sistem rasmi”. Akaun contoh: `pentadbir@mpc.local` / `pentadbir-demo`, `pelulus@mpc.local` / `pelulus-demo`, `jabatan@demo.local` / `jabatan-demo-1234` (pentadbir Agensi Demo Utara), `awam@demo.local` / `awam-demo-1234` (orang awam). Kod: `browser/` (cangkerang penghala + shim modul Node) dan `scripts/bina-pelayar.mjs`.

## Dashboard prestasi (versi 2)

Skrin pertama ialah **log masuk** (logo MPC dan Jata Negara di tengah). Selepas log masuk, **paparan awal sama untuk semua pengguna berdaftar** (termasuk orang awam): indeks nasional dan 10 fungsi. Butiran tambahan mengikut peranan:

| Skrin | Laluan | Orang awam / pengguna lain | Pegawai agensi | Pentadbir agensi / dilantik MPC | MPC |
|---|---|---|---|---|---|
| Paparan 1 — indeks output, input, produktiviti nasional | `/dashboard` | ✓ | ✓ | ✓ | ✓ |
| Paparan 2 — 10 fungsi | `/dashboard/fungsi` | ✓ | ✓ | ✓ | ✓ |
| Agensi dalam fungsi | `/dashboard/fungsi/:kod` | ✗ | agensi sendiri | agensi sendiri / ditetapkan | semua |
| Indeks mengikut output | `/dashboard/fungsi/:kod/agensi/:agensi` | ✗ | agensi sendiri | agensi sendiri / ditetapkan | semua |
| Data mentah, CSV dan jejak pengiraan | tab *Data mentah* | ✗ | ✗ | agensi sendiri / ditetapkan | semua |
| Rujukan metodologi (termasuk huraian penuh klasifikasi COFOG) | `/metodologi` | ✓ (tanpa log masuk) | ✓ | ✓ | ✓ |

Dashboard menggunakan istilah “fungsi” sahaja; perkataan COFOG dan kumpulan peringkat 2 dihuraikan dalam rujukan metodologi. URL agensi lain yang tiada akses dijawab 404 (kewujudan tidak didedahkan).

* **Pendaftaran:** pengguna kerajaan hanya melalui pautan jemputan e-mel; orang awam daftar sendiri di `/daftar` dan mengaktifkan akaun melalui pautan pengesahan e-mel (24 jam, sekali guna). Set semula kata laluan: `/lupa-kata-laluan` (60 minit, sekali guna; sesi lama ditamatkan).
* **Pentadbir agensi** = penyelaras agensi (keahlian `penyelaras`). **Pegawai agensi** = keahlian `pegawai`. **Pentadbir dilantik MPC** = akses yang diberi oleh Pentadbir MPC di `/mpc/akses`, terhad kepada agensi yang dipilih. Setiap paparan/muat turun data mentah dan setiap pemberian/penarikan akses direkodkan dalam log audit.
* **Sumber data dashboard:** `DASHBOARD_SUMBER=rasmi` (lalai produksi — hanya petikan hasil diluluskan MPC), `demo`, atau `auto` (lalai pembangunan: rasmi jika sudah ada data diluluskan; jika tidak, data demonstrasi berlabel). Data demonstrasi dashboard = Agensi XYZ + Agensi Demo Utara + Agensi Demo Selatan; bagi setiap fungsi, Utara + Selatan sama dengan jumlah XYZ, jadi indeks fungsi dan nasional kekal 106.58 / 102.98 / 103.49. Ruang `/demo` kekal Agensi XYZ sahaja.
* **Logo:** Jata Negara di tengah pengepala, logo MPC di tepi kanan. Jata Negara (`public/brand/jata-negara.png`) diambil tanpa ubahan daripada Malaysia Government Design System (MYDS), GovTech Malaysia — lihat `public/brand/SUMBER.txt`. Logo MPC (`public/brand/logo-mpc.png`) dibekalkan oleh MPC, dipangkas ruang putih dan berlatar lutsinar; gantikan dengan fail SVG rasmi jika ada (nama fail sama, `.svg` diutamakan). Sahkan garis panduan penggunaan Jata Negara sebelum produksi.
* Pautan ruang demonstrasi pada halaman log masuk dikawal oleh `PAUTAN_DEMO` (lalai `false` dalam produksi).

## Kaedah pengukuran (versi 3)

* **Indeks berantai tahunan:** pertumbuhan output ditimbang dengan kos seunit tahun sebelumnya; input dengan bahagian kos nominal tahun sebelumnya; indeks = hasil darab pertumbuhan sejak 2022. Pasangan pertama sama dengan asas tetap, jadi 106.58 / 102.98 / 103.49 kekal.
* **Buruh = bilangan pekerja** (setara sepenuh masa, perjawatan diisi) bagi setiap fungsi dan tahun, diisi di `/agensi/pekerja` oleh pegawai atau pentadbir agensi. Tiada data jam bekerja. Buruh harga asas = pekerja(t) × kos seorang tahun asas. Tahun tanpa data pekerja kembali kepada deflasi emolumen dan ditanda.
* **Pelarasan kualiti:** `/agensi/kualiti` — pentadbir agensi (penyelaras) sahaja menetapkan satu penunjuk bagi setiap output (nama, unit, arah, sumber) dan nilai tahunan. Kosong = tiada pelarasan. Dashboard memaparkan siri *Tanpa pelarasan kualiti* (lalai) dan *Terlaras kualiti* (`?siri=kualiti`) dengan peratus liputan pelarasan.
* **Kod dan rujukan rasmi:** carta Objek Am/Objek Sebagai dan senarai Vot daripada *Anggaran Perbelanjaan Persekutuan 2024* (Lampiran C); perbelanjaan mengurus Kerajaan Persekutuan 2022–2027 daripada *Tinjauan Ekonomi* 2024 dan 2027 (`/mpc/rujukan`).
* **Label nasional:** “Agregat agensi yang diukur”, dengan liputan = input diukur ÷ perbelanjaan mengurus Persekutuan tahun itu.
* **Pentadbir sistem MPC bernama:** tetapkan `SEED_PENTADBIR_SISTEM_EMEL`, `SEED_PENTADBIR_SISTEM_NAMA` dan `SEED_PENTADBIR_SISTEM_HASH` (cincangan scrypt) dalam `.env`; akaun peranan `mpc_admin` dicipta sekali semasa seed. Kata laluan tidak disimpan dalam kod atau fail akaun setempat. Dalam produksi, kata laluan teks biasa < 10 aksara ditolak.
* **Katalog agensi:** `/mpc/agensi` → “Muat katalog agensi ke ruang rasmi” memuatkan 35 agensi Kerajaan Persekutuan daripada buku Anggaran Perbelanjaan Persekutuan 2024 (perjawatan, aktiviti, KPI), dengan 312 fungsi dan 365 calon output berstatus cadangan sistem (1,399,624 perjawatan diluluskan 2024). MPC menjemput penyelaras bagi setiap agensi pra-daftar; penyelaras menyemak di `/agensi/katalog`, melengkapkan sumber rekod, mengesahkan dan menghantar kepada MPC. Jana semula: `pdftotext -layout <buku>.pdf app24.txt && python3 scripts/katalog_app2024.py app24.txt src/seed/data/katalog-app2024.json`.
* Medan borang yang tidak dihantar tidak diubah; medan yang dihantar kosong dipadam. Data pekerja dan kualiti dikunci bersama skop tahunan yang diluluskan MPC.

## Dua cara menggunakan sistem

| | A. Lihat demonstrasi Agensi XYZ | B. Log masuk agensi / MPC |
|---|---|---|
| Akses | Tanpa log masuk, baca sahaja | Akaun MPC atau jemputan agensi |
| Data | Ruang `demo` (dilabel “Data demonstrasi — Agensi XYZ”) | Ruang `rasmi` |
| Kelayakan AI/e-mel | Tidak diperlukan | Adapter ujian dalam pembangunan; penyedia sebenar dalam produksi |

### Akses demo mengikut peranan (pembangunan setempat)

* Akaun MPC dicipta semasa seed pertama dengan kata laluan rawak. Kata laluan dipaparkan dalam konsol dan disimpan di `.data/akaun-setempat.txt` (kebenaran fail 600, tidak dikongsi).
  * `pentadbir@mpc.local` — Pentadbir MPC (jemputan, akses, rujukan, tetap semula demo)
  * `pelulus@mpc.local` — Pelulus MPC (semakan bukti, kelulusan, pindaan)
* `http://localhost:3000/dev/akaun` — log masuk satu klik mengikut peranan. Hanya aktif apabila `DEV_LOGIN=true` **dan** permintaan datang dari komputer yang sama (loopback). Dimatikan dalam produksi.
* Pegawai agensi diwujudkan melalui aliran jemputan: Pentadbir → **Jemput agensi** → buka **Peti keluar setempat** (`/dev/peti-keluar`) → pautan jemputan → kod pengesahan → **Terima jemputan**.

## Menggunakan PostgreSQL sebenar

```bash
cp .env.example .env
# tetapkan DATABASE_URL=postgres://pengguna:katalaluan@hos:5432/myproduktiviti
npm run migrate      # migrasi berversi (migrations/NNN_*.sql)
npm run seed         # rujukan + demo (idempoten)
npm start
```

Diuji pada PostgreSQL 16.15 dan PGlite 0.5.17 (PostgreSQL 18).

## Arahan

| Arahan | Fungsi |
|---|---|
| `npm run dev` / `npm start` | Migrasi → seed idempoten → pelayan HTTP |
| `npm run migrate` | Jalankan migrasi berversi |
| `npm run seed` | Rujukan, akaun MPC setempat, demo XYZ dan senario klinik |
| `npm run demo:reset` | Tetap semula ruang demo dan ujian sahaja (data rasmi tidak disentuh) |
| `npm test` | Ujian enjin + ujian penerimaan HTTP (PGlite dalam memori) |
| `npm run test:pg` | Ujian yang sama terhadap PostgreSQL (`TEST_DATABASE_URL`) |
| `npm run e2e` | Ujian perjalanan pengguna dalam Chrome (pelayan mesti berjalan) |
| `npm run export:demo` | Pratonton statik demonstrasi ke `eksport-demo/` |
| `npm run backup` / `npm run restore -- <dir>` | Sandaran dan pemulihan |
| `npm run typecheck` | Semakan jenis TypeScript |

## Struktur

```
migrations/            Skema berversi + trigger kunci (001_teras.sql, 002_kunci_dan_audit.sql)
src/engine/            Enjin pengiraan deterministik (agihan, CFC, deflasi, Laspeyres, agregat)
src/services/          Logik pelayan: jemputan, AI, definisi, kewangan, import, aset, kelulusan, pindaan, audit
src/seed/              Rujukan COFOG/carta akaun/deflator ilustrasi; dataset demo XYZ dan klinik
src/web/               Antara muka (Hono JSX, dipaparkan pada pelayan) dan API JSON
tests/                 Ujian berangka dan ujian penerimaan HTTP
e2e/                   Ujian perjalanan pengguna Playwright (Chrome)
templates/             Templat import, contoh fail sah dan contoh fail ralat (CSV, XLSX)
docs/                  Panduan, formula, model data, akses, integrasi, operasi, laporan ujian, isu terbuka
scripts/               Sandaran dan pemulihan
```

## Dokumentasi

* [Panduan agensi](docs/PANDUAN-AGENSI.md) · [Panduan MPC](docs/PANDUAN-MPC.md)
* [Formula dan andaian](docs/FORMULA-DAN-ANDAIAN.md) · [Model data](docs/MODEL-DATA.md)
* [Akses dan keselamatan](docs/AKSES-DAN-KESELAMATAN.md) · [Integrasi AI dan e-mel](docs/INTEGRASI.md)
* [Operasi, sandaran dan pemulihan](docs/OPERASI.md)
* [Laporan ujian (hasil sebenar)](docs/LAPORAN-UJIAN.md)
* [Isu terbuka dan bahan yang perlu disahkan sebelum produksi](docs/ISU-TERBUKA-DAN-BAHAN-PRODUKSI.md)

## Status

Prototaip berfungsi untuk demonstrasi dan rintis. **Belum sedia produksi** sehingga bahan dalam [senarai pengesahan](docs/ISU-TERBUKA-DAN-BAHAN-PRODUKSI.md) dibekalkan (carta akaun rasmi, deflator, kadar CFC, aset jenama, dasar akses, SMTP, penyedia AI) dan semakan keselamatan dijalankan. Semua angka demo ialah ilustrasi.
