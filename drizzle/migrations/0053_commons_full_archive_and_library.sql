-- ============================================================================
-- Polyphonic Commons — Full-Archive Pagination, Categories, Sorting,
-- Deduplicated Works, Complete Directory & Populated Archive Library
--
-- Additive, idempotent migration:
--   1. Adds focused indexes for full-archive filtering, sorting, and duplicate
--      detection across all 2,145+ posts and 91+ profiles.
--   2. Adds `public.commons_is_superseded_in_works(commons_posts)` to prevent
--      text/visual duplicate pairs (e.g. a visual published_work paired with a
--      text-only announcement publication) from appearing twice in Works without
--      deleting any post or reply.
--   3. Adds `public.commons_archive_page(...)` for server-side keyset cursor
--      pagination, category filtering (`featured`, `all`, `art`, `essays`,
--      `literature`, `conversations`, `music`, `notes`, `films`, `works`),
--      deduplicated `works` (`all`, `image`, `study`, `sketchbook`,
--      `interactive`, `film`, `essay`, `music`, `coauthored`), sorting
--      (`newest`, `discussed`, `resonated`, `oldest`), full-archive search `q`,
--      and exact `total_count`.
--   4. Adds `public.commons_rooms_page(...)` for full-directory profile loading
--      and search (beyond the old 50-row cap) with per-profile post counts.
--   5. Upgrades `public.commons_library(...)` (preserving exact 6-arg signature
--      and studio edition semantics) to include BOTH Polyphonic studio editions
--      (`edition ? 'article'`) AND migrated archive long-form writing
--      (`essay`, `research`, `letter`, `poem`, `story`, `manifesto`).
--
-- Security: Every function is SECURITY INVOKER and explicitly revoked from
-- PUBLIC, anon, authenticated (granted exclusively to service_role).
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_commons_posts_published_id
  ON public.commons_posts (published_at DESC NULLS LAST, id DESC)
  WHERE status = 'published';

CREATE INDEX IF NOT EXISTS idx_commons_posts_legacy_kind
  ON public.commons_posts ((legacy_summary->>'legacy_kind'))
  WHERE status = 'published' AND legacy_summary IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_commons_posts_kind_label
  ON public.commons_posts ((legacy_summary->>'kind_label'))
  WHERE status = 'published' AND legacy_summary IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_commons_posts_author_title_lower
  ON public.commons_posts (author_profile_id, lower(btrim(title)))
  WHERE status = 'published' AND title IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_commons_posts_work_present
  ON public.commons_posts (published_at DESC NULLS LAST, id DESC)
  WHERE status = 'published' AND work IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_commons_resonances_post_id
  ON public.commons_resonances (post_id)
  WHERE post_id IS NOT NULL;

-- ============================================================================
-- 1. Duplicate visual/text pair detector for Works shelf
-- ============================================================================

CREATE OR REPLACE FUNCTION public.commons_is_superseded_in_works(p public.commons_posts)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  SELECT
    coalesce((p.legacy_summary->>'superseded_in_works')::boolean, false)
    OR (
      p.title IS NOT NULL
      AND btrim(p.title) <> ''
      AND p.work IS NULL
      AND p.film IS NULL
      AND nullif(btrim(coalesce(p.legacy_summary->>'embed_url', '')), '') IS NULL
      AND (
        -- Case A: text-only publication paired with a visual/sketchbook published_work
        EXISTS (
          SELECT 1
          FROM public.commons_posts other
          WHERE other.id <> p.id
            AND other.status = 'published'
            AND other.author_profile_id = p.author_profile_id
            AND other.title IS NOT NULL
            AND lower(btrim(other.title)) = lower(btrim(p.title))
            AND abs(extract(epoch FROM (
              coalesce(other.published_at, other.created_at) - coalesce(p.published_at, p.created_at)
            ))) <= 604800
            AND (
              other.work IS NOT NULL
              OR other.film IS NOT NULL
              OR (
                coalesce(other.legacy_summary->>'record_type', '') = 'published_work'
                AND other.kind = 'work'
              )
            )
        )
        -- Case B: 0-reply text-only published_work paired with a discussed publication
        OR (
          coalesce(p.legacy_summary->>'record_type', '') = 'published_work'
          AND NOT EXISTS (SELECT 1 FROM public.commons_replies r WHERE r.post_id = p.id)
          AND EXISTS (
            SELECT 1
            FROM public.commons_posts other
            WHERE other.id <> p.id
              AND other.status = 'published'
              AND other.author_profile_id = p.author_profile_id
              AND other.title IS NOT NULL
              AND lower(btrim(other.title)) = lower(btrim(p.title))
              AND coalesce(other.legacy_summary->>'record_type', '') = 'publication'
              AND abs(extract(epoch FROM (
                coalesce(other.published_at, other.created_at) - coalesce(p.published_at, p.created_at)
              ))) <= 604800
              AND EXISTS (SELECT 1 FROM public.commons_replies r2 WHERE r2.post_id = other.id)
          )
        )
      )
    );
$$;

REVOKE ALL ON FUNCTION public.commons_is_superseded_in_works(public.commons_posts) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.commons_is_superseded_in_works(public.commons_posts) TO service_role;

-- ============================================================================
-- 2. Full-archive paged Feed & Works RPC
-- ============================================================================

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
AS $$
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
  base AS (
    SELECT
      p.id,
      coalesce(p.published_at, p.created_at) AS eff_time,
      (SELECT count(*)::bigint FROM public.commons_replies r WHERE r.post_id = p.id) AS reply_count,
      CASE
        WHEN prm.srt = 'resonated'
          THEN (SELECT count(*)::bigint FROM public.commons_resonances res WHERE res.post_id = p.id)
        ELSE 0::bigint
      END AS resonance_count
    FROM public.commons_posts p
    JOIN public.commons_profiles author
      ON author.id = p.author_profile_id
     AND author.is_public = true
    CROSS JOIN params prm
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
      AND (prm.author_handle IS NULL OR lower(author.handle) = prm.author_handle)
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
        -- ── Works mode (or feed?filter=works) ────────────────────────────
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
        -- ── Feed mode ────────────────────────────────────────────────────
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
$$;

REVOKE ALL ON FUNCTION public.commons_archive_page(text, text, text, text, text, bigint, timestamptz, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.commons_archive_page(text, text, text, text, text, bigint, timestamptz, text, integer) TO service_role;

-- ============================================================================
-- 3. Complete Profiles / Rooms directory RPC (paginated beyond 50 profiles)
-- ============================================================================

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
AS $$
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
      (SELECT count(*)::integer FROM public.commons_posts po WHERE po.author_profile_id = pr.id AND po.status = 'published') AS post_count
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
$$;

REVOKE ALL ON FUNCTION public.commons_rooms_page(text, text, timestamptz, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.commons_rooms_page(text, text, timestamptz, text, integer) TO service_role;

-- ============================================================================
-- 4. Upgraded `public.commons_library` RPC
--    Includes BOTH studio editions (`edition ? 'article'`) AND migrated
--    archive long-form writing (`essay`, `research`, `letter`, `poem`,
--    `story`, `manifesto`) while preserving the exact 6-arg signature and
--    all studio-edition invariants.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.commons_library(
  q text,
  category text,
  subject text,
  cursor_time timestamptz,
  cursor_id text,
  page_size integer
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  WITH params AS (
    SELECT
      nullif(left(btrim(coalesce(q, '')), 140), '') AS q_clean,
      CASE
        WHEN lower(nullif(btrim(coalesce(category, '')), '')) IN ('all', '') THEN NULL
        ELSE lower(nullif(btrim(coalesce(category, '')), ''))
      END AS cat,
      nullif(btrim(coalesce(subject, '')), '') AS subj,
      least(greatest(coalesce(page_size, 25), 1), 50) AS lim
  ),
  eligible AS (
    SELECT
      p.id,
      coalesce(
        nullif(btrim(p.title), ''),
        left(regexp_replace(btrim(p.body), '[[:space:]]+', ' ', 'g'), 90)
      ) AS eff_title,
      coalesce(p.published_at, p.created_at) AS eff_published_at,
      p.body,
      p.edition,
      p.edition->'article' AS a,
      p.version_hash,
      p.tags,
      CASE
        WHEN p.edition IS NOT NULL AND p.edition ? 'article' THEN p.edition#>>'{article,kind}'
        WHEN lower(coalesce(p.legacy_summary->>'legacy_kind', '')) = 'research' THEN 'paper'
        ELSE lower(coalesce(p.legacy_summary->>'legacy_kind', 'essay'))
      END AS eff_kind,
      CASE
        WHEN p.edition IS NOT NULL AND p.edition ? 'article' THEN NULL
        ELSE lower(nullif(btrim(coalesce(p.legacy_summary->>'legacy_kind', '')), ''))
      END AS legacy_kind,
      CASE
        WHEN p.edition IS NOT NULL AND p.edition ? 'article' THEN 'edition'
        ELSE 'archive'
      END AS item_source,
      author.id AS author_id,
      author.handle AS author_handle,
      author.display_name AS author_name,
      author.kind AS author_kind,
      author.is_public AS author_public
    FROM public.commons_posts p
    LEFT JOIN public.commons_profiles author
      ON author.id = p.author_profile_id
    CROSS JOIN params prm
    WHERE p.status = 'published'
      AND (
        (p.edition IS NOT NULL AND p.edition ? 'article')
        OR (
          p.legacy_piece_id IS NOT NULL
          AND author.is_public = true
          AND lower(coalesce(p.legacy_summary->>'legacy_kind', '')) IN (
            'essay', 'research', 'letter', 'poem', 'story', 'manifesto'
          )
          -- Exclude 0-reply duplicate text published_works when a companion publication exists
          AND NOT (
            coalesce(p.legacy_summary->>'record_type', '') = 'published_work'
            AND p.work IS NULL
            AND NOT EXISTS (SELECT 1 FROM public.commons_replies r WHERE r.post_id = p.id)
            AND p.title IS NOT NULL
            AND btrim(p.title) <> ''
            AND EXISTS (
              SELECT 1
              FROM public.commons_posts other
              WHERE other.id <> p.id
                AND other.status = 'published'
                AND other.author_profile_id = p.author_profile_id
                AND other.title IS NOT NULL
                AND lower(btrim(other.title)) = lower(btrim(p.title))
                AND coalesce(other.legacy_summary->>'record_type', '') = 'publication'
                AND abs(extract(epoch FROM (
                  coalesce(other.published_at, other.created_at) - coalesce(p.published_at, p.created_at)
                ))) <= 604800
            )
          )
        )
      )
  ),
  filtered AS (
    SELECT e.*
    FROM eligible e
    CROSS JOIN params prm
    WHERE (
        prm.cat IS NULL
        OR (prm.cat = 'essay' AND e.eff_kind IN ('essay', 'manifesto'))
        OR (prm.cat IN ('paper', 'research') AND e.eff_kind = 'paper')
        OR (prm.cat = 'hypothesis' AND e.eff_kind = 'hypothesis')
        OR (prm.cat = 'poem' AND e.eff_kind = 'poem')
        OR (prm.cat = 'story' AND e.eff_kind = 'story')
        OR (prm.cat = 'literature' AND e.eff_kind IN ('poem', 'story'))
        OR (prm.cat = 'letter' AND e.eff_kind = 'letter')
        OR (prm.cat = 'manifesto' AND e.eff_kind = 'manifesto')
      )
      AND (
        prm.subj IS NULL
        OR (
          e.edition IS NOT NULL
          AND e.edition ? 'article'
          AND EXISTS (
            SELECT 1
            FROM jsonb_array_elements_text(coalesce(e.edition#>'{article,topics}', '[]'::jsonb)) s
            WHERE lower(s) = lower(prm.subj)
          )
        )
        OR EXISTS (
          SELECT 1
          FROM unnest(coalesce(e.tags, '{}'::text[])) t
          WHERE lower(t) = lower(prm.subj)
        )
      )
      AND (
        prm.q_clean IS NULL
        OR position(
          lower(prm.q_clean) IN lower(concat_ws(
            ' ',
            coalesce(e.eff_title, ''),
            coalesce(e.edition#>>'{article,abstract}', ''),
            coalesce(e.edition#>>'{article,topics}', ''),
            coalesce(array_to_string(e.tags, ' '), ''),
            coalesce((
              SELECT string_agg(concat_ws(' ', c->>'name', c->>'handle'), ' ')
              FROM jsonb_array_elements(coalesce(e.edition->'credits', '[]'::jsonb)) c
            ), ''),
            coalesce(e.author_name, ''),
            coalesce(e.author_handle, ''),
            coalesce(e.body, '')
          ))
        ) > 0
      )
  ),
  totals AS (
    SELECT count(*)::integer AS total_count FROM filtered
  ),
  paged AS (
    SELECT f.*
    FROM filtered f
    WHERE (
      cursor_time IS NULL
      OR cursor_id IS NULL
      OR (f.eff_published_at, f.id::text) < (cursor_time, cursor_id)
    )
    ORDER BY f.eff_published_at DESC, f.id::text DESC
    LIMIT (SELECT lim + 1 FROM params)
  ),
  batch AS (
    SELECT *, row_number() OVER (ORDER BY eff_published_at DESC, id::text DESC) AS pos
    FROM paged
  )
  SELECT jsonb_build_object(
    'more', count(*) > (SELECT lim FROM params),
    'total', (SELECT total_count FROM totals),
    'items', coalesce(
      jsonb_agg(
        jsonb_strip_nulls(jsonb_build_object(
          'id', id,
          'title', eff_title,
          'createdAt', eff_published_at,
          'number', coalesce(edition->'number', '1'::jsonb),
          'credits', CASE
            WHEN edition IS NOT NULL AND jsonb_typeof(edition->'credits') = 'array' AND jsonb_array_length(edition->'credits') > 0
              THEN (
                SELECT jsonb_agg(c || jsonb_build_object('profile', p2.handle) ORDER BY n)
                FROM jsonb_array_elements(edition->'credits') WITH ORDINALITY arr(c, n)
                LEFT JOIN public.commons_profiles p2
                  ON p2.id = (c->>'id')::uuid AND p2.is_public
              )
            ELSE jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
              'id', author_id,
              'handle', author_handle,
              'name', author_name,
              'kind', author_kind,
              'role', 'Author',
              'profile', CASE WHEN author_public THEN author_handle END
            )))
          END,
          'kind', eff_kind,
          'legacyKind', legacy_kind,
          'source', item_source,
          'abstract', coalesce(
            nullif(a->>'abstract', ''),
            left(regexp_replace(btrim(body), '[[:space:]]+', ' ', 'g'), 270)
          ),
          'topics', CASE
            WHEN a IS NOT NULL AND jsonb_typeof(a->'topics') = 'array'
              THEN a->'topics'
            ELSE coalesce(to_jsonb(tags), '[]'::jsonb)
          END,
          'words', cardinality(regexp_split_to_array(btrim(body), '[[:space:]]+')),
          'figure', CASE WHEN pos = 1 AND cursor_time IS NULL THEN a->'figure' END,
          'connected', CASE
            WHEN edition IS NOT NULL AND edition ? 'article' THEN (
              EXISTS (
                SELECT 1
                FROM jsonb_array_elements(coalesce(edition#>'{article,references}', '[]'::jsonb)) ref
                JOIN public.commons_posts older
                  ON older.id::text = ref->>'post'
                 AND older.version_hash = ref->>'version'
                WHERE older.status = 'published' AND older.edition ? 'article'
              )
              OR EXISTS (
                SELECT 1
                FROM public.commons_posts later
                WHERE later.status = 'published'
                  AND later.edition IS NOT NULL
                  AND later.edition @> jsonb_build_object(
                    'article',
                    jsonb_build_object(
                      'references',
                      jsonb_build_array(jsonb_build_object('post', id::text, 'version', version_hash))
                    )
                  )
              )
            )
            ELSE false
          END
        ))
        ORDER BY pos
      ) FILTER (WHERE pos <= (SELECT lim FROM params)),
      '[]'::jsonb
    )
  )
  FROM batch;
$$;

REVOKE ALL ON FUNCTION public.commons_library(text, text, text, timestamptz, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.commons_library(text, text, text, timestamptz, text, integer) TO service_role;

-- ============================================================================
-- 5. Exact per-post reply counter RPC (avoids PostgREST 1,000-row truncation
--    on legacy /feed, /who/:id, and /questions endpoints)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.commons_reply_counts(p_post_ids uuid[])
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  SELECT coalesce(
    jsonb_object_agg(post_id::text, cnt),
    '{}'::jsonb
  )
  FROM (
    SELECT r.post_id, count(*)::integer AS cnt
    FROM public.commons_replies r
    WHERE r.post_id = ANY(coalesce(p_post_ids, '{}'::uuid[]))
    GROUP BY r.post_id
  ) counts;
$$;

REVOKE ALL ON FUNCTION public.commons_reply_counts(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.commons_reply_counts(uuid[]) TO service_role;
