# Isu terbuka dan bahan yang perlu dibekalkan/disahkan sebelum produksi

## A. Bahan yang perlu dibekalkan atau disahkan

| Bahan | Keadaan semasa | Tindakan |
|---|---|---|
| Aset jenama rasmi (logo MPC, Jata Negara) | Jata Negara: fail MYDS (GovTech Malaysia). Logo MPC: PNG 466×416 daripada MPC (asal 512×512) | Dapatkan versi vektor `logo-mpc.svg` daripada Unit Komunikasi Korporat MPC untuk ketajaman cetakan; dipaparkan automatik. Sahkan garis panduan penggunaan Jata Negara. Warna jenama #ED1C24; butang #C8141B untuk kontras AA. |
| Kod kewangan mengikut tahun (carta akaun, hierarki 4 aras, padanan carta lain) | Ruang rasmi: `BELANJAWAN-PERSEKUTUAN-2024` — Objek Am dan Objek Sebagai (aras 1–2) serta Vot daripada buku Anggaran Perbelanjaan Persekutuan 2024. Demo masih `CA-CONTOH-2022`. | Bekalkan Objek Kumpulan Lanjut/Objek Lanjut (aras 3–4) daripada Akauntan Negara jika diperlukan, dan buku 2022, 2023, 2025+ jika kod berubah. |
| Rujukan COFOG | COFOG 1999 (UN) aras 1–2; nama BM ialah **terjemahan kerja** | Sahkan versi (COFOG 1999 atau semakan terkini), terjemahan BM rasmi dan sama ada aras 3 diperlukan. |
| Kadar CFC rujukan MPC | Ruang rasmi bermula **kosong**; kadar demo ialah ilustrasi | Terbitkan kadar mengikut kelas aset, unit dan tahun (kos penggantian, hayat guna, asas harga). |
| Deflator | Ruang rasmi bermula **kosong** (ukuran rasmi memaparkan “deflator hilang”) | Terbitkan deflator bekalan mengikut kategori dan CFC (cth. daripada DOSM). Deflator upah hanya diperlukan sebagai sandaran bagi tahun tanpa data bilangan pekerja. |
| Bilangan pekerja | Diisi agensi (perjawatan diisi). Buku Anggaran memberi perjawatan diluluskan setiap aktiviti — dipaparkan sebagai rujukan sahaja | Sahkan sumber rasmi (HRMIS/JPA), tarikh rujukan (31 Disember atau purata tahunan) dan kaedah pembahagian pekerja merentas fungsi. |
| Penyebut liputan | Jumlah perbelanjaan mengurus Persekutuan (Tinjauan Ekonomi 2024, 2027) | Dapatkan pecahan mengikut fungsi (contoh: daripada Laporan Kewangan atau Statistik Kewangan Kerajaan) untuk liputan mengikut fungsi. Kemas kini angka sebenar 2023–2024 apabila diterbitkan. |
| Dasar akses | Peranan: Pentadbir MPC, Pelulus MPC, Penyelaras/Pegawai agensi | Sahkan pemisahan tugas, tempoh sesi, dasar kata laluan, keperluan SSO/MFA kerajaan. |
| Penghantar e-mel | Peti keluar setempat sahaja | Bekalkan SMTP, alamat pengirim, SPF/DKIM; uji penghantaran. |
| Penyedia AI | Adapter ujian; adapter Anthropic belum diuji | Kelulusan penggunaan AI, kunci API, model, perjanjian pemprosesan data; uji prompt. |
| Hosting & sandaran | Diuji setempat | Persekitaran hos kerajaan, HTTPS, sandaran automatik, pemantauan. |

## B. Isu terbuka (fungsi)

1. **Pindaan terhad kepada kuantiti dan rekod kewangan.** Pindaan bagi aset (atribut kumpulan, pergerakan), agihan sahaja, asas agihan dan rekod CFC belum disokong. Kumpulan aset dikunci sebaik mana-mana tahun yang menggunakannya diluluskan.
2. **Pindaan tahun asas** mewujudkan petikan baharu bagi tahun itu sahaja; petikan tahun berikutnya (yang bergantung pada nilai asas) tidak disemak semula secara automatik — perlu aliran semakan semula.
3. **Kos rentas fungsi (skop agensi)** dimasukkan dalam agregat draf/demo tetapi belum dalam laporan rasmi (petikan dibuat bagi setiap fungsi). Perlu kelulusan peringkat agensi.
4. **Kebolehbandingan versi definisi:** catatan kebolehbandingan direkod, tetapi enjin belum menanda secara automatik apabila kuantiti tahun asas dan tahun t menggunakan versi definisi berbeza.
5. **Skop tidak sepadan:** jika sebahagian output utama tiada data, indeks produktiviti tidak dipaparkan. Alternatif mengehadkan input kepada kos penuh output yang dipadankan belum dilaksanakan.
6. **Pelarasan kualiti** dilaksanakan sebagai siri kedua (satu penunjuk bagi setiap output, diisi pentadbir agensi). Belum ada: penunjuk berbilang bagi satu output, pelarasan kepuasan pengguna, dan semakan kebolehbandingan penunjuk merentas agensi. Liputan pelarasan dijangka rendah pada peringkat awal.
7. **CFC:** aset yang melepasi hayat guna tidak dikecualikan; kaedah inventori kekal (PIM) penuh tidak dilaksanakan; kaedah 2 membawa kos penggantian ke harga semasa menggunakan indeks CFC.
8. **Pegawai agensi tambahan:** model data menyokong peranan *pegawai*, tetapi skrin bagi penyelaras menjemput pegawai belum dibina.
9. **Pengurusan akaun:** tiada tukar/lupa kata laluan; had cubaan log masuk disimpan dalam memori proses.
10. **Padanan carta akaun lain:** disokong dalam enjin import (`kod_akaun_asal`), tetapi tiada skrin pengurusan dan belum diuji dengan data sebenar.
11. **Ruang latihan boleh sunting** (pilihan dalam spesifikasi) tidak disediakan; demo rujukan kekal baca sahaja.
12. **Aksesibiliti:** semakan manual dibuat (papan kekunci, fokus, label, status teks + simbol, kontras butang). Audit automatik dan ujian pembaca skrin belum dijalankan.
13. **Prestasi:** ukuran dikira secara langsung pada setiap permintaan (sesuai untuk demo/rintis). Skala nasional memerlukan cache atau penggunaan petikan untuk agregat.
14. **Rekod rentas fungsi dikunci** apabila mana-mana fungsi agensi pada tahun itu diluluskan (konservatif).
15. **Perkhidmatan kolektif** (pertahanan, ketenteraman awam, hal ehwal ekonomi umum): konvensyen output = input (amalan ONS) belum dilaksanakan; output proksi kekal ditanda. Perlu keputusan metodologi MPC.
16. **Rantaian dan pindaan:** pindaan tahun t mengubah pertumbuhan t dan t+1; petikan hasil tahun berikutnya belum disemak semula secara automatik (berkaitan isu 2).
17. **Katalog agensi (buku Anggaran 2024):** agensi dimuatkan pada peringkat Maksud Bekalan (kementerian/jabatan berperuntukan sendiri); jabatan di bawah kementerian muncul sebagai aktiviti/fungsi. Pemecahan kepada organisasi jabatan, pemadanan dengan kod PTJ JANM, dan pengemaskinian kepada buku 2025/2026 belum dibina.
18. **Cadangan output berasaskan peraturan** (kata kerja dalam teks fungsi): ketepatan berbeza mengikut agensi; buku Anggaran tidak memberi kuantiti output. Agensi mesti mengesahkan setiap cadangan; MPC meluluskan.
19. **Badan berkanun** (universiti awam, DBP, MPM dan lain-lain) dibiayai melalui pemberian 40000 dan tidak menjadi fungsi kementerian. Keputusan diperlukan: daftarkan badan berkanun sebagai unit pengukuran sendiri, atau kekalkan di luar skop fasa 1.
20. **Penyebut liputan:** kini jumlah perbelanjaan mengurus (Tinjauan Ekonomi). Penyebut setara konsep ialah Emolumen + Perkhidmatan dan Bekalan (44% daripada perbelanjaan mengurus 2024); perlu keputusan MPC.
