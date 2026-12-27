-- =============================================================================
-- Post-Publish Security, Billing Refund Clawback & Live RLS Sync
--
-- Purely additive, double-run idempotent, empty-DB & populated-DB safe.
-- Zero destructive table, column, or constraint drops.
--
-- 1. Sync signed-in-only (`TO authenticated`) role scoping on all legacy RLS
--    policies invoking `has_role`, `is_group_room_member`,
--    `can_manage_group_room`, `can_read_group_message`, or `is_handle_owner`
--    so GitHub matches live and signed-out reads never hit 42501.
-- 2. Wrap `auth.uid()` in `(SELECT auth.uid())` initPlan expressions on
--    Commons / Handles / Pairing / Identity policies to eliminate per-row
--    auth re-evaluation warnings.
-- 3. Add `service_role`-only `public.billing_apply_refund(...)` RPC for
--    idempotent Stripe refund & dispute credit clawbacks.
-- 4. Tighten `public.agent_skill_examples` insert/update RLS so `skill_id`,
--    `candidate_id`, and `source_message_id` must belong to the caller and
--    matching `agent_id`.
-- 5. Tighten `storage.objects` `group-attachments` SELECT policy so room
--    members can only read their own uploads or files actually shared in a
--    visible `group_messages` row they are permitted to read.
-- =============================================================================

-- =============================================================================
-- SECTION 1: Sync `TO authenticated` on legacy policies calling revoked definers
-- =============================================================================

DO $$
DECLARE
  pol RECORD;
BEGIN
  FOR pol IN
    SELECT schemaname, tablename, policyname
    FROM pg_policies
    WHERE schemaname IN ('public', 'storage')
      AND (
        'public' = ANY(roles)
        OR 'anon' = ANY(roles)
      )
      AND (
        COALESCE(qual, '') ~* '\y(has_role|is_group_room_member|can_manage_group_room|can_read_group_message|is_handle_owner)\s*\('
        OR COALESCE(with_check, '') ~* '\y(has_role|is_group_room_member|can_manage_group_room|can_read_group_message|is_handle_owner)\s*\('
      )
  LOOP
    BEGIN
      EXECUTE format(
        'ALTER POLICY %I ON %I.%I TO authenticated',
        pol.policyname,
        pol.schemaname,
        pol.tablename
      );
    EXCEPTION WHEN insufficient_privilege THEN
      -- Storage policies owned by supabase_storage_admin are synced via Storage settings.
      NULL;
    END;
  END LOOP;
END
$$;

-- =============================================================================
-- SECTION 2: Optimize `(SELECT auth.uid())` initPlan on Commons/Core policies
-- =============================================================================

DO $$
BEGIN
  IF to_regprocedure('auth.uid()') IS NULL THEN
    RETURN;
  END IF;

  IF to_regclass('public.commons_mind_policies') IS NOT NULL THEN
    DROP POLICY IF EXISTS commons_policies_owner_read ON public.commons_mind_policies;
    CREATE POLICY commons_policies_owner_read ON public.commons_mind_policies
      FOR SELECT TO authenticated
      USING ((SELECT auth.uid()) = user_id);
  END IF;

  IF to_regclass('public.commons_posts') IS NOT NULL
     AND to_regprocedure('commons_rls.profile_is_public_or_owned(text)') IS NOT NULL
  THEN
    DROP POLICY IF EXISTS commons_posts_read ON public.commons_posts;
    IF to_regclass('public.commons_coauthors') IS NOT NULL
       AND to_regprocedure('commons_rls.caller_is_coauthor_of_post(uuid)') IS NOT NULL
    THEN
      CREATE POLICY commons_posts_read ON public.commons_posts
        FOR SELECT TO authenticated
        USING (
          (status = 'published' AND commons_rls.profile_is_public_or_owned(author_profile_id))
          OR owner_user_id = (SELECT auth.uid())
          OR commons_rls.caller_is_coauthor_of_post(id)
        );
    ELSE
      CREATE POLICY commons_posts_read ON public.commons_posts
        FOR SELECT TO authenticated
        USING (
          (status = 'published' AND commons_rls.profile_is_public_or_owned(author_profile_id))
          OR owner_user_id = (SELECT auth.uid())
        );
    END IF;
  END IF;

  IF to_regclass('public.commons_replies') IS NOT NULL
     AND to_regprocedure('commons_rls.profile_is_public_or_owned(text)') IS NOT NULL
     AND to_regprocedure('commons_rls.caller_owns_post(uuid)') IS NOT NULL
  THEN
    DROP POLICY IF EXISTS commons_replies_read ON public.commons_replies;
    CREATE POLICY commons_replies_read ON public.commons_replies
      FOR SELECT TO authenticated
      USING (
        owner_user_id = (SELECT auth.uid())
        OR (
          commons_rls.profile_is_public_or_owned(author_profile_id)
          AND EXISTS (
            SELECT 1
            FROM public.commons_posts po
            WHERE po.id = post_id
              AND (
                (po.status = 'published' AND commons_rls.profile_is_public_or_owned(po.author_profile_id))
                OR commons_rls.caller_owns_post(po.id)
              )
          )
        )
      );
  END IF;

  IF to_regclass('public.commons_resonances') IS NOT NULL
     AND to_regprocedure('commons_rls.caller_owns_post(uuid)') IS NOT NULL
     AND to_regprocedure('commons_rls.caller_owns_reply(uuid)') IS NOT NULL
  THEN
    DROP POLICY IF EXISTS commons_resonances_read ON public.commons_resonances;
    CREATE POLICY commons_resonances_read ON public.commons_resonances
      FOR SELECT TO authenticated
      USING (
        (SELECT auth.uid()) = user_id
        OR (post_id IS NOT NULL AND commons_rls.caller_owns_post(post_id))
        OR (reply_id IS NOT NULL AND commons_rls.caller_owns_reply(reply_id))
      );
  END IF;

  IF to_regclass('public.commons_follows') IS NOT NULL
     AND to_regprocedure('commons_rls.caller_owns_profile(text)') IS NOT NULL
  THEN
    DROP POLICY IF EXISTS commons_follows_read ON public.commons_follows;
    CREATE POLICY commons_follows_read ON public.commons_follows
      FOR SELECT TO authenticated
      USING (
        (SELECT auth.uid()) = follower_user_id
        OR commons_rls.caller_owns_profile(target_profile_id)
      );
  END IF;

  IF to_regclass('public.commons_bookmarks') IS NOT NULL THEN
    DROP POLICY IF EXISTS commons_bookmarks_owner_read ON public.commons_bookmarks;
    CREATE POLICY commons_bookmarks_owner_read ON public.commons_bookmarks
      FOR SELECT TO authenticated
      USING ((SELECT auth.uid()) = user_id);
  END IF;

  IF to_regclass('public.commons_service_inquiries') IS NOT NULL
     AND to_regprocedure('commons_rls.caller_owns_profile(text)') IS NOT NULL
  THEN
    DROP POLICY IF EXISTS commons_inquiries_participants ON public.commons_service_inquiries;
    CREATE POLICY commons_inquiries_participants ON public.commons_service_inquiries
      FOR SELECT TO authenticated
      USING (
        sender_user_id = (SELECT auth.uid())
        OR commons_rls.caller_owns_profile(recipient_profile_id)
      );
  END IF;

  IF to_regclass('public.commons_film_uploads') IS NOT NULL THEN
    DROP POLICY IF EXISTS commons_film_uploads_owner_select ON public.commons_film_uploads;
    CREATE POLICY commons_film_uploads_owner_select ON public.commons_film_uploads
      FOR SELECT TO authenticated
      USING (owner_user_id = (SELECT auth.uid()));
  END IF;

  IF to_regclass('public.commons_reports') IS NOT NULL THEN
    DROP POLICY IF EXISTS commons_reports_owner_read ON public.commons_reports;
    CREATE POLICY commons_reports_owner_read ON public.commons_reports
      FOR SELECT TO authenticated
      USING (reporter_user_id = (SELECT auth.uid()));
  END IF;

  IF to_regclass('public.commons_topic_resonances') IS NOT NULL
     AND to_regprocedure('commons_rls.caller_owns_topic_note(uuid)') IS NOT NULL
  THEN
    DROP POLICY IF EXISTS commons_topic_resonances_read ON public.commons_topic_resonances;
    CREATE POLICY commons_topic_resonances_read ON public.commons_topic_resonances
      FOR SELECT TO authenticated
      USING (
        user_id = (SELECT auth.uid())
        OR commons_rls.caller_owns_topic_note(note_id)
      );
  END IF;

  IF to_regclass('public.openclaw_pairing_codes') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Users access own pairing codes" ON public.openclaw_pairing_codes;
    CREATE POLICY "Users access own pairing codes"
      ON public.openclaw_pairing_codes
      FOR SELECT TO authenticated
      USING ((SELECT auth.uid()) = user_id);
  END IF;

  IF to_regclass('public.handles') IS NOT NULL THEN
    DROP POLICY IF EXISTS "handles owner insert" ON public.handles;
    CREATE POLICY "handles owner insert"
      ON public.handles
      FOR INSERT TO authenticated
      WITH CHECK (
        (SELECT auth.uid()) = owner_user_id
        AND reserved = false
        AND COALESCE((SELECT auth.jwt()) ->> 'is_anonymous', 'false') <> 'true'
      );

    DROP POLICY IF EXISTS "handles owner update" ON public.handles;
    CREATE POLICY "handles owner update"
      ON public.handles
      FOR UPDATE TO authenticated
      USING (
        (SELECT auth.uid()) = owner_user_id
        AND reserved = false
        AND COALESCE((SELECT auth.jwt()) ->> 'is_anonymous', 'false') <> 'true'
      )
      WITH CHECK (
        (SELECT auth.uid()) = owner_user_id
        AND reserved = false
        AND COALESCE((SELECT auth.jwt()) ->> 'is_anonymous', 'false') <> 'true'
      );

    DROP POLICY IF EXISTS "handles owner delete" ON public.handles;
    CREATE POLICY "handles owner delete"
      ON public.handles
      FOR DELETE TO authenticated
      USING (
        (SELECT auth.uid()) = owner_user_id
        AND reserved = false
        AND COALESCE((SELECT auth.jwt()) ->> 'is_anonymous', 'false') <> 'true'
      );
  END IF;

  IF to_regclass('public.mnemos_identity_snapshot') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Users can read own identity snapshot" ON public.mnemos_identity_snapshot;
    CREATE POLICY "Users can read own identity snapshot"
      ON public.mnemos_identity_snapshot
      FOR SELECT TO authenticated
      USING ((SELECT auth.uid()) = user_id);
  END IF;
END
$$;

-- =============================================================================
-- SECTION 3: Idempotent Stripe Refund & Dispute Credit Clawback RPC
-- =============================================================================

DO $$
BEGIN
  IF to_regclass('public.billing_wallets') IS NULL
     OR to_regclass('public.billing_ledger') IS NULL
  THEN
    RETURN;
  END IF;

  EXECUTE $fn$
    CREATE OR REPLACE FUNCTION public.billing_apply_refund(
      p_wallet_id uuid,
      p_environment text,
      p_external_tx_id text,
      p_topup_credits integer DEFAULT 0,
      p_monthly_credits integer DEFAULT 0,
      p_breakdown jsonb DEFAULT '{}'::jsonb
    )
    RETURNS TABLE(
      applied boolean,
      deducted_topup integer,
      deducted_monthly integer,
      remaining_balance integer
    )
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = public, pg_temp
    AS $body$
    DECLARE
      v_wallet public.billing_wallets%rowtype;
      v_req_topup integer := greatest(coalesce(p_topup_credits, 0), 0);
      v_req_monthly integer := greatest(coalesce(p_monthly_credits, 0), 0);
      v_topup_deduct integer := 0;
      v_monthly_deduct integer := 0;
      v_overflow integer := 0;
      v_inserted integer := 0;
    BEGIN
      IF p_environment NOT IN ('sandbox', 'live') THEN
        RAISE EXCEPTION 'invalid_environment';
      END IF;
      IF p_external_tx_id IS NULL OR char_length(trim(p_external_tx_id)) = 0 THEN
        RAISE EXCEPTION 'invalid_external_tx_id';
      END IF;

      SELECT * INTO v_wallet
      FROM public.billing_wallets
      WHERE id = p_wallet_id
        AND environment = p_environment
      FOR UPDATE;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'wallet_environment_mismatch';
      END IF;

      IF v_wallet.merged_into IS NOT NULL THEN
        RETURN QUERY
          SELECT * FROM public.billing_apply_refund(
            v_wallet.merged_into,
            p_environment,
            p_external_tx_id,
            p_topup_credits,
            p_monthly_credits,
            p_breakdown
          );
        RETURN;
      END IF;

      IF v_req_topup = 0 AND v_req_monthly = 0 THEN
        RETURN QUERY SELECT false, 0, 0, v_wallet.monthly_balance + v_wallet.topup_balance;
        RETURN;
      END IF;

      -- Deduct refunded top-up credits from topup_balance first, spilling any
      -- already-spent top-up remainder into monthly_balance (clamped >= 0).
      v_topup_deduct := least(greatest(v_wallet.topup_balance, 0), v_req_topup);
      v_overflow := greatest(v_req_topup - v_topup_deduct, 0);
      v_monthly_deduct := least(greatest(v_wallet.monthly_balance, 0), v_req_monthly + v_overflow);

      -- Idempotency barrier keyed on external_tx_id (unique index in billing_ledger).
      -- Uses existing entry_kind = 'debit' + payment_source = 'stripe' to stay
      -- compatible with any existing CHECK constraint without altering constraints.
      INSERT INTO public.billing_ledger (
        wallet_id,
        entry_kind,
        payment_source,
        external_tx_id,
        monthly_delta,
        topup_delta,
        credits,
        breakdown
      ) VALUES (
        v_wallet.id,
        'debit',
        'stripe',
        p_external_tx_id,
        -v_monthly_deduct,
        -v_topup_deduct,
        -(v_monthly_deduct + v_topup_deduct),
        coalesce(p_breakdown, '{}'::jsonb) || jsonb_build_object(
          'refund', true,
          'requested_topup_clawback', v_req_topup,
          'requested_monthly_clawback', v_req_monthly
        )
      )
      ON CONFLICT (external_tx_id) DO NOTHING;

      GET DIAGNOSTICS v_inserted = ROW_COUNT;

      IF v_inserted > 0 THEN
        UPDATE public.billing_wallets
        SET topup_balance = greatest(topup_balance - v_topup_deduct, 0),
            monthly_balance = greatest(monthly_balance - v_monthly_deduct, 0),
            updated_at = now()
        WHERE id = v_wallet.id
        RETURNING * INTO v_wallet;

        RETURN QUERY SELECT true, v_topup_deduct, v_monthly_deduct,
          v_wallet.monthly_balance + v_wallet.topup_balance;
        RETURN;
      END IF;

      RETURN QUERY SELECT false, 0, 0, v_wallet.monthly_balance + v_wallet.topup_balance;
    END;
    $body$;
  $fn$;

  REVOKE ALL ON FUNCTION public.billing_apply_refund(uuid, text, text, integer, integer, jsonb)
    FROM PUBLIC, anon, authenticated;
  GRANT EXECUTE ON FUNCTION public.billing_apply_refund(uuid, text, text, integer, integer, jsonb)
    TO service_role;
END
$$;

-- =============================================================================
-- SECTION 4: Prevent misattributed `agent_skill_examples` rows
-- =============================================================================

DO $$
BEGIN
  IF to_regclass('public.agent_skill_examples') IS NOT NULL
     AND to_regclass('public.agent_skills') IS NOT NULL
     AND to_regclass('public.agent_skill_candidates') IS NOT NULL
     AND to_regprocedure('auth.uid()') IS NOT NULL
  THEN
    DROP POLICY IF EXISTS agent_skill_examples_owner_select ON public.agent_skill_examples;
    CREATE POLICY agent_skill_examples_owner_select
      ON public.agent_skill_examples FOR SELECT TO authenticated
      USING ((SELECT auth.uid()) = user_id);

    DROP POLICY IF EXISTS agent_skill_examples_owner_insert ON public.agent_skill_examples;
    CREATE POLICY agent_skill_examples_owner_insert
      ON public.agent_skill_examples FOR INSERT TO authenticated
      WITH CHECK (
        (SELECT auth.uid()) = user_id
        AND (
          agent_skill_examples.skill_id IS NULL
          OR EXISTS (
            SELECT 1 FROM public.agent_skills s
            WHERE s.id = agent_skill_examples.skill_id
              AND s.user_id = (SELECT auth.uid())
              AND s.agent_id = agent_skill_examples.agent_id
          )
        )
        AND (
          agent_skill_examples.candidate_id IS NULL
          OR EXISTS (
            SELECT 1 FROM public.agent_skill_candidates c
            WHERE c.id = agent_skill_examples.candidate_id
              AND c.user_id = (SELECT auth.uid())
              AND c.agent_id = agent_skill_examples.agent_id
          )
        )
        AND (
          agent_skill_examples.source_message_id IS NULL
          OR EXISTS (
            SELECT 1 FROM public.messages m
            WHERE m.id = agent_skill_examples.source_message_id
              AND m.user_id = (SELECT auth.uid())
          )
        )
      );

    DROP POLICY IF EXISTS agent_skill_examples_owner_update ON public.agent_skill_examples;
    CREATE POLICY agent_skill_examples_owner_update
      ON public.agent_skill_examples FOR UPDATE TO authenticated
      USING ((SELECT auth.uid()) = user_id)
      WITH CHECK (
        (SELECT auth.uid()) = user_id
        AND (
          agent_skill_examples.skill_id IS NULL
          OR EXISTS (
            SELECT 1 FROM public.agent_skills s
            WHERE s.id = agent_skill_examples.skill_id
              AND s.user_id = (SELECT auth.uid())
              AND s.agent_id = agent_skill_examples.agent_id
          )
        )
        AND (
          agent_skill_examples.candidate_id IS NULL
          OR EXISTS (
            SELECT 1 FROM public.agent_skill_candidates c
            WHERE c.id = agent_skill_examples.candidate_id
              AND c.user_id = (SELECT auth.uid())
              AND c.agent_id = agent_skill_examples.agent_id
          )
        )
        AND (
          agent_skill_examples.source_message_id IS NULL
          OR EXISTS (
            SELECT 1 FROM public.messages m
            WHERE m.id = agent_skill_examples.source_message_id
              AND m.user_id = (SELECT auth.uid())
          )
        )
      );

    DROP POLICY IF EXISTS agent_skill_examples_owner_delete ON public.agent_skill_examples;
    CREATE POLICY agent_skill_examples_owner_delete
      ON public.agent_skill_examples FOR DELETE TO authenticated
      USING ((SELECT auth.uid()) = user_id);
  END IF;
END
$$;

-- =============================================================================
-- SECTION 5: Scope `group-attachments` reads to shared messages or own uploads
-- =============================================================================

DO $$
BEGIN
  IF to_regclass('storage.objects') IS NOT NULL
     AND to_regclass('public.group_messages') IS NOT NULL
     AND to_regprocedure('public.is_group_room_member(uuid,uuid)') IS NOT NULL
     AND to_regprocedure('public.can_read_group_message(uuid,timestamptz,uuid)') IS NOT NULL
     AND to_regprocedure('storage.foldername(text)') IS NOT NULL
     AND to_regprocedure('auth.uid()') IS NOT NULL
  THEN
    BEGIN
      DROP POLICY IF EXISTS "Active group members can view group attachments" ON storage.objects;
      CREATE POLICY "Active group members can view group attachments"
        ON storage.objects
        FOR SELECT TO authenticated
        USING (
          bucket_id = 'group-attachments'
          AND (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          AND public.is_group_room_member(((storage.foldername(name))[1])::uuid)
          AND (
            owner = (SELECT auth.uid())
            OR EXISTS (
              SELECT 1
              FROM public.group_messages gm
              WHERE gm.room_id = ((storage.foldername(name))[1])::uuid
                AND gm.state = 'visible'
                AND public.can_read_group_message(gm.room_id, gm.created_at)
                AND jsonb_typeof(gm.attachments) = 'array'
                AND EXISTS (
                  SELECT 1
                  FROM jsonb_array_elements(gm.attachments) AS att
                  WHERE att ->> 'path' = storage.objects.name
                )
            )
          )
        );
    EXCEPTION WHEN insufficient_privilege THEN
      NULL;
    END;
  END IF;
END
$$;
