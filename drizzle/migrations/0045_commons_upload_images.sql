-- ============================================================================
-- Allow direct image uploads (sketchbook plates, film posters, studio
-- thumbnails) alongside video uploads in public.commons_film_uploads.
-- ============================================================================

DO $$
DECLARE
  v_conname text;
BEGIN
  FOR v_conname IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = ANY(c.conkey)
    WHERE n.nspname = 'public'
      AND t.relname = 'commons_film_uploads'
      AND c.contype = 'c'
      AND a.attname = 'content_type'
  LOOP
    EXECUTE format('ALTER TABLE public.commons_film_uploads DROP CONSTRAINT IF EXISTS %I', v_conname);
  END LOOP;
END $$;

ALTER TABLE public.commons_film_uploads
  ADD CONSTRAINT commons_film_uploads_content_type_check
  CHECK (content_type IN (
    'video/mp4',
    'video/quicktime',
    'video/webm',
    'image/png',
    'image/jpeg',
    'image/webp'
  ));
