-- Wave 2 — Team G: Creative, Cultural & Publishing Life (Capability #10)
-- Additive schema for taste sources (Spotify, Apple Music, YouTube, Podcast RSS),
-- normalized taste items (calm cultural context without flooding engrams),
-- and multi-destination publishing configurations (X Threads, Ghost, WordPress,
-- GitHub Markdown Blog, Substack-Ready Draft Kit).
--
-- Strict invariants:
-- 1. Zero column alterations on any existing PORTABLE_TABLES.
-- 2. Zero credentials stored in public schema (OAuth tokens, MusicKit tokens,
--    Ghost Admin API keys, WordPress application passwords live exclusively in
--    Wave 0 `private.external_credentials` via `external_connections`).
-- 3. Strict owner RLS on `taste_sources`, `taste_items`, and `publishing_destinations`,
--    plus cross-tenant FK / trigger guards on `source_id` and `connection_id`.
-- 4. Any SECURITY DEFINER function sets `search_path = public, pg_temp` and
--    includes same-file REVOKE EXECUTE from PUBLIC, anon, authenticated.

-- 1. Shared connection-owner trigger (mirrors Wave 0 guard_external_draft_connection_owner)
CREATE OR REPLACE FUNCTION public.guard_teamg_connection_owner()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.connection_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.external_connections
      WHERE id = NEW.connection_id
        AND user_id = NEW.user_id
    ) THEN
      RAISE EXCEPTION 'Not authorized';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- 2. Taste & Cultural Sources
CREATE TABLE IF NOT EXISTS public.taste_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
  agent_id text NOT NULL DEFAULT 'luca' CHECK (length(agent_id) BETWEEN 1 AND 120),
  connection_id uuid REFERENCES public.external_connections(id) ON DELETE SET NULL,
  provider text NOT NULL CHECK (provider IN ('spotify', 'apple_music', 'youtube', 'podcast_rss')),
  label text NOT NULL CHECK (length(label) BETWEEN 1 AND 160),
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_enabled boolean NOT NULL DEFAULT true,
  last_synced_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, user_id)
);

CREATE INDEX IF NOT EXISTS taste_sources_user_provider_idx
  ON public.taste_sources (user_id, provider);
CREATE INDEX IF NOT EXISTS taste_sources_user_agent_sync_idx
  ON public.taste_sources (user_id, agent_id, sync_enabled);
CREATE INDEX IF NOT EXISTS taste_sources_due_sync_idx
  ON public.taste_sources (sync_enabled, last_synced_at NULLS FIRST);

ALTER TABLE public.taste_sources ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.taste_sources FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.taste_sources TO authenticated;
GRANT ALL ON public.taste_sources TO service_role;

DROP POLICY IF EXISTS taste_sources_owner_select ON public.taste_sources;
CREATE POLICY taste_sources_owner_select
  ON public.taste_sources
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS taste_sources_owner_insert ON public.taste_sources;
CREATE POLICY taste_sources_owner_insert
  ON public.taste_sources
  FOR INSERT
  TO authenticated
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS taste_sources_owner_update ON public.taste_sources;
CREATE POLICY taste_sources_owner_update
  ON public.taste_sources
  FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS taste_sources_owner_delete ON public.taste_sources;
CREATE POLICY taste_sources_owner_delete
  ON public.taste_sources
  FOR DELETE
  TO authenticated
  USING (user_id = auth.uid());

DROP TRIGGER IF EXISTS taste_sources_guard_connection_owner ON public.taste_sources;
CREATE TRIGGER taste_sources_guard_connection_owner
  BEFORE INSERT OR UPDATE OF connection_id, user_id
  ON public.taste_sources
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_teamg_connection_owner();

-- 3. Normalized Taste Items (deduplicated per source + external_id)
CREATE TABLE IF NOT EXISTS public.taste_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
  agent_id text NOT NULL DEFAULT 'luca' CHECK (length(agent_id) BETWEEN 1 AND 120),
  source_id uuid NOT NULL REFERENCES public.taste_sources(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('spotify', 'apple_music', 'youtube', 'podcast_rss')),
  external_id text NOT NULL CHECK (length(external_id) BETWEEN 1 AND 512),
  media_type text NOT NULL CHECK (
    media_type IN ('track', 'album', 'playlist', 'video', 'channel', 'podcast_episode')
  ),
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 500),
  creator text,
  url text,
  artwork_url text,
  duration_seconds real CHECK (duration_seconds IS NULL OR duration_seconds >= 0),
  consumed_at timestamptz,
  user_note text,
  taste_tags text[] NOT NULL DEFAULT '{}',
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source_id, external_id),
  CONSTRAINT taste_items_source_owner_fkey
    FOREIGN KEY (source_id, user_id)
    REFERENCES public.taste_sources (id, user_id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS taste_items_user_agent_recent_idx
  ON public.taste_items (user_id, agent_id, consumed_at DESC NULLS LAST, created_at DESC);
CREATE INDEX IF NOT EXISTS taste_items_user_provider_idx
  ON public.taste_items (user_id, provider, created_at DESC);

ALTER TABLE public.taste_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.taste_items FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.taste_items TO authenticated;
GRANT ALL ON public.taste_items TO service_role;

DROP POLICY IF EXISTS taste_items_owner_select ON public.taste_items;
CREATE POLICY taste_items_owner_select
  ON public.taste_items
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS taste_items_owner_insert ON public.taste_items;
CREATE POLICY taste_items_owner_insert
  ON public.taste_items
  FOR INSERT
  TO authenticated
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS taste_items_owner_update ON public.taste_items;
CREATE POLICY taste_items_owner_update
  ON public.taste_items
  FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS taste_items_owner_delete ON public.taste_items;
CREATE POLICY taste_items_owner_delete
  ON public.taste_items
  FOR DELETE
  TO authenticated
  USING (user_id = auth.uid());

-- 4. Multi-Destination Publishing Configurations (metadata only; secrets live in Wave 0 vault)
CREATE TABLE IF NOT EXISTS public.publishing_destinations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
  connection_id uuid REFERENCES public.external_connections(id) ON DELETE SET NULL,
  provider text NOT NULL CHECK (
    provider IN ('x_threads', 'ghost', 'wordpress', 'github_blog', 'substack_kit')
  ),
  label text NOT NULL CHECK (length(label) BETWEEN 1 AND 160),
  site_url text,
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'connected'
    CHECK (status IN ('connected', 'paused', 'needs_reconnect', 'disconnected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS publishing_destinations_user_provider_idx
  ON public.publishing_destinations (user_id, provider, status);

ALTER TABLE public.publishing_destinations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.publishing_destinations FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.publishing_destinations TO authenticated;
GRANT ALL ON public.publishing_destinations TO service_role;

DROP POLICY IF EXISTS publishing_destinations_owner_select ON public.publishing_destinations;
CREATE POLICY publishing_destinations_owner_select
  ON public.publishing_destinations
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS publishing_destinations_owner_insert ON public.publishing_destinations;
CREATE POLICY publishing_destinations_owner_insert
  ON public.publishing_destinations
  FOR INSERT
  TO authenticated
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS publishing_destinations_owner_update ON public.publishing_destinations;
CREATE POLICY publishing_destinations_owner_update
  ON public.publishing_destinations
  FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS publishing_destinations_owner_delete ON public.publishing_destinations;
CREATE POLICY publishing_destinations_owner_delete
  ON public.publishing_destinations
  FOR DELETE
  TO authenticated
  USING (user_id = auth.uid());

DROP TRIGGER IF EXISTS publishing_destinations_guard_connection_owner ON public.publishing_destinations;
CREATE TRIGGER publishing_destinations_guard_connection_owner
  BEFORE INSERT OR UPDATE OF connection_id, user_id
  ON public.publishing_destinations
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_teamg_connection_owner();

-- 5. Service-role-only cron batch claimer for periodic taste sync (with 10-minute lease)
CREATE OR REPLACE FUNCTION public.claim_due_taste_sources(
  p_limit integer DEFAULT 20,
  p_min_interval_minutes integer DEFAULT 360
)
RETURNS SETOF public.taste_sources
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_limit integer := greatest(1, least(coalesce(p_limit, 20), 100));
  v_interval integer := greatest(15, least(coalesce(p_min_interval_minutes, 360), 10080));
  v_lease_until timestamptz := now() + interval '10 minutes';
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  RETURN QUERY
  WITH due AS (
    SELECT ts.id
    FROM public.taste_sources ts
    WHERE ts.sync_enabled = true
      AND (
        ts.last_synced_at IS NULL
        OR ts.last_synced_at <= now() - make_interval(mins => v_interval)
      )
      AND (
        NOT (coalesce(ts.config, '{}'::jsonb) ? '_claim_until')
        OR (ts.config->>'_claim_until')::timestamptz <= now()
      )
    ORDER BY ts.last_synced_at NULLS FIRST, ts.created_at ASC
    LIMIT v_limit
    FOR UPDATE SKIP LOCKED
  )
  UPDATE public.taste_sources ts
  SET config = jsonb_set(coalesce(ts.config, '{}'::jsonb), '{_claim_until}', to_jsonb(v_lease_until::text), true),
      updated_at = now()
  FROM due
  WHERE ts.id = due.id
  RETURNING ts.*;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.claim_due_taste_sources(integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_due_taste_sources(integer, integer) TO service_role;
