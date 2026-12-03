-- 004: Input buruh mengikut bilangan pekerja, data kualiti setiap output, dan data rujukan belanjawan
-- (vot Kementerian/Jabatan dan perbelanjaan mengurus Kerajaan Persekutuan).

-- Bilangan pekerja (setara sepenuh masa) bagi setiap fungsi agensi dan tahun — ukuran langsung input buruh.
CREATE TABLE workforce (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  function_id uuid NOT NULL REFERENCES agency_functions(id) ON DELETE CASCADE,
  year int NOT NULL,
  headcount numeric(14,2) NOT NULL CHECK (headcount >= 0),
  source text NOT NULL DEFAULT '',
  created_by uuid REFERENCES users(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (function_id, year)
);
CREATE INDEX workforce_org ON workforce(org_id);

-- Penunjuk kualiti bagi setiap output (diisi oleh pentadbir agensi). Tiada penunjuk/nilai = tiada pelarasan kualiti.
CREATE TABLE quality_indicators (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  output_id uuid NOT NULL UNIQUE REFERENCES outputs(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(name) > 0),
  unit text NOT NULL DEFAULT '',
  direction text NOT NULL CHECK (direction IN ('tinggi_lebih_baik','rendah_lebih_baik')),
  source text NOT NULL DEFAULT '',
  created_by uuid REFERENCES users(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE quality_values (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  output_id uuid NOT NULL REFERENCES outputs(id) ON DELETE CASCADE,
  year int NOT NULL,
  value numeric(18,6) NOT NULL CHECK (value > 0),
  source text NOT NULL DEFAULT '',
  created_by uuid REFERENCES users(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (output_id, year)
);
CREATE INDEX quality_values_org ON quality_values(org_id);

-- Kunci skop: data tahun yang telah diluluskan MPC tidak boleh ditambah, diubah atau dipadam.
CREATE OR REPLACE FUNCTION myprod_enforce_scope_lock_v2() RETURNS trigger AS $$
DECLARE rec record; fn uuid; yr int;
BEGIN
  IF TG_OP = 'DELETE' THEN rec := OLD; ELSE rec := NEW; END IF;
  IF myprod_reset_allowed(rec.org_id) THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF; RETURN NEW;
  END IF;
  IF TG_TABLE_NAME = 'workforce' THEN fn := rec.function_id; yr := rec.year;
  ELSIF TG_TABLE_NAME = 'quality_values' THEN SELECT function_id INTO fn FROM outputs WHERE id = rec.output_id; yr := rec.year;
  END IF;
  IF myprod_scope_locked(rec.org_id, fn, yr) THEN
    RAISE EXCEPTION 'SKOP_DIKUNCI: % tahun %', TG_TABLE_NAME, yr;
  END IF;
  IF TG_OP = 'UPDATE' AND (OLD.year <> NEW.year) AND myprod_scope_locked(OLD.org_id, fn, OLD.year) THEN
    RAISE EXCEPTION 'SKOP_DIKUNCI: % tahun %', TG_TABLE_NAME, OLD.year;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER workforce_scope_lock BEFORE INSERT OR UPDATE OR DELETE ON workforce FOR EACH ROW EXECUTE FUNCTION myprod_enforce_scope_lock_v2();
CREATE TRIGGER quality_values_scope_lock BEFORE INSERT OR UPDATE OR DELETE ON quality_values FOR EACH ROW EXECUTE FUNCTION myprod_enforce_scope_lock_v2();

-- Rujukan: vot (Maksud Bekalan/Pembangunan) mengikut buku Anggaran Perbelanjaan Persekutuan
CREATE TABLE vot_codes (
  book_year int NOT NULL,
  code text NOT NULL,
  name text NOT NULL,
  supply_rm numeric(18,2),
  development_rm numeric(18,2),
  source text NOT NULL,
  PRIMARY KEY (book_year, code)
);

-- Rujukan: perbelanjaan mengurus Kerajaan Persekutuan (RM juta) mengikut tahun — penyebut liputan
CREATE TABLE federal_expenditure (
  year int PRIMARY KEY,
  operating_rm_million numeric(14,1) NOT NULL,
  status text NOT NULL CHECK (status IN ('sebenar','anggaran','belanjawan')),
  source text NOT NULL
);
