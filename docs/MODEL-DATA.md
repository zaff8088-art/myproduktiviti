# Model data

PostgreSQL. Skema dalam `migrations/001_teras.sql`; penguatkuasaan kunci dalam `migrations/002_kunci_dan_audit.sql`. Kunci utama UUID; amaun `numeric(18,2)`; kuantiti `numeric(20,4)`; kod COFOG dan kod objek sebagai teks (sifar di hadapan terpelihara).

## Pemisahan ruang data
`organisations.space ∈ {demo, ujian, rasmi}`. Setiap jadual data agensi membawa `org_id`. Ruang demo/ujian dibaca sahaja oleh semua dan ditulis hanya oleh seed; operasi tetap semula hanya dibenarkan oleh trigger bagi organisasi dalam ruang yang dinamakan.

## Entiti
| Kumpulan | Jadual |
|---|---|
| Rujukan berversi | `cofog_versions`, `cofog_codes`, `chart_versions` (rasmi: `BELANJAWAN-PERSEKUTUAN-2024`), `object_codes`, `account_mappings`, `vot_codes` (buku Anggaran Perbelanjaan Persekutuan), `federal_expenditure` (perbelanjaan mengurus Persekutuan, Tinjauan Ekonomi), `deflator_versions`, `deflators`, `labour_rates`, `cfc_rate_versions`, `cfc_rates` |
| Organisasi & akses | `organisations`, `users`, `memberships` (akses), `sessions`, `invitations`, `email_outbox` |
| Fungsi & output | `agency_functions`, `services`, `ai_suggestions`, `outputs`, `output_definitions` (versi definisi), `atkinson_assessments`, `evidence_files` (bukti) |
| Kuantiti | `quantities` (versi; `is_current`, `superseded_by`) |
| Kewangan | `imports`, `financial_records` (konteks PTJ/Vot/program/aktiviti/kod objek/skop; versi), `cost_allocations` (Lapisan A), `allocation_bases` (Lapisan B) |
| Aset & CFC | `asset_groups`, `asset_movements`, `asset_allocations`, `cfc_records` |
| Katalog | `catalogue_items` (aktiviti buku Anggaran: klasifikasi, COFOG, peruntukan, perjawatan, teks fungsi, pautan ke fungsi), `kpi_references` (KPI buku Anggaran dengan klasifikasi); lajur `organisations.vot_code/controlling_officer/approved_posts/catalogue_source`, `agency_functions.budget_code/approved_posts/source_ref` |
| Buruh & kualiti | `workforce` (bilangan pekerja setara sepenuh masa bagi fungsi × tahun), `quality_indicators` (satu penunjuk bagi setiap output: nama, unit, arah), `quality_values` (nilai tahunan > 0) |
| Kelulusan | `annual_approvals`, `result_snapshots` (petikan hasil rasmi), `amendments` (pindaan) |
| Audit | `audit_log` (tambah sahaja), `app_settings` |

## Kekangan penting
* `quantities`: satu rekod semasa bagi (output, tahun); `value_status='nilai'` ⇔ `value IS NOT NULL` (membezakan sifar daripada belum diisi/tidak tersedia/tidak berkenaan).
* `financial_records`: kunci semula jadi unik bagi rekod semasa (import semula tanpa pendua).
* `invitations`: satu jemputan aktif bagi setiap organisasi; `token_hash` unik.
* `annual_approvals`: satu permohonan terbuka/diluluskan bagi (organisasi, fungsi, tahun).
* `result_snapshots`: satu petikan `berkuat_kuasa` bagi (organisasi, fungsi, tahun); versi terdahulu `digantikan`.

## Trigger
| Trigger | Kesan |
|---|---|
| `*_row_lock` | Rekod dengan `locked_approval_id` tidak boleh dikemas kini/dipadam; pengecualian sempit dalam transaksi pindaan yang diluluskan (hanya `is_current`/`superseded_by`) |
| `*_scope_lock` | Rekod baharu tidak boleh dimasukkan ke dalam skop (organisasi, fungsi, tahun) yang telah diluluskan |
| `workforce_scope_lock`, `quality_values_scope_lock` | Bilangan pekerja dan nilai kualiti bagi skop yang diluluskan tidak boleh ditambah, diubah atau dipadam (`myprod_enforce_scope_lock_v2`) |
| `output_definitions_lock` | Definisi diluluskan tidak boleh diubah |
| `annual_approvals_lock` | Kelulusan muktamad tidak boleh diubah |
| `result_snapshots_immutable` | Petikan hasil tidak boleh diubah kecuali status → `digantikan` |
| `*_published` | Versi deflator/kadar CFC yang diterbitkan tidak boleh ditulis semula |
| `audit_log_append_only` | Log audit tidak boleh diubah atau dipadam |
