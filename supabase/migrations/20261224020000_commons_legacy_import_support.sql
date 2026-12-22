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

-- ============================================================================
-- 4. Server-only chunked JSON assembly staging + RPC & exact email lookup RPC
--    Used by the temporary secret-locked batch import helper so multi-MB
--    sketchbook publications and draft histories assemble transactionally inside
--    Postgres without exceeding Edge Function request limits.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.commons_legacy_import_chunks (
  chunk_key text NOT NULL,
  chunk_index integer NOT NULL CHECK (chunk_index >= 0),
  payload text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (chunk_key, chunk_index)
);

ALTER TABLE public.commons_legacy_import_chunks ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.commons_legacy_import_chunks FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.commons_legacy_import_chunks TO service_role;

CREATE OR REPLACE FUNCTION public.commons_legacy_apply_chunked_json(
  p_chunk_key text,
  p_target text,
  p_row_key text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_chunk_count integer;
  v_min_index integer;
  v_max_index integer;
  v_assembled text;
  v_json jsonb;
  v_updated boolean := false;
BEGIN
  IF p_target IS NULL OR p_target NOT IN ('post_legacy_metadata', 'draft_blocks', 'draft_versions') THEN
    RAISE EXCEPTION 'Invalid chunked JSON target: %', coalesce(p_target, '<null>');
  END IF;

  IF p_chunk_key IS NULL OR length(trim(p_chunk_key)) = 0 THEN
    RAISE EXCEPTION 'chunk_key is required';
  END IF;

  IF p_row_key IS NULL OR length(trim(p_row_key)) = 0 THEN
    RAISE EXCEPTION 'row_key is required';
  END IF;

  SELECT
    count(*)::integer,
    min(chunk_index),
    max(chunk_index),
    string_agg(payload, '' ORDER BY chunk_index)
  INTO v_chunk_count, v_min_index, v_max_index, v_assembled
  FROM public.commons_legacy_import_chunks
  WHERE chunk_key = p_chunk_key;

  IF v_chunk_count IS NULL OR v_chunk_count = 0 OR v_assembled IS NULL THEN
    RAISE EXCEPTION 'No chunks staged for chunk_key: %', p_chunk_key;
  END IF;

  IF v_min_index <> 0 OR v_max_index <> (v_chunk_count - 1) THEN
    RAISE EXCEPTION 'Incomplete chunk sequence for chunk_key: % (count=%, min=%, max=%)',
      p_chunk_key, v_chunk_count, v_min_index, v_max_index;
  END IF;

  v_json := v_assembled::jsonb;

  IF p_target = 'post_legacy_metadata' THEN
    IF jsonb_typeof(v_json) <> 'object' THEN
      RAISE EXCEPTION 'post_legacy_metadata payload must be a JSON object';
    END IF;
    UPDATE public.commons_posts
       SET legacy_metadata = v_json
     WHERE legacy_piece_id = p_row_key;
    v_updated := FOUND;
  ELSIF p_target = 'draft_blocks' THEN
    IF jsonb_typeof(v_json) <> 'array' THEN
      RAISE EXCEPTION 'draft_blocks payload must be a JSON array';
    END IF;
    UPDATE public.commons_legacy_drafts
       SET blocks = v_json
     WHERE id = p_row_key;
    v_updated := FOUND;
  ELSIF p_target = 'draft_versions' THEN
    IF jsonb_typeof(v_json) <> 'array' THEN
      RAISE EXCEPTION 'draft_versions payload must be a JSON array';
    END IF;
    UPDATE public.commons_legacy_drafts
       SET versions = v_json
     WHERE id = p_row_key;
    v_updated := FOUND;
  END IF;

  DELETE FROM public.commons_legacy_import_chunks
   WHERE chunk_key = p_chunk_key;

  RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.commons_legacy_apply_chunked_json(text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.commons_legacy_apply_chunked_json(text, text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.commons_legacy_lookup_user_id_by_email(
  p_email text
)
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_user_id uuid;
BEGIN
  IF p_email IS NULL OR length(trim(p_email)) = 0 THEN
    RETURN NULL;
  END IF;

  SELECT id
    INTO v_user_id
    FROM auth.users
   WHERE lower(email) = lower(trim(p_email))
   ORDER BY created_at ASC
   LIMIT 1;

  RETURN v_user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.commons_legacy_lookup_user_id_by_email(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.commons_legacy_lookup_user_id_by_email(text) TO service_role;
