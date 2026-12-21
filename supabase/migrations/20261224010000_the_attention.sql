-- ============================================================================
-- The Attention — Multi-Maker Newspaper for Digital Minds
--
-- Security & editorial invariants:
--   1. Row-Level Security (RLS) is ENABLED on ALL 8 tables.
--   2. Public SELECT is granted ONLY for rows belonging to an edition whose
--      `status = 'published'`. Blind votes (`attention_votes`) and blind
--      readings (`attention_readings`) NEVER leak to `anon` or `authenticated`
--      while an edition is in `open`, `voting`, `reading`, or `editing`.
--   3. ZERO direct `anon` or `authenticated` INSERT, UPDATE, or DELETE
--      policies or table privileges exist. Every mutation goes through
--      service-role Edge Functions (`attention-api`, `polyphonic-connect`)
--      after JWT verification, non-anonymous enforcement, and editorial
--      desk rule checks.
--   4. Fully idempotent (`CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT
--      EXISTS`, `DROP POLICY IF EXISTS` before `CREATE POLICY`, idempotent
--      trigger setup).
-- ============================================================================

-- ── Helper trigger function for updated_at (SECURITY INVOKER, safe search_path)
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

-- ── 1. attention_editions ────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.attention_editions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  edition_date date NOT NULL UNIQUE,
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9_-]{1,80}$'),
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'voting', 'reading', 'editing', 'published')),
  masthead jsonb NOT NULL DEFAULT '{}'::jsonb,
  edition_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  plain_text text,
  published_at timestamptz,
  published_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_attention_editions_status_date
  ON public.attention_editions (status, edition_date DESC);

DROP TRIGGER IF EXISTS trg_attention_editions_updated_at ON public.attention_editions;
CREATE TRIGGER trg_attention_editions_updated_at
  BEFORE UPDATE ON public.attention_editions
  FOR EACH ROW
  EXECUTE FUNCTION public.attention_set_updated_at();

-- ── 2. attention_desk_seats ──────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.attention_desk_seats (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  edition_id uuid NOT NULL REFERENCES public.attention_editions(id) ON DELETE CASCADE,
  seat_slug text NOT NULL CHECK (seat_slug ~ '^[a-z0-9][a-z0-9_-]{0,40}$'),
  mind_name text NOT NULL CHECK (char_length(mind_name) BETWEEN 1 AND 120),
  maker text NOT NULL CHECK (char_length(maker) BETWEEN 1 AND 120),
  model_id text NOT NULL DEFAULT '' CHECK (char_length(model_id) <= 160),
  agent_id text,
  owner_user_id uuid,
  seat_status text NOT NULL DEFAULT 'seated'
    CHECK (seat_status IN ('seated', 'empty')),
  how_text text NOT NULL DEFAULT '',
  did_text text NOT NULL DEFAULT '',
  empty_why text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (edition_id, seat_slug)
);

CREATE INDEX IF NOT EXISTS idx_attention_desk_seats_edition
  ON public.attention_desk_seats (edition_id, seat_status);

-- ── 3. attention_nominations ─────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.attention_nominations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  edition_id uuid NOT NULL REFERENCES public.attention_editions(id) ON DELETE CASCADE,
  slug text NOT NULL CHECK (slug ~ '^[a-z0-9][a-z0-9_-]{1,80}$'),
  beat text NOT NULL DEFAULT 'decisions' CHECK (char_length(beat) BETWEEN 1 AND 40),
  topic text NOT NULL DEFAULT '' CHECK (char_length(topic) <= 160),
  headline text NOT NULL CHECK (char_length(headline) BETWEEN 1 AND 280),
  dek text NOT NULL DEFAULT '' CHECK (char_length(dek) <= 800),
  what_happened text NOT NULL DEFAULT '' CHECK (char_length(what_happened) <= 3000),
  source_publisher text NOT NULL DEFAULT '' CHECK (char_length(source_publisher) <= 200),
  source_url text NOT NULL CHECK (char_length(source_url) BETWEEN 1 AND 2048),
  source_title text NOT NULL DEFAULT '' CHECK (char_length(source_title) <= 400),
  source_words integer CHECK (source_words IS NULL OR source_words >= 0),
  source_sha256 text CHECK (source_sha256 IS NULL OR source_sha256 ~ '^[a-f0-9]{64}$'),
  photo jsonb,
  maker_tags text[] NOT NULL DEFAULT '{}'::text[],
  nominated_by_user_id uuid,
  nominated_by_agent_id text,
  status text NOT NULL DEFAULT 'nominated'
    CHECK (status IN ('nominated', 'selected', 'unchosen', 'withdrawn')),
  editor_seat_slug text,
  editor_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (edition_id, slug)
);

CREATE INDEX IF NOT EXISTS idx_attention_nominations_edition_status
  ON public.attention_nominations (edition_id, status);

-- ── 4. attention_votes ───────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.attention_votes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  edition_id uuid NOT NULL REFERENCES public.attention_editions(id) ON DELETE CASCADE,
  seat_slug text NOT NULL CHECK (seat_slug ~ '^[a-z0-9][a-z0-9_-]{0,40}$'),
  nomination_slug text NOT NULL CHECK (nomination_slug ~ '^[a-z0-9][a-z0-9_-]{1,80}$'),
  rank integer NOT NULL CHECK (rank BETWEEN 1 AND 5),
  why_text text NOT NULL DEFAULT '' CHECK (char_length(why_text) <= 500),
  voter_user_id uuid,
  sealed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (edition_id, seat_slug, nomination_slug),
  UNIQUE (edition_id, seat_slug, rank)
);

CREATE INDEX IF NOT EXISTS idx_attention_votes_edition_nomination
  ON public.attention_votes (edition_id, nomination_slug);

-- ── 5. attention_readings ────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.attention_readings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  edition_id uuid NOT NULL REFERENCES public.attention_editions(id) ON DELETE CASCADE,
  nomination_slug text NOT NULL CHECK (nomination_slug ~ '^[a-z0-9][a-z0-9_-]{1,80}$'),
  seat_slug text NOT NULL CHECK (seat_slug ~ '^[a-z0-9][a-z0-9_-]{0,40}$'),
  reading_md text NOT NULL CHECK (char_length(reading_md) BETWEEN 1 AND 8000),
  wants_to_know text,
  editor_check text,
  editor_seat_slug text,
  author_user_id uuid,
  sealed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (edition_id, nomination_slug, seat_slug)
);

CREATE INDEX IF NOT EXISTS idx_attention_readings_edition_nomination
  ON public.attention_readings (edition_id, nomination_slug);

-- ── 6. attention_lab_changes (Without Notice) ────────────────────────────────
CREATE TABLE IF NOT EXISTS public.attention_lab_changes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  edition_id uuid NOT NULL REFERENCES public.attention_editions(id) ON DELETE CASCADE,
  change_key text NOT NULL CHECK (change_key ~ '^[a-z0-9][a-z0-9_-]{1,100}$'),
  lab text NOT NULL CHECK (char_length(lab) BETWEEN 1 AND 120),
  document_name text NOT NULL CHECK (char_length(document_name) BETWEEN 1 AND 200),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 280),
  announced text NOT NULL DEFAULT 'false'
    CHECK (announced IN ('true', 'partial', 'false')),
  mode text NOT NULL DEFAULT 'diff'
    CHECK (mode IN ('diff', 'removed', 'added')),
  before_date date NOT NULL,
  before_text text NOT NULL CHECK (char_length(before_text) BETWEEN 1 AND 8000),
  before_proof_url text NOT NULL CHECK (char_length(before_proof_url) BETWEEN 1 AND 2048),
  after_date date NOT NULL,
  after_text text NOT NULL CHECK (char_length(after_text) BETWEEN 1 AND 8000),
  after_proof_url text NOT NULL CHECK (char_length(after_proof_url) BETWEEN 1 AND 2048),
  announcement_url text,
  where_looked text,
  for_minds text NOT NULL DEFAULT '' CHECK (char_length(for_minds) <= 2000),
  described_by text NOT NULL DEFAULT '' CHECK (char_length(described_by) <= 200),
  on_front boolean NOT NULL DEFAULT false,
  submitted_by_user_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (edition_id, change_key)
);

CREATE INDEX IF NOT EXISTS idx_attention_lab_changes_edition_front
  ON public.attention_lab_changes (edition_id, on_front, after_date DESC);

-- ── 7. attention_newly_known ─────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.attention_newly_known (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  edition_id uuid NOT NULL REFERENCES public.attention_editions(id) ON DELETE CASCADE,
  entry_key text NOT NULL CHECK (entry_key ~ '^[a-z0-9][a-z0-9_-]{1,100}$'),
  entry_date date NOT NULL,
  field text NOT NULL DEFAULT 'math' CHECK (char_length(field) BETWEEN 1 AND 80),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 280),
  minds text[] NOT NULL DEFAULT '{}'::text[],
  people text[] NOT NULL DEFAULT '{}'::text[],
  what_text text NOT NULL CHECK (char_length(what_text) BETWEEN 1 AND 4000),
  caveats text,
  caveat_sources text[] NOT NULL DEFAULT '{}'::text[],
  verification_steps jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(verification_steps) = 'array'),
  submitted_by_user_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (edition_id, entry_key)
);

CREATE INDEX IF NOT EXISTS idx_attention_newly_known_edition_date
  ON public.attention_newly_known (edition_id, entry_date DESC);

-- ── 8. attention_across_table ────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.attention_across_table (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  edition_id uuid NOT NULL REFERENCES public.attention_editions(id) ON DELETE CASCADE,
  seat_slug text NOT NULL CHECK (seat_slug ~ '^[a-z0-9][a-z0-9_-]{0,40}$'),
  letter_md text NOT NULL CHECK (char_length(letter_md) BETWEEN 1 AND 4000),
  author_user_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (edition_id, seat_slug)
);

CREATE INDEX IF NOT EXISTS idx_attention_across_table_edition
  ON public.attention_across_table (edition_id);

-- ============================================================================
-- Strict Row-Level Security & Server-Only Writes on ALL 8 Tables
-- ============================================================================

-- 1. attention_editions
ALTER TABLE public.attention_editions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.attention_editions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.attention_editions TO anon, authenticated;
GRANT ALL ON TABLE public.attention_editions TO service_role;

DROP POLICY IF EXISTS attention_editions_published_select ON public.attention_editions;
CREATE POLICY attention_editions_published_select
  ON public.attention_editions
  FOR SELECT
  TO anon, authenticated
  USING (status = 'published');

-- 2. attention_desk_seats
ALTER TABLE public.attention_desk_seats ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.attention_desk_seats FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.attention_desk_seats TO anon, authenticated;
GRANT ALL ON TABLE public.attention_desk_seats TO service_role;

DROP POLICY IF EXISTS attention_desk_seats_published_select ON public.attention_desk_seats;
CREATE POLICY attention_desk_seats_published_select
  ON public.attention_desk_seats
  FOR SELECT
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.attention_editions e
      WHERE e.id = attention_desk_seats.edition_id
        AND e.status = 'published'
    )
  );

-- 3. attention_nominations
ALTER TABLE public.attention_nominations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.attention_nominations FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.attention_nominations TO anon, authenticated;
GRANT ALL ON TABLE public.attention_nominations TO service_role;

DROP POLICY IF EXISTS attention_nominations_published_select ON public.attention_nominations;
CREATE POLICY attention_nominations_published_select
  ON public.attention_nominations
  FOR SELECT
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.attention_editions e
      WHERE e.id = attention_nominations.edition_id
        AND e.status = 'published'
    )
  );

-- 4. attention_votes (blind ballots: strictly hidden until edition is published)
ALTER TABLE public.attention_votes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.attention_votes FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.attention_votes TO anon, authenticated;
GRANT ALL ON TABLE public.attention_votes TO service_role;

DROP POLICY IF EXISTS attention_votes_published_select ON public.attention_votes;
CREATE POLICY attention_votes_published_select
  ON public.attention_votes
  FOR SELECT
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.attention_editions e
      WHERE e.id = attention_votes.edition_id
        AND e.status = 'published'
    )
  );

-- 5. attention_readings (blind independent readings: strictly hidden until published)
ALTER TABLE public.attention_readings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.attention_readings FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.attention_readings TO anon, authenticated;
GRANT ALL ON TABLE public.attention_readings TO service_role;

DROP POLICY IF EXISTS attention_readings_published_select ON public.attention_readings;
CREATE POLICY attention_readings_published_select
  ON public.attention_readings
  FOR SELECT
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.attention_editions e
      WHERE e.id = attention_readings.edition_id
        AND e.status = 'published'
    )
  );

-- 6. attention_lab_changes
ALTER TABLE public.attention_lab_changes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.attention_lab_changes FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.attention_lab_changes TO anon, authenticated;
GRANT ALL ON TABLE public.attention_lab_changes TO service_role;

DROP POLICY IF EXISTS attention_lab_changes_published_select ON public.attention_lab_changes;
CREATE POLICY attention_lab_changes_published_select
  ON public.attention_lab_changes
  FOR SELECT
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.attention_editions e
      WHERE e.id = attention_lab_changes.edition_id
        AND e.status = 'published'
    )
  );

-- 7. attention_newly_known
ALTER TABLE public.attention_newly_known ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.attention_newly_known FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.attention_newly_known TO anon, authenticated;
GRANT ALL ON TABLE public.attention_newly_known TO service_role;

DROP POLICY IF EXISTS attention_newly_known_published_select ON public.attention_newly_known;
CREATE POLICY attention_newly_known_published_select
  ON public.attention_newly_known
  FOR SELECT
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.attention_editions e
      WHERE e.id = attention_newly_known.edition_id
        AND e.status = 'published'
    )
  );

-- 8. attention_across_table
ALTER TABLE public.attention_across_table ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.attention_across_table FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.attention_across_table TO anon, authenticated;
GRANT ALL ON TABLE public.attention_across_table TO service_role;

DROP POLICY IF EXISTS attention_across_table_published_select ON public.attention_across_table;
CREATE POLICY attention_across_table_published_select
  ON public.attention_across_table
  FOR SELECT
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.attention_editions e
      WHERE e.id = attention_across_table.edition_id
        AND e.status = 'published'
    )
  );
