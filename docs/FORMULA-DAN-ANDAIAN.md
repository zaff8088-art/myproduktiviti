# Formula dan andaian

Semua pengiraan dibuat pada pelayan oleh enjin deterministik (`src/engine/`) menggunakan aritmetik perpuluhan berketepatan 60 digit (`decimal.js`). Amaun RM disimpan sebagai `numeric(18,2)`; indeks disimpan pada ketepatan penuh dan dibundarkan kepada 2 tempat perpuluhan hanya semasa paparan. AI tidak menulis formula, kod klasifikasi, nilai indeks atau keputusan kelulusan.

## 1. Agihan kos (Lapisan A — direkodkan)

| Item | Formula |
|---|---|
| Kos khusus output | jumlah dalam skop × peratus khusus output |
| Baki gunasama | jumlah dalam skop − jumlah semua agihan khusus |
| Baki % gunasama | 100% − jumlah semua peratus khusus |

* Mod RM: peratus = amaun ÷ jumlah × 100. Mod %: amaun = jumlah × peratus ÷ 100.
* Pembundaran ke sen menggunakan **kaedah baki terbesar**, jadi jumlah agihan + baki gunasama sama tepat dengan rekod kewangan hingga ke sen.
* Agihan melebihi jumlah atau peratus melebihi 100% ditolak. Baki gunasama direkod automatik tanpa pengesahan dan dikira semula apabila amaun/agihan berubah.
* Kod 40000: baki **tidak** ditukar kepada gunasama; disimpan sebagai “belum diagih”.

## 2. Anggaran agihan baki (Lapisan B — analisis kos penuh sahaja)

Keutamaan asas: (1) penggunaan sumber — jam kerja, jam mesin, keluasan; (2) kuantiti × kos rujukan bebas yang bersumber; (3) kekalkan baki gunasama. Lapisan B tidak menambah jumlah input. Kos rujukan yang berlabel “dikira”/“kos penuh” ditolak supaya kos penuh yang sedang dikira tidak menjadi pemacu dirinya sendiri.

## 3. Induk dan anak (kod objek)

Carta rasmi: **Objek Am dan Objek Sebagai — Anggaran Perbelanjaan Persekutuan 2024, Lampiran C (Kementerian Kewangan)** (`BELANJAWAN-PERSEKUTUAN-2024`), menjadi lalai ruang rasmi. Pemetaan komponen: 10000 Emolumen → buruh; 20000 Perkhidmatan dan Bekalan → bekalan (29000 tanpa bendera dwi-kira); 30000 Aset → aset (input melalui CFC sahaja); 40000 Pemberian dan Kenaan Bayaran Tetap → pemberian (di luar input); 50000 Perbelanjaan-perbelanjaan Lain → lain (di luar input). Senarai Vot (B.1–B.47, P.x, T.1–T.14) diambil daripada buku yang sama dan dipaparkan sebagai pilihan semasa input kewangan; peruntukan Bekalan RM214,554,264,300 dan Pembangunan RM92,000,000,000 disemak terhadap jumlah buku.

Hierarki: Objek Am → Objek Sebagai → Objek Kumpulan Lanjut → Objek Lanjut. Dalam konteks yang sama (PTJ, Vot, program, aktiviti, skop fungsi):
* Induk + anak wujud: **induk ialah jumlah kawalan**; anak menyediakan pecahan; baki induk − Σ anak menjadi baris “baki induk belum dipecahkan” (gunasama). Jika Σ anak > induk: “rekonsiliasi gagal”, induk digunakan.
* Hanya induk aras 1 (atau aras 2 yang mempunyai kod anak): label “Pecahan belum tersedia”.
* Anggaran peruntukan (`anggaran`) dipaparkan berasingan dan tidak digunakan dalam input.

## 4. Kos seunit

* Kos khusus seunit = kos khusus output ÷ kuantiti output.
* Kos penuh seunit = (kos khusus + agihan gunasama Lapisan B) ÷ kuantiti output.
* Jika tiada kos gunasama, kos penuh = kos khusus. Jika ada gunasama tetapi tiada asas: kos penuh “belum dapat ditentukan”; kos khusus digunakan sebagai **wajaran sementara** dan dinyatakan. Jika kos khusus juga sifar: “Kos seunit belum dapat ditentukan” dan output dikecualikan daripada indeks.

## 5. Wajaran dan indeks output (Laspeyres berantai tahunan, asas 2022 = 100)

Selaras dengan amalan ONS (*Public service productivity: quarterly/annual*, kaedah CWAI berantai):
```
G_output(t−1→t) = Σ[q(j,t) × c(j,t−1)] ÷ Σ[q(j,t−1) × c(j,t−1)]
I_output(t)     = 100 × Π_{s=1..t} G_output(s−1→s)
```
q = kuantiti; c(j,t−1) = kos seunit tahun sebelumnya (kos penuh jika ada, jika tidak kos khusus). Bagi pasangan pertama (2022→2023) keputusan sama dengan Laspeyres berpangkalan tetap, maka semua angka kawalan kekal. Kuantiti hilang **tidak** dianggap sifar: output tanpa q(t−1) atau q(t) dikecualikan daripada kedua-dua pengangka dan penyebut pasangan itu (sampel sepadan) dan liputan dilaporkan. Sifar ialah nilai sah. Hanya ukuran **utama** masuk indeks; ukuran sokongan dipaparkan sahaja.

### 5a. Pelarasan kualiti (siri kedua)

Pentadbir agensi (penyelaras) boleh menetapkan satu penunjuk kualiti bagi setiap output (nama, unit, arah, sumber) dan nilai tahunan. Penunjuk kosong = tiada pelarasan.
```
QF(j,t) = Q(j,t) ÷ Q(j,t−1)        (tinggi_lebih_baik)
QF(j,t) = Q(j,t−1) ÷ Q(j,t)        (rendah_lebih_baik)
QF(j,t) = 1                        (nilai t atau t−1 tiada)
G_output_QA(t−1→t) = Σ[q(j,t) × QF(j,t) × c(j,t−1)] ÷ Σ[q(j,t−1) × c(j,t−1)]
Liputan pelarasan  = Σ q(j,t−1)c(j,t−1) bagi output dengan QF ÷ Σ q(j,t−1)c(j,t−1)
```
Siri lalai dalam paparan = **tanpa pelarasan kualiti**; siri terlaras dipaparkan melalui togol bersama peratus liputan. Data kualiti dikunci bersama skop tahunan yang diluluskan (trigger `myprod_enforce_scope_lock_v2`); arah penunjuk tidak boleh diubah selepas mana-mana tahun dikunci.

## 6. Deflasi dan indeks input

```
Input harga asas  = amaun harga semasa × indeks harga asas ÷ indeks harga semasa
G_input(t−1→t)    = Σ input(t) pada harga t−1 ÷ Σ input nominal(t−1)     (wajaran = bahagian kos nominal t−1)
I_input(t)        = 100 × Π G_input
```
* **Buruh (10000) — ukuran langsung bilangan pekerja:** MPC tidak mempunyai data jam bekerja. Agensi mengisi bilangan pekerja setara sepenuh masa (perjawatan **diisi**, contoh daripada HRMIS) bagi setiap fungsi dan tahun (`/agensi/pekerja`). Buku Anggaran Perbelanjaan memberi **perjawatan diluluskan** (Bil. Jawatan) bagi setiap program/aktiviti; angka ini dipaparkan sebagai rujukan di borang tetapi tidak digunakan sebagai input kerana termasuk jawatan kosong — perubahan kadar kekosongan akan dibaca sebagai perubahan buruh. Formula: `Buruh harga asas(t) = H(t) × kos seorang(0)`, `kos seorang(0) = emolumen termasuk(0) ÷ H(0)`; nilai buruh harga asas diagih kepada baris buruh mengikut bahagian nominal. Jika H(t) tiada: amaun ÷ deflator upah, nota `pekerja_tiada`. Kaedah dipaparkan dalam jejak pengiraan.
* **Bekalan/perkhidmatan (20000):** deflator mengikut kategori Objek Sebagai (cth. 23000), atau deflator umum. Amaun digunakan = pembelian + pelarasan stok. Subkod 29300 dibenderakan “semak dwi-kira kos buruh”.
* **CFC:** dinilai pada harga semasa lalu dideflasi; kadar pada harga tetap tidak dideflasi semula.
* **Perolehan aset (30000)**, **pemberian dan kenaan bayaran tetap (40000)** dan **perbelanjaan lain (50000)** direkod tetapi di luar input produktiviti.
* Komponen yang tiada nilai nominal pada t−1 (komponen baharu) tidak boleh ditimbang dalam pasangan itu; nota `komponen_baharu` dipaparkan.

## 6a. Perbelanjaan kerajaan yang diambil kira

Asas: input = sumber yang digunakan untuk menghasilkan perkhidmatan dalam tahun itu (SNA 2008; ONS). Klasifikasi mengikut sifat ekonomi (kod objek, Pekeliling Perbendaharaan PS 1.1), bukan jenis peruntukan.

| Objek Am | Peruntukan mengurus 2024 (RM juta) | % | Layanan | Sebab |
|---|---:|---:|---|---|
| 10000 Emolumen | 95,640.7 | 31.5 | Diambil kira (buruh) | Pampasan pekerja; isi padu melalui bilangan pekerja |
| 20000 Perkhidmatan dan Bekalan | 38,009.2 | 12.5 | Diambil kira (bekalan) | Penggunaan perantaraan |
| 30000 Aset | 1,703.5 | 0.6 | Tidak — diganti CFC | Pembentukan modal; 37000/38000 transaksi kewangan |
| 40000 Pemberian dan Kenaan Bayaran Tetap | 167,572.1 | 55.2 | Tidak | Pindahan: pemberian dalam negeri 84,374.6; faedah hutang 49,936.7; pencen 26,000.1; ganjaran 5,129.7; gantian cuti 816.3; biasiswa 668.5; luar negeri 343.0; pampasan 303.2 |
| 50000 Perbelanjaan Lain | 874.5 | 0.3 | Tidak (ditanda) | Pulangan balik, hapus kira, cukai |
| **Jumlah mengurus** | **303,800.0** | 100 | Dalam skop 133,649.9 (44.0%) | Sumber: Lampiran C |

* Pembangunan (RM92,000 juta): bukan input semasa; aset siap masuk melalui CFC. Item bersifat semasa direkod mengikut kod objek dan ditanda.
* Tanggungan (RM89,245.7 juta, sebahagian daripada jumlah mengurus): mengikut kod objek. Emolumen hakim, Ketua Audit Negara dan suruhanjaya (T.3–T.11) diambil kira jika fungsinya diukur; khidmat hutang (T.13) dan pencen (T.14) tidak.
* Pemberian kepada badan berkanun penyampai perkhidmatan (universiti awam, DBP, MPM): tidak dikira sebagai input kementerian; badan itu diukur sebagai unit sendiri supaya output dan input sepadan.
* Pencen tidak dikira; wajaran kos pegawai berpencen terkurang berbanding pegawai KWSP. Caruman pencen tersirat (SNA 2008) dicadangkan untuk fasa seterusnya.
* Sumber: buku Anggaran (MOF) — peruntukan dan perjawatan diluluskan; Penyata Kewangan Kerajaan Persekutuan (JANM) — perbelanjaan sebenar dan susut nilai (akruan, MPSAS); Tinjauan Ekonomi (MOF) — jumlah perbelanjaan mengurus sahaja (penyebut liputan). Penyebut setara konsep ialah 10000 + 20000.

## 6b. Katalog agensi dan cadangan output

`scripts/katalog_app2024.py` mengekstrak teks buku Anggaran 2024 kepada `src/seed/data/katalog-app2024.json`: 37 Maksud Bekalan (35 dimuatkan; B.11, B.12 pindahan), 964 aktiviti (322 perkhidmatan, 217 sokongan, 282 program khusus, 143 pindahan), 375 calon output, 475 KPI; selepas mengecualikan B.11 dan B.12, 312 fungsi dan 365 calon output dimuatkan. Klasifikasi: Program Khusus → program khusus; ≥80% peruntukan 40000 → pindahan; nama aktiviti pengurusan/dasar/ICT/kewangan/sumber manusia, dan sokongan pendidikan COFOG 09.6 kecuali pentaksiran → sokongan; selainnya perkhidmatan. COFOG: kata kunci nama, kemudian teks fungsi, kemudian lalai kementerian (kementerian sektoral mengutamakan bahagian COFOG sendiri). Calon output: templat kata kerja dalam teks fungsi; langsung bagi perkhidmatan individu (07, 09, 10, 08.1, 08.2, 06.1), proksi bagi kolektif. KPI: masa/piagam/kepuasan/kepatuhan → calon kualiti; peratus lain → keberhasilan; RM/pelaburan/eksport → ekonomi (dikecualikan). Semua cadangan berstatus `cadangan_sistem`, sumber `seed`, dengan nota Atkinson; sumber rekod sengaja kosong supaya agensi menamakannya sebelum pengesahan.

## 7. CFC (30000)

Turutan kaedah: (1) CFC tersedia dan bersumber; (2) daftar aset agensi — kos penggantian/penilaian semula dan hayat guna; (3) kuantiti/keluasan × kadar rujukan MPC mengikut kelas dan tahun; (4) “CFC belum dapat dianggarkan” / “Anggaran separa”.
```
Kadar CFC seunit = kos penggantian seunit ÷ hayat guna   (garis lurus, nilai baki sifar)
CFC tahunan      = Σ unit-bulan dalam penggunaan × kadar CFC tahunan ÷ 12
```
Unit-bulan: stok pembukaan 1 Jan 2022 (termasuk aset lama yang masih digunakan) + pergerakan tahun terdahulu; dalam tahun berjalan, penambahan/pindah masuk pada bulan m digunakan (13 − m) bulan, pelupusan/pindah keluar pada bulan m mengurangkan (13 − m) bulan. Tanah dan pinjaman/pelaburan kewangan tidak menghasilkan CFC. Bilangan khusus mengikut output diagih secara berkadar; baki menjadi gunasama. Susut nilai buku tidak digunakan sebagai CFC. Harga pemerolehan penuh tidak dijumlahkan bersama CFC.

**Andaian kaedah ringkas:** semua unit dalam penggunaan menghasilkan CFC pada kadar seunit (pendekatan “keadaan mantap”). Aset yang melepasi hayat guna tidak dikecualikan secara automatik — perlu keputusan metodologi MPC (lihat isu terbuka).

## 8. Produktiviti dan pertumbuhan

```
I_produktiviti(t) = 100 × I_output(t) ÷ I_input(t)
Pertumbuhan (%)   = 100 × [I(t) ÷ I(t−1) − 1]
```
Status apabila ukuran tidak tersedia: `output_tidak_lengkap`, `input_tidak_lengkap` (cth. deflator hilang), `penyebut_sifar`, `skop_tidak_sepadan` (sebahagian output utama tiada data sedangkan input meliputi semua output — indeks produktiviti tidak dipaparkan), `tiada_data`. Satu fungsi yang tidak lengkap tidak menghalang fungsi lain.

## 9. Agregat

Gabungan berantai melalui nilai output dan input setiap pasangan tahun — **bukan** purata aritmetik indeks fungsi atau agensi:
```
G_output_agregat(t−1→t) = Σ_fungsi Σ_j q(j,t)c(j,t−1) ÷ Σ_fungsi Σ_j q(j,t−1)c(j,t−1)
G_input_agregat(t−1→t)  = Σ_fungsi input(t) harga t−1 ÷ Σ_fungsi input nominal(t−1)
I_agregat(t)            = 100 × Π G_agregat
```
Bagi setiap pasangan, hanya fungsi dengan ukuran lengkap pada t dan t−1 dimasukkan; liputan (langsung / proksi / belum tersedia) dilaporkan mengikut nilai tahun asas. Kos rentas fungsi (skop agensi) dikira sekali dalam skop gabungan agensi, hanya apabila semua fungsi agensi itu disertakan. **Sumbangan** fungsi kepada output agregat = Δ nilai output fungsi ÷ nilai output agregat tahun sebelumnya × 100 (mata peratusan), berbeza daripada kadar pertumbuhan fungsi itu sendiri. Bilangan agensi unik dibezakan daripada bilangan fungsi.

**Label dan liputan nasional.** Angka nasional dilabel “Agregat agensi yang diukur”. Liputan = input nominal yang diukur ÷ perbelanjaan mengurus Kerajaan Persekutuan tahun itu (RM juta; *Tinjauan Ekonomi* 2024 dan 2027, Kementerian Kewangan): 2022 292,693 (sebenar), 2023 300,140 (anggaran), 2024 303,800 (belanjawan), 2025 330,776 (sebenar), 2026 363,055 (anggaran), 2027 376,840 (belanjawan). Penyebut termasuk pemberian, khidmat hutang dan pencen, maka peratus liputan adalah konservatif. Tinjauan Ekonomi tidak memberi pecahan perbelanjaan mengurus mengikut fungsi, jadi liputan mengikut fungsi belum dapat dikira.

## 10. Andaian data demo (ILUSTRASI)

* Agensi XYZ (`XYZ-DEMO`), satu output utama setiap fungsi, kualiti setara antara 2022–2023.
* Input 2022 = q2022 × kos seunit asas. Input setiap fungsi dipecah 60% buruh, 30% bekalan/perkhidmatan, 10% CFC (andaian DEMO, bukan kaedah agihan produksi).
* Indeks harga ilustrasi 2022 = 100, 2023 = 110 untuk ketiga-tiga komponen; amaun semasa 2023 = amaun harga asas × 1.10. Enjin memperoleh semula harga asas melalui deflasi.
* Bekalan: induk 20000 + dua anak (23000: 40%, 27000: baki). CFC dihasilkan oleh kumpulan aset ICT (RM5,000 ÷ 5 tahun = RM1,000/unit/tahun pada harga 2022) dan perabot (RM1,000 ÷ 10 = RM100), kadar 2023 × 1.10.
* Fungsi 10: pindahan tunai RM1,000,000 (42000) pada 2023 — direkod, di luar input. Fungsi 01: perolehan perabot RM2,200 (35000) pada 2023 — direkod, input melalui CFC.
* Fungsi 02 ditanda “Proksi demo”. PTJ/Vot ialah kod rekaan dan dilabel sedemikian.
* Bilangan pekerja demo: 2022 = q2022 × kos seunit ÷ 1,000; 2023 = input buruh harga asas 2023 ÷ 1,000 (kos seorang = RM1,000 rekaan) — nisbahnya sama dengan nisbah deflasi, maka angka kawalan tidak berubah.
* Kualiti demo (dashboard nasional): Utara 07 peratus tinggi lebih baik 80 → 84; Selatan 03 masa menunggu (minit) rendah lebih baik 11 → 10.5; Selatan 09 peratus 90 → 88.2.

### Angka kawalan (dihasilkan semula oleh enjin daripada rekod sumber)

| Ukuran | Nilai |
|---|---|
| Agensi unik / fungsi / output | 1 / 10 / 10 |
| Nilai output = input tahun asas | RM1,140,000 |
| Output 2023 pada kos seunit asas | RM1,215,000 |
| Input 2023 pada harga asas | RM1,174,000 |
| Indeks output / input / produktiviti agregat | 106.58 / 102.98 / 103.49 |
| Produktiviti COFOG 01–10 | 102.94, 100.00, 100.96, 103.77, 104.76, 100.99, 107.32, 101.94, 102.91, 103.85 |
| Laluan 07 | 10,000 → 11,000; output +10.00%; input +2.50%; produktiviti +7.32% |
| Nasional terlaras kualiti 2023 (demo) | output 106.97; produktiviti 103.88; liputan pelarasan 9.82% |
| Rantaian (ujian 3 tahun) | I_output 2024 = 124.52 (berantai) berbanding 125.00 berpangkalan tetap pada data yang sama |
| Klinik (ruang ujian) | wajaran 53.33/30.67/16.00%; I_output 105.33; I_input 103.33; I_p 101.94; kos penuh 240k/138k/72k |
