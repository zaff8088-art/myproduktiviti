# Integrasi AI dan e-mel

Sambungan sebenar diasingkan daripada adapter pembangunan dan dikonfigurasi melalui pemboleh ubah persekitaran pada pelayan sahaja.

## AI (`src/services/ai.ts`)
| `AI_ADAPTER` | Tingkah laku |
|---|---|
| `ujian` (lalai) | **Respons ujian deterministik** berasaskan kata kunci; dilabel “Respons ujian AI — bukan model sebenar” pada skrin. Penanda `[uji-kod-tidak-sah]` dan `[uji-gagal]` untuk ujian. |
| `anthropic` | Memanggil Anthropic Messages API (`ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL`, `AI_TIMEOUT_MS`). |

* **Data minimum:** hanya profil fungsi (nama agensi, nama fungsi, penerangan, objektif, mandat, penerima, nama perkhidmatan, sumber rekod) dihantar. Tiada lejar, lampiran atau data peribadi.
* **Pengesahan:** setiap kod COFOG disemak terhadap jadual berversi; item dengan kod tidak sah ditolak dan dipaparkan sebagai “Ditolak oleh semakan rujukan”. Rujukan definisi diambil daripada jadual, bukan model. Satu ukuran utama bagi setiap perkhidmatan; selebihnya ukuran sokongan.
* **Kegagalan:** draf fungsi kekal, status “gagal” dipaparkan, cuba semula mengemas kini rekod yang sama (kunci idempotensi = cincangan profil + adapter + model) — tiada pendua. Menerima item yang sama dua kali tidak mencipta output pendua.
* **Status pengujian:** adapter `anthropic` **belum diuji** terhadap API sebenar dalam binaan ini kerana tiada kelayakan. Uji dengan kunci sebenar sebelum produksi; prompt dan skema JSON berada dalam `anthropicAdapter()`.

## E-mel (`src/services/email.ts`)
| `EMAIL_ADAPTER` | Tingkah laku |
|---|---|
| `setempat` (lalai) | Mesej disimpan dalam `email_outbox` dan dipaparkan di **Peti keluar setempat**. **Tiada e-mel dihantar ke luar.** |
| `smtp` | Nodemailer melalui `SMTP_URL`, `EMAIL_FROM`. Kegagalan direkod dalam `email_outbox` dengan status `gagal`. |

* **Status pengujian:** adapter SMTP **belum diuji** terhadap pelayan e-mel sebenar. Sahkan penghantar, SPF/DKIM domain kerajaan dan dasar penyimpanan sebelum produksi.
