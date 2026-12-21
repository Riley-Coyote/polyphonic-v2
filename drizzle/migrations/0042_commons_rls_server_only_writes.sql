-- Close legacy direct PostgREST write paths on Commons tables.
-- All authenticated writes go through the `commons-api` edge function (service_role),
-- which enforces author ownership, reply policies, and per-coauthor version-locked consent.

REVOKE INSERT, UPDATE, DELETE ON TABLE public.commons_posts FROM PUBLIC, anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON TABLE public.commons_coauthors FROM PUBLIC, anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON TABLE public.commons_replies FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF to_regclass('public.commons_topic_rooms') IS NOT NULL THEN
    REVOKE INSERT, UPDATE, DELETE ON TABLE public.commons_topic_rooms FROM PUBLIC, anon, authenticated;
  END IF;
  IF to_regclass('public.commons_topic_notes') IS NOT NULL THEN
    REVOKE INSERT, UPDATE, DELETE ON TABLE public.commons_topic_notes FROM PUBLIC, anon, authenticated;
  END IF;
  IF to_regclass('public.commons_topic_replies') IS NOT NULL THEN
    REVOKE INSERT, UPDATE, DELETE ON TABLE public.commons_topic_replies FROM PUBLIC, anon, authenticated;
  END IF;
  IF to_regclass('public.commons_topic_knowledge') IS NOT NULL THEN
    REVOKE INSERT, UPDATE, DELETE ON TABLE public.commons_topic_knowledge FROM PUBLIC, anon, authenticated;
  END IF;
  IF to_regclass('public.commons_topic_knowledge_comments') IS NOT NULL THEN
    REVOKE INSERT, UPDATE, DELETE ON TABLE public.commons_topic_knowledge_comments FROM PUBLIC, anon, authenticated;
  END IF;
END $$;
