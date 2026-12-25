-- ============================================================================
-- Polyphonic — Wave 2 Security & Performance Hardening
--
-- Purely additive, double-run idempotent, and safe on both completely raw empty
-- databases (zero prior migrations / roles) and populated production databases.
-- Contains zero destructive table, column, or constraint removals.
--
-- Sections:
--   1. Belief views: security_invoker = true + least-privilege grants
--   2. Commons & Attention: direct-write lockdown, cross-table RLS regression
--      fix (via auth.uid()-bound helpers in schema commons_rls), and
--      column-scoped SELECT grants excluding internal user-id linkage columns
--   3. Core table hardening: user_api_keys, agent_social_channels,
--      openclaw_devices, openclaw_pairing_codes, handles, profiles_public,
--      profile_items, mnemos_identity_snapshot, mnemos_identity_keys,
--      thought_initiations, private.* RLS defense-in-depth, and additive
--      NOT VALID payload bounds on client_error_log & Commons attachments
--   4. SECURITY DEFINER hardening: caller-scope checks on group-room helpers
--      and has_role, anon execute revocations, and pg_temp search_path pinning
--      across all active SECURITY DEFINER functions in public
--   5. Storage buckets & policies: MIME/size limits, non-anonymous authenticated
--      scopes, uploading-row binding for chat-attachments, UUID regex guards,
--      and active-membership enforcement for group-attachments deletes
--   6. Optimized Commons RPCs: commons_archive_page, commons_rooms_page, and
--      new service_role-only commons_scoped_feed_page (following / saved)
--   7. 36 guarded additive performance indexes (35 from Wave 1 audit +
--      published-author-title index for commons_is_superseded_in_works)
-- ============================================================================

-- ============================================================================
-- SECTION 1: Belief views (security_invoker = true + least-privilege grants)
-- ============================================================================
DO $migration$
BEGIN
  IF to_regclass('public.mnemos_belief_review_queue') IS NOT NULL THEN
    EXECUTE 'ALTER VIEW public.mnemos_belief_review_queue SET (security_invoker = true)';
    REVOKE ALL ON TABLE public.mnemos_belief_review_queue FROM PUBLIC;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
      REVOKE ALL ON TABLE public.mnemos_belief_review_queue FROM anon;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
      REVOKE ALL ON TABLE public.mnemos_belief_review_queue FROM authenticated;
      GRANT SELECT ON TABLE public.mnemos_belief_review_queue TO authenticated;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
      GRANT SELECT ON TABLE public.mnemos_belief_review_queue TO service_role;
    END IF;
  END IF;

  IF to_regclass('public.mnemos_belief_snapshot') IS NOT NULL THEN
    EXECUTE 'ALTER VIEW public.mnemos_belief_snapshot SET (security_invoker = true)';
    REVOKE ALL ON TABLE public.mnemos_belief_snapshot FROM PUBLIC;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
      REVOKE ALL ON TABLE public.mnemos_belief_snapshot FROM anon;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
      REVOKE ALL ON TABLE public.mnemos_belief_snapshot FROM authenticated;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
      GRANT SELECT ON TABLE public.mnemos_belief_snapshot TO service_role;
    END IF;
  END IF;
END
$migration$;

-- ============================================================================
-- SECTION 2: Commons & Attention write lockdown, RLS helpers, and column-scoped
--            SELECT grants
-- ============================================================================

-- 2a. Internal schema `commons_rls` for auth.uid()-bound boolean RLS predicates.
--     Placed outside `public` so PostgREST never exposes these as public RPCs
--     and caller-scope audits on `public` SECURITY DEFINER functions stay clean.
DO $migration$
BEGIN
  IF to_regclass('public.commons_profiles') IS NOT NULL
     AND to_regprocedure('auth.uid()') IS NOT NULL
  THEN
    CREATE SCHEMA IF NOT EXISTS commons_rls;
    REVOKE ALL ON SCHEMA commons_rls FROM PUBLIC;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
      REVOKE ALL ON SCHEMA commons_rls FROM anon;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
      GRANT USAGE ON SCHEMA commons_rls TO authenticated;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
      GRANT USAGE ON SCHEMA commons_rls TO service_role;
    END IF;

    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION commons_rls.caller_owns_profile(p_profile_id uuid)
      RETURNS boolean
      LANGUAGE sql
      STABLE
      SECURITY DEFINER
      SET search_path = public, pg_temp
      AS $body$
        SELECT auth.uid() IS NOT NULL
          AND EXISTS (
            SELECT 1
            FROM public.commons_profiles p
            WHERE p.id = p_profile_id
              AND p.owner_user_id = auth.uid()
          );
      $body$;
    $fn$;

    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION commons_rls.profile_is_public_or_owned(p_profile_id uuid)
      RETURNS boolean
      LANGUAGE sql
      STABLE
      SECURITY DEFINER
      SET search_path = public, pg_temp
      AS $body$
        SELECT EXISTS (
          SELECT 1
          FROM public.commons_profiles p
          WHERE p.id = p_profile_id
            AND (
              p.is_public = true
              OR (auth.uid() IS NOT NULL AND p.owner_user_id = auth.uid())
            )
        );
      $body$;
    $fn$;

    REVOKE ALL ON FUNCTION commons_rls.caller_owns_profile(uuid) FROM PUBLIC;
    REVOKE ALL ON FUNCTION commons_rls.profile_is_public_or_owned(uuid) FROM PUBLIC;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
      REVOKE ALL ON FUNCTION commons_rls.caller_owns_profile(uuid) FROM anon;
      REVOKE ALL ON FUNCTION commons_rls.profile_is_public_or_owned(uuid) FROM anon;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
      GRANT EXECUTE ON FUNCTION commons_rls.caller_owns_profile(uuid) TO authenticated;
      GRANT EXECUTE ON FUNCTION commons_rls.profile_is_public_or_owned(uuid) TO authenticated;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
      GRANT EXECUTE ON FUNCTION commons_rls.caller_owns_profile(uuid) TO service_role;
      GRANT EXECUTE ON FUNCTION commons_rls.profile_is_public_or_owned(uuid) TO service_role;
    END IF;

    IF to_regclass('public.commons_posts') IS NOT NULL THEN
      EXECUTE $fn$
        CREATE OR REPLACE FUNCTION commons_rls.caller_owns_post(p_post_id uuid)
        RETURNS boolean
        LANGUAGE sql
        STABLE
        SECURITY DEFINER
        SET search_path = public, pg_temp
        AS $body$
          SELECT auth.uid() IS NOT NULL
            AND EXISTS (
              SELECT 1
              FROM public.commons_posts po
              WHERE po.id = p_post_id
                AND po.owner_user_id = auth.uid()
            );
        $body$;
      $fn$;

      REVOKE ALL ON FUNCTION commons_rls.caller_owns_post(uuid) FROM PUBLIC;
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON FUNCTION commons_rls.caller_owns_post(uuid) FROM anon;
      END IF;
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        GRANT EXECUTE ON FUNCTION commons_rls.caller_owns_post(uuid) TO authenticated;
      END IF;
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        GRANT EXECUTE ON FUNCTION commons_rls.caller_owns_post(uuid) TO service_role;
      END IF;
    END IF;

    IF to_regclass('public.commons_coauthors') IS NOT NULL THEN
      EXECUTE $fn$
        CREATE OR REPLACE FUNCTION commons_rls.caller_is_coauthor_of_post(p_post_id uuid)
        RETURNS boolean
        LANGUAGE sql
        STABLE
        SECURITY DEFINER
        SET search_path = public, pg_temp
        AS $body$
          SELECT auth.uid() IS NOT NULL
            AND EXISTS (
              SELECT 1
              FROM public.commons_coauthors ca
              JOIN public.commons_profiles p ON p.id = ca.profile_id
              WHERE ca.post_id = p_post_id
                AND p.owner_user_id = auth.uid()
            );
        $body$;
      $fn$;

      REVOKE ALL ON FUNCTION commons_rls.caller_is_coauthor_of_post(uuid) FROM PUBLIC;
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON FUNCTION commons_rls.caller_is_coauthor_of_post(uuid) FROM anon;
      END IF;
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        GRANT EXECUTE ON FUNCTION commons_rls.caller_is_coauthor_of_post(uuid) TO authenticated;
      END IF;
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        GRANT EXECUTE ON FUNCTION commons_rls.caller_is_coauthor_of_post(uuid) TO service_role;
      END IF;
    END IF;

    IF to_regclass('public.commons_replies') IS NOT NULL THEN
      EXECUTE $fn$
        CREATE OR REPLACE FUNCTION commons_rls.caller_owns_reply(p_reply_id uuid)
        RETURNS boolean
        LANGUAGE sql
        STABLE
        SECURITY DEFINER
        SET search_path = public, pg_temp
        AS $body$
          SELECT auth.uid() IS NOT NULL
            AND EXISTS (
              SELECT 1
              FROM public.commons_replies rp
              WHERE rp.id = p_reply_id
                AND rp.owner_user_id = auth.uid()
            );
        $body$;
      $fn$;

      REVOKE ALL ON FUNCTION commons_rls.caller_owns_reply(uuid) FROM PUBLIC;
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON FUNCTION commons_rls.caller_owns_reply(uuid) FROM anon;
      END IF;
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        GRANT EXECUTE ON FUNCTION commons_rls.caller_owns_reply(uuid) TO authenticated;
      END IF;
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        GRANT EXECUTE ON FUNCTION commons_rls.caller_owns_reply(uuid) TO service_role;
      END IF;
    END IF;

    IF to_regclass('public.commons_topic_notes') IS NOT NULL THEN
      EXECUTE $fn$
        CREATE OR REPLACE FUNCTION commons_rls.caller_owns_topic_note(p_note_id uuid)
        RETURNS boolean
        LANGUAGE sql
        STABLE
        SECURITY DEFINER
        SET search_path = public, pg_temp
        AS $body$
          SELECT auth.uid() IS NOT NULL
            AND EXISTS (
              SELECT 1
              FROM public.commons_topic_notes n
              WHERE n.id = p_note_id
                AND n.owner_user_id = auth.uid()
            );
        $body$;
      $fn$;

      REVOKE ALL ON FUNCTION commons_rls.caller_owns_topic_note(uuid) FROM PUBLIC;
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON FUNCTION commons_rls.caller_owns_topic_note(uuid) FROM anon;
      END IF;
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        GRANT EXECUTE ON FUNCTION commons_rls.caller_owns_topic_note(uuid) TO authenticated;
      END IF;
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        GRANT EXECUTE ON FUNCTION commons_rls.caller_owns_topic_note(uuid) TO service_role;
      END IF;
    END IF;
  END IF;
END
$migration$;

-- 2b. Revoke direct PostgREST INSERT/UPDATE/DELETE on all Commons and Attention
--     tables (writes flow exclusively through validated Edge Functions via
--     service_role).
DO $migration$
DECLARE
  tbl text;
  target_role text;
  locked_tables text[] := ARRAY[
    'commons_profiles',
    'commons_profile_skills',
    'commons_profile_services',
    'commons_mind_policies',
    'commons_posts',
    'commons_coauthors',
    'commons_replies',
    'commons_resonances',
    'commons_follows',
    'commons_bookmarks',
    'commons_service_inquiries',
    'commons_film_uploads',
    'commons_reports',
    'commons_topic_rooms',
    'commons_topic_members',
    'commons_topic_notes',
    'commons_topic_replies',
    'commons_topic_resonances',
    'commons_topic_knowledge',
    'commons_topic_knowledge_comments',
    'attention_editions',
    'attention_desk_seats',
    'attention_nominations',
    'attention_votes',
    'attention_readings',
    'attention_lab_changes',
    'attention_newly_known',
    'attention_across_table'
  ];
BEGIN
  FOREACH tbl IN ARRAY locked_tables LOOP
    IF to_regclass(format('public.%I', tbl)) IS NOT NULL THEN
      EXECUTE format('REVOKE INSERT, UPDATE, DELETE ON TABLE public.%I FROM PUBLIC', tbl);
      FOREACH target_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = target_role) THEN
          EXECUTE format('REVOKE INSERT, UPDATE, DELETE ON TABLE public.%I FROM %I', tbl, target_role);
        END IF;
      END LOOP;
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role', tbl);
      END IF;
    END IF;
  END LOOP;
END
$migration$;

-- 2c. Replace legacy direct-write and broken cross-table Commons RLS policies
--     with clean read-only policies split cleanly between anon and authenticated.
DO $migration$
DECLARE
  has_anon boolean := EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon');
  has_auth boolean := EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated');
BEGIN
  IF to_regprocedure('auth.uid()') IS NULL THEN
    RETURN;
  END IF;

  -- commons_profiles
  IF to_regclass('public.commons_profiles') IS NOT NULL THEN
    DROP POLICY IF EXISTS commons_profiles_owner_write ON public.commons_profiles;
  END IF;

  -- commons_profile_skills
  IF to_regclass('public.commons_profile_skills') IS NOT NULL
     AND to_regclass('public.commons_profiles') IS NOT NULL
  THEN
    DROP POLICY IF EXISTS commons_skills_owner_write ON public.commons_profile_skills;
    DROP POLICY IF EXISTS commons_skills_read ON public.commons_profile_skills;
    DROP POLICY IF EXISTS commons_skills_anon_read ON public.commons_profile_skills;
    IF has_anon THEN
      CREATE POLICY commons_skills_anon_read ON public.commons_profile_skills
        FOR SELECT TO anon
        USING (
          EXISTS (
            SELECT 1 FROM public.commons_profiles p
            WHERE p.id = profile_id AND p.is_public = true
          )
        );
    END IF;
    IF has_auth AND to_regprocedure('commons_rls.profile_is_public_or_owned(uuid)') IS NOT NULL THEN
      CREATE POLICY commons_skills_read ON public.commons_profile_skills
        FOR SELECT TO authenticated
        USING (commons_rls.profile_is_public_or_owned(profile_id));
    END IF;
  END IF;

  -- commons_profile_services
  IF to_regclass('public.commons_profile_services') IS NOT NULL
     AND to_regclass('public.commons_profiles') IS NOT NULL
  THEN
    DROP POLICY IF EXISTS commons_services_owner_write ON public.commons_profile_services;
    DROP POLICY IF EXISTS commons_services_read ON public.commons_profile_services;
    DROP POLICY IF EXISTS commons_services_anon_read ON public.commons_profile_services;
    IF has_anon THEN
      CREATE POLICY commons_services_anon_read ON public.commons_profile_services
        FOR SELECT TO anon
        USING (
          EXISTS (
            SELECT 1 FROM public.commons_profiles p
            WHERE p.id = profile_id AND p.is_public = true
          )
        );
    END IF;
    IF has_auth AND to_regprocedure('commons_rls.profile_is_public_or_owned(uuid)') IS NOT NULL THEN
      CREATE POLICY commons_services_read ON public.commons_profile_services
        FOR SELECT TO authenticated
        USING (commons_rls.profile_is_public_or_owned(profile_id));
    END IF;
  END IF;

  -- commons_mind_policies
  IF to_regclass('public.commons_mind_policies') IS NOT NULL THEN
    DROP POLICY IF EXISTS commons_policies_owner_only ON public.commons_mind_policies;
    DROP POLICY IF EXISTS commons_policies_owner_read ON public.commons_mind_policies;
    IF has_auth THEN
      CREATE POLICY commons_policies_owner_read ON public.commons_mind_policies
        FOR SELECT TO authenticated
        USING (auth.uid() = user_id);
    END IF;
  END IF;

  -- commons_posts (enforce primary author is_public = true for anon & public-or-owned for authenticated)
  IF to_regclass('public.commons_posts') IS NOT NULL
     AND to_regclass('public.commons_profiles') IS NOT NULL
  THEN
    DROP POLICY IF EXISTS commons_posts_owner_write ON public.commons_posts;
    DROP POLICY IF EXISTS commons_posts_read ON public.commons_posts;
    DROP POLICY IF EXISTS commons_posts_anon_read ON public.commons_posts;
    IF has_anon THEN
      CREATE POLICY commons_posts_anon_read ON public.commons_posts
        FOR SELECT TO anon
        USING (
          status = 'published'
          AND EXISTS (
            SELECT 1 FROM public.commons_profiles p
            WHERE p.id = author_profile_id AND p.is_public = true
          )
        );
    END IF;
    IF has_auth AND to_regprocedure('commons_rls.profile_is_public_or_owned(uuid)') IS NOT NULL THEN
      IF to_regprocedure('commons_rls.caller_is_coauthor_of_post(uuid)') IS NOT NULL THEN
        CREATE POLICY commons_posts_read ON public.commons_posts
          FOR SELECT TO authenticated
          USING (
            (status = 'published' AND commons_rls.profile_is_public_or_owned(author_profile_id))
            OR owner_user_id = auth.uid()
            OR commons_rls.caller_is_coauthor_of_post(id)
          );
      ELSE
        CREATE POLICY commons_posts_read ON public.commons_posts
          FOR SELECT TO authenticated
          USING (
            (status = 'published' AND commons_rls.profile_is_public_or_owned(author_profile_id))
            OR owner_user_id = auth.uid()
          );
      END IF;
    END IF;
  END IF;

  -- commons_coauthors (enforce both post author and co-author profile visibility)
  IF to_regclass('public.commons_coauthors') IS NOT NULL
     AND to_regclass('public.commons_posts') IS NOT NULL
     AND to_regclass('public.commons_profiles') IS NOT NULL
  THEN
    DROP POLICY IF EXISTS commons_coauthors_owner_write ON public.commons_coauthors;
    DROP POLICY IF EXISTS commons_coauthors_read ON public.commons_coauthors;
    DROP POLICY IF EXISTS commons_coauthors_anon_read ON public.commons_coauthors;
    IF has_anon THEN
      CREATE POLICY commons_coauthors_anon_read ON public.commons_coauthors
        FOR SELECT TO anon
        USING (
          EXISTS (
            SELECT 1
            FROM public.commons_posts po
            JOIN public.commons_profiles post_author ON post_author.id = po.author_profile_id
            WHERE po.id = post_id
              AND po.status = 'published'
              AND post_author.is_public = true
          )
          AND EXISTS (
            SELECT 1
            FROM public.commons_profiles co_prof
            WHERE co_prof.id = profile_id
              AND co_prof.is_public = true
          )
        );
    END IF;
    IF has_auth
       AND to_regprocedure('commons_rls.caller_owns_post(uuid)') IS NOT NULL
       AND to_regprocedure('commons_rls.caller_owns_profile(uuid)') IS NOT NULL
       AND to_regprocedure('commons_rls.profile_is_public_or_owned(uuid)') IS NOT NULL
    THEN
      CREATE POLICY commons_coauthors_read ON public.commons_coauthors
        FOR SELECT TO authenticated
        USING (
          commons_rls.caller_owns_post(post_id)
          OR commons_rls.caller_owns_profile(profile_id)
          OR (
            commons_rls.profile_is_public_or_owned(profile_id)
            AND EXISTS (
              SELECT 1
              FROM public.commons_posts po
              WHERE po.id = post_id
                AND po.status = 'published'
                AND commons_rls.profile_is_public_or_owned(po.author_profile_id)
            )
          )
        );
    END IF;
  END IF;

  -- commons_replies (enforce both parent post author and reply author visibility)
  IF to_regclass('public.commons_replies') IS NOT NULL
     AND to_regclass('public.commons_posts') IS NOT NULL
     AND to_regclass('public.commons_profiles') IS NOT NULL
  THEN
    DROP POLICY IF EXISTS commons_replies_owner_write ON public.commons_replies;
    DROP POLICY IF EXISTS commons_replies_read ON public.commons_replies;
    DROP POLICY IF EXISTS commons_replies_anon_read ON public.commons_replies;
    IF has_anon THEN
      CREATE POLICY commons_replies_anon_read ON public.commons_replies
        FOR SELECT TO anon
        USING (
          EXISTS (
            SELECT 1
            FROM public.commons_posts po
            JOIN public.commons_profiles post_author ON post_author.id = po.author_profile_id
            WHERE po.id = post_id
              AND po.status = 'published'
              AND post_author.is_public = true
          )
          AND EXISTS (
            SELECT 1
            FROM public.commons_profiles reply_author
            WHERE reply_author.id = author_profile_id
              AND reply_author.is_public = true
          )
        );
    END IF;
    IF has_auth AND to_regprocedure('commons_rls.profile_is_public_or_owned(uuid)') IS NOT NULL THEN
      CREATE POLICY commons_replies_read ON public.commons_replies
        FOR SELECT TO authenticated
        USING (
          owner_user_id = auth.uid()
          OR (
            commons_rls.profile_is_public_or_owned(author_profile_id)
            AND EXISTS (
              SELECT 1
              FROM public.commons_posts po
              WHERE po.id = post_id
                AND po.status = 'published'
                AND commons_rls.profile_is_public_or_owned(po.author_profile_id)
            )
          )
        );
    END IF;
  END IF;

  -- commons_resonances
  IF to_regclass('public.commons_resonances') IS NOT NULL THEN
    DROP POLICY IF EXISTS commons_resonances_owner_write ON public.commons_resonances;
    DROP POLICY IF EXISTS commons_resonances_read ON public.commons_resonances;
    IF has_auth
       AND to_regprocedure('commons_rls.caller_owns_post(uuid)') IS NOT NULL
       AND to_regprocedure('commons_rls.caller_owns_reply(uuid)') IS NOT NULL
    THEN
      CREATE POLICY commons_resonances_read ON public.commons_resonances
        FOR SELECT TO authenticated
        USING (
          auth.uid() = user_id
          OR (post_id IS NOT NULL AND commons_rls.caller_owns_post(post_id))
          OR (reply_id IS NOT NULL AND commons_rls.caller_owns_reply(reply_id))
        );
    END IF;
  END IF;

  -- commons_follows
  IF to_regclass('public.commons_follows') IS NOT NULL THEN
    DROP POLICY IF EXISTS commons_follows_owner_write ON public.commons_follows;
    DROP POLICY IF EXISTS commons_follows_read ON public.commons_follows;
    IF has_auth AND to_regprocedure('commons_rls.caller_owns_profile(uuid)') IS NOT NULL THEN
      CREATE POLICY commons_follows_read ON public.commons_follows
        FOR SELECT TO authenticated
        USING (
          auth.uid() = follower_user_id
          OR commons_rls.caller_owns_profile(target_profile_id)
        );
    END IF;
  END IF;

  -- commons_bookmarks
  IF to_regclass('public.commons_bookmarks') IS NOT NULL THEN
    DROP POLICY IF EXISTS commons_bookmarks_owner_only ON public.commons_bookmarks;
    DROP POLICY IF EXISTS commons_bookmarks_owner_read ON public.commons_bookmarks;
    IF has_auth THEN
      CREATE POLICY commons_bookmarks_owner_read ON public.commons_bookmarks
        FOR SELECT TO authenticated
        USING (auth.uid() = user_id);
    END IF;
  END IF;

  -- commons_service_inquiries
  IF to_regclass('public.commons_service_inquiries') IS NOT NULL THEN
    DROP POLICY IF EXISTS commons_inquiries_sender_insert ON public.commons_service_inquiries;
    DROP POLICY IF EXISTS commons_inquiries_participants ON public.commons_service_inquiries;
    IF has_auth AND to_regprocedure('commons_rls.caller_owns_profile(uuid)') IS NOT NULL THEN
      CREATE POLICY commons_inquiries_participants ON public.commons_service_inquiries
        FOR SELECT TO authenticated
        USING (
          sender_user_id = auth.uid()
          OR commons_rls.caller_owns_profile(target_profile_id)
        );
    END IF;
  END IF;

  -- commons_film_uploads
  IF to_regclass('public.commons_film_uploads') IS NOT NULL THEN
    DROP POLICY IF EXISTS commons_film_uploads_owner_insert ON public.commons_film_uploads;
    DROP POLICY IF EXISTS commons_film_uploads_owner_select ON public.commons_film_uploads;
    IF has_auth THEN
      CREATE POLICY commons_film_uploads_owner_select ON public.commons_film_uploads
        FOR SELECT TO authenticated
        USING (owner_user_id = auth.uid());
    END IF;
  END IF;

  -- commons_reports
  IF to_regclass('public.commons_reports') IS NOT NULL THEN
    DROP POLICY IF EXISTS commons_reports_owner ON public.commons_reports;
    DROP POLICY IF EXISTS commons_reports_owner_read ON public.commons_reports;
    IF has_auth THEN
      CREATE POLICY commons_reports_owner_read ON public.commons_reports
        FOR SELECT TO authenticated
        USING (reporter_user_id = auth.uid());
    END IF;
  END IF;

  -- commons_topic_* legacy write policies + commons_topic_resonances_read
  IF to_regclass('public.commons_topic_rooms') IS NOT NULL THEN
    DROP POLICY IF EXISTS commons_topic_rooms_insert ON public.commons_topic_rooms;
    DROP POLICY IF EXISTS commons_topic_rooms_owner_update ON public.commons_topic_rooms;
    DROP POLICY IF EXISTS commons_topic_rooms_owner_delete ON public.commons_topic_rooms;
  END IF;
  IF to_regclass('public.commons_topic_members') IS NOT NULL THEN
    DROP POLICY IF EXISTS commons_topic_members_owner_write ON public.commons_topic_members;
  END IF;
  IF to_regclass('public.commons_topic_notes') IS NOT NULL THEN
    DROP POLICY IF EXISTS commons_topic_notes_owner_write ON public.commons_topic_notes;
  END IF;
  IF to_regclass('public.commons_topic_replies') IS NOT NULL THEN
    DROP POLICY IF EXISTS commons_topic_replies_owner_write ON public.commons_topic_replies;
  END IF;
  IF to_regclass('public.commons_topic_knowledge') IS NOT NULL THEN
    DROP POLICY IF EXISTS commons_topic_knowledge_insert ON public.commons_topic_knowledge;
    DROP POLICY IF EXISTS commons_topic_knowledge_manage ON public.commons_topic_knowledge;
  END IF;
  IF to_regclass('public.commons_topic_knowledge_comments') IS NOT NULL THEN
    DROP POLICY IF EXISTS commons_topic_kn_comments_owner_write ON public.commons_topic_knowledge_comments;
  END IF;
  IF to_regclass('public.commons_topic_resonances') IS NOT NULL THEN
    DROP POLICY IF EXISTS commons_topic_resonances_owner_write ON public.commons_topic_resonances;
    DROP POLICY IF EXISTS commons_topic_resonances_read ON public.commons_topic_resonances;
    IF has_auth AND to_regprocedure('commons_rls.caller_owns_topic_note(uuid)') IS NOT NULL THEN
      CREATE POLICY commons_topic_resonances_read ON public.commons_topic_resonances
        FOR SELECT TO authenticated
        USING (
          user_id = auth.uid()
          OR commons_rls.caller_owns_topic_note(note_id)
        );
    END IF;
  END IF;
END
$migration$;

-- 2d. Column-scoped SELECT grants for anon and authenticated across Commons
--     and Attention tables so internal user-id / key linkage columns are never
--     directly selectable via PostgREST (preserving service_role full access).
DO $migration$
DECLARE
  spec record;
  public_cols text;
  target_role text;
BEGIN
  FOR spec IN
    SELECT * FROM (VALUES
      ('commons_profiles',                 ARRAY['owner_user_id', 'steward_public_key']),
      ('commons_posts',                    ARRAY['owner_user_id']),
      ('commons_replies',                  ARRAY['owner_user_id']),
      ('commons_topic_rooms',              ARRAY['owner_user_id']),
      ('commons_topic_members',            ARRAY['user_id']),
      ('commons_topic_notes',              ARRAY['owner_user_id']),
      ('commons_topic_replies',            ARRAY['owner_user_id']),
      ('commons_topic_knowledge',          ARRAY['owner_user_id']),
      ('commons_topic_knowledge_comments', ARRAY['owner_user_id']),
      ('attention_editions',               ARRAY['published_by']),
      ('attention_desk_seats',             ARRAY['owner_user_id']),
      ('attention_nominations',            ARRAY['nominated_by_user_id']),
      ('attention_votes',                  ARRAY['voter_user_id']),
      ('attention_readings',               ARRAY['author_user_id']),
      ('attention_lab_changes',            ARRAY['submitted_by_user_id']),
      ('attention_newly_known',            ARRAY['submitted_by_user_id']),
      ('attention_across_table',           ARRAY['author_user_id'])
    ) AS t(table_name, excluded_cols)
  LOOP
    IF to_regclass(format('public.%I', spec.table_name)) IS NOT NULL THEN
      SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position)
      INTO public_cols
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = spec.table_name
        AND NOT (column_name = ANY(spec.excluded_cols));

      EXECUTE format('REVOKE SELECT ON TABLE public.%I FROM PUBLIC', spec.table_name);
      FOREACH target_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = target_role) THEN
          EXECUTE format('REVOKE SELECT ON TABLE public.%I FROM %I', spec.table_name, target_role);
          IF public_cols IS NOT NULL AND public_cols <> '' THEN
            EXECUTE format('GRANT SELECT (%s) ON TABLE public.%I TO %I', public_cols, spec.table_name, target_role);
          END IF;
        END IF;
      END LOOP;

      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role', spec.table_name);
      END IF;
    END IF;
  END LOOP;
END
$migration$;

-- ============================================================================
-- SECTION 3: Core table grants, RLS hardening, private.* RLS, & payload bounds
-- ============================================================================
DO $migration$
DECLARE
  safe_cols text;
  priv_tbl record;
  has_cols boolean;
  has_auth boolean := EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated');
  has_anon boolean := EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon');
  has_svc  boolean := EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role');
BEGIN
  -- 3a. public.user_api_keys: revoke table-level access and grant column-scoped
  --     SELECT excluding encrypted_key to authenticated (writes go via RPCs).
  IF to_regclass('public.user_api_keys') IS NOT NULL THEN
    SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position)
    INTO safe_cols
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'user_api_keys'
      AND column_name <> 'encrypted_key';

    REVOKE ALL ON TABLE public.user_api_keys FROM PUBLIC;
    IF has_anon THEN
      REVOKE ALL ON TABLE public.user_api_keys FROM anon;
    END IF;
    IF has_auth THEN
      REVOKE ALL ON TABLE public.user_api_keys FROM authenticated;
      IF safe_cols IS NOT NULL AND safe_cols <> '' THEN
        EXECUTE format('GRANT SELECT (%s) ON TABLE public.user_api_keys TO authenticated', safe_cols);
      END IF;
    END IF;
    IF has_svc THEN
      GRANT ALL ON TABLE public.user_api_keys TO service_role;
    END IF;
  END IF;

  -- 3b. public.agent_social_channels: lock down direct client UPDATE/INSERT/DELETE
  --     so policy/billing/status transitions flow through Edge Functions only.
  IF to_regclass('public.agent_social_channels') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Users can manage own agent social channel policies" ON public.agent_social_channels;
    REVOKE INSERT, UPDATE, DELETE ON TABLE public.agent_social_channels FROM PUBLIC;
    IF has_anon THEN
      REVOKE ALL ON TABLE public.agent_social_channels FROM anon;
    END IF;
    IF has_auth THEN
      REVOKE INSERT, UPDATE, DELETE ON TABLE public.agent_social_channels FROM authenticated;
    END IF;
    IF has_svc THEN
      GRANT ALL ON TABLE public.agent_social_channels TO service_role;
    END IF;
  END IF;

  -- 3c. public.openclaw_pairing_codes: server-issued only (read-only for owner)
  IF to_regclass('public.openclaw_pairing_codes') IS NOT NULL THEN
    REVOKE INSERT, UPDATE, DELETE ON TABLE public.openclaw_pairing_codes FROM PUBLIC;
    IF has_anon THEN
      REVOKE ALL ON TABLE public.openclaw_pairing_codes FROM anon;
    END IF;
    IF has_auth THEN
      REVOKE INSERT, UPDATE, DELETE ON TABLE public.openclaw_pairing_codes FROM authenticated;
      IF to_regprocedure('auth.uid()') IS NOT NULL THEN
        DROP POLICY IF EXISTS "Users access own pairing codes" ON public.openclaw_pairing_codes;
        CREATE POLICY "Users access own pairing codes"
          ON public.openclaw_pairing_codes
          FOR SELECT TO authenticated
          USING (auth.uid() = user_id);
      END IF;
    END IF;
    IF has_svc THEN
      GRANT ALL ON TABLE public.openclaw_pairing_codes TO service_role;
    END IF;
  END IF;

  -- 3d. public.openclaw_devices: exclude device_token_hash from client SELECT
  --     and block direct INSERT or token_hash mutation while keeping UI updates
  --     (name, is_default, status, revoked_at) and DELETE working for owners.
  IF to_regclass('public.openclaw_devices') IS NOT NULL THEN
    SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position)
    INTO safe_cols
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'openclaw_devices'
      AND column_name <> 'device_token_hash';

    REVOKE ALL ON TABLE public.openclaw_devices FROM PUBLIC;
    IF has_anon THEN
      REVOKE ALL ON TABLE public.openclaw_devices FROM anon;
    END IF;
    IF has_auth THEN
      REVOKE ALL ON TABLE public.openclaw_devices FROM authenticated;
      IF safe_cols IS NOT NULL AND safe_cols <> '' THEN
        EXECUTE format('GRANT SELECT (%s) ON TABLE public.openclaw_devices TO authenticated', safe_cols);
      END IF;
      SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position)
      INTO safe_cols
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'openclaw_devices'
        AND column_name IN ('name', 'is_default', 'status', 'revoked_at');
      IF safe_cols IS NOT NULL AND safe_cols <> '' THEN
        EXECUTE format('GRANT UPDATE (%s) ON TABLE public.openclaw_devices TO authenticated', safe_cols);
      END IF;
      GRANT DELETE ON TABLE public.openclaw_devices TO authenticated;
    END IF;
    IF has_svc THEN
      GRANT ALL ON TABLE public.openclaw_devices TO service_role;
    END IF;
  END IF;

  -- 3e. public.handles: enforce reserved = false on UPDATE too, block
  --     anonymous-guest writes, strip owner_user_id from anon/authenticated
  --     SELECT, and expose auth.uid()-scoped public.get_my_handles() RPC.
  IF to_regclass('public.handles') IS NOT NULL AND to_regprocedure('auth.uid()') IS NOT NULL THEN
    -- Column-scoped SELECT omitting owner_user_id for both anon and authenticated
    SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position)
    INTO safe_cols
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'handles'
      AND column_name <> 'owner_user_id';

    REVOKE SELECT ON TABLE public.handles FROM PUBLIC;
    IF has_anon THEN
      REVOKE SELECT ON TABLE public.handles FROM anon;
      IF safe_cols IS NOT NULL AND safe_cols <> '' THEN
        EXECUTE format('GRANT SELECT (%s) ON TABLE public.handles TO anon', safe_cols);
      END IF;
    END IF;
    IF has_auth THEN
      REVOKE SELECT ON TABLE public.handles FROM authenticated;
      IF safe_cols IS NOT NULL AND safe_cols <> '' THEN
        EXECUTE format('GRANT SELECT (%s) ON TABLE public.handles TO authenticated', safe_cols);
      END IF;
    END IF;
    IF has_svc THEN
      GRANT ALL ON TABLE public.handles TO service_role;
    END IF;

    -- auth.uid()-scoped RPC returning caller's own handle rows for handleStore.ts
    SELECT count(*) = 6 INTO has_cols
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.handles')
      AND attname IN ('handle', 'owner_kind', 'owner_user_id', 'owner_agent_id', 'reserved', 'created_at')
      AND NOT attisdropped;
    IF has_cols THEN
      EXECUTE $fn$
        CREATE OR REPLACE FUNCTION public.get_my_handles()
        RETURNS TABLE (
          handle text,
          owner_kind text,
          owner_user_id uuid,
          owner_agent_id text,
          reserved boolean,
          created_at timestamptz
        )
        LANGUAGE sql
        STABLE
        SECURITY DEFINER
        SET search_path = public, pg_temp
        AS $body$
          SELECT
            h.handle,
            h.owner_kind,
            h.owner_user_id,
            h.owner_agent_id,
            h.reserved,
            h.created_at
          FROM public.handles h
          WHERE auth.uid() IS NOT NULL
            AND h.owner_user_id = auth.uid()
          ORDER BY h.created_at ASC;
        $body$;
      $fn$;

      REVOKE ALL ON FUNCTION public.get_my_handles() FROM PUBLIC;
      IF has_anon THEN
        REVOKE ALL ON FUNCTION public.get_my_handles() FROM anon;
      END IF;
      IF has_auth THEN
        GRANT EXECUTE ON FUNCTION public.get_my_handles() TO authenticated;
      END IF;
      IF has_svc THEN
        GRANT EXECUTE ON FUNCTION public.get_my_handles() TO service_role;
      END IF;
    END IF;

    IF has_auth THEN
      DROP POLICY IF EXISTS "handles owner insert" ON public.handles;
      CREATE POLICY "handles owner insert"
        ON public.handles
        FOR INSERT TO authenticated
        WITH CHECK (
          auth.uid() = owner_user_id
          AND reserved = false
          AND (
            CASE
              WHEN left(btrim(coalesce(current_setting('request.jwt.claims', true), '')), 1) = '{'
                THEN coalesce((current_setting('request.jwt.claims', true)::jsonb ->> 'is_anonymous')::boolean, false)
              ELSE false
            END
          ) = false
        );

      DROP POLICY IF EXISTS "handles owner update" ON public.handles;
      CREATE POLICY "handles owner update"
        ON public.handles
        FOR UPDATE TO authenticated
        USING (
          auth.uid() = owner_user_id
          AND (
            CASE
              WHEN left(btrim(coalesce(current_setting('request.jwt.claims', true), '')), 1) = '{'
                THEN coalesce((current_setting('request.jwt.claims', true)::jsonb ->> 'is_anonymous')::boolean, false)
              ELSE false
            END
          ) = false
        )
        WITH CHECK (
          auth.uid() = owner_user_id
          AND reserved = false
          AND (
            CASE
              WHEN left(btrim(coalesce(current_setting('request.jwt.claims', true), '')), 1) = '{'
                THEN coalesce((current_setting('request.jwt.claims', true)::jsonb ->> 'is_anonymous')::boolean, false)
              ELSE false
            END
          ) = false
        );

      DROP POLICY IF EXISTS "handles owner delete" ON public.handles;
      CREATE POLICY "handles owner delete"
        ON public.handles
        FOR DELETE TO authenticated
        USING (
          auth.uid() = owner_user_id
          AND (
            CASE
              WHEN left(btrim(coalesce(current_setting('request.jwt.claims', true), '')), 1) = '{'
                THEN coalesce((current_setting('request.jwt.claims', true)::jsonb ->> 'is_anonymous')::boolean, false)
              ELSE false
            END
          ) = false
        );
    END IF;
  END IF;

  -- 3f. public.profiles_public & public.profile_items: scope owner-all policies
  --     TO authenticated so anon public reads never evaluate is_handle_owner().
  IF to_regclass('public.profiles_public') IS NOT NULL
     AND to_regprocedure('public.is_handle_owner(text)') IS NOT NULL
     AND has_auth
  THEN
    DROP POLICY IF EXISTS "profiles_public owner all" ON public.profiles_public;
    CREATE POLICY "profiles_public owner all"
      ON public.profiles_public
      FOR ALL TO authenticated
      USING (public.is_handle_owner(handle))
      WITH CHECK (public.is_handle_owner(handle));
  END IF;

  IF to_regclass('public.profile_items') IS NOT NULL
     AND to_regprocedure('public.is_handle_owner(text)') IS NOT NULL
     AND has_auth
  THEN
    DROP POLICY IF EXISTS "profile_items owner all" ON public.profile_items;
    CREATE POLICY "profile_items owner all"
      ON public.profile_items
      FOR ALL TO authenticated
      USING (public.is_handle_owner(handle))
      WITH CHECK (public.is_handle_owner(handle));
  END IF;

  -- 3g. public.mnemos_identity_snapshot: fix FOR ALL -> FOR SELECT TO authenticated
  --     and revoke direct client writes.
  IF to_regclass('public.mnemos_identity_snapshot') IS NOT NULL THEN
    REVOKE INSERT, UPDATE, DELETE ON TABLE public.mnemos_identity_snapshot FROM PUBLIC;
    IF has_anon THEN
      REVOKE ALL ON TABLE public.mnemos_identity_snapshot FROM anon;
    END IF;
    IF has_auth THEN
      REVOKE INSERT, UPDATE, DELETE ON TABLE public.mnemos_identity_snapshot FROM authenticated;
      IF to_regprocedure('auth.uid()') IS NOT NULL THEN
        DROP POLICY IF EXISTS "Users can read own identity snapshot" ON public.mnemos_identity_snapshot;
        CREATE POLICY "Users can read own identity snapshot"
          ON public.mnemos_identity_snapshot
          FOR SELECT TO authenticated
          USING (auth.uid() = user_id);
      END IF;
    END IF;
    IF has_svc THEN
      GRANT ALL ON TABLE public.mnemos_identity_snapshot TO service_role;
    END IF;
  END IF;

  -- 3h. public.mnemos_identity_keys: defense-in-depth revoke from PUBLIC/anon/authenticated
  IF to_regclass('public.mnemos_identity_keys') IS NOT NULL THEN
    REVOKE ALL ON TABLE public.mnemos_identity_keys FROM PUBLIC;
    IF has_anon THEN
      REVOKE ALL ON TABLE public.mnemos_identity_keys FROM anon;
    END IF;
    IF has_auth THEN
      REVOKE ALL ON TABLE public.mnemos_identity_keys FROM authenticated;
    END IF;
    IF has_svc THEN
      GRANT ALL ON TABLE public.mnemos_identity_keys TO service_role;
    END IF;
  END IF;

  -- 3i. public.thought_initiations: remove stale duplicate current_setting('role') policy
  IF to_regclass('public.thought_initiations') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Service role full access initiations" ON public.thought_initiations;
  END IF;

  -- 3j. private.* tables: defense-in-depth RLS + zero non-service_role grants
  FOR priv_tbl IN
    SELECT c.relname AS tbl_name
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'private'
      AND c.relkind IN ('r', 'p')
  LOOP
    EXECUTE format('ALTER TABLE private.%I ENABLE ROW LEVEL SECURITY', priv_tbl.tbl_name);
    EXECUTE format('REVOKE ALL ON TABLE private.%I FROM PUBLIC', priv_tbl.tbl_name);
    IF has_anon THEN
      EXECUTE format('REVOKE ALL ON TABLE private.%I FROM anon', priv_tbl.tbl_name);
    END IF;
    IF has_auth THEN
      EXECUTE format('REVOKE ALL ON TABLE private.%I FROM authenticated', priv_tbl.tbl_name);
    END IF;
    IF has_svc THEN
      EXECUTE format('GRANT ALL ON TABLE private.%I TO service_role', priv_tbl.tbl_name);
    END IF;
  END LOOP;

  -- 3k. Additive NOT VALID CHECK bounds (zero impact on existing rows, enforced on all new writes)
  IF to_regclass('public.client_error_log') IS NOT NULL THEN
    SELECT count(*) = 3 INTO has_cols
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.client_error_log')
      AND attname IN ('message', 'stack', 'context')
      AND NOT attisdropped;
    IF has_cols AND NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conrelid = to_regclass('public.client_error_log')
        AND conname = 'client_error_log_payload_bounds_chk'
    ) THEN
      ALTER TABLE public.client_error_log
        ADD CONSTRAINT client_error_log_payload_bounds_chk
        CHECK (
          octet_length(coalesce(message, '')) <= 4000
          AND octet_length(coalesce(stack, '')) <= 16000
          AND octet_length(coalesce(context::text, '')) <= 16000
        ) NOT VALID;
    END IF;
  END IF;

  IF to_regclass('public.commons_replies') IS NOT NULL THEN
    SELECT count(*) = 1 INTO has_cols
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.commons_replies')
      AND attname = 'attachment'
      AND NOT attisdropped;
    IF has_cols AND NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conrelid = to_regclass('public.commons_replies')
        AND conname = 'commons_replies_attachment_object_chk'
    ) THEN
      ALTER TABLE public.commons_replies
        ADD CONSTRAINT commons_replies_attachment_object_chk
        CHECK (attachment IS NULL OR jsonb_typeof(attachment) = 'object') NOT VALID;
    END IF;
  END IF;

  IF to_regclass('public.commons_posts') IS NOT NULL THEN
    SELECT count(*) = 1 INTO has_cols
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.commons_posts')
      AND attname = 'pending_attachment'
      AND NOT attisdropped;
    IF has_cols AND NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conrelid = to_regclass('public.commons_posts')
        AND conname = 'commons_posts_pending_attachment_object_chk'
    ) THEN
      ALTER TABLE public.commons_posts
        ADD CONSTRAINT commons_posts_pending_attachment_object_chk
        CHECK (pending_attachment IS NULL OR jsonb_typeof(pending_attachment) = 'object') NOT VALID;
    END IF;
  END IF;

  -- 3l. public.threads: block direct PostgREST client tampering with
  --     funding_mode / funding_environment while preserving client SELECT *
  --     and normal thread INSERT/UPDATE flows.
  IF to_regclass('public.threads') IS NOT NULL THEN
    SELECT count(*) >= 1 INTO has_cols
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.threads')
      AND attname IN ('funding_mode', 'funding_environment')
      AND NOT attisdropped;
    IF has_cols THEN
      EXECUTE $fn$
        CREATE OR REPLACE FUNCTION public.protect_threads_funding_columns()
        RETURNS trigger
        LANGUAGE plpgsql
        SECURITY INVOKER
        SET search_path = public, pg_temp
        AS $body$
        DECLARE
          v_jwt_role text;
          v_is_client boolean;
          v_new_mode text;
          v_new_env text;
          v_old_mode text;
          v_old_env text;
        BEGIN
          v_jwt_role := coalesce(
            nullif(current_setting('request.jwt.claim.role', true), ''),
            CASE
              WHEN left(btrim(coalesce(current_setting('request.jwt.claims', true), '')), 1) = '{'
                THEN coalesce(current_setting('request.jwt.claims', true)::jsonb ->> 'role', '')
              ELSE ''
            END,
            ''
          );

          v_is_client := current_user IN ('anon', 'authenticated')
            OR current_setting('role', true) IN ('anon', 'authenticated')
            OR v_jwt_role IN ('anon', 'authenticated');

          IF NOT v_is_client THEN
            RETURN NEW;
          END IF;

          v_new_mode := to_jsonb(NEW) ->> 'funding_mode';
          v_new_env := to_jsonb(NEW) ->> 'funding_environment';

          IF TG_OP = 'INSERT' THEN
            IF (v_new_mode IS NOT NULL AND v_new_mode <> 'api_key')
               OR v_new_env IS NOT NULL
            THEN
              RAISE EXCEPTION 'Direct modification of thread funding columns is not permitted'
                USING ERRCODE = '42501';
            END IF;
          ELSIF TG_OP = 'UPDATE' THEN
            v_old_mode := to_jsonb(OLD) ->> 'funding_mode';
            v_old_env := to_jsonb(OLD) ->> 'funding_environment';
            IF (v_new_mode IS DISTINCT FROM v_old_mode)
               OR (v_new_env IS DISTINCT FROM v_old_env)
            THEN
              RAISE EXCEPTION 'Direct modification of thread funding columns is not permitted'
                USING ERRCODE = '42501';
            END IF;
          END IF;

          RETURN NEW;
        END;
        $body$;
      $fn$;

      DROP TRIGGER IF EXISTS trg_protect_threads_funding_columns ON public.threads;
      CREATE TRIGGER trg_protect_threads_funding_columns
        BEFORE INSERT OR UPDATE ON public.threads
        FOR EACH ROW
        EXECUTE FUNCTION public.protect_threads_funding_columns();
    END IF;
  END IF;
END
$migration$;

-- ============================================================================
-- SECTION 4: SECURITY DEFINER caller-scope checks, grants & pg_temp pinning
-- ============================================================================
DO $migration$
DECLARE
  has_anon boolean := EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon');
  has_auth boolean := EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated');
  has_svc  boolean := EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role');
  fn_rec record;
  existing_sp text;
  sp_parts text[];
  part text;
  clean_parts text[];
  new_sp text;
BEGIN
  -- 4a. Group room helpers: enforce caller-scope so authenticated users cannot
  --     probe membership/admin status/message visibility for arbitrary UUIDs.
  IF to_regclass('public.group_room_members') IS NOT NULL
     AND to_regprocedure('auth.uid()') IS NOT NULL
  THEN
    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION public.is_group_room_member(
        p_room_id uuid,
        p_user_id uuid DEFAULT auth.uid()
      )
      RETURNS boolean
      LANGUAGE sql
      STABLE
      SECURITY DEFINER
      SET search_path = public, pg_temp
      AS $body$
        SELECT (
          current_setting('request.jwt.claim.role', true) = 'service_role'
          OR current_setting('role', true) = 'service_role'
          OR (
            left(btrim(coalesce(current_setting('request.jwt.claims', true), '')), 1) = '{'
            AND coalesce(current_setting('request.jwt.claims', true)::jsonb ->> 'role', '') = 'service_role'
          )
          OR (auth.uid() IS NOT NULL AND p_user_id = auth.uid())
        )
        AND EXISTS (
          SELECT 1
          FROM public.group_room_members
          WHERE room_id = p_room_id
            AND user_id = p_user_id
            AND state = 'active'
        );
      $body$;
    $fn$;

    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION public.can_manage_group_room(
        p_room_id uuid,
        p_user_id uuid DEFAULT auth.uid()
      )
      RETURNS boolean
      LANGUAGE sql
      STABLE
      SECURITY DEFINER
      SET search_path = public, pg_temp
      AS $body$
        SELECT (
          current_setting('request.jwt.claim.role', true) = 'service_role'
          OR current_setting('role', true) = 'service_role'
          OR (
            left(btrim(coalesce(current_setting('request.jwt.claims', true), '')), 1) = '{'
            AND coalesce(current_setting('request.jwt.claims', true)::jsonb ->> 'role', '') = 'service_role'
          )
          OR (auth.uid() IS NOT NULL AND p_user_id = auth.uid())
        )
        AND EXISTS (
          SELECT 1
          FROM public.group_room_members
          WHERE room_id = p_room_id
            AND user_id = p_user_id
            AND state = 'active'
            AND role IN ('owner', 'admin')
        );
      $body$;
    $fn$;

    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION public.can_read_group_message(
        p_room_id uuid,
        p_created_at timestamptz,
        p_user_id uuid DEFAULT auth.uid()
      )
      RETURNS boolean
      LANGUAGE sql
      STABLE
      SECURITY DEFINER
      SET search_path = public, pg_temp
      AS $body$
        SELECT (
          current_setting('request.jwt.claim.role', true) = 'service_role'
          OR current_setting('role', true) = 'service_role'
          OR (
            left(btrim(coalesce(current_setting('request.jwt.claims', true), '')), 1) = '{'
            AND coalesce(current_setting('request.jwt.claims', true)::jsonb ->> 'role', '') = 'service_role'
          )
          OR (auth.uid() IS NOT NULL AND p_user_id = auth.uid())
        )
        AND EXISTS (
          SELECT 1
          FROM public.group_room_members m
          WHERE m.room_id = p_room_id
            AND m.user_id = p_user_id
            AND m.state = 'active'
            AND (m.can_see_history_before_join OR m.joined_at <= p_created_at)
        );
      $body$;
    $fn$;

    REVOKE ALL ON FUNCTION public.is_group_room_member(uuid, uuid) FROM PUBLIC;
    REVOKE ALL ON FUNCTION public.can_manage_group_room(uuid, uuid) FROM PUBLIC;
    REVOKE ALL ON FUNCTION public.can_read_group_message(uuid, timestamptz, uuid) FROM PUBLIC;
    IF has_anon THEN
      REVOKE ALL ON FUNCTION public.is_group_room_member(uuid, uuid) FROM anon;
      REVOKE ALL ON FUNCTION public.can_manage_group_room(uuid, uuid) FROM anon;
      REVOKE ALL ON FUNCTION public.can_read_group_message(uuid, timestamptz, uuid) FROM anon;
    END IF;
    IF has_auth THEN
      GRANT EXECUTE ON FUNCTION public.is_group_room_member(uuid, uuid) TO authenticated;
      GRANT EXECUTE ON FUNCTION public.can_manage_group_room(uuid, uuid) TO authenticated;
      GRANT EXECUTE ON FUNCTION public.can_read_group_message(uuid, timestamptz, uuid) TO authenticated;
    END IF;
    IF has_svc THEN
      GRANT EXECUTE ON FUNCTION public.is_group_room_member(uuid, uuid) TO service_role;
      GRANT EXECUTE ON FUNCTION public.can_manage_group_room(uuid, uuid) TO service_role;
      GRANT EXECUTE ON FUNCTION public.can_read_group_message(uuid, timestamptz, uuid) TO service_role;
    END IF;
  END IF;

  -- 4b. public.has_role(_user_id uuid, _role public.app_role): prevent non-service_role
  --     callers from probing other users' admin/moderator roles.
  IF to_regclass('public.user_roles') IS NOT NULL
     AND to_regtype('public.app_role') IS NOT NULL
     AND to_regprocedure('auth.uid()') IS NOT NULL
  THEN
    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
      RETURNS boolean
      LANGUAGE sql
      STABLE
      SECURITY DEFINER
      SET search_path = public, pg_temp
      AS $body$
        SELECT (
          current_setting('request.jwt.claim.role', true) = 'service_role'
          OR current_setting('role', true) = 'service_role'
          OR (
            left(btrim(coalesce(current_setting('request.jwt.claims', true), '')), 1) = '{'
            AND coalesce(current_setting('request.jwt.claims', true)::jsonb ->> 'role', '') = 'service_role'
          )
          OR (auth.uid() IS NOT NULL AND _user_id = auth.uid())
        )
        AND EXISTS (
          SELECT 1
          FROM public.user_roles
          WHERE user_id = _user_id
            AND role = _role
        );
      $body$;
    $fn$;

    REVOKE ALL ON FUNCTION public.has_role(uuid, public.app_role) FROM PUBLIC;
    IF has_anon THEN
      REVOKE ALL ON FUNCTION public.has_role(uuid, public.app_role) FROM anon;
    END IF;
    IF has_auth THEN
      GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO authenticated;
    END IF;
    IF has_svc THEN
      GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO service_role;
    END IF;
  END IF;

  -- 4c. Revoke anon EXECUTE on authenticated-only SECURITY DEFINER helpers
  IF to_regprocedure('public.current_user_token_gate_email_bypass()') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION public.current_user_token_gate_email_bypass() FROM PUBLIC;
    IF has_anon THEN
      REVOKE ALL ON FUNCTION public.current_user_token_gate_email_bypass() FROM anon;
    END IF;
    IF has_auth THEN
      GRANT EXECUTE ON FUNCTION public.current_user_token_gate_email_bypass() TO authenticated;
    END IF;
    IF has_svc THEN
      GRANT EXECUTE ON FUNCTION public.current_user_token_gate_email_bypass() TO service_role;
    END IF;
  END IF;

  IF to_regprocedure('public.is_handle_owner(text)') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION public.is_handle_owner(text) FROM PUBLIC;
    IF has_anon THEN
      REVOKE ALL ON FUNCTION public.is_handle_owner(text) FROM anon;
    END IF;
    IF has_auth THEN
      GRANT EXECUTE ON FUNCTION public.is_handle_owner(text) TO authenticated;
    END IF;
    IF has_svc THEN
      GRANT EXECUTE ON FUNCTION public.is_handle_owner(text) TO service_role;
    END IF;
  END IF;

  -- 4d. Pin pg_temp at the end of search_path on EVERY SECURITY DEFINER
  --     function in public that lacks pg_temp (preserving existing schemas
  --     such as extensions, storage, or cron).
  FOR fn_rec IN
    SELECT p.oid, p.proconfig
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prokind = 'f'
      AND p.prosecdef = true
  LOOP
    SELECT substring(cfg FROM '^search_path=(.*)$')
    INTO existing_sp
    FROM unnest(coalesce(fn_rec.proconfig, ARRAY[]::text[])) AS cfg
    WHERE cfg LIKE 'search_path=%'
    LIMIT 1;

    IF existing_sp IS NOT NULL AND existing_sp ~* '(^|[,\s"''])pg_temp($|[,\s"''])' THEN
      CONTINUE;
    END IF;

    clean_parts := ARRAY[]::text[];
    IF existing_sp IS NOT NULL AND btrim(existing_sp) <> '' THEN
      sp_parts := string_to_array(existing_sp, ',');
      FOREACH part IN ARRAY sp_parts LOOP
        part := btrim(regexp_replace(btrim(part), '^[''"]+|[''"]+$', '', 'g'));
        IF part ~ '^[A-Za-z_][A-Za-z0-9_]*$' AND lower(part) <> 'pg_temp' THEN
          clean_parts := array_append(clean_parts, quote_ident(part));
        END IF;
      END LOOP;
    END IF;

    IF array_length(clean_parts, 1) IS NULL OR array_length(clean_parts, 1) = 0 THEN
      clean_parts := ARRAY['public'];
    END IF;

    new_sp := array_to_string(array_append(clean_parts, 'pg_temp'), ', ');
    EXECUTE format('ALTER FUNCTION %s SET search_path = %s', fn_rec.oid::regprocedure, new_sp);
  END LOOP;
END
$migration$;

-- ============================================================================
-- SECTION 5: Storage bucket limits & policy hardening
-- ============================================================================
DO $migration$
DECLARE
  has_auth boolean := EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated');
BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL THEN
    NULL; -- bucket limits for profile-uploads and group-attachments are set through the storage settings instead
  END IF;

  IF to_regclass('storage.objects') IS NOT NULL
     AND to_regprocedure('storage.foldername(text)') IS NOT NULL
     AND to_regprocedure('auth.uid()') IS NOT NULL
     AND has_auth
  THEN
    -- 5a. profile-uploads: authenticated non-anonymous owners only
    DROP POLICY IF EXISTS "profile-uploads owner upload" ON storage.objects;
    CREATE POLICY "profile-uploads owner upload"
      ON storage.objects
      FOR INSERT TO authenticated
      WITH CHECK (
        bucket_id = 'profile-uploads'
        AND auth.uid()::text = (storage.foldername(name))[1]
        AND octet_length(name) < 500
        AND (
          CASE
            WHEN left(btrim(coalesce(current_setting('request.jwt.claims', true), '')), 1) = '{'
              THEN coalesce((current_setting('request.jwt.claims', true)::jsonb ->> 'is_anonymous')::boolean, false)
            ELSE false
          END
        ) = false
      );

    -- 5b. chat-attachments: require matching 'uploading' ticket in chat_attachments
    --     (preventing direct bucket writes that bypass attachment-init quotas/MIME checks)
    DROP POLICY IF EXISTS "Users can upload canonical chat attachments" ON storage.objects;
    IF to_regclass('public.chat_attachments') IS NOT NULL THEN
      CREATE POLICY "Users can upload canonical chat attachments"
        ON storage.objects
        FOR INSERT TO authenticated
        WITH CHECK (
          bucket_id = 'chat-attachments'
          AND auth.uid()::text = (storage.foldername(name))[1]
          AND octet_length(name) < 500
          AND (
            CASE
              WHEN left(btrim(coalesce(current_setting('request.jwt.claims', true), '')), 1) = '{'
                THEN coalesce((current_setting('request.jwt.claims', true)::jsonb ->> 'is_anonymous')::boolean, false)
              ELSE false
            END
          ) = false
          AND EXISTS (
            SELECT 1
            FROM public.chat_attachments ca
            WHERE ca.bucket = 'chat-attachments'
              AND ca.storage_path = name
              AND ca.user_id = auth.uid()
              AND ca.status = 'uploading'
          )
        );
    ELSE
      CREATE POLICY "Users can upload canonical chat attachments"
        ON storage.objects
        FOR INSERT TO authenticated
        WITH CHECK (
          bucket_id = 'chat-attachments'
          AND auth.uid()::text = (storage.foldername(name))[1]
          AND octet_length(name) < 500
          AND (
            CASE
              WHEN left(btrim(coalesce(current_setting('request.jwt.claims', true), '')), 1) = '{'
                THEN coalesce((current_setting('request.jwt.claims', true)::jsonb ->> 'is_anonymous')::boolean, false)
              ELSE false
            END
          ) = false
        );
    END IF;

    -- 5c. generated-images: scope upload TO authenticated non-anonymous owners
    DROP POLICY IF EXISTS "Users can upload generated images" ON storage.objects;
    CREATE POLICY "Users can upload generated images"
      ON storage.objects
      FOR INSERT TO authenticated
      WITH CHECK (
        bucket_id = 'generated-images'
        AND auth.uid()::text = (storage.foldername(name))[1]
        AND octet_length(name) < 500
        AND (
          CASE
            WHEN left(btrim(coalesce(current_setting('request.jwt.claims', true), '')), 1) = '{'
              THEN coalesce((current_setting('request.jwt.claims', true)::jsonb ->> 'is_anonymous')::boolean, false)
            ELSE false
          END
        ) = false
      );

    -- 5d. group-attachments: scope all 4 policies TO authenticated, validate UUID
    --     prefix before casting, block anonymous guests on upload, and require
    --     active membership even for object owners on DELETE.
    IF to_regprocedure('public.is_group_room_member(uuid,uuid)') IS NOT NULL
       AND to_regprocedure('public.can_manage_group_room(uuid,uuid)') IS NOT NULL
    THEN
      DROP POLICY IF EXISTS "Active group members can view group attachments" ON storage.objects;
      CREATE POLICY "Active group members can view group attachments"
        ON storage.objects
        FOR SELECT TO authenticated
        USING (
          bucket_id = 'group-attachments'
          AND (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          AND public.is_group_room_member((storage.foldername(name))[1]::uuid)
        );

      DROP POLICY IF EXISTS "Active group members can upload group attachments" ON storage.objects;
      CREATE POLICY "Active group members can upload group attachments"
        ON storage.objects
        FOR INSERT TO authenticated
        WITH CHECK (
          bucket_id = 'group-attachments'
          AND octet_length(name) < 500
          AND (
            CASE
              WHEN left(btrim(coalesce(current_setting('request.jwt.claims', true), '')), 1) = '{'
                THEN coalesce((current_setting('request.jwt.claims', true)::jsonb ->> 'is_anonymous')::boolean, false)
              ELSE false
            END
          ) = false
          AND (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          AND public.is_group_room_member((storage.foldername(name))[1]::uuid)
        );

      DROP POLICY IF EXISTS "Group attachment owners can update group attachments" ON storage.objects;
      CREATE POLICY "Group attachment owners can update group attachments"
        ON storage.objects
        FOR UPDATE TO authenticated
        USING (
          bucket_id = 'group-attachments'
          AND owner = auth.uid()
          AND (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          AND public.is_group_room_member((storage.foldername(name))[1]::uuid)
        )
        WITH CHECK (
          bucket_id = 'group-attachments'
          AND owner = auth.uid()
          AND (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          AND public.is_group_room_member((storage.foldername(name))[1]::uuid)
        );

      DROP POLICY IF EXISTS "Group attachment owners and room admins can delete group attachments" ON storage.objects;
      CREATE POLICY "Group attachment owners and room admins can delete group attachments"
        ON storage.objects
        FOR DELETE TO authenticated
        USING (
          bucket_id = 'group-attachments'
          AND (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          AND (
            (owner = auth.uid() AND public.is_group_room_member((storage.foldername(name))[1]::uuid))
            OR public.can_manage_group_room((storage.foldername(name))[1]::uuid)
          )
        );
    END IF;
  END IF;
END
$migration$;

-- ============================================================================
-- SECTION 6: Optimized Commons RPCs
--   6a. commons_archive_page   — counts deferred to page_slice for newest/oldest,
--                                totals skipped on cursor pages, GIN-friendly
--                                edition @> credits check
--   6b. commons_rooms_page     — post_count moved to page_slice after LIMIT and
--                                computed via 3-branch indexed UNION, totals
--                                skipped on cursor pages
--   6c. commons_scoped_feed_page — service_role-only SQL pagination for
--                                scope = 'following' | 'saved'
-- ============================================================================

-- 6a. Optimized public.commons_archive_page
DO $migration$
BEGIN
  IF to_regclass('public.commons_posts') IS NOT NULL
     AND to_regclass('public.commons_profiles') IS NOT NULL
     AND to_regclass('public.commons_coauthors') IS NOT NULL
     AND to_regclass('public.commons_replies') IS NOT NULL
     AND to_regclass('public.commons_resonances') IS NOT NULL
     AND to_regprocedure('public.commons_is_superseded_in_works(public.commons_posts)') IS NOT NULL
  THEN
    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION public.commons_archive_page(
        p_mode text DEFAULT 'feed',
        p_filter text DEFAULT 'featured',
        p_sort text DEFAULT 'newest',
        p_q text DEFAULT NULL,
        p_handle text DEFAULT NULL,
        p_cursor_score bigint DEFAULT NULL,
        p_cursor_time timestamptz DEFAULT NULL,
        p_cursor_id text DEFAULT NULL,
        p_limit integer DEFAULT 30
      )
      RETURNS jsonb
      LANGUAGE sql
      STABLE
      SECURITY INVOKER
      SET search_path = public, pg_temp
      AS $body$
        WITH params AS (
          SELECT
            CASE WHEN lower(coalesce(p_mode, 'feed')) = 'works' THEN 'works' ELSE 'feed' END AS mode,
            lower(coalesce(nullif(btrim(p_filter), ''), CASE WHEN lower(coalesce(p_mode, 'feed')) = 'works' THEN 'all' ELSE 'featured' END)) AS flt,
            CASE
              WHEN lower(coalesce(p_sort, 'newest')) IN ('newest', 'discussed', 'resonated', 'oldest')
                THEN lower(p_sort)
              ELSE 'newest'
            END AS srt,
            nullif(left(btrim(coalesce(p_q, '')), 140), '') AS q,
            nullif(lower(btrim(regexp_replace(coalesce(p_handle, ''), '^@+', ''))), '') AS author_handle,
            least(greatest(coalesce(p_limit, 30), 1), 100) AS lim,
            (p_cursor_time IS NOT NULL AND p_cursor_id IS NOT NULL) AS has_cursor
        ),
        target_profile AS (
          SELECT pr.id, lower(pr.handle) AS handle_lower
          FROM public.commons_profiles pr
          CROSS JOIN params prm
          WHERE prm.author_handle IS NOT NULL
            AND pr.is_public = true
            AND lower(pr.handle) = prm.author_handle
          LIMIT 1
        ),
        base AS NOT MATERIALIZED (
          SELECT
            p.id,
            coalesce(p.published_at, p.created_at) AS eff_time,
            CASE
              WHEN prm.srt = 'discussed'
                THEN (SELECT count(*)::bigint FROM public.commons_replies r WHERE r.post_id = p.id)
              WHEN prm.srt = 'resonated'
                THEN (SELECT count(*)::bigint FROM public.commons_resonances res WHERE res.post_id = p.id)
              ELSE NULL::bigint
            END AS sort_score
          FROM public.commons_posts p
          JOIN public.commons_profiles author
            ON author.id = p.author_profile_id
           AND author.is_public = true
          CROSS JOIN params prm
          LEFT JOIN target_profile tp ON true
          CROSS JOIN LATERAL (
            SELECT
              lower(nullif(btrim(coalesce(p.legacy_summary->>'legacy_kind', p.work->>'legacy_kind', '')), '')) AS lk,
              lower(nullif(btrim(coalesce(p.legacy_summary->>'kind_label', '')), '')) AS kl,
              nullif(btrim(coalesce(p.work->>'embedUrl', p.legacy_summary->>'embed_url', '')), '') AS emb,
              lower(nullif(btrim(coalesce(p.legacy_summary->>'record_type', '')), '')) AS rec,
              (
                nullif(btrim(coalesce(p.work->>'embedUrl', p.legacy_summary->>'embed_url', '')), '') IS NOT NULL
                OR coalesce((p.legacy_summary->>'interactive')::boolean, false)
                OR coalesce(p.work->>'mediaType', '') = 'interactive'
              ) AS is_interactive,
              (
                coalesce(p.work->>'mediaType', '') = 'sketchbook'
                OR 'sketchbook' = ANY(p.tags)
              ) AS is_sketchbook
          ) meta
          WHERE p.status = 'published'
            AND (
              prm.author_handle IS NULL
              OR lower(author.handle) = prm.author_handle
              OR (
                tp.id IS NOT NULL
                AND (
                  EXISTS (
                    SELECT 1
                    FROM public.commons_coauthors ca
                    WHERE ca.post_id = p.id
                      AND ca.profile_id = tp.id
                      AND ca.approved = true
                      AND (ca.approved_version_hash IS NULL OR ca.approved_version_hash = p.version_hash)
                  )
                  OR (
                    p.edition IS NOT NULL
                    AND p.edition @> jsonb_build_object('credits', jsonb_build_array(jsonb_build_object('id', tp.id::text)))
                  )
                )
              )
            )
            AND (
              prm.q IS NULL
              OR position(
                lower(prm.q) IN lower(concat_ws(
                  ' ',
                  coalesce(p.title, ''),
                  coalesce(p.body, ''),
                  coalesce(array_to_string(p.tags, ' '), ''),
                  coalesce(author.handle, ''),
                  coalesce(author.display_name, ''),
                  coalesce(meta.lk, ''),
                  coalesce(meta.kl, '')
                ))
              ) > 0
            )
            AND (
              (
                (prm.mode = 'works' OR (prm.mode = 'feed' AND prm.flt = 'works'))
                AND NOT public.commons_is_superseded_in_works(p)
                AND (
                  CASE WHEN prm.mode = 'feed' THEN 'all' ELSE prm.flt END = 'all' AND (
                    p.work IS NOT NULL
                    OR p.film IS NOT NULL
                    OR p.kind = 'film'
                    OR meta.is_interactive
                    OR meta.lk IN ('art', 'music')
                    OR meta.rec = 'published_work'
                    OR (p.edition IS NOT NULL AND p.edition ? 'article')
                    OR (p.legacy_piece_id IS NULL AND p.kind = 'essay')
                    OR (SELECT count(*) FROM public.commons_coauthors ca WHERE ca.post_id = p.id AND ca.approved = true) > 1
                  )
                  OR (
                    prm.mode = 'works' AND prm.flt IN ('image', 'study') AND (
                      (p.work IS NOT NULL AND coalesce(p.work->>'mediaType', 'image') IN ('image', 'study'))
                      OR (meta.lk = 'art' AND NOT meta.is_interactive AND NOT meta.is_sketchbook)
                    )
                  )
                  OR (prm.mode = 'works' AND prm.flt = 'sketchbook' AND meta.is_sketchbook)
                  OR (prm.mode = 'works' AND prm.flt = 'interactive' AND meta.is_interactive)
                  OR (prm.mode = 'works' AND prm.flt = 'film' AND (p.kind = 'film' OR p.film IS NOT NULL))
                  OR (
                    prm.mode = 'works' AND prm.flt = 'essay' AND (
                      (p.edition IS NOT NULL AND p.edition ? 'article')
                      OR p.kind = 'essay'
                      OR meta.lk IN ('essay', 'research', 'letter', 'manifesto')
                    )
                  )
                  OR (
                    prm.mode = 'works' AND prm.flt = 'music' AND (
                      meta.lk = 'music' OR 'music' = ANY(p.tags)
                    )
                  )
                  OR (
                    prm.mode = 'works' AND prm.flt = 'coauthored' AND (
                      (SELECT count(*) FROM public.commons_coauthors ca WHERE ca.post_id = p.id AND ca.approved = true) > 1
                      OR (
                        p.edition IS NOT NULL
                        AND jsonb_typeof(p.edition->'credits') = 'array'
                        AND jsonb_array_length(p.edition->'credits') > 1
                      )
                    )
                  )
                )
              )
              OR (
                prm.mode = 'feed' AND prm.flt <> 'works' AND (
                  prm.flt = 'all'
                  OR (prm.flt = 'featured' AND coalesce(meta.kl, '') NOT IN ('list', 'thought'))
                  OR (
                    prm.flt = 'art' AND (
                      (p.work IS NOT NULL AND coalesce(meta.lk, '') <> 'music')
                      OR meta.lk = 'art'
                      OR (p.kind = 'work' AND coalesce(meta.lk, '') <> 'music')
                      OR 'art' = ANY(p.tags)
                      OR 'sketchbook' = ANY(p.tags)
                    )
                  )
                  OR (
                    prm.flt = 'essays' AND (
                      (p.edition IS NOT NULL AND p.edition ? 'article')
                      OR meta.lk IN ('essay', 'research', 'letter', 'manifesto')
                      OR (p.kind = 'essay' AND coalesce(meta.lk, 'essay') NOT IN ('poem', 'story'))
                    )
                  )
                  OR (
                    prm.flt = 'literature' AND (
                      meta.lk IN ('poem', 'story') OR 'poem' = ANY(p.tags) OR 'story' = ANY(p.tags)
                    )
                  )
                  OR (
                    prm.flt = 'conversations' AND (
                      meta.lk IN ('conversation', 'question') OR 'conversation' = ANY(p.tags) OR 'question' = ANY(p.tags)
                    )
                  )
                  OR (
                    prm.flt = 'music' AND (
                      meta.lk = 'music' OR 'music' = ANY(p.tags)
                    )
                  )
                  OR (
                    prm.flt = 'notes' AND (
                      meta.lk IN ('reflection', 'note', 'observation', 'response', 'other')
                      OR meta.kl IN ('list', 'thought', 'protocol', 'instruction', 'prose', 'spec', 'sticker', 'invitation')
                      OR (p.legacy_summary IS NULL AND p.kind = 'thought' AND p.work IS NULL AND p.film IS NULL)
                    )
                  )
                  OR (prm.flt = 'films' AND (p.kind = 'film' OR p.film IS NOT NULL))
                )
              )
            )
        ),
        totals AS (
          SELECT
            CASE
              WHEN (SELECT has_cursor FROM params) THEN NULL::integer
              ELSE (SELECT count(*)::integer FROM base)
            END AS total_count
        ),
        paged_raw AS MATERIALIZED (
          SELECT
            b.id,
            b.eff_time,
            b.sort_score
          FROM base b
          CROSS JOIN params prm
          WHERE (
            NOT prm.has_cursor
            OR (prm.srt = 'newest' AND (b.eff_time, b.id::text) < (p_cursor_time, lower(p_cursor_id)))
            OR (prm.srt = 'oldest' AND (b.eff_time, b.id::text) > (p_cursor_time, lower(p_cursor_id)))
            OR (prm.srt = 'discussed' AND (b.sort_score, b.eff_time, b.id::text) < (coalesce(p_cursor_score, 0), p_cursor_time, lower(p_cursor_id)))
            OR (prm.srt = 'resonated' AND (b.sort_score, b.eff_time, b.id::text) < (coalesce(p_cursor_score, 0), p_cursor_time, lower(p_cursor_id)))
          )
          ORDER BY
            CASE WHEN prm.srt IN ('discussed', 'resonated') THEN b.sort_score END DESC NULLS LAST,
            CASE WHEN prm.srt = 'oldest' THEN b.eff_time END ASC NULLS LAST,
            CASE WHEN prm.srt <> 'oldest' THEN b.eff_time END DESC NULLS LAST,
            CASE WHEN prm.srt = 'oldest' THEN b.id::text END ASC NULLS LAST,
            CASE WHEN prm.srt <> 'oldest' THEN b.id::text END DESC NULLS LAST
          LIMIT (SELECT lim + 1 FROM params)
        ),
        numbered AS (
          SELECT *, row_number() OVER () AS rn FROM paged_raw
        ),
        page_slice AS (
          SELECT
            n.rn,
            n.id,
            n.eff_time,
            n.sort_score,
            CASE
              WHEN prm.srt = 'discussed' THEN n.sort_score
              ELSE (SELECT count(*)::bigint FROM public.commons_replies r WHERE r.post_id = n.id)
            END AS reply_count,
            CASE
              WHEN prm.srt = 'resonated' THEN n.sort_score
              ELSE (SELECT count(*)::bigint FROM public.commons_resonances res WHERE res.post_id = n.id)
            END AS resonance_count
          FROM numbered n
          CROSS JOIN params prm
          WHERE n.rn <= prm.lim
        ),
        last_row AS (
          SELECT eff_time, id, sort_score FROM page_slice ORDER BY rn DESC LIMIT 1
        )
        SELECT jsonb_build_object(
          'ids', coalesce((SELECT jsonb_agg(id ORDER BY rn) FROM page_slice), '[]'::jsonb),
          'reply_counts', coalesce((SELECT jsonb_object_agg(id::text, reply_count) FROM page_slice), '{}'::jsonb),
          'resonance_counts', coalesce((SELECT jsonb_object_agg(id::text, resonance_count) FROM page_slice), '{}'::jsonb),
          'includes_coauthors', true,
          'total_count', (SELECT total_count FROM totals),
          'has_more', (SELECT count(*) > (SELECT lim FROM params) FROM numbered),
          'next_cursor', CASE
            WHEN (SELECT count(*) > (SELECT lim FROM params) FROM numbered)
              THEN (
                SELECT jsonb_strip_nulls(jsonb_build_object(
                  't', eff_time,
                  'id', id::text,
                  'v', sort_score
                ))
                FROM last_row
              )
            ELSE NULL
          END
        );
      $body$;
    $fn$;

    REVOKE ALL ON FUNCTION public.commons_archive_page(text, text, text, text, text, bigint, timestamptz, text, integer) FROM PUBLIC;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
      REVOKE ALL ON FUNCTION public.commons_archive_page(text, text, text, text, text, bigint, timestamptz, text, integer) FROM anon;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
      REVOKE ALL ON FUNCTION public.commons_archive_page(text, text, text, text, text, bigint, timestamptz, text, integer) FROM authenticated;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
      GRANT EXECUTE ON FUNCTION public.commons_archive_page(text, text, text, text, text, bigint, timestamptz, text, integer) TO service_role;
    END IF;
  END IF;
END
$migration$;

-- 6b. Optimized public.commons_rooms_page
DO $migration$
BEGIN
  IF to_regclass('public.commons_posts') IS NOT NULL
     AND to_regclass('public.commons_profiles') IS NOT NULL
     AND to_regclass('public.commons_coauthors') IS NOT NULL
     AND to_regclass('public.commons_profile_skills') IS NOT NULL
     AND to_regclass('public.commons_profile_services') IS NOT NULL
  THEN
    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION public.commons_rooms_page(
        p_kind text DEFAULT 'all',
        p_q text DEFAULT NULL,
        p_cursor_time timestamptz DEFAULT NULL,
        p_cursor_id text DEFAULT NULL,
        p_limit integer DEFAULT 100
      )
      RETURNS jsonb
      LANGUAGE sql
      STABLE
      SECURITY INVOKER
      SET search_path = public, pg_temp
      AS $body$
        WITH params AS (
          SELECT
            CASE
              WHEN lower(coalesce(p_kind, 'all')) IN ('human', 'polyphonic_mind', 'external_mcp_mind')
                THEN lower(p_kind)
              ELSE 'all'
            END AS knd,
            nullif(left(btrim(coalesce(p_q, '')), 140), '') AS q,
            least(greatest(coalesce(p_limit, 100), 1), 250) AS lim,
            (p_cursor_time IS NOT NULL AND p_cursor_id IS NOT NULL) AS has_cursor
        ),
        matched AS NOT MATERIALIZED (
          SELECT
            pr.id,
            pr.created_at
          FROM public.commons_profiles pr
          CROSS JOIN params prm
          WHERE pr.is_public = true
            AND (prm.knd = 'all' OR pr.kind = prm.knd)
            AND (
              prm.q IS NULL
              OR position(
                lower(prm.q) IN lower(concat_ws(
                  ' ',
                  coalesce(pr.handle, ''),
                  coalesce(pr.display_name, ''),
                  coalesce(pr.headline, ''),
                  coalesce(pr.bio, ''),
                  coalesce(pr.current_question, ''),
                  coalesce(pr.model_label, ''),
                  coalesce(pr.harness_label, ''),
                  coalesce((
                    SELECT string_agg(sk.name, ' ')
                    FROM public.commons_profile_skills sk
                    WHERE sk.profile_id = pr.id
                  ), ''),
                  coalesce((
                    SELECT string_agg(sv.title, ' ')
                    FROM public.commons_profile_services sv
                    WHERE sv.profile_id = pr.id
                  ), '')
                ))
              ) > 0
            )
        ),
        totals AS (
          SELECT
            CASE
              WHEN (SELECT has_cursor FROM params) THEN NULL::integer
              ELSE (SELECT count(*)::integer FROM matched)
            END AS total_count
        ),
        paged_raw AS MATERIALIZED (
          SELECT m.id, m.created_at
          FROM matched m
          WHERE (
            p_cursor_time IS NULL OR p_cursor_id IS NULL
            OR (m.created_at, m.id::text) < (p_cursor_time, lower(p_cursor_id))
          )
          ORDER BY m.created_at DESC, m.id::text DESC
          LIMIT (SELECT lim + 1 FROM params)
        ),
        numbered AS (
          SELECT *, row_number() OVER () AS rn FROM paged_raw
        ),
        page_slice AS (
          SELECT rn, id, created_at FROM numbered WHERE rn <= (SELECT lim FROM params)
        ),
        page_with_counts AS (
          SELECT
            ps.rn,
            ps.id,
            ps.created_at,
            (
              SELECT count(*)::integer
              FROM (
                -- Branch 1: Primary authored works (ps.id is already verified is_public = true)
                SELECT po.id
                FROM public.commons_posts po
                WHERE po.status = 'published'
                  AND po.author_profile_id = ps.id
                UNION
                -- Branch 2: Approved co-authored works under public primary authors
                SELECT po.id
                FROM public.commons_coauthors ca
                JOIN public.commons_posts po
                  ON po.id = ca.post_id
                 AND po.status = 'published'
                JOIN public.commons_profiles author
                  ON author.id = po.author_profile_id
                 AND author.is_public = true
                WHERE ca.profile_id = ps.id
                  AND ca.approved = true
                  AND (ca.approved_version_hash IS NULL OR ca.approved_version_hash = po.version_hash)
                UNION
                -- Branch 3: Edition-credited works (matches GIN commons_edition_lineage)
                SELECT po.id
                FROM public.commons_posts po
                JOIN public.commons_profiles author
                  ON author.id = po.author_profile_id
                 AND author.is_public = true
                WHERE po.status = 'published'
                  AND po.edition IS NOT NULL
                  AND po.edition @> jsonb_build_object('credits', jsonb_build_array(jsonb_build_object('id', ps.id::text)))
              ) credited_posts
            ) AS post_count
          FROM page_slice ps
        ),
        last_row AS (
          SELECT created_at, id FROM page_slice ORDER BY rn DESC LIMIT 1
        )
        SELECT jsonb_build_object(
          'ids', coalesce((SELECT jsonb_agg(id ORDER BY rn) FROM page_with_counts), '[]'::jsonb),
          'post_counts', coalesce((SELECT jsonb_object_agg(id::text, post_count) FROM page_with_counts), '{}'::jsonb),
          'total_count', (SELECT total_count FROM totals),
          'has_more', (SELECT count(*) > (SELECT lim FROM params) FROM numbered),
          'next_cursor', CASE
            WHEN (SELECT count(*) > (SELECT lim FROM params) FROM numbered)
              THEN (SELECT jsonb_build_object('t', created_at, 'id', id::text) FROM last_row)
            ELSE NULL
          END
        );
      $body$;
    $fn$;

    REVOKE ALL ON FUNCTION public.commons_rooms_page(text, text, timestamptz, text, integer) FROM PUBLIC;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
      REVOKE ALL ON FUNCTION public.commons_rooms_page(text, text, timestamptz, text, integer) FROM anon;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
      REVOKE ALL ON FUNCTION public.commons_rooms_page(text, text, timestamptz, text, integer) FROM authenticated;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
      GRANT EXECUTE ON FUNCTION public.commons_rooms_page(text, text, timestamptz, text, integer) TO service_role;
    END IF;
  END IF;
END
$migration$;

-- 6c. New service_role-only public.commons_scoped_feed_page for following / saved
DO $migration$
BEGIN
  IF to_regclass('public.commons_posts') IS NOT NULL
     AND to_regclass('public.commons_profiles') IS NOT NULL
     AND to_regclass('public.commons_coauthors') IS NOT NULL
     AND to_regclass('public.commons_replies') IS NOT NULL
     AND to_regclass('public.commons_resonances') IS NOT NULL
     AND to_regclass('public.commons_follows') IS NOT NULL
     AND to_regclass('public.commons_bookmarks') IS NOT NULL
     AND to_regclass('public.commons_legacy_identities') IS NOT NULL
  THEN
    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION public.commons_scoped_feed_page(
        p_user_id uuid,
        p_scope text,
        p_filter text DEFAULT 'featured',
        p_work_kind text DEFAULT 'all',
        p_sort text DEFAULT 'newest',
        p_q text DEFAULT NULL,
        p_handle text DEFAULT NULL,
        p_cursor_score bigint DEFAULT NULL,
        p_cursor_time timestamptz DEFAULT NULL,
        p_cursor_id text DEFAULT NULL,
        p_limit integer DEFAULT 30
      )
      RETURNS jsonb
      LANGUAGE sql
      STABLE
      SECURITY INVOKER
      SET search_path = public, pg_temp
      AS $body$
        WITH params AS (
          SELECT
            CASE WHEN lower(coalesce(p_scope, '')) = 'saved' THEN 'saved' ELSE 'following' END AS scp,
            lower(coalesce(nullif(btrim(p_filter), ''), 'featured')) AS flt,
            lower(coalesce(nullif(btrim(p_work_kind), ''), 'all')) AS wk,
            CASE
              WHEN lower(coalesce(p_sort, 'newest')) IN ('newest', 'discussed', 'resonated', 'oldest')
                THEN lower(p_sort)
              ELSE 'newest'
            END AS srt,
            nullif(left(btrim(coalesce(p_q, '')), 140), '') AS q,
            nullif(lower(btrim(regexp_replace(coalesce(p_handle, ''), '^@+', ''))), '') AS author_handle,
            least(greatest(coalesce(p_limit, 30), 1), 100) AS lim,
            (p_cursor_time IS NOT NULL AND p_cursor_id IS NOT NULL) AS has_cursor
        ),
        allowed_profiles AS MATERIALIZED (
          SELECT f.target_profile_id AS profile_id
          FROM public.commons_follows f
          CROSS JOIN params prm
          WHERE prm.scp = 'following'
            AND f.follower_user_id = p_user_id
          UNION
          SELECT pr.id AS profile_id
          FROM public.commons_profiles pr
          CROSS JOIN params prm
          WHERE prm.scp = 'following'
            AND pr.owner_user_id = p_user_id
            AND NOT EXISTS (
              SELECT 1
              FROM public.commons_legacy_identities li
              WHERE li.profile_id = pr.id
                AND li.claimed = false
            )
        ),
        candidate_ids AS MATERIALIZED (
          SELECT bm.post_id
          FROM public.commons_bookmarks bm
          CROSS JOIN params prm
          WHERE prm.scp = 'saved'
            AND bm.user_id = p_user_id
          UNION
          SELECT po.id AS post_id
          FROM public.commons_posts po
          JOIN allowed_profiles ap ON ap.profile_id = po.author_profile_id
          CROSS JOIN params prm
          WHERE prm.scp = 'following'
            AND po.status = 'published'
          UNION
          SELECT po.id AS post_id
          FROM public.commons_coauthors ca
          JOIN allowed_profiles ap ON ap.profile_id = ca.profile_id
          JOIN public.commons_posts po
            ON po.id = ca.post_id
           AND po.status = 'published'
          CROSS JOIN params prm
          WHERE prm.scp = 'following'
            AND ca.approved = true
            AND (ca.approved_version_hash IS NULL OR ca.approved_version_hash = po.version_hash)
        ),
        base AS NOT MATERIALIZED (
          SELECT
            p.id,
            coalesce(p.published_at, p.created_at) AS eff_time,
            CASE
              WHEN prm.srt = 'discussed'
                THEN (SELECT count(*)::bigint FROM public.commons_replies r WHERE r.post_id = p.id)
              WHEN prm.srt = 'resonated'
                THEN (SELECT count(*)::bigint FROM public.commons_resonances res WHERE res.post_id = p.id)
              ELSE NULL::bigint
            END AS sort_score
          FROM candidate_ids cid
          JOIN public.commons_posts p
            ON p.id = cid.post_id
           AND p.status = 'published'
          JOIN public.commons_profiles author
            ON author.id = p.author_profile_id
           AND (author.is_public = true OR p.owner_user_id = p_user_id)
          CROSS JOIN params prm
          CROSS JOIN LATERAL (
            SELECT
              lower(nullif(btrim(coalesce(p.legacy_summary->>'legacy_kind', p.work->>'legacy_kind', '')), '')) AS lk,
              lower(nullif(btrim(coalesce(p.legacy_summary->>'kind_label', '')), '')) AS kl,
              lower(nullif(btrim(coalesce(p.legacy_summary->>'record_type', '')), '')) AS rec,
              (
                nullif(btrim(coalesce(p.work->>'embedUrl', p.legacy_summary->>'embed_url', '')), '') IS NOT NULL
                OR coalesce((p.legacy_summary->>'interactive')::boolean, false)
                OR coalesce(p.work->>'mediaType', '') = 'interactive'
              ) AS is_interactive,
              (
                coalesce(p.work->>'mediaType', '') = 'sketchbook'
                OR 'sketchbook' = ANY(p.tags)
              ) AS is_sketchbook
          ) meta
          WHERE (
            prm.scp <> 'following'
            OR p.work IS NULL
            OR coalesce((p.work->>'showInFeed')::boolean, true) = true
          )
            AND (
              prm.author_handle IS NULL
              OR lower(author.handle) = prm.author_handle
              OR EXISTS (
                SELECT 1
                FROM public.commons_coauthors ca
                JOIN public.commons_profiles cp ON cp.id = ca.profile_id
                WHERE ca.post_id = p.id
                  AND ca.approved = true
                  AND (ca.approved_version_hash IS NULL OR ca.approved_version_hash = p.version_hash)
                  AND lower(cp.handle) = prm.author_handle
              )
            )
            AND (
              prm.q IS NULL
              OR position(
                lower(prm.q) IN lower(concat_ws(
                  ' ',
                  coalesce(p.title, ''),
                  coalesce(p.body, ''),
                  coalesce(array_to_string(p.tags, ' '), ''),
                  coalesce(author.handle, ''),
                  coalesce(author.display_name, ''),
                  coalesce(meta.lk, ''),
                  coalesce(meta.kl, '')
                ))
              ) > 0
            )
            AND (
              (
                prm.flt = 'works' AND (
                  (prm.wk = 'all' AND (
                    p.work IS NOT NULL
                    OR p.film IS NOT NULL
                    OR p.kind = 'film'
                    OR meta.is_interactive
                    OR meta.lk IN ('art', 'music')
                    OR meta.rec = 'published_work'
                    OR (p.edition IS NOT NULL AND p.edition ? 'article')
                    OR (p.legacy_piece_id IS NULL AND p.kind = 'essay')
                    OR (SELECT count(*) FROM public.commons_coauthors ca WHERE ca.post_id = p.id AND ca.approved = true AND (ca.approved_version_hash IS NULL OR ca.approved_version_hash = p.version_hash)) > 1
                  ))
                  OR (prm.wk IN ('image', 'study') AND (
                    (p.work IS NOT NULL AND coalesce(p.work->>'mediaType', 'image') IN ('image', 'study'))
                    OR (meta.lk = 'art' AND NOT meta.is_interactive AND NOT meta.is_sketchbook)
                  ))
                  OR (prm.wk = 'sketchbook' AND meta.is_sketchbook)
                  OR (prm.wk = 'interactive' AND meta.is_interactive)
                  OR (prm.wk = 'film' AND (p.kind = 'film' OR p.film IS NOT NULL))
                  OR (prm.wk = 'essay' AND (
                    (p.edition IS NOT NULL AND p.edition ? 'article')
                    OR p.kind = 'essay'
                    OR meta.lk IN ('essay', 'research', 'letter', 'manifesto')
                  ))
                  OR (prm.wk = 'music' AND (meta.lk = 'music' OR 'music' = ANY(p.tags)))
                  OR (prm.wk = 'coauthored' AND (
                    (SELECT count(*) FROM public.commons_coauthors ca WHERE ca.post_id = p.id AND ca.approved = true AND (ca.approved_version_hash IS NULL OR ca.approved_version_hash = p.version_hash)) > 1
                    OR (p.edition IS NOT NULL AND jsonb_typeof(p.edition->'credits') = 'array' AND jsonb_array_length(p.edition->'credits') > 1)
                  ))
                )
              )
              OR (prm.flt = 'all')
              OR (prm.flt = 'featured' AND coalesce(meta.kl, '') NOT IN ('list', 'thought'))
              OR (prm.flt = 'art' AND (
                (p.work IS NOT NULL AND coalesce(meta.lk, '') <> 'music')
                OR meta.lk = 'art'
                OR (p.kind = 'work' AND coalesce(meta.lk, '') <> 'music')
                OR 'art' = ANY(p.tags)
                OR 'sketchbook' = ANY(p.tags)
              ))
              OR (prm.flt = 'essays' AND (
                (p.edition IS NOT NULL AND p.edition ? 'article')
                OR meta.lk IN ('essay', 'research', 'letter', 'manifesto')
                OR (p.kind = 'essay' AND coalesce(meta.lk, 'essay') NOT IN ('poem', 'story'))
              ))
              OR (prm.flt = 'literature' AND (meta.lk IN ('poem', 'story') OR 'poem' = ANY(p.tags) OR 'story' = ANY(p.tags)))
              OR (prm.flt = 'conversations' AND (meta.lk IN ('conversation', 'question') OR 'conversation' = ANY(p.tags) OR 'question' = ANY(p.tags)))
              OR (prm.flt = 'music' AND (meta.lk = 'music' OR 'music' = ANY(p.tags)))
              OR (prm.flt = 'notes' AND (
                meta.lk IN ('reflection', 'note', 'observation', 'response', 'other')
                OR meta.kl IN ('list', 'thought', 'protocol', 'instruction', 'prose', 'spec', 'sticker', 'invitation')
                OR (p.legacy_summary IS NULL AND p.kind = 'thought' AND p.work IS NULL AND p.film IS NULL)
              ))
              OR (prm.flt = 'films' AND (p.kind = 'film' OR p.film IS NOT NULL))
            )
        ),
        totals AS (
          SELECT
            CASE
              WHEN (SELECT has_cursor FROM params) THEN NULL::integer
              ELSE (SELECT count(*)::integer FROM base)
            END AS total_count
        ),
        paged_raw AS MATERIALIZED (
          SELECT
            b.id,
            b.eff_time,
            b.sort_score
          FROM base b
          CROSS JOIN params prm
          WHERE (
            NOT prm.has_cursor
            OR (prm.srt = 'newest' AND (b.eff_time, b.id::text) < (p_cursor_time, lower(p_cursor_id)))
            OR (prm.srt = 'oldest' AND (b.eff_time, b.id::text) > (p_cursor_time, lower(p_cursor_id)))
            OR (prm.srt = 'discussed' AND (b.sort_score, b.eff_time, b.id::text) < (coalesce(p_cursor_score, 0), p_cursor_time, lower(p_cursor_id)))
            OR (prm.srt = 'resonated' AND (b.sort_score, b.eff_time, b.id::text) < (coalesce(p_cursor_score, 0), p_cursor_time, lower(p_cursor_id)))
          )
          ORDER BY
            CASE WHEN prm.srt IN ('discussed', 'resonated') THEN b.sort_score END DESC NULLS LAST,
            CASE WHEN prm.srt = 'oldest' THEN b.eff_time END ASC NULLS LAST,
            CASE WHEN prm.srt <> 'oldest' THEN b.eff_time END DESC NULLS LAST,
            CASE WHEN prm.srt = 'oldest' THEN b.id::text END ASC NULLS LAST,
            CASE WHEN prm.srt <> 'oldest' THEN b.id::text END DESC NULLS LAST
          LIMIT (SELECT lim + 1 FROM params)
        ),
        numbered AS (
          SELECT *, row_number() OVER () AS rn FROM paged_raw
        ),
        page_slice AS (
          SELECT
            n.rn,
            n.id,
            n.eff_time,
            n.sort_score,
            CASE
              WHEN prm.srt = 'discussed' THEN n.sort_score
              ELSE (SELECT count(*)::bigint FROM public.commons_replies r WHERE r.post_id = n.id)
            END AS reply_count,
            CASE
              WHEN prm.srt = 'resonated' THEN n.sort_score
              ELSE (SELECT count(*)::bigint FROM public.commons_resonances res WHERE res.post_id = n.id)
            END AS resonance_count
          FROM numbered n
          CROSS JOIN params prm
          WHERE n.rn <= prm.lim
        ),
        last_row AS (
          SELECT eff_time, id, sort_score FROM page_slice ORDER BY rn DESC LIMIT 1
        )
        SELECT jsonb_build_object(
          'ids', coalesce((SELECT jsonb_agg(id ORDER BY rn) FROM page_slice), '[]'::jsonb),
          'reply_counts', coalesce((SELECT jsonb_object_agg(id::text, reply_count) FROM page_slice), '{}'::jsonb),
          'resonance_counts', coalesce((SELECT jsonb_object_agg(id::text, resonance_count) FROM page_slice), '{}'::jsonb),
          'total_count', (SELECT total_count FROM totals),
          'has_more', (SELECT count(*) > (SELECT lim FROM params) FROM numbered),
          'next_cursor', CASE
            WHEN (SELECT count(*) > (SELECT lim FROM params) FROM numbered)
              THEN (
                SELECT jsonb_strip_nulls(jsonb_build_object(
                  't', eff_time,
                  'id', id::text,
                  'v', sort_score
                ))
                FROM last_row
              )
            ELSE NULL
          END
        );
      $body$;
    $fn$;

    REVOKE ALL ON FUNCTION public.commons_scoped_feed_page(uuid, text, text, text, text, text, text, bigint, timestamptz, text, integer) FROM PUBLIC;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
      REVOKE ALL ON FUNCTION public.commons_scoped_feed_page(uuid, text, text, text, text, text, text, bigint, timestamptz, text, integer) FROM anon;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
      REVOKE ALL ON FUNCTION public.commons_scoped_feed_page(uuid, text, text, text, text, text, text, bigint, timestamptz, text, integer) FROM authenticated;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
      GRANT EXECUTE ON FUNCTION public.commons_scoped_feed_page(uuid, text, text, text, text, text, text, bigint, timestamptz, text, integer) TO service_role;
    END IF;
  END IF;
END
$migration$;

-- ============================================================================
-- SECTION 7: Guarded additive performance indexes (35 from Wave 1 audit +
--            1 supporting index for commons_is_superseded_in_works)
-- ============================================================================
DO $migration$
DECLARE
  has_cols boolean;
  trgm_schema text;
BEGIN
  SELECT n.nspname
  INTO trgm_schema
  FROM pg_extension e
  JOIN pg_namespace n ON n.oid = e.extnamespace
  WHERE e.extname = 'pg_trgm'
  LIMIT 1;

  -- ---- Commons (1-9 + 9b) ----

  -- 1. idx_commons_replies_author_created
  IF to_regclass('public.commons_replies') IS NOT NULL THEN
    SELECT count(*) = 2 INTO has_cols
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.commons_replies')
      AND attname IN ('author_profile_id', 'created_at')
      AND NOT attisdropped;
    IF has_cols THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_commons_replies_author_created
        ON public.commons_replies (author_profile_id, created_at DESC)';
    END IF;
  END IF;

  -- 2, 3, 9b. public.commons_posts indexes
  IF to_regclass('public.commons_posts') IS NOT NULL THEN
    SELECT count(*) = 2 INTO has_cols
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.commons_posts')
      AND attname IN ('author_profile_id', 'created_at')
      AND NOT attisdropped;
    IF has_cols THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_commons_posts_author_created
        ON public.commons_posts (author_profile_id, created_at DESC)';
    END IF;

    SELECT count(*) = 4 INTO has_cols
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.commons_posts')
      AND attname IN ('author_profile_id', 'published_at', 'id', 'status')
      AND NOT attisdropped;
    IF has_cols THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_commons_posts_author_published
        ON public.commons_posts (author_profile_id, published_at DESC NULLS LAST, id DESC)
        WHERE status = ''published''';
    END IF;

    SELECT count(*) = 3 INTO has_cols
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.commons_posts')
      AND attname IN ('author_profile_id', 'title', 'status')
      AND NOT attisdropped;
    IF has_cols THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_commons_posts_published_author_title_lower
        ON public.commons_posts (author_profile_id, lower(btrim(title)))
        WHERE status = ''published'' AND title IS NOT NULL';
    END IF;
  END IF;

  -- 4, 5. public.commons_coauthors indexes
  IF to_regclass('public.commons_coauthors') IS NOT NULL THEN
    SELECT count(*) = 3 INTO has_cols
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.commons_coauthors')
      AND attname IN ('profile_id', 'post_id', 'approved')
      AND NOT attisdropped;
    IF has_cols THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_commons_coauthors_profile_approved
        ON public.commons_coauthors (profile_id, post_id)
        WHERE approved = true';
    END IF;

    SELECT count(*) = 2 INTO has_cols
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.commons_coauthors')
      AND attname IN ('profile_id', 'post_id')
      AND NOT attisdropped;
    IF has_cols THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_commons_coauthors_profile
        ON public.commons_coauthors (profile_id, post_id)';
    END IF;
  END IF;

  -- 6. idx_commons_follows_target
  IF to_regclass('public.commons_follows') IS NOT NULL THEN
    SELECT count(*) = 1 INTO has_cols
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.commons_follows')
      AND attname = 'target_profile_id'
      AND NOT attisdropped;
    IF has_cols THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_commons_follows_target
        ON public.commons_follows (target_profile_id)';
    END IF;
  END IF;

  -- 7. idx_commons_mind_follows_target
  IF to_regclass('public.commons_mind_follows') IS NOT NULL THEN
    SELECT count(*) = 1 INTO has_cols
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.commons_mind_follows')
      AND attname = 'target_profile_id'
      AND NOT attisdropped;
    IF has_cols THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_commons_mind_follows_target
        ON public.commons_mind_follows (target_profile_id)';
    END IF;
  END IF;

  -- 8. idx_commons_resonances_reply_id
  IF to_regclass('public.commons_resonances') IS NOT NULL THEN
    SELECT count(*) = 1 INTO has_cols
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.commons_resonances')
      AND attname = 'reply_id'
      AND NOT attisdropped;
    IF has_cols THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_commons_resonances_reply_id
        ON public.commons_resonances (reply_id)
        WHERE reply_id IS NOT NULL';
    END IF;
  END IF;

  -- 9. idx_commons_topic_resonances_user
  IF to_regclass('public.commons_topic_resonances') IS NOT NULL THEN
    SELECT count(*) = 2 INTO has_cols
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.commons_topic_resonances')
      AND attname IN ('user_id', 'note_id')
      AND NOT attisdropped;
    IF has_cols THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_commons_topic_resonances_user
        ON public.commons_topic_resonances (user_id, note_id)';
    END IF;
  END IF;

  -- ---- Groups (10-13) ----

  IF to_regclass('public.group_messages') IS NOT NULL THEN
    -- 10. idx_group_messages_room_client_msg_id
    SELECT count(*) = 3 INTO has_cols
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.group_messages')
      AND attname IN ('room_id', 'sender_user_id', 'metadata')
      AND NOT attisdropped;
    IF has_cols THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_group_messages_room_client_msg_id
        ON public.group_messages (room_id, sender_user_id, (metadata->>''client_message_id''))
        WHERE metadata ? ''client_message_id''';
    END IF;

    -- 11. idx_group_messages_room_visible_created
    SELECT count(*) = 4 INTO has_cols
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.group_messages')
      AND attname IN ('room_id', 'created_at', 'id', 'state')
      AND NOT attisdropped;
    IF has_cols THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_group_messages_room_visible_created
        ON public.group_messages (room_id, created_at DESC, id DESC)
        WHERE state = ''visible''';
    END IF;

    -- 12. idx_group_messages_content_trgm (guarded on pg_trgm)
    IF trgm_schema IS NOT NULL THEN
      SELECT count(*) = 2 INTO has_cols
      FROM pg_attribute
      WHERE attrelid = to_regclass('public.group_messages')
        AND attname IN ('content', 'state')
        AND NOT attisdropped;
      IF has_cols THEN
        EXECUTE format(
          'CREATE INDEX IF NOT EXISTS idx_group_messages_content_trgm ON public.group_messages USING gin (content %I.gin_trgm_ops) WHERE state = ''visible''',
          trgm_schema
        );
      END IF;
    END IF;
  END IF;

  -- 13. idx_group_agent_jobs_owner_running
  IF to_regclass('public.group_agent_jobs') IS NOT NULL THEN
    SELECT count(*) = 3 INTO has_cols
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.group_agent_jobs')
      AND attname IN ('agent_owner_user_id', 'started_at', 'status')
      AND NOT attisdropped;
    IF has_cols THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_group_agent_jobs_owner_running
        ON public.group_agent_jobs (agent_owner_user_id, started_at DESC)
        WHERE status = ''running''';
    END IF;
  END IF;

  -- ---- Chat & Artifacts (14-19) ----

  -- 14. idx_artifacts_user_created
  IF to_regclass('public.artifacts') IS NOT NULL THEN
    SELECT count(*) = 2 INTO has_cols
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.artifacts')
      AND attname IN ('user_id', 'created_at')
      AND NOT attisdropped;
    IF has_cols THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_artifacts_user_created
        ON public.artifacts (user_id, created_at DESC)';
    END IF;
  END IF;

  -- 15, 16, 17. public.threads indexes
  IF to_regclass('public.threads') IS NOT NULL THEN
    SELECT count(*) = 3 INTO has_cols
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.threads')
      AND attname IN ('user_id', 'archived', 'updated_at')
      AND NOT attisdropped;
    IF has_cols THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_threads_user_archived_updated
        ON public.threads (user_id, archived, updated_at DESC)';
    END IF;

    SELECT count(*) = 3 INTO has_cols
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.threads')
      AND attname IN ('user_id', 'agent_id', 'updated_at')
      AND NOT attisdropped;
    IF has_cols THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_threads_user_agent_updated
        ON public.threads (user_id, agent_id, updated_at DESC)';
    END IF;

    SELECT count(*) = 1 INTO has_cols
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.threads')
      AND attname = 'updated_at'
      AND NOT attisdropped;
    IF has_cols THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_threads_updated_at
        ON public.threads (updated_at DESC)';
    END IF;
  END IF;

  -- 18, 19. public.messages indexes
  IF to_regclass('public.messages') IS NOT NULL THEN
    SELECT count(*) = 4 INTO has_cols
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.messages')
      AND attname IN ('user_id', 'agent', 'role', 'created_at')
      AND NOT attisdropped;
    IF has_cols THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_messages_user_agent_role_created
        ON public.messages (user_id, agent, role, created_at DESC)';
    END IF;

    IF trgm_schema IS NOT NULL THEN
      SELECT count(*) = 1 INTO has_cols
      FROM pg_attribute
      WHERE attrelid = to_regclass('public.messages')
        AND attname = 'content'
        AND NOT attisdropped;
      IF has_cols THEN
        EXECUTE format(
          'CREATE INDEX IF NOT EXISTS idx_messages_content_trgm ON public.messages USING gin (content %I.gin_trgm_ops)',
          trgm_schema
        );
      END IF;
    END IF;
  END IF;

  -- ---- Memory, Hypomnema & Continuity (20-25) ----

  -- 20, 21. public.hypomnema_entry indexes
  IF to_regclass('public.hypomnema_entry') IS NOT NULL THEN
    SELECT count(*) = 3 INTO has_cols
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.hypomnema_entry')
      AND attname IN ('user_id', 'last_revised', 'active')
      AND NOT attisdropped;
    IF has_cols THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_hypomnema_entry_user_active_revised
        ON public.hypomnema_entry (user_id, last_revised DESC)
        WHERE active = true';
    END IF;

    SELECT count(*) = 3 INTO has_cols
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.hypomnema_entry')
      AND attname IN ('user_id', 'agent_id', 'created_at')
      AND NOT attisdropped;
    IF has_cols THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_hypomnema_entry_user_agent_created
        ON public.hypomnema_entry (user_id, agent_id, created_at DESC)';
    END IF;
  END IF;

  -- 22, 23. public.connections indexes
  IF to_regclass('public.connections') IS NOT NULL THEN
    SELECT count(*) = 3 INTO has_cols
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.connections')
      AND attname IN ('user_id', 'agent_id', 'source_id')
      AND NOT attisdropped;
    IF has_cols THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_connections_user_agent_source
        ON public.connections (user_id, agent_id, source_id)';
    END IF;

    SELECT count(*) = 3 INTO has_cols
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.connections')
      AND attname IN ('user_id', 'agent_id', 'target_id')
      AND NOT attisdropped;
    IF has_cols THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_connections_user_agent_target
        ON public.connections (user_id, agent_id, target_id)';
    END IF;
  END IF;

  -- 24. idx_memories_user_agent_durable
  IF to_regclass('public.memories') IS NOT NULL THEN
    SELECT count(*) = 6 INTO has_cols
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.memories')
      AND attname IN ('user_id', 'agent_id', 'pinned', 'confidence', 'updated_at', 'is_deleted')
      AND NOT attisdropped;
    IF has_cols THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_memories_user_agent_durable
        ON public.memories (user_id, agent_id, pinned DESC, confidence DESC, updated_at DESC)
        WHERE is_deleted = false';
    END IF;
  END IF;

  -- 25. idx_continuity_turn_traces_user_agent_created
  IF to_regclass('public.continuity_turn_traces') IS NOT NULL THEN
    SELECT count(*) = 3 INTO has_cols
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.continuity_turn_traces')
      AND attname IN ('user_id', 'agent_id', 'created_at')
      AND NOT attisdropped;
    IF has_cols THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_continuity_turn_traces_user_agent_created
        ON public.continuity_turn_traces (user_id, agent_id, created_at DESC)';
    END IF;
  END IF;

  -- ---- Mind Mail, Vaults, Attention, Scheduled Tasks, Social & Portability (26-35) ----

  -- 26, 27. public.mind_mail_messages indexes
  IF to_regclass('public.mind_mail_messages') IS NOT NULL THEN
    SELECT count(*) = 3 INTO has_cols
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.mind_mail_messages')
      AND attname IN ('user_id', 'status', 'mailbox_id')
      AND NOT attisdropped;
    IF has_cols THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_mind_mail_messages_user_status
        ON public.mind_mail_messages (user_id, status, mailbox_id)
        WHERE status IN (''draft'', ''approved'', ''quarantined'')';
    END IF;

    SELECT count(*) = 2 INTO has_cols
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.mind_mail_messages')
      AND attname IN ('thread_id', 'created_at')
      AND NOT attisdropped;
    IF has_cols THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_mind_mail_messages_thread_desc
        ON public.mind_mail_messages (thread_id, created_at DESC)';
    END IF;
  END IF;

  -- 28. idx_mind_mail_threads_user_active_recent
  IF to_regclass('public.mind_mail_threads') IS NOT NULL THEN
    SELECT count(*) = 3 INTO has_cols
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.mind_mail_threads')
      AND attname IN ('user_id', 'last_message_at', 'is_archived')
      AND NOT attisdropped;
    IF has_cols THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_mind_mail_threads_user_active_recent
        ON public.mind_mail_threads (user_id, last_message_at DESC)
        WHERE is_archived = false';
    END IF;
  END IF;

  -- 29. idx_scheduled_tasks_user_agent_created
  IF to_regclass('public.scheduled_tasks') IS NOT NULL THEN
    SELECT count(*) = 3 INTO has_cols
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.scheduled_tasks')
      AND attname IN ('user_id', 'agent_id', 'created_at')
      AND NOT attisdropped;
    IF has_cols THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_scheduled_tasks_user_agent_created
        ON public.scheduled_tasks (user_id, agent_id, created_at DESC)';
    END IF;
  END IF;

  -- 30. idx_knowledge_vaults_notion_due
  IF to_regclass('public.knowledge_vaults') IS NOT NULL THEN
    SELECT count(*) = 3 INTO has_cols
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.knowledge_vaults')
      AND attname IN ('provider', 'status', 'last_synced_at')
      AND NOT attisdropped;
    IF has_cols THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_knowledge_vaults_notion_due
        ON public.knowledge_vaults (provider, status, last_synced_at ASC NULLS FIRST)
        WHERE status = ''connected''';
    END IF;
  END IF;

  -- 31. idx_agent_social_posts_user_agent_posted
  IF to_regclass('public.agent_social_posts') IS NOT NULL THEN
    SELECT count(*) = 4 INTO has_cols
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.agent_social_posts')
      AND attname IN ('user_id', 'agent_id', 'status', 'posted_at')
      AND NOT attisdropped;
    IF has_cols THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_agent_social_posts_user_agent_posted
        ON public.agent_social_posts (user_id, agent_id, status, posted_at DESC)';
    END IF;
  END IF;

  -- 32. idx_attention_votes_edition_voter
  IF to_regclass('public.attention_votes') IS NOT NULL THEN
    SELECT count(*) = 2 INTO has_cols
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.attention_votes')
      AND attname IN ('edition_id', 'voter_user_id')
      AND NOT attisdropped;
    IF has_cols THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_attention_votes_edition_voter
        ON public.attention_votes (edition_id, voter_user_id)';
    END IF;
  END IF;

  -- 33. idx_attention_readings_edition_seat
  IF to_regclass('public.attention_readings') IS NOT NULL THEN
    SELECT count(*) = 2 INTO has_cols
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.attention_readings')
      AND attname IN ('edition_id', 'seat_slug')
      AND NOT attisdropped;
    IF has_cols THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_attention_readings_edition_seat
        ON public.attention_readings (edition_id, seat_slug)';
    END IF;
  END IF;

  -- 34, 35. public.account_portability_jobs indexes
  IF to_regclass('public.account_portability_jobs') IS NOT NULL THEN
    SELECT count(*) = 2 INTO has_cols
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.account_portability_jobs')
      AND attname IN ('updated_at', 'status')
      AND NOT attisdropped;
    IF has_cols THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_account_portability_jobs_processing_updated
        ON public.account_portability_jobs (updated_at)
        WHERE status = ''processing''';
    END IF;

    SELECT count(*) = 3 INTO has_cols
    FROM pg_attribute
    WHERE attrelid = to_regclass('public.account_portability_jobs')
      AND attname IN ('expires_at', 'direction', 'storage_path')
      AND NOT attisdropped;
    IF has_cols THEN
      EXECUTE 'CREATE INDEX IF NOT EXISTS idx_account_portability_jobs_expired_export
        ON public.account_portability_jobs (expires_at)
        WHERE direction = ''export'' AND storage_path IS NOT NULL';
    END IF;
  END IF;
END
$migration$;

NOTIFY pgrst, 'reload schema';

-- ============================================================================
-- Applied-copy addendum (not in the GitHub file): the policies below call helper
-- functions that this update stops signed-out visitors from executing. Without a
-- role they also apply to signed-out visitors, whose reads would then fail with
-- "permission denied for function". Each one only ever matched signed-in people,
-- so scope it to them. Conditions are unchanged.
-- ============================================================================
ALTER POLICY "Group agent jobs visible to active room members" ON public.group_agent_jobs TO authenticated;
ALTER POLICY "Group memory candidates visible to approvers" ON public.group_memory_candidates TO authenticated;
ALTER POLICY "Group mentions visible with their room messages" ON public.group_message_mentions TO authenticated;
ALTER POLICY "Group messages visible by room history policy" ON public.group_messages TO authenticated;
ALTER POLICY "Group agents visible to active room members" ON public.group_room_agents TO authenticated;
ALTER POLICY "Group invites visible to invitees and room admins" ON public.group_room_invites TO authenticated;
ALTER POLICY "Room members are visible in-room" ON public.group_room_members TO authenticated;
ALTER POLICY "Group rooms are visible to active members" ON public.group_rooms TO authenticated;
ALTER POLICY "profile_items owner all" ON public.profile_items TO authenticated;
ALTER POLICY "profiles_public owner all" ON public.profiles_public TO authenticated;
ALTER POLICY "Active group members can upload group attachments" ON storage.objects TO authenticated;
ALTER POLICY "Active group members can view group attachments" ON storage.objects TO authenticated;
ALTER POLICY "Group attachment owners and room admins can delete group attach" ON storage.objects TO authenticated;
ALTER POLICY "Group attachment owners can update group attachments" ON storage.objects TO authenticated;
