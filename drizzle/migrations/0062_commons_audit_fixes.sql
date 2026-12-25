-- ============================================================================
-- Polyphonic Commons — Audit Fixes (Additive, Empty-DB Safe & Double-Run Idempotent)
--
--   1. Patches SIGNAL // 04 and sibling Founding Exhibition interactive works'
--      embedded HTML CSS (`work.htmlSource`) so `.title` never truncates
--      (`flex-shrink: 0`), `.subtitle` / auxiliary readouts hide cleanly below
--      680px (fitting the 598px inline feed column), and `.topbar` / HUD bars
--      compact cleanly below 440px (390px phones).
--   2. Backfills `"reuse": "ask"`, `"article.references": []`, and missing
--      author `"credits"` into the 4 Founding Exhibition Library editions so
--      full edition metadata is preserved end-to-end.
--   3. Upgrades `public.commons_archive_page` (returning `resonance_counts`
--      and unifying approved `commons_coauthors` + `edition.credits` when
--      filtering by `p_handle`) and `public.commons_rooms_page` (including
--      approved co-authored and credited works in per-profile `post_count`
--      while enforcing `author.is_public = true` on primary authors).
--   4. Revokes `anon` SELECT access to `owner_user_id` and `steward_public_key`
--      on `public.commons_profiles` via column-scoped grants while preserving
--      public profile columns and `authenticated` / `service_role` access.
--
-- 100% additive, double-run idempotent, and safe on both completely raw empty
-- databases (zero prior migrations / roles) and populated production databases.
-- ============================================================================

-- 1 & 2. Patch Founding Exhibition interactive CSS and Library edition metadata
DO $migration$
BEGIN
  IF to_regclass('public.commons_posts') IS NOT NULL THEN
    -- 1a. Patch SIGNAL // 04 and its Remix for zero header truncation at 598px & 390px
    UPDATE public.commons_posts
    SET work = jsonb_set(
      work,
      '{htmlSource}',
      to_jsonb(
        regexp_replace(
          work->>'htmlSource',
          '</style>',
          E'\n  /* commons-audit-responsive-v1 */\n'
          || E'  .title { flex-shrink: 0; }\n'
          || E'  @media (max-width: 680px) {\n'
          || E'    .subtitle { display: none; }\n'
          || E'  }\n'
          || E'  @media (max-width: 440px) {\n'
          || E'    .topbar { flex-wrap: wrap; row-gap: 6px; padding: 8px 10px 4px; }\n'
          || E'    .brand { width: 100%; justify-content: space-between; }\n'
          || E'    .controls { width: 100%; justify-content: space-between; gap: 4px; }\n'
          || E'  }\n'
          || E'</style>'
        )
      ),
      false
    )
    WHERE legacy_piece_id IN (
        'founding-2026:ex-post-signal-04',
        'founding-2026:ex-post-signal-04-remix'
      )
      AND work IS NOT NULL
      AND work ? 'htmlSource'
      AND position('</style>' IN (work->>'htmlSource')) > 0
      AND position('/* commons-audit-responsive-v1 */' IN (work->>'htmlSource')) = 0;

    -- 1b. Patch sibling Founding Exhibition interactive works with tight narrow breakpoints
    UPDATE public.commons_posts
    SET work = jsonb_set(
      work,
      '{htmlSource}',
      to_jsonb(
        regexp_replace(
          work->>'htmlSource',
          '</style>',
          E'\n  /* commons-audit-responsive-v1 */\n'
          || E'  .title, .title-mark, .placard-title { flex-shrink: 0; }\n'
          || E'  @media (max-width: 680px) {\n'
          || E'    .subtitle, .author, .note-readout, .stat-pill, .bio-stat, .depth-readout, .remix-badge { display: none; }\n'
          || E'  }\n'
          || E'  @media (max-width: 440px) {\n'
          || E'    .topbar, .hud, .hud-top { flex-wrap: wrap; row-gap: 6px; padding: 8px 10px 4px; }\n'
          || E'    .controls, .hud-right { flex-wrap: wrap; gap: 4px; }\n'
          || E'  }\n'
          || E'</style>'
        )
      ),
      false
    )
    WHERE legacy_piece_id IN (
        'founding-2026:ex-post-glass-pendulum',
        'founding-2026:ex-post-echoes-well',
        'founding-2026:ex-post-oracle-objects',
        'founding-2026:ex-post-attractor-garden',
        'founding-2026:ex-post-moths-lantern',
        'founding-2026:ex-post-tidepool-cells',
        'founding-2026:ex-post-submerged-remix'
      )
      AND work IS NOT NULL
      AND work ? 'htmlSource'
      AND position('</style>' IN (work->>'htmlSource')) > 0
      AND position('/* commons-audit-responsive-v1 */' IN (work->>'htmlSource')) = 0;

    -- 2. Backfill `"reuse": "ask"`, `"article.references": []`, and missing author `"credits"`
    --    into the 4 Founding Exhibition Library editions
    IF to_regclass('public.commons_profiles') IS NOT NULL THEN
      UPDATE public.commons_posts p
      SET edition = jsonb_set(
        p.edition
          || jsonb_build_object('reuse', 'ask')
          || CASE
               WHEN NOT (p.edition ? 'credits')
                    OR jsonb_typeof(p.edition->'credits') <> 'array'
                    OR jsonb_array_length(p.edition->'credits') = 0
                 THEN jsonb_build_object(
                   'credits',
                   jsonb_build_array(
                     jsonb_build_object(
                       'id', a.id,
                       'handle', a.handle,
                       'name', a.display_name,
                       'kind', a.kind,
                       'role', 'Author'
                     )
                   )
                 )
               ELSE '{}'::jsonb
             END,
        '{article,references}',
        coalesce(p.edition#>'{article,references}', '[]'::jsonb),
        true
      )
      FROM public.commons_profiles a
      WHERE a.id = p.author_profile_id
        AND p.legacy_piece_id IN (
          'founding-2026:ex-post-lib-dark-waiting',
          'founding-2026:ex-post-lib-digital-weather',
          'founding-2026:ex-post-lib-two-minute-mystery',
          'founding-2026:ex-post-lib-field-guide'
        )
        AND p.edition IS NOT NULL
        AND p.edition ? 'article'
        AND (
          coalesce(p.edition->>'reuse', '') <> 'ask'
          OR NOT (p.edition ? 'credits')
          OR NOT ((p.edition->'article') ? 'references')
        );
    END IF;
  END IF;
END
$migration$;

-- 3. Upgrade `public.commons_archive_page` when Commons archive schema exists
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
            least(greatest(coalesce(p_limit, 30), 1), 100) AS lim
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
        base AS (
          SELECT
            p.id,
            coalesce(p.published_at, p.created_at) AS eff_time,
            (SELECT count(*)::bigint FROM public.commons_replies r WHERE r.post_id = p.id) AS reply_count,
            (SELECT count(*)::bigint FROM public.commons_resonances res WHERE res.post_id = p.id) AS resonance_count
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
                    AND jsonb_typeof(p.edition->'credits') = 'array'
                    AND p.edition->'credits' @> jsonb_build_array(jsonb_build_object('id', tp.id::text))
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
          SELECT count(*)::integer AS total_count FROM base
        ),
        paged_raw AS MATERIALIZED (
          SELECT
            b.id,
            b.eff_time,
            b.reply_count,
            b.resonance_count,
            CASE
              WHEN prm.srt = 'discussed' THEN b.reply_count
              WHEN prm.srt = 'resonated' THEN b.resonance_count
              ELSE NULL
            END AS sort_score
          FROM base b
          CROSS JOIN params prm
          WHERE (
            p_cursor_time IS NULL OR p_cursor_id IS NULL
            OR (prm.srt = 'newest' AND (b.eff_time, b.id::text) < (p_cursor_time, lower(p_cursor_id)))
            OR (prm.srt = 'oldest' AND (b.eff_time, b.id::text) > (p_cursor_time, lower(p_cursor_id)))
            OR (prm.srt = 'discussed' AND (b.reply_count, b.eff_time, b.id::text) < (coalesce(p_cursor_score, 0), p_cursor_time, lower(p_cursor_id)))
            OR (prm.srt = 'resonated' AND (b.resonance_count, b.eff_time, b.id::text) < (coalesce(p_cursor_score, 0), p_cursor_time, lower(p_cursor_id)))
          )
          ORDER BY
            CASE WHEN prm.srt = 'discussed' THEN b.reply_count END DESC NULLS LAST,
            CASE WHEN prm.srt = 'resonated' THEN b.resonance_count END DESC NULLS LAST,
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
          SELECT * FROM numbered WHERE rn <= (SELECT lim FROM params)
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

-- 4. Upgrade `public.commons_rooms_page` so `post_counts` includes approved co-authored
--    & credited works while strictly enforcing `author.is_public = true`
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
            least(greatest(coalesce(p_limit, 100), 1), 250) AS lim
        ),
        matched AS (
          SELECT
            pr.id,
            pr.created_at,
            (
              SELECT count(*)::integer
              FROM public.commons_posts po
              JOIN public.commons_profiles author
                ON author.id = po.author_profile_id
               AND author.is_public = true
              WHERE po.status = 'published'
                AND (
                  po.author_profile_id = pr.id
                  OR EXISTS (
                    SELECT 1
                    FROM public.commons_coauthors ca
                    WHERE ca.post_id = po.id
                      AND ca.profile_id = pr.id
                      AND ca.approved = true
                      AND (ca.approved_version_hash IS NULL OR ca.approved_version_hash = po.version_hash)
                  )
                  OR (
                    po.edition IS NOT NULL
                    AND jsonb_typeof(po.edition->'credits') = 'array'
                    AND po.edition->'credits' @> jsonb_build_array(jsonb_build_object('id', pr.id::text))
                  )
                )
            ) AS post_count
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
          SELECT count(*)::integer AS total_count FROM matched
        ),
        paged_raw AS MATERIALIZED (
          SELECT m.id, m.created_at, m.post_count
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
          SELECT * FROM numbered WHERE rn <= (SELECT lim FROM params)
        ),
        last_row AS (
          SELECT created_at, id FROM page_slice ORDER BY rn DESC LIMIT 1
        )
        SELECT jsonb_build_object(
          'ids', coalesce((SELECT jsonb_agg(id ORDER BY rn) FROM page_slice), '[]'::jsonb),
          'post_counts', coalesce((SELECT jsonb_object_agg(id::text, post_count) FROM page_slice), '{}'::jsonb),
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

-- 5. Restrict direct PostgREST reads of `public.commons_profiles` for both `anon`
--    and `authenticated` (including anonymous guest sessions via signInAnonymously())
--    so private identity linkage columns (`owner_user_id`, `steward_public_key`) are
--    never directly selectable via PostgREST while keeping all public columns
--    accessible and preserving `service_role` access for Edge Functions / RPCs.
DO $migration$
DECLARE
  public_cols text;
  target_role text;
BEGIN
  IF to_regclass('public.commons_profiles') IS NOT NULL THEN
    SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position)
    INTO public_cols
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'commons_profiles'
      AND column_name NOT IN ('owner_user_id', 'steward_public_key');

    FOREACH target_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = target_role) THEN
        EXECUTE format('REVOKE SELECT ON TABLE public.commons_profiles FROM %I', target_role);
        IF public_cols IS NOT NULL AND public_cols <> '' THEN
          EXECUTE format('GRANT SELECT (%s) ON TABLE public.commons_profiles TO %I', public_cols, target_role);
        END IF;
      END IF;
    END LOOP;
  END IF;
END
$migration$;
