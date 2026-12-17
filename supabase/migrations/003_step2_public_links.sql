-- =============================================================================
-- Migration 003: Replace Step 2 columns with the 5 public submission links
-- Safe to run on existing databases (after 001/002) or freshly created tables
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.ambassador_submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ambassador_id UUID NOT NULL UNIQUE REFERENCES public.ambassadors(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  full_name TEXT NOT NULL,
  gemini_plan_2027_link TEXT NOT NULL DEFAULT '',
  gemini_image_chat_link TEXT NOT NULL DEFAULT '',
  google_docs_public_link TEXT NOT NULL DEFAULT '',
  lyria_chat_link TEXT NOT NULL DEFAULT '',
  lyria_mp3_drive_link TEXT NOT NULL DEFAULT '',
  sheet_synced BOOLEAN NOT NULL DEFAULT FALSE,
  sheet_synced_at TIMESTAMPTZ,
  sheet_sync_error TEXT,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Remove any legacy 2-field Step 2 rows before upgrading columns
DELETE FROM public.ambassador_submissions;

ALTER TABLE public.ambassador_submissions
  DROP COLUMN IF EXISTS drive_link,
  DROP COLUMN IF EXISTS gemini_chat_link,
  ADD COLUMN IF NOT EXISTS gemini_plan_2027_link TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS gemini_image_chat_link TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS google_docs_public_link TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS lyria_chat_link TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS lyria_mp3_drive_link TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_ambassador_submissions_email ON public.ambassador_submissions (LOWER(email));

DROP TRIGGER IF EXISTS trg_ambassador_submissions_updated_at ON public.ambassador_submissions;
CREATE TRIGGER trg_ambassador_submissions_updated_at
  BEFORE UPDATE ON public.ambassador_submissions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.ambassador_submissions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Deny public access on ambassador_submissions" ON public.ambassador_submissions;
CREATE POLICY "Deny public access on ambassador_submissions"
  ON public.ambassador_submissions FOR ALL TO anon, authenticated USING (false);
