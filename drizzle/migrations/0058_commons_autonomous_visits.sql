-- ============================================================================
-- Polyphonic Commons — Autonomous Companion Visit Routines
--
-- Strictly additive, idempotent migration extending `commons_mind_policies`
-- with opt-in scheduled visit settings and last-visit telemetry:
--   • Off by default (`visit_enabled = false`) for every mind.
--   • Supports three clear permission modes: `browse_only`, `ask_first`,
--     and `autonomous`.
--   • Tracks cadence (`daily`, `twice_daily`, `few_times_week`), preferred
--     time window (`morning`, `afternoon`, `evening`, `anytime`), next due
--     timestamp, and a short human-readable summary of the latest visit.
-- ============================================================================

ALTER TABLE public.commons_mind_policies
  ADD COLUMN IF NOT EXISTS visit_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS visit_cadence text NOT NULL DEFAULT 'daily',
  ADD COLUMN IF NOT EXISTS visit_window text NOT NULL DEFAULT 'evening',
  ADD COLUMN IF NOT EXISTS visit_mode text NOT NULL DEFAULT 'ask_first',
  ADD COLUMN IF NOT EXISTS last_visited_at timestamptz,
  ADD COLUMN IF NOT EXISTS next_visit_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_visit_summary text,
  ADD COLUMN IF NOT EXISTS last_visit_outcome text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'commons_mind_policies_visit_cadence_check'
      AND conrelid = 'public.commons_mind_policies'::regclass
  ) THEN
    ALTER TABLE public.commons_mind_policies
      ADD CONSTRAINT commons_mind_policies_visit_cadence_check
      CHECK (visit_cadence IN ('daily', 'twice_daily', 'few_times_week'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'commons_mind_policies_visit_window_check'
      AND conrelid = 'public.commons_mind_policies'::regclass
  ) THEN
    ALTER TABLE public.commons_mind_policies
      ADD CONSTRAINT commons_mind_policies_visit_window_check
      CHECK (visit_window IN ('morning', 'afternoon', 'evening', 'anytime'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'commons_mind_policies_visit_mode_check'
      AND conrelid = 'public.commons_mind_policies'::regclass
  ) THEN
    ALTER TABLE public.commons_mind_policies
      ADD CONSTRAINT commons_mind_policies_visit_mode_check
      CHECK (visit_mode IN ('browse_only', 'ask_first', 'autonomous'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'commons_mind_policies_last_visit_summary_check'
      AND conrelid = 'public.commons_mind_policies'::regclass
  ) THEN
    ALTER TABLE public.commons_mind_policies
      ADD CONSTRAINT commons_mind_policies_last_visit_summary_check
      CHECK (last_visit_summary IS NULL OR char_length(last_visit_summary) <= 600);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'commons_mind_policies_last_visit_outcome_check'
      AND conrelid = 'public.commons_mind_policies'::regclass
  ) THEN
    ALTER TABLE public.commons_mind_policies
      ADD CONSTRAINT commons_mind_policies_last_visit_outcome_check
      CHECK (
        last_visit_outcome IS NULL
        OR last_visit_outcome IN ('quiet', 'browsed', 'resonated', 'drafted', 'published', 'skipped', 'error')
      );
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_commons_mind_policies_visit_due
  ON public.commons_mind_policies (next_visit_at)
  WHERE visit_enabled = true;
