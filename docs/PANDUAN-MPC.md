# Panduan ringkas MPC

## Peranan
| Peranan | Boleh |
|---|---|
| **Pentadbir MPC** | Jemput agensi, hantar semula, batal, tukar penyelaras; tamatkan akses; terbitkan versi deflator dan kadar CFC; lihat log audit; tetap semula demo |
| **Pelulus MPC** | Semak bukti; luluskan, kembalikan (dengan alasan) atau tolak definisi output, data tahunan dan pindaan |
| **Pelawat demonstrasi** | Baca ruang demo dan ruang ujian tanpa log masuk |

Pemisahan tugas: Pentadbir tidak meluluskan; Pelulus tidak mengurus jemputan atau rujukan.

## Jemputan
**Jemputan** → nama organisasi, penyelaras, e-mel rasmi (dan e-mel rasmi agensi untuk makluman) → **Jemput agensi**. Token rawak 256-bit, disimpan sebagai cincangan SHA-256, sekali guna, luput mengikut `INVITE_TTL_HOURS`. **Hantar semula** dan **Tukar penyelaras** mewujudkan pautan baharu dan menyahaktifkan pautan terdahulu. Dalam pembangunan, e-mel berada dalam **Peti keluar setempat** dan tidak dihantar ke luar.

## Semakan
Laman **Ruang MPC** menyenaraikan tiga baris gilir:
1. **Definisi output** — semak definisi, asal (AI/manual), penilaian Atkinson dan fail bukti. *Luluskan* mengunci versi definisi (borang kuantiti tahun terbuka kekal boleh diisi).
2. **Data tahunan** — pratonton dikira daripada definisi yang diluluskan sahaja. *Luluskan dan kunci* menyimpan **petikan hasil rasmi** (rekod sumber, kadar aset, agihan, wajaran, deflator, hasil, cincangan kandungan) dan mengunci skop agensi × fungsi × tahun pada pangkalan data.
3. **Pindaan** — bandingkan nilai asal dan dicadangkan, semak bukti. *Luluskan* mewujudkan versi rekod baharu dan petikan hasil baharu; petikan asal ditanda “digantikan” dan dikekalkan.

## Rujukan berversi
**Rujukan berversi** → terbitkan deflator (`komponen,kategori,tahun,indeks`) atau kadar CFC (`kelas,tahun,unit,kos_penggantian,hayat_guna`). Versi diterbitkan tidak boleh diubah. “Jadikan lalai” mengemas kini agensi rasmi untuk pengiraan draf; laporan yang telah dikunci kekal menggunakan petikan hasil masing-masing. Ruang rasmi bermula dengan versi **kosong** — ukuran rasmi memaparkan “deflator hilang” sehingga MPC menerbitkan deflator rasmi.

## Laporan rasmi
**Laporan rasmi** memaparkan dashboard empat peringkat yang dibina **hanya** daripada petikan hasil yang diluluskan. Tajuk mencerminkan skop sebenar (bilangan agensi dengan data diluluskan). Eksport CSV tersedia di setiap skop.

## Demo
**Tetap semula demo XYZ dan ruang ujian** hanya menyentuh organisasi dalam ruang `demo`/`ujian`; trigger pangkalan data menghalang operasi ini daripada memadam data rasmi.
