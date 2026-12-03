-- MyProduktiviti — skema teras (migrasi 001)
-- Skop data: 'demo' (Agensi XYZ), 'ujian' (senario klinik), 'rasmi' (agensi sebenar).
-- Setiap jadual data agensi membawa org_id; ruang data ditentukan oleh organisations.space.

CREATE TABLE app_settings (
  key text PRIMARY KEY,
  value text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ===================== Rujukan metodologi (berversi) =====================
CREATE TABLE cofog_versions (
  id text PRIMARY KEY,
  label text NOT NULL,
  source text NOT NULL,
  status text NOT NULL CHECK (status IN ('aktif','arkib')),
  note text
);
CREATE TABLE cofog_codes (
  version_id text NOT NULL REFERENCES cofog_versions(id),
  code text NOT NULL,                 -- disimpan sebagai teks: '01', '07.2'
  level int NOT NULL CHECK (level IN (1,2)),
  parent_code text,
  name_ms text NOT NULL,
  name_en text NOT NULL,
  definition_ref text NOT NULL,
  PRIMARY KEY (version_id, code)
);

CREATE TABLE chart_versions (
  id text PRIMARY KEY,
  label text NOT NULL,
  year_from int NOT NULL,
  year_to int,
  status text NOT NULL CHECK (status IN ('aktif','arkib')),
  note text
);
CREATE TABLE object_codes (
  chart_version_id text NOT NULL REFERENCES chart_versions(id),
  code text NOT NULL,
  level int NOT NULL CHECK (level BETWEEN 1 AND 4), -- 1 Objek Am, 2 Objek Sebagai, 3 Objek Kumpulan Lanjut, 4 Objek Lanjut
  parent_code text,
  name text NOT NULL,
  component text NOT NULL CHECK (component IN ('buruh','bekalan','aset','pemberian','lain')),
  verification text NOT NULL DEFAULT 'contoh_belum_disahkan' CHECK (verification IN ('contoh_belum_disahkan','disahkan')),
  flags text[] NOT NULL DEFAULT '{}',
  PRIMARY KEY (chart_version_id, code)
);
-- Padanan carta akaun lain kepada kod objek (berversi)
CREATE TABLE account_mappings (
  chart_version_id text NOT NULL REFERENCES chart_versions(id),
  source_system text NOT NULL,
  source_code text NOT NULL,
  object_code text NOT NULL,
  PRIMARY KEY (chart_version_id, source_system, source_code)
);

CREATE TABLE deflator_versions (
  id text PRIMARY KEY,
  label text NOT NULL,
  base_year int NOT NULL,
  status text NOT NULL CHECK (status IN ('draf','diterbitkan')),
  is_illustrative boolean NOT NULL DEFAULT false,
  source text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE deflators (
  version_id text NOT NULL REFERENCES deflator_versions(id),
  component text NOT NULL CHECK (component IN ('buruh','bekalan','cfc')),
  category text NOT NULL DEFAULT '*',  -- '*' = umum; selain itu kod Objek Sebagai atau kelas aset
  year int NOT NULL,
  index_value numeric(14,6) NOT NULL CHECK (index_value > 0),
  source text NOT NULL,
  PRIMARY KEY (version_id, component, category, year)
);
CREATE TABLE labour_rates (
  version_id text NOT NULL REFERENCES deflator_versions(id),
  category text NOT NULL,
  base_year int NOT NULL,
  rate_per_hour numeric(14,4) NOT NULL CHECK (rate_per_hour > 0),
  source text NOT NULL,
  PRIMARY KEY (version_id, category, base_year)
);
CREATE TABLE cfc_rate_versions (
  id text PRIMARY KEY,
  label text NOT NULL,
  status text NOT NULL CHECK (status IN ('draf','diterbitkan')),
  is_illustrative boolean NOT NULL DEFAULT false,
  source text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE cfc_rates (
  version_id text NOT NULL REFERENCES cfc_rate_versions(id),
  asset_class text NOT NULL,
  year int NOT NULL,
  unit text NOT NULL CHECK (unit IN ('unit','m2')),
  replacement_cost_per_unit numeric(18,2) NOT NULL CHECK (replacement_cost_per_unit >= 0),
  useful_life_years numeric(8,2) NOT NULL CHECK (useful_life_years > 0),
  price_basis text NOT NULL DEFAULT 'semasa' CHECK (price_basis IN ('semasa','tetap')),
  source text NOT NULL,
  PRIMARY KEY (version_id, asset_class, year, unit)
);

-- ===================== Organisasi, pengguna, akses =====================
CREATE TABLE organisations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  space text NOT NULL CHECK (space IN ('demo','ujian','rasmi')),
  code text NOT NULL,
  name text NOT NULL,
  official_email text,
  vision text,
  objectives text,
  mandate text,
  profile_status text NOT NULL DEFAULT 'belum_didaftar' CHECK (profile_status IN ('belum_didaftar','draf','lengkap')),
  is_fictional boolean NOT NULL DEFAULT false,
  deflator_version_id text REFERENCES deflator_versions(id),
  cfc_rate_version_id text REFERENCES cfc_rate_versions(id),
  chart_version_id text REFERENCES chart_versions(id),
  row_version int NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (space, code)
);
CREATE INDEX organisations_space ON organisations(space);

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  name text NOT NULL,
  password_hash text,
  role text NOT NULL CHECK (role IN ('mpc_admin','mpc_approver','agency_officer')),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_login_at timestamptz
);
CREATE UNIQUE INDEX users_email_lower ON users (lower(email));

CREATE TABLE memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id),
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('penyelaras','pegawai')),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, org_id)
);

CREATE TABLE sessions (
  id_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);

CREATE TABLE invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  org_name text NOT NULL,
  coordinator_name text NOT NULL,
  email text NOT NULL,
  agency_email text,
  token_hash text NOT NULL UNIQUE,
  status text NOT NULL CHECK (status IN ('aktif','diterima','dibatalkan','diganti','luput')),
  expires_at timestamptz NOT NULL,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  replaced_by uuid REFERENCES invitations(id),
  accepted_by uuid REFERENCES users(id),
  accepted_at timestamptz,
  otp_hash text,
  otp_expires_at timestamptz,
  otp_attempts int NOT NULL DEFAULT 0,
  status_reason text
);
CREATE UNIQUE INDEX invitations_one_active ON invitations(org_id) WHERE status = 'aktif';

CREATE TABLE email_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  adapter text NOT NULL,
  to_email text NOT NULL,
  subject text NOT NULL,
  body_text text NOT NULL,
  kind text NOT NULL,
  related_id uuid,
  delivery_status text NOT NULL,
  error text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ===================== Fungsi, perkhidmatan, output =====================
CREATE TABLE agency_functions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  objective text NOT NULL DEFAULT '',
  mandate text NOT NULL DEFAULT '',
  beneficiaries text NOT NULL DEFAULT '',
  record_sources text NOT NULL DEFAULT '',
  cofog_version_id text REFERENCES cofog_versions(id),
  cofog_code text,
  sort_order int NOT NULL DEFAULT 0,
  row_version int NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (cofog_version_id, cofog_code) REFERENCES cofog_codes(version_id, code)
);
CREATE INDEX agency_functions_org ON agency_functions(org_id);

CREATE TABLE services (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  function_id uuid NOT NULL REFERENCES agency_functions(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  recipients text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE ai_suggestions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  function_id uuid NOT NULL REFERENCES agency_functions(id) ON DELETE CASCADE,
  idempotency_key text NOT NULL UNIQUE,
  adapter text NOT NULL,
  model text,
  status text NOT NULL CHECK (status IN ('menunggu','berjaya','gagal')),
  request_summary jsonb NOT NULL,
  response jsonb,
  validation jsonb,
  error text,
  attempts int NOT NULL DEFAULT 0,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE outputs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  function_id uuid NOT NULL REFERENCES agency_functions(id) ON DELETE CASCADE,
  service_id uuid REFERENCES services(id) ON DELETE SET NULL,
  code text NOT NULL,                  -- kunci stabil dalam agensi
  name text NOT NULL,
  ai_suggestion_id uuid REFERENCES ai_suggestions(id),
  ai_item_index int,
  sort_order int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, code),
  UNIQUE (ai_suggestion_id, ai_item_index)
);

CREATE TABLE output_definitions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  output_id uuid NOT NULL REFERENCES outputs(id) ON DELETE CASCADE,
  version_no int NOT NULL,
  name text NOT NULL,
  recipient text NOT NULL DEFAULT '',
  unit text NOT NULL DEFAULT '',
  completion_point text NOT NULL DEFAULT '',
  period text NOT NULL DEFAULT 'Tahun kalendar (1 Jan – 31 Dis)',
  dedup_method text NOT NULL DEFAULT '',
  record_source text NOT NULL DEFAULT '',
  quality_check text NOT NULL DEFAULT '',
  measure_type text NOT NULL CHECK (measure_type IN ('langsung','proksi','belum_dapat_diukur')),
  measure_role text NOT NULL DEFAULT 'utama' CHECK (measure_role IN ('utama','sokongan')),
  cofog_version_id text,
  cofog_code text,
  status text NOT NULL CHECK (status IN ('cadangan_sistem','semakan_agensi','disahkan_agensi','semakan_mpc','diluluskan','dikembalikan','ditolak')),
  is_locked boolean NOT NULL DEFAULT false,
  is_simulated boolean NOT NULL DEFAULT false,
  comparability_note text,
  change_reason text,
  source text NOT NULL CHECK (source IN ('ai','manual','seed')),
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  agency_verified_by uuid REFERENCES users(id),
  agency_verified_at timestamptz,
  decided_by uuid REFERENCES users(id),
  decided_at timestamptz,
  decision_reason text,
  row_version int NOT NULL DEFAULT 1,
  UNIQUE (output_id, version_no),
  FOREIGN KEY (cofog_version_id, cofog_code) REFERENCES cofog_codes(version_id, code)
);

CREATE TABLE atkinson_assessments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  definition_id uuid NOT NULL REFERENCES output_definitions(id) ON DELETE CASCADE,
  criterion int NOT NULL CHECK (criterion BETWEEN 1 AND 5),
  status text CHECK (status IN ('disokong','sebahagian','belum_mencukupi')),
  evidence text NOT NULL DEFAULT '',
  comment text NOT NULL DEFAULT '',
  ai_note text NOT NULL DEFAULT '',
  verified_by uuid REFERENCES users(id),
  verified_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (definition_id, criterion)
);

CREATE TABLE evidence_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  entity_type text NOT NULL,
  entity_id uuid NOT NULL,
  filename text NOT NULL,
  storage_key text NOT NULL UNIQUE,
  mime text NOT NULL,
  size_bytes int NOT NULL,
  sha256 text NOT NULL,
  uploaded_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ===================== Kuantiti output =====================
CREATE TABLE quantities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  output_id uuid NOT NULL REFERENCES outputs(id) ON DELETE CASCADE,
  definition_id uuid NOT NULL REFERENCES output_definitions(id),
  year int NOT NULL CHECK (year >= 2022),
  value numeric(20,4) CHECK (value IS NULL OR value >= 0),
  value_status text NOT NULL CHECK (value_status IN ('nilai','belum_diisi','tidak_tersedia','tidak_berkenaan')),
  unit text NOT NULL DEFAULT '',
  source text NOT NULL DEFAULT '',
  officer_id uuid REFERENCES users(id),
  entry_status text NOT NULL DEFAULT 'draf' CHECK (entry_status IN ('draf','dihantar')),
  version_no int NOT NULL DEFAULT 1,
  is_current boolean NOT NULL DEFAULT true,
  superseded_by uuid REFERENCES quantities(id),
  locked_approval_id uuid,
  row_version int NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((value_status = 'nilai') = (value IS NOT NULL))
);
CREATE UNIQUE INDEX quantities_current ON quantities(output_id, year) WHERE is_current;

-- ===================== Kewangan mengikut Vot / kod objek =====================
CREATE TABLE imports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('kewangan')),
  filename text NOT NULL,
  sha256 text NOT NULL,
  status text NOT NULL CHECK (status IN ('pratonton','diimport','ditolak','gagal')),
  mapping jsonb NOT NULL DEFAULT '{}',
  parsed_rows jsonb,
  rows_total int NOT NULL DEFAULT 0,
  rows_ok int NOT NULL DEFAULT 0,
  rows_error int NOT NULL DEFAULT 0,
  rows_inserted int NOT NULL DEFAULT 0,
  rows_updated int NOT NULL DEFAULT 0,
  rows_unchanged int NOT NULL DEFAULT 0,
  error_report jsonb NOT NULL DEFAULT '[]',
  reconciliation jsonb NOT NULL DEFAULT '[]',
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);

CREATE TABLE financial_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  year int NOT NULL CHECK (year >= 2022),
  chart_version_id text NOT NULL REFERENCES chart_versions(id),
  ptj_code text NOT NULL,
  ptj_name text NOT NULL DEFAULT '',
  vot_code text NOT NULL,
  vot_name text NOT NULL DEFAULT '',
  programme text NOT NULL DEFAULT '',
  activity text NOT NULL DEFAULT '',
  object_code text NOT NULL,
  source_account_code text,
  scope_function_id uuid REFERENCES agency_functions(id) ON DELETE CASCADE, -- NULL = rentas fungsi (peringkat agensi)
  amount_type text NOT NULL DEFAULT 'sebenar' CHECK (amount_type IN ('anggaran','sebenar')),
  amount numeric(18,2) NOT NULL CHECK (amount >= 0),
  stock_adjustment numeric(18,2) NOT NULL DEFAULT 0,
  labour_category text,
  labour_hours numeric(16,2),
  include_in_input boolean NOT NULL DEFAULT true,
  exclusion_reason text,
  review_flags text[] NOT NULL DEFAULT '{}',
  shared_amount numeric(18,2) NOT NULL DEFAULT 0,   -- baki gunasama (dikira automatik)
  unallocated_amount numeric(18,2) NOT NULL DEFAULT 0, -- 40000: baki tidak ditukar kepada gunasama
  description text NOT NULL DEFAULT '',
  source_ref text NOT NULL DEFAULT '',
  natural_key text NOT NULL,
  import_id uuid REFERENCES imports(id),
  fictional_codes boolean NOT NULL DEFAULT false,
  version_no int NOT NULL DEFAULT 1,
  is_current boolean NOT NULL DEFAULT true,
  superseded_by uuid REFERENCES financial_records(id),
  locked_approval_id uuid,
  row_version int NOT NULL DEFAULT 1,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (chart_version_id, object_code) REFERENCES object_codes(chart_version_id, code)
);
CREATE UNIQUE INDEX financial_records_nk ON financial_records(org_id, natural_key) WHERE is_current;
CREATE INDEX financial_records_scope ON financial_records(org_id, year, scope_function_id);

-- Agihan khusus kepada output (Lapisan A). Baki gunasama disimpan pada financial_records.shared_amount.
CREATE TABLE cost_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  record_id uuid NOT NULL REFERENCES financial_records(id) ON DELETE CASCADE,
  output_id uuid NOT NULL REFERENCES outputs(id) ON DELETE CASCADE,
  mode text NOT NULL CHECK (mode IN ('rm','peratus')),
  amount numeric(18,2) NOT NULL CHECK (amount >= 0),
  percent numeric(12,8) NOT NULL CHECK (percent >= 0 AND percent <= 100),
  locked_approval_id uuid,
  UNIQUE (record_id, output_id)
);

-- Asas agihan baki gunasama untuk analisis kos penuh (Lapisan B; tidak menambah input)
CREATE TABLE allocation_bases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  year int NOT NULL,
  scope_function_id uuid REFERENCES agency_functions(id) ON DELETE CASCADE,
  basis_type text NOT NULL CHECK (basis_type IN ('jam_kerja','jam_mesin','keluasan','kos_rujukan')),
  output_id uuid NOT NULL REFERENCES outputs(id) ON DELETE CASCADE,
  driver_value numeric(20,4) NOT NULL CHECK (driver_value >= 0),
  reference_cost numeric(18,4),
  source text NOT NULL DEFAULT '',
  locked_approval_id uuid,
  UNIQUE (org_id, year, scope_function_id, basis_type, output_id)
);

-- ===================== Aset dan CFC =====================
CREATE TABLE asset_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  scope_function_id uuid REFERENCES agency_functions(id) ON DELETE CASCADE,
  ptj_code text NOT NULL DEFAULT '',
  vot_code text NOT NULL DEFAULT '',
  chart_version_id text REFERENCES chart_versions(id),
  object_code text,
  asset_class text NOT NULL CHECK (asset_class IN ('bangunan','kenderaan','ict','mesin_peralatan','perabot','infrastruktur','perisian','tanah','kewangan','lain')),
  description text NOT NULL,
  unit text NOT NULL CHECK (unit IN ('unit','m2')),
  opening_qty numeric(16,2) NOT NULL DEFAULT 0 CHECK (opening_qty >= 0), -- stok pembukaan 1 Jan 2022
  building_count int,
  acquisition_year int,
  acquisition_cost_per_unit numeric(18,2),
  replacement_cost_per_unit numeric(18,2),  -- jika agensi ada nilai sendiri (kaedah 2)
  revaluation_year int,
  useful_life_years numeric(8,2),
  land_value numeric(18,2) NOT NULL DEFAULT 0,
  price_basis text NOT NULL DEFAULT 'semasa' CHECK (price_basis IN ('semasa','tetap')),
  source_ref text NOT NULL DEFAULT '',
  natural_key text NOT NULL,
  fictional_codes boolean NOT NULL DEFAULT false,
  version_no int NOT NULL DEFAULT 1,
  is_current boolean NOT NULL DEFAULT true,
  superseded_by uuid REFERENCES asset_groups(id),
  locked_approval_id uuid,
  row_version int NOT NULL DEFAULT 1,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX asset_groups_nk ON asset_groups(org_id, natural_key) WHERE is_current;

CREATE TABLE asset_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  asset_group_id uuid NOT NULL REFERENCES asset_groups(id) ON DELETE CASCADE,
  year int NOT NULL,
  month int NOT NULL CHECK (month BETWEEN 1 AND 12),
  kind text NOT NULL CHECK (kind IN ('tambah','lupus','pindah_masuk','pindah_keluar')),
  qty numeric(16,2) NOT NULL CHECK (qty > 0),
  note text NOT NULL DEFAULT '',
  locked_approval_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE asset_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  asset_group_id uuid NOT NULL REFERENCES asset_groups(id) ON DELETE CASCADE,
  year int NOT NULL,
  output_id uuid NOT NULL REFERENCES outputs(id) ON DELETE CASCADE,
  qty numeric(16,2) NOT NULL CHECK (qty >= 0),
  locked_approval_id uuid,
  UNIQUE (asset_group_id, year, output_id)
);

-- Kaedah 1: CFC tersedia dan bersumber
CREATE TABLE cfc_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  asset_group_id uuid REFERENCES asset_groups(id) ON DELETE CASCADE,
  scope_function_id uuid REFERENCES agency_functions(id) ON DELETE CASCADE,
  year int NOT NULL,
  amount numeric(18,2) NOT NULL CHECK (amount >= 0),
  price_basis text NOT NULL DEFAULT 'semasa' CHECK (price_basis IN ('semasa','tetap')),
  source text NOT NULL CHECK (length(source) > 0),
  locked_approval_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ===================== Kelulusan, petikan hasil, pindaan =====================
CREATE TABLE annual_approvals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  function_id uuid NOT NULL REFERENCES agency_functions(id) ON DELETE CASCADE,
  year int NOT NULL,
  status text NOT NULL CHECK (status IN ('semakan_mpc','diluluskan','dikembalikan','ditolak')),
  is_simulated boolean NOT NULL DEFAULT false,
  submitted_by uuid REFERENCES users(id),
  submitted_at timestamptz NOT NULL DEFAULT now(),
  submission_note text,
  decided_by uuid REFERENCES users(id),
  decided_at timestamptz,
  reason text,
  snapshot_id uuid
);
CREATE UNIQUE INDEX annual_approvals_open ON annual_approvals(org_id, function_id, year) WHERE status IN ('semakan_mpc','diluluskan');

CREATE TABLE result_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  function_id uuid NOT NULL REFERENCES agency_functions(id) ON DELETE CASCADE,
  year int NOT NULL,
  base_year int NOT NULL,
  version_no int NOT NULL,
  status text NOT NULL CHECK (status IN ('berkuat_kuasa','digantikan')),
  inputs jsonb NOT NULL,
  results jsonb NOT NULL,
  content_hash text NOT NULL,
  approval_id uuid REFERENCES annual_approvals(id),
  amendment_id uuid,
  approved_by uuid REFERENCES users(id),
  approved_at timestamptz NOT NULL DEFAULT now(),
  is_simulated boolean NOT NULL DEFAULT false,
  UNIQUE (org_id, function_id, year, version_no)
);
CREATE UNIQUE INDEX result_snapshots_effective ON result_snapshots(org_id, function_id, year) WHERE status = 'berkuat_kuasa';

CREATE TABLE amendments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  function_id uuid NOT NULL REFERENCES agency_functions(id) ON DELETE CASCADE,
  year int NOT NULL,
  approval_id uuid NOT NULL REFERENCES annual_approvals(id),
  snapshot_id uuid NOT NULL REFERENCES result_snapshots(id),
  entity_type text NOT NULL CHECK (entity_type IN ('kuantiti','kewangan')),
  entity_id uuid NOT NULL,
  proposed jsonb NOT NULL,
  reason text NOT NULL CHECK (length(reason) > 0),
  evidence_file_id uuid REFERENCES evidence_files(id),
  status text NOT NULL CHECK (status IN ('menunggu','diluluskan','ditolak')),
  requested_by uuid REFERENCES users(id),
  requested_at timestamptz NOT NULL DEFAULT now(),
  decided_by uuid REFERENCES users(id),
  decided_at timestamptz,
  decision_reason text,
  new_entity_id uuid,
  new_snapshot_id uuid REFERENCES result_snapshots(id)
);

-- ===================== Jejak audit =====================
CREATE TABLE audit_log (
  id bigserial PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  actor_id uuid,
  actor_label text NOT NULL,
  space text,
  org_id uuid,
  action text NOT NULL,
  entity_type text,
  entity_id text,
  detail jsonb NOT NULL DEFAULT '{}'
);
CREATE INDEX audit_log_org ON audit_log(org_id, at DESC);
