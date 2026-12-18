-- =============================================================================
-- Google Student Ambassador Portal 2026 - Initial Database Migration
-- Target: Supabase PostgreSQL
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Ambassadors (synced from live Excel source of truth)
CREATE TABLE IF NOT EXISTS public.ambassadors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  mobile_number TEXT DEFAULT '',
  college_name TEXT DEFAULT '',
  department TEXT DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  last_synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ambassadors_email_lower ON public.ambassadors (LOWER(email));
CREATE INDEX IF NOT EXISTS idx_ambassadors_active ON public.ambassadors (is_active);
CREATE INDEX IF NOT EXISTS idx_ambassadors_college ON public.ambassadors (college_name);
CREATE INDEX IF NOT EXISTS idx_ambassadors_department ON public.ambassadors (department);

-- 2. Survey Settings (Pre Survey always unlocked; Post Survey admin-controlled)
CREATE TABLE IF NOT EXISTS public.survey_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  survey_type TEXT NOT NULL UNIQUE CHECK (survey_type IN ('pre_survey', 'post_survey')),
  survey_url TEXT NOT NULL,
  is_unlocked BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Seed default survey settings
INSERT INTO public.survey_settings (survey_type, survey_url, is_unlocked)
VALUES
  ('pre_survey', 'https://producttrialsurvey.geministudentambassador.com/', TRUE),
  ('post_survey', 'https://producttrialfeedback.geministudentambassador.com/', TRUE)
ON CONFLICT (survey_type) DO NOTHING;

-- 3. Survey Completions (ONLY populated via verified Google Forms webhook)
CREATE TABLE IF NOT EXISTS public.survey_completions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ambassador_id UUID NOT NULL REFERENCES public.ambassadors(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  survey_type TEXT NOT NULL CHECK (survey_type IN ('pre_survey', 'post_survey')),
  status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('completed')),
  response_id TEXT NOT NULL,
  submitted_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_survey_completion_ambassador_type UNIQUE (ambassador_id, survey_type),
  CONSTRAINT uq_survey_completion_response UNIQUE (survey_type, response_id)
);

CREATE INDEX IF NOT EXISTS idx_survey_completions_ambassador ON public.survey_completions (ambassador_id);
CREATE INDEX IF NOT EXISTS idx_survey_completions_email ON public.survey_completions (LOWER(email));
CREATE INDEX IF NOT EXISTS idx_survey_completions_type ON public.survey_completions (survey_type);

-- 4. Certificates (generated once both surveys are verified)
CREATE TABLE IF NOT EXISTS public.certificates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ambassador_id UUID NOT NULL UNIQUE REFERENCES public.ambassadors(id) ON DELETE CASCADE,
  certificate_id TEXT NOT NULL UNIQUE,
  certificate_url TEXT NOT NULL,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_certificates_cert_id ON public.certificates (certificate_id);

-- 5. Admin Users
CREATE TABLE IF NOT EXISTS public.admin_users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'admin' CHECK (role = 'admin'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Audit Logs
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id TEXT NOT NULL,
  action TEXT NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON public.audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON public.audit_logs (action);

-- 7. App Settings (server-side config: Excel URL override, sync stats, certificate layout)
CREATE TABLE IF NOT EXISTS public.app_settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Updated_at trigger helper
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_ambassadors_updated_at ON public.ambassadors;
CREATE TRIGGER trg_ambassadors_updated_at
  BEFORE UPDATE ON public.ambassadors
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_survey_settings_updated_at ON public.survey_settings;
CREATE TRIGGER trg_survey_settings_updated_at
  BEFORE UPDATE ON public.survey_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_app_settings_updated_at ON public.app_settings;
CREATE TRIGGER trg_app_settings_updated_at
  BEFORE UPDATE ON public.app_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- =============================================================================
-- Row Level Security (RLS)
-- All application reads/writes go through the authenticated Next.js backend
-- using SUPABASE_SERVICE_ROLE_KEY. Anon/client roles are locked down.
-- =============================================================================

ALTER TABLE public.ambassadors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.survey_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.survey_completions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.certificates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;

-- Explicit deny-all policies for anon & authenticated public Supabase keys
-- (Service role bypasses RLS automatically on the server)
DROP POLICY IF EXISTS "Deny public access on ambassadors" ON public.ambassadors;
CREATE POLICY "Deny public access on ambassadors" ON public.ambassadors FOR ALL TO anon, authenticated USING (false);

DROP POLICY IF EXISTS "Deny public access on survey_settings" ON public.survey_settings;
CREATE POLICY "Deny public access on survey_settings" ON public.survey_settings FOR ALL TO anon, authenticated USING (false);

DROP POLICY IF EXISTS "Deny public access on survey_completions" ON public.survey_completions;
CREATE POLICY "Deny public access on survey_completions" ON public.survey_completions FOR ALL TO anon, authenticated USING (false);

DROP POLICY IF EXISTS "Deny public access on certificates" ON public.certificates;
CREATE POLICY "Deny public access on certificates" ON public.certificates FOR ALL TO anon, authenticated USING (false);

DROP POLICY IF EXISTS "Deny public access on admin_users" ON public.admin_users;
CREATE POLICY "Deny public access on admin_users" ON public.admin_users FOR ALL TO anon, authenticated USING (false);

DROP POLICY IF EXISTS "Deny public access on audit_logs" ON public.audit_logs;
CREATE POLICY "Deny public access on audit_logs" ON public.audit_logs FOR ALL TO anon, authenticated USING (false);

DROP POLICY IF EXISTS "Deny public access on app_settings" ON public.app_settings;
CREATE POLICY "Deny public access on app_settings" ON public.app_settings FOR ALL TO anon, authenticated USING (false);

-- 8. Ambassador Step 2 Public Link Submissions
CREATE TABLE IF NOT EXISTS public.ambassador_submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ambassador_id UUID NOT NULL UNIQUE REFERENCES public.ambassadors(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  full_name TEXT NOT NULL,
  gemini_plan_2027_link TEXT NOT NULL,
  generated_image_drive_link TEXT NOT NULL,
  google_docs_public_link TEXT NOT NULL,
  lyria_chat_link TEXT NOT NULL,
  lyria_mp3_drive_link TEXT NOT NULL,
  sheet_synced BOOLEAN NOT NULL DEFAULT FALSE,
  sheet_synced_at TIMESTAMPTZ,
  sheet_sync_error TEXT,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ambassador_submissions_email ON public.ambassador_submissions (LOWER(email));

DROP TRIGGER IF EXISTS trg_ambassador_submissions_updated_at ON public.ambassador_submissions;
CREATE TRIGGER trg_ambassador_submissions_updated_at
  BEFORE UPDATE ON public.ambassador_submissions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.ambassador_submissions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Deny public access on ambassador_submissions" ON public.ambassador_submissions;
CREATE POLICY "Deny public access on ambassador_submissions"
  ON public.ambassador_submissions FOR ALL TO anon, authenticated USING (false);
