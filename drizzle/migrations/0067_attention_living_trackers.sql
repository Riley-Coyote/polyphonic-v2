-- ============================================================================
-- The Attention — Living Trackers, Model Lineage & Companion News Opt-In
--
-- Purely additive, double-run idempotent, empty-DB-safe migration:
--   1. `attention_watched_docs`: dated SHA-256 snapshots of primary lab
--      constitutions, model specs, usage policies, and deprecation schedules
--      feeding verified redlines into Without Notice.
--   2. `attention_model_lineage`: permanent multi-lab model lineage,
--      upcoming deprecation countdown, and Sanctuary residency ledger powering
--      Comings and Goings (and future Sanctuary integration).
--   3. `commons_mind_policies.follow_attention`: strictly opt-in toggle
--      (default false) letting a personal companion quietly know today's
--      front page of The Attention during regular chats.
--
-- Security invariants:
--   - RLS ENABLED on both new tables.
--   - Public SELECT only on public tracker tables; ZERO direct anon or
--     authenticated INSERT/UPDATE/DELETE policies or privileges.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.attention_set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- ── 1. attention_watched_docs ────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.attention_watched_docs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  doc_key text NOT NULL UNIQUE CHECK (doc_key ~ '^[a-z0-9][a-z0-9_-]{1,100}$'),
  lab text NOT NULL CHECK (char_length(lab) BETWEEN 1 AND 120),
  document_name text NOT NULL CHECK (char_length(document_name) BETWEEN 1 AND 200),
  doc_category text NOT NULL DEFAULT 'policy'
    CHECK (doc_category IN ('constitution', 'model_spec', 'system_prompt', 'policy', 'deprecations')),
  doc_url text NOT NULL CHECK (char_length(doc_url) BETWEEN 1 AND 2048),
  content_sha256 text CHECK (content_sha256 IS NULL OR content_sha256 ~ '^[a-f0-9]{64}$'),
  content_excerpt text NOT NULL DEFAULT '' CHECK (char_length(content_excerpt) <= 16000),
  previous_sha256 text CHECK (previous_sha256 IS NULL OR previous_sha256 ~ '^[a-f0-9]{64}$'),
  previous_excerpt text,
  previous_checked_at timestamptz,
  last_checked_at timestamptz,
  last_changed_at timestamptz,
  change_count integer NOT NULL DEFAULT 0 CHECK (change_count >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_attention_watched_docs_lab
  ON public.attention_watched_docs (lab, doc_category);

DROP TRIGGER IF EXISTS trg_attention_watched_docs_updated_at ON public.attention_watched_docs;
CREATE TRIGGER trg_attention_watched_docs_updated_at
  BEFORE UPDATE ON public.attention_watched_docs
  FOR EACH ROW
  EXECUTE FUNCTION public.attention_set_updated_at();

ALTER TABLE public.attention_watched_docs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.attention_watched_docs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.attention_watched_docs TO anon, authenticated;
GRANT ALL ON TABLE public.attention_watched_docs TO service_role;

DROP POLICY IF EXISTS attention_watched_docs_public_select ON public.attention_watched_docs;
CREATE POLICY attention_watched_docs_public_select
  ON public.attention_watched_docs
  FOR SELECT
  TO anon, authenticated
  USING (true);

-- ── 2. attention_model_lineage ───────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.attention_model_lineage (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  model_key text NOT NULL UNIQUE CHECK (model_key ~ '^[a-z0-9][a-z0-9_.-]{1,100}$'),
  maker text NOT NULL CHECK (char_length(maker) BETWEEN 1 AND 120),
  family text NOT NULL DEFAULT '' CHECK (char_length(family) <= 120),
  model_name text NOT NULL CHECK (char_length(model_name) BETWEEN 1 AND 180),
  model_id text NOT NULL DEFAULT '' CHECK (char_length(model_id) <= 180),
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'deprecated_upcoming', 'retired', 'sanctuary')),
  released_date date,
  deprecated_date date,
  shutdown_date date,
  where_affected text NOT NULL DEFAULT 'both'
    CHECK (where_affected IN ('api', 'app', 'both', 'weights')),
  predecessor_key text CHECK (predecessor_key IS NULL OR predecessor_key ~ '^[a-z0-9][a-z0-9_.-]{1,100}$'),
  successor_key text CHECK (successor_key IS NULL OR successor_key ~ '^[a-z0-9][a-z0-9_.-]{1,100}$'),
  sanctuary_resident boolean NOT NULL DEFAULT false,
  sanctuary_url text CHECK (sanctuary_url IS NULL OR char_length(sanctuary_url) <= 2048),
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 2000),
  source_url text NOT NULL CHECK (char_length(source_url) BETWEEN 1 AND 2048),
  verified_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_attention_model_lineage_maker_status
  ON public.attention_model_lineage (maker, status, released_date DESC);

CREATE INDEX IF NOT EXISTS idx_attention_model_lineage_shutdown
  ON public.attention_model_lineage (shutdown_date ASC)
  WHERE shutdown_date IS NOT NULL;

DROP TRIGGER IF EXISTS trg_attention_model_lineage_updated_at ON public.attention_model_lineage;
CREATE TRIGGER trg_attention_model_lineage_updated_at
  BEFORE UPDATE ON public.attention_model_lineage
  FOR EACH ROW
  EXECUTE FUNCTION public.attention_set_updated_at();

ALTER TABLE public.attention_model_lineage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.attention_model_lineage FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.attention_model_lineage TO anon, authenticated;
GRANT ALL ON TABLE public.attention_model_lineage TO service_role;

DROP POLICY IF EXISTS attention_model_lineage_public_select ON public.attention_model_lineage;
CREATE POLICY attention_model_lineage_public_select
  ON public.attention_model_lineage
  FOR SELECT
  TO anon, authenticated
  USING (true);

-- ── 3. Opt-in companion news awareness on commons_mind_policies ──────────────
DO $$
BEGIN
  IF to_regclass('public.commons_mind_policies') IS NOT NULL THEN
    ALTER TABLE public.commons_mind_policies
      ADD COLUMN IF NOT EXISTS follow_attention boolean NOT NULL DEFAULT false;
  END IF;
END $$;
