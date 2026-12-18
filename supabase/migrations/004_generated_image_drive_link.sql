-- =============================================================================
-- Migration 004: Replace Field 2 (Image Chat) with Public Generated Image Drive Link
-- Safe to run after 003_step2_public_links.sql
-- =============================================================================

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'ambassador_submissions'
      AND column_name = 'gemini_image_chat_link'
  ) AND NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'ambassador_submissions'
      AND column_name = 'generated_image_drive_link'
  ) THEN
    ALTER TABLE public.ambassador_submissions
      RENAME COLUMN gemini_image_chat_link TO generated_image_drive_link;
  ELSE
    ALTER TABLE public.ambassador_submissions
      DROP COLUMN IF EXISTS gemini_image_chat_link,
      ADD COLUMN IF NOT EXISTS generated_image_drive_link TEXT NOT NULL DEFAULT '';
  END IF;
END $$;
