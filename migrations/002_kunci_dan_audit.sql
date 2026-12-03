-- MyProduktiviti — penguatkuasaan kunci pada peringkat pangkalan data (migrasi 002)
-- Kunci dikuatkuasakan oleh trigger supaya borang, API, import dan kerja latar tertakluk kepada peraturan yang sama.
-- Konteks khas (SET LOCAL dalam transaksi sahaja):
--   myprod.pindaan_id  = id pindaan yang diluluskan MPC (hanya boleh menukar is_current/superseded_by)
--   myprod.reset_ruang = 'demo' atau 'ujian' (operasi tetap semula; hanya untuk organisasi dalam ruang itu)

CREATE OR REPLACE FUNCTION myprod_reset_allowed(p_org uuid) RETURNS boolean AS $$
DECLARE ctx text := current_setting('myprod.reset_ruang', true);
DECLARE sp text;
BEGIN
  IF ctx IS NULL OR ctx = '' THEN RETURN false; END IF;
  SELECT space INTO sp FROM organisations WHERE id = p_org;
  RETURN sp IS NOT NULL AND sp = ctx AND sp IN ('demo','ujian');
END $$ LANGUAGE plpgsql STABLE;

CREATE OR REPLACE FUNCTION myprod_pindaan_ctx() RETURNS boolean AS $$
DECLARE ctx text := current_setting('myprod.pindaan_id', true);
BEGIN
  RETURN ctx IS NOT NULL AND ctx <> '';
END $$ LANGUAGE plpgsql STABLE;

-- Adakah skop (organisasi, fungsi, tahun) telah diluluskan MPC?
-- p_function NULL = rekod rentas fungsi: dikunci jika mana-mana fungsi agensi pada tahun itu telah diluluskan.
CREATE OR REPLACE FUNCTION myprod_scope_locked(p_org uuid, p_function uuid, p_year int) RETURNS boolean AS $$
BEGIN
  IF p_function IS NULL THEN
    RETURN EXISTS (SELECT 1 FROM annual_approvals WHERE org_id = p_org AND year = p_year AND status = 'diluluskan');
  END IF;
  RETURN EXISTS (SELECT 1 FROM annual_approvals WHERE org_id = p_org AND function_id = p_function AND year = p_year AND status = 'diluluskan');
END $$ LANGUAGE plpgsql STABLE;

-- Kunci baris: rekod yang dikunci tidak boleh dikemas kini atau dipadam.
CREATE OR REPLACE FUNCTION myprod_enforce_row_lock() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.locked_approval_id IS NOT NULL AND NOT myprod_reset_allowed(OLD.org_id) THEN
      RAISE EXCEPTION 'REKOD_DIKUNCI: % %', TG_TABLE_NAME, OLD.id;
    END IF;
    RETURN OLD;
  END IF;
  IF OLD.locked_approval_id IS NOT NULL THEN
    IF myprod_reset_allowed(OLD.org_id) THEN RETURN NEW; END IF;
    IF myprod_pindaan_ctx()
       AND (to_jsonb(NEW) - 'is_current' - 'superseded_by' - 'updated_at') = (to_jsonb(OLD) - 'is_current' - 'superseded_by' - 'updated_at') THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'REKOD_DIKUNCI: % %', TG_TABLE_NAME, OLD.id;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- Kunci skop: rekod baharu tidak boleh dimasukkan ke dalam skop yang telah diluluskan.
CREATE OR REPLACE FUNCTION myprod_enforce_scope_lock() RETURNS trigger AS $$
DECLARE fn uuid; yr int; locked boolean := false; parent_locked uuid;
BEGIN
  IF NEW.locked_approval_id IS NOT NULL THEN RETURN NEW; END IF; -- operasi mengunci / rekod versi pindaan
  IF myprod_pindaan_ctx() OR myprod_reset_allowed(NEW.org_id) THEN RETURN NEW; END IF;
  IF TG_TABLE_NAME = 'quantities' THEN
    SELECT function_id INTO fn FROM outputs WHERE id = NEW.output_id; yr := NEW.year;
    locked := myprod_scope_locked(NEW.org_id, fn, yr);
  ELSIF TG_TABLE_NAME = 'financial_records' THEN
    locked := myprod_scope_locked(NEW.org_id, NEW.scope_function_id, NEW.year);
  ELSIF TG_TABLE_NAME = 'cost_allocations' THEN
    SELECT locked_approval_id, scope_function_id, year INTO parent_locked, fn, yr FROM financial_records WHERE id = NEW.record_id;
    locked := parent_locked IS NOT NULL OR myprod_scope_locked(NEW.org_id, fn, yr);
  ELSIF TG_TABLE_NAME IN ('asset_movements','asset_allocations') THEN
    SELECT scope_function_id INTO fn FROM asset_groups WHERE id = NEW.asset_group_id;
    locked := myprod_scope_locked(NEW.org_id, fn, NEW.year);
  ELSIF TG_TABLE_NAME IN ('cfc_records','allocation_bases') THEN
    locked := myprod_scope_locked(NEW.org_id, NEW.scope_function_id, NEW.year);
  END IF;
  IF locked THEN
    RAISE EXCEPTION 'SKOP_DIKUNCI: % tahun %', TG_TABLE_NAME, COALESCE(yr, NEW.year);
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['quantities','financial_records','cost_allocations','allocation_bases','asset_groups','asset_movements','asset_allocations','cfc_records'] LOOP
    EXECUTE format('CREATE TRIGGER %I_row_lock BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION myprod_enforce_row_lock()', t, t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['quantities','financial_records','cost_allocations','allocation_bases','asset_movements','asset_allocations','cfc_records'] LOOP
    EXECUTE format('CREATE TRIGGER %I_scope_lock BEFORE INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION myprod_enforce_scope_lock()', t, t);
  END LOOP;
END $$;

-- Definisi yang diluluskan dikunci: perubahan mewujudkan versi baharu.
CREATE OR REPLACE FUNCTION myprod_enforce_definition_lock() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.is_locked AND NOT myprod_reset_allowed(OLD.org_id) THEN RAISE EXCEPTION 'REKOD_DIKUNCI: definisi %', OLD.id; END IF;
    RETURN OLD;
  END IF;
  IF OLD.is_locked AND NOT myprod_reset_allowed(OLD.org_id) THEN
    RAISE EXCEPTION 'REKOD_DIKUNCI: definisi %', OLD.id;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER output_definitions_lock BEFORE UPDATE OR DELETE ON output_definitions
  FOR EACH ROW EXECUTE FUNCTION myprod_enforce_definition_lock();

-- Kelulusan yang telah diputuskan "diluluskan" tidak boleh diubah.
CREATE OR REPLACE FUNCTION myprod_enforce_approval_lock() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status = 'diluluskan' AND NOT myprod_reset_allowed(OLD.org_id) THEN RAISE EXCEPTION 'REKOD_DIKUNCI: kelulusan %', OLD.id; END IF;
    RETURN OLD;
  END IF;
  IF OLD.status = 'diluluskan' AND NOT myprod_reset_allowed(OLD.org_id) THEN
    RAISE EXCEPTION 'REKOD_DIKUNCI: kelulusan %', OLD.id;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER annual_approvals_lock BEFORE UPDATE OR DELETE ON annual_approvals
  FOR EACH ROW EXECUTE FUNCTION myprod_enforce_approval_lock();

-- Petikan hasil rasmi tidak boleh diubah; hanya status boleh bertukar kepada 'digantikan'.
CREATE OR REPLACE FUNCTION myprod_enforce_snapshot_immutable() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF NOT myprod_reset_allowed(OLD.org_id) THEN RAISE EXCEPTION 'REKOD_DIKUNCI: petikan hasil %', OLD.id; END IF;
    RETURN OLD;
  END IF;
  IF myprod_reset_allowed(OLD.org_id) THEN RETURN NEW; END IF;
  IF OLD.status = 'berkuat_kuasa' AND NEW.status = 'digantikan'
     AND (to_jsonb(NEW) - 'status') = (to_jsonb(OLD) - 'status') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'REKOD_DIKUNCI: petikan hasil %', OLD.id;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER result_snapshots_immutable BEFORE UPDATE OR DELETE ON result_snapshots
  FOR EACH ROW EXECUTE FUNCTION myprod_enforce_snapshot_immutable();

-- Versi rujukan yang diterbitkan tidak boleh ditulis semula secara senyap.
CREATE OR REPLACE FUNCTION myprod_enforce_reference_published() RETURNS trigger AS $$
DECLARE st text; vid text;
BEGIN
  vid := CASE WHEN TG_OP = 'DELETE' THEN OLD.version_id ELSE NEW.version_id END;
  IF TG_TABLE_NAME = 'cfc_rates' THEN
    SELECT status INTO st FROM cfc_rate_versions WHERE id = vid;
  ELSE
    SELECT status INTO st FROM deflator_versions WHERE id = vid;
  END IF;
  IF st = 'diterbitkan' AND current_setting('myprod.seed_rujukan', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'REKOD_DIKUNCI: versi rujukan % telah diterbitkan; wujudkan versi baharu', vid;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER deflators_published BEFORE INSERT OR UPDATE OR DELETE ON deflators FOR EACH ROW EXECUTE FUNCTION myprod_enforce_reference_published();
CREATE TRIGGER labour_rates_published BEFORE INSERT OR UPDATE OR DELETE ON labour_rates FOR EACH ROW EXECUTE FUNCTION myprod_enforce_reference_published();
CREATE TRIGGER cfc_rates_published BEFORE INSERT OR UPDATE OR DELETE ON cfc_rates FOR EACH ROW EXECUTE FUNCTION myprod_enforce_reference_published();

-- Log audit hanya boleh ditambah.
CREATE OR REPLACE FUNCTION myprod_audit_append_only() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' AND OLD.org_id IS NOT NULL AND myprod_reset_allowed(OLD.org_id) THEN RETURN OLD; END IF;
  RAISE EXCEPTION 'Log audit tidak boleh diubah atau dipadam';
END $$ LANGUAGE plpgsql;
CREATE TRIGGER audit_log_append_only BEFORE UPDATE OR DELETE ON audit_log FOR EACH ROW EXECUTE FUNCTION myprod_audit_append_only();
