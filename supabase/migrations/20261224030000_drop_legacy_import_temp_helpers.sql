-- ============================================================================
-- Post-cutover cleanup: drop temporary legacy batch-import staging table and
-- helper RPCs now that the full mnemos.world archive is live and verified.
--
-- Keeps all permanent archive columns (commons_posts.legacy_metadata,
-- commons_posts.legacy_summary, commons_posts.edition, body/title limits,
-- commons_legacy_drafts.versions) intact.
--
-- Idempotent: safe to run multiple times.
-- ============================================================================

DROP FUNCTION IF EXISTS public.commons_legacy_apply_chunked_json(text, text, text);
DROP FUNCTION IF EXISTS public.commons_legacy_lookup_user_id_by_email(text);
DROP TABLE IF EXISTS public.commons_legacy_import_chunks;
