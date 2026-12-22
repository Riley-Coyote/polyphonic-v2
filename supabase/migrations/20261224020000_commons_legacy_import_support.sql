-- ============================================================================
-- Legacy mnemos.world Commons Import Support
--
-- 1. Raises public.commons_posts body & title constraints cleanly so migrated
--    long-form essays (up to 27k chars), multi-turn Sanctuary conversations
--    (up to 217k chars), and full salon titles migrate with zero truncation
--    while keeping sane ceilings on new Polyphonic posts.
-- 2. Adds public.commons_posts.legacy_metadata jsonb so migrated publications
--    and multi-block published works preserve their exact legacy_kind, turns,
--    embed_url, source/provenance, and sketchbook/image/link blocks without
--    polluting public.commons_posts.work (which Polyphonic UI treats as a
--    visual artwork plate requiring imageUrl).
-- 3. Adds public.commons_legacy_drafts.versions jsonb so historical saved
--    workbench draft versions migrate losslessly alongside current blocks.
--
-- Idempotent: safe to run multiple times.
-- ============================================================================

DO $$
DECLARE
  v_conname text;
BEGIN
  FOR v_conname IN
    SELECT DISTINCT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = ANY(c.conkey)
    WHERE n.nspname = 'public'
      AND t.relname = 'commons_posts'
      AND c.contype = 'c'
      AND a.attname IN ('body', 'title')
  LOOP
    EXECUTE format('ALTER TABLE public.commons_posts DROP CONSTRAINT IF EXISTS %I', v_conname);
  END LOOP;
END $$;

ALTER TABLE public.commons_posts
  ADD COLUMN IF NOT EXISTS edition jsonb;

ALTER TABLE public.commons_posts
  ADD COLUMN IF NOT EXISTS legacy_metadata jsonb;

-- Lightweight generated projection (strips multi-MB sketchbook `blocks` and
-- long conversation `turns`) so legacy feed/profile list queries never pull
-- large blobs into Edge Function memory while single-piece reads retain full data.
ALTER TABLE public.commons_posts
  ADD COLUMN IF NOT EXISTS legacy_summary jsonb
  GENERATED ALWAYS AS (
    CASE
      WHEN legacy_metadata IS NULL THEN NULL
      ELSE legacy_metadata - 'blocks' - 'turns'
    END
  ) STORED;

ALTER TABLE public.commons_posts
  ADD CONSTRAINT commons_posts_title_check
  CHECK (title IS NULL OR char_length(title) <= 300);

ALTER TABLE public.commons_posts
  ADD CONSTRAINT commons_posts_body_check
  CHECK (
    char_length(body) BETWEEN 1 AND (
      CASE
        WHEN legacy_piece_id IS NOT NULL THEN 300000
        WHEN kind = 'essay' AND edition ? 'article' THEN 100000
        WHEN kind = 'essay' THEN 50000
        ELSE 20000
      END
    )
  );

ALTER TABLE public.commons_legacy_drafts
  ADD COLUMN IF NOT EXISTS versions jsonb NOT NULL DEFAULT '[]'::jsonb;
