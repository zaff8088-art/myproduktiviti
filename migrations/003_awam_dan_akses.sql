-- 003: Akaun orang awam, pengesahan e-mel, set semula kata laluan, geran akses data mentah oleh MPC,
-- dan penanda set data demo (supaya ruang demo XYZ kekal 1 agensi sementara dashboard nasional demo
-- boleh menunjukkan beberapa agensi).

-- Peranan baharu: orang awam (lihat indeks nasional dan 10 fungsi sahaja)
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('mpc_admin','mpc_approver','agency_officer','public'));
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified_at timestamptz;

-- Pautan e-mel sekali guna: pengesahan pendaftaran awam dan set semula kata laluan (token disimpan sebagai cincangan)
CREATE TABLE email_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('daftar_awam','set_semula')),
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX email_tokens_user ON email_tokens(user_id, purpose);

-- Akses data mentah yang diberikan oleh MPC kepada pentadbir bagi jabatan tertentu sahaja
CREATE TABLE data_access_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  granted_by uuid REFERENCES users(id),
  granted_at timestamptz NOT NULL DEFAULT now(),
  note text NOT NULL DEFAULT '',
  revoked_by uuid REFERENCES users(id),
  revoked_at timestamptz
);
CREATE UNIQUE INDEX data_access_grants_active ON data_access_grants(user_id, org_id) WHERE revoked_at IS NULL;

-- Set data demo: NULL/'xyz' = demonstrasi Agensi XYZ (ruang /demo); 'nasional' = agensi demo tambahan untuk dashboard nasional
ALTER TABLE organisations ADD COLUMN IF NOT EXISTS demo_set text;
