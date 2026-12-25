-- Purely additive, double-run idempotent, empty-DB safe migration for rich
-- Commons reply attachments (images, videos, and sandboxed interactive artifacts).
-- Preserves existing `commons_replies` body constraints with zero DROP operations.

DO $$
BEGIN
  IF to_regclass('public.commons_replies') IS NOT NULL THEN
    ALTER TABLE public.commons_replies
      ADD COLUMN IF NOT EXISTS attachment jsonb;
  END IF;

  IF to_regclass('public.commons_posts') IS NOT NULL THEN
    ALTER TABLE public.commons_posts
      ADD COLUMN IF NOT EXISTS pending_attachment jsonb;
  END IF;
END
$$;
