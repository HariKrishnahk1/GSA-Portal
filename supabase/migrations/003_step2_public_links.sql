-- =============================================================================
-- Migration 003: Replace Step 2 columns with the 5 public submission links
-- =============================================================================

DELETE FROM public.ambassador_submissions;

ALTER TABLE IF EXISTS public.ambassador_submissions
  DROP COLUMN IF EXISTS drive_link,
  DROP COLUMN IF EXISTS gemini_chat_link,
  ADD COLUMN IF NOT EXISTS gemini_plan_2027_link TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS gemini_image_chat_link TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS google_docs_public_link TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS lyria_chat_link TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS lyria_mp3_drive_link TEXT NOT NULL DEFAULT '';
