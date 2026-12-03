# Panduan ringkas agensi

## 1. Terima jemputan
1. Buka pautan dalam e-mel jemputan MPC. Membuka pautan **tidak** menggunakan jemputan.
2. Masukkan e-mel rasmi anda (mesti sama dengan penerima) → **Hantar kod pengesahan**.
3. Masukkan kod 6 digit, nama dan kata laluan (≥ 10 aksara) → **Terima jemputan**.
4. Log masuk pertama membuka **Daftar profil agensi**. Lawatan seterusnya memaparkan tindakan mengikut keadaan sebenar (cth. “Sambung draf”, “Semak keputusan MPC”, “Isi data kewangan”).

## 2. Langkah 1 — Daftar fungsi, cadangkan output, isi kuantiti
1. **Profil & fungsi**: visi, objektif, mandat. Tambah setiap fungsi rasmi dengan penerangan dalam bahasa agensi sendiri, penerima, sumber rekod operasi dan perkhidmatan (satu setiap baris).
2. Di halaman fungsi, tekan **Jana cadangan AI**. Setiap cadangan memaparkan kod COFOG (disemak terhadap jadual rujukan), alasan model, rujukan definisi (daripada jadual, bukan model), output, unit, titik siap, tempoh, kaedah elak pendua, sumber rekod, pemeriksaan kualiti dan jenis ukuran. Kod yang tidak wujud ditolak. Jika penerangan kabur, sistem memaparkan **soalan penjelasan** — kemas kini penerangan dan jana semula.
3. **Terima sebagai calon output** → status *Cadangan sistem*. Semak dan simpan definisi (*Semakan agensi*).
4. **Penilaian Atkinson**: nilai lima kriteria secara berasingan dengan status *Disokong bukti / Disokong sebahagian / Bukti belum mencukupi*, bukti dan ulasan. Muat naik fail bukti jika ada. Penyelaras menekan **Sahkan penilaian**.
5. **Kuantiti tahunan** boleh diisi mulai 2022 sebaik calon output wujud — termasuk sebelum kelulusan MPC. Pilih status: *Nilai* (sifar ialah nilai sah), *Belum diisi*, *Tidak tersedia*, *Tidak berkenaan*. Draf tidak masuk laporan rasmi.
6. Penyelaras: **Sahkan definisi (agensi)** → **Hantar ke MPC**. Selepas diluluskan, versi definisi dikunci; perubahan unit/skop/peraturan kiraan melalui **Wujudkan versi baharu** (nyatakan sebab dan isu kebolehbandingan).

## 3. Langkah 2 — Input kewangan dan aset
* **Kewangan**: setiap rekod mempunyai Tahun → PTJ → Vot → Program/Aktiviti → Kod objek → Skop fungsi (atau rentas fungsi). Pilih *Perbelanjaan sebenar* atau *Anggaran peruntukan*.
* **Agihan**: satu lajur bagi setiap output dalam skop. Isi % atau RM bagi bahagian yang khusus kepada output; selebihnya menjadi **gunasama secara automatik**. Pilih beberapa rekod dan tekan **Tetapkan 100% gunasama** untuk utiliti/perkhidmatan gunasama.
* **Asas agihan (Lapisan B)**: jam kerja, jam mesin, keluasan atau kos rujukan bebas untuk menganggar kos penuh; tidak menambah input.
* **Import CSV/XLSX**: muat turun **templat agensi** (lajur `agihan_KOD-OUTPUT` sudah disediakan) → muat naik → semak **pratonton**, pemetaan lajur, laporan baris ralat dan rekonsiliasi induk/anak → **Sahkan import**. Import semula fail yang sama tidak menambah pendua.
* **Aset & CFC**: daftar kumpulan aset setara mengikut Buku Daftar Aset (stok pembukaan 1 Jan 2022, termasuk aset lama yang masih digunakan), penambahan/pelupusan/pindahan mengikut bulan, dan bilangan khusus mengikut output. Bangunan menggunakan keluasan lantai; nilai tanah diasingkan. Jika tiada kos penggantian sendiri, kadar rujukan MPC digunakan.
* Kod 40000 (pemberian, pencen, pampasan, hutang): direkod, dibenderakan untuk semakan, dan kekal di luar input produktiviti.
* **Agensi pra-daftar daripada katalog:** jika agensi anda dimuatkan daripada buku Anggaran 2024, fungsi dan calon output telah dicadangkan. Buka *Rujukan buku Anggaran* untuk melihat klasifikasi setiap aktiviti dan KPI. Bagi setiap calon output: ubah nama/unit/titik siap, isi sumber rekod dan kaedah elak dwi-kira, kemudian *Sahkan definisi* dan *Hantar kepada MPC*. Tolak calon yang tidak sesuai dan tambah output yang tiada.
* **Kod Vot dan kod objek** mengikut buku *Anggaran Perbelanjaan Persekutuan* (Lampiran C: Objek Am dan Objek Sebagai). Senarai Vot dicadangkan semasa menaip.
* **Bilangan pekerja** (`2a. Bilangan pekerja`): isi bilangan pekerja setara sepenuh masa bagi setiap fungsi dan tahun — gunakan **perjawatan diisi** (contoh daripada HRMIS pada 31 Disember), bukan perjawatan diluluskan. Pekerja separuh masa dikira mengikut pecahan masa. Pekerja yang berkhidmat untuk beberapa fungsi dibahagikan mengikut anggaran masa. Data jam bekerja tidak diperlukan.
* **Data kualiti** (`2c. Data kualiti`, pentadbir agensi sahaja): pilihan. Bagi setiap output, tetapkan satu penunjuk (nama, unit, arah lebih tinggi/lebih rendah lebih baik, sumber) dan isi nilai setiap tahun. Jika tidak diisi, output itu tidak dilaraskan kualiti. Gunakan definisi penunjuk yang sama setiap tahun; arah tidak boleh diubah selepas mana-mana tahun diluluskan MPC.

## 4. Langkah 3 — Pengukuran, penghantaran dan laporan
* **Pengukuran draf** memaparkan indeks semasa (dilabel “bukan laporan rasmi”) dengan jejak pengiraan hingga rekod sumber.
* **Hantar data tahunan** bagi setiap fungsi dan tahun. Tahun asas 2022 perlu diluluskan dahulu. Data 2022 yang dikunci tidak menghalang pengisian 2023.
* Selepas kelulusan: **Laporan rasmi** memaparkan “Diluluskan MPC · Dikunci”. Untuk membetulkan rekod terkunci gunakan **Mohon pindaan** (sebab + bukti). Selepas MPC meluluskan, versi baharu diwujudkan; versi asal dan petikan hasil asal dikekalkan.

## Peranan dalam agensi
* **Penyelaras** (penerima jemputan): semua tindakan termasuk pengesahan Atkinson, pengesahan definisi, penghantaran ke MPC dan data tahunan.
* **Pegawai**: mengisi draf (sokongan peranan pegawai tambahan disediakan dalam model data; jemputan pegawai oleh agensi belum dibina — lihat isu terbuka).
