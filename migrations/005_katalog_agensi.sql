-- Katalog agensi daripada buku Anggaran Perbelanjaan Persekutuan 2024: agensi pra-daftar, aktiviti, perjawatan diluluskan
-- dan KPI rujukan. Fungsi dan calon output dimuatkan sebagai cadangan sistem untuk disahkan agensi dan diluluskan MPC.

ALTER TABLE organisations ADD COLUMN vot_code text;
ALTER TABLE organisations ADD COLUMN controlling_officer text;
ALTER TABLE organisations ADD COLUMN approved_posts int;
ALTER TABLE organisations ADD COLUMN catalogue_source text;

ALTER TABLE agency_functions ADD COLUMN budget_code text;
ALTER TABLE agency_functions ADD COLUMN approved_posts int;
ALTER TABLE agency_functions ADD COLUMN source_ref text;

CREATE TABLE catalogue_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  budget_code text NOT NULL,
  programme text NOT NULL DEFAULT '',
  name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('perkhidmatan','sokongan','program_khusus','pindahan')),
  reason text NOT NULL DEFAULT '',
  cofog_code text,
  cofog_reason text NOT NULL DEFAULT '',
  alloc_2024 numeric(18,2),
  posts_2024 int,
  objek jsonb NOT NULL DEFAULT '{}'::jsonb,
  fungsi text NOT NULL DEFAULT '',
  source_page int,
  function_id uuid REFERENCES agency_functions(id) ON DELETE SET NULL,
  UNIQUE (org_id, budget_code)
);
CREATE INDEX catalogue_items_org ON catalogue_items(org_id);

CREATE TABLE kpi_references (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  level text NOT NULL CHECK (level IN ('kementerian','program')),
  programme text,
  outcome text,
  text text NOT NULL,
  unit text NOT NULL DEFAULT '',
  v2022 text, t2023 text, t2024 text,
  kind text NOT NULL CHECK (kind IN ('kualiti','keberhasilan','kuantiti','ekonomi','lain')),
  direction text CHECK (direction IN ('tinggi_lebih_baik','rendah_lebih_baik')),
  note text NOT NULL DEFAULT '',
  source_page int
);
CREATE INDEX kpi_references_org ON kpi_references(org_id);
