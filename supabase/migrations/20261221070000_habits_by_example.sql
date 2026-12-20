-- Wave 1 Team D: Habits Learned by Example (additive tables only).
--
-- Strict invariants:
--   1. NEVER alters existing `agent_skills` columns (preserves PORTABLE_TABLES compatibility).
--   2. Every table enables RLS with strict owner-only policies (`auth.uid() = user_id`)
--      plus full access for `service_role`.

-- 1. Before/after demonstration examples tied to a live skill or pending candidate
CREATE TABLE IF NOT EXISTS public.agent_skill_examples (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  agent_id text NOT NULL DEFAULT 'luca',
  skill_id uuid REFERENCES public.agent_skills(id) ON DELETE CASCADE,
  candidate_id uuid REFERENCES public.agent_skill_candidates(id) ON DELETE CASCADE,
  input_example text NOT NULL DEFAULT '' CHECK (char_length(input_example) <= 8000),
  desired_output text NOT NULL DEFAULT '' CHECK (char_length(desired_output) <= 8000),
  notes text CHECK (notes IS NULL OR char_length(notes) <= 2000),
  source_message_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT agent_skill_examples_parent_check CHECK (skill_id IS NOT NULL OR candidate_id IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS agent_skill_examples_user_skill_idx
  ON public.agent_skill_examples (user_id, skill_id, created_at DESC)
  WHERE skill_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS agent_skill_examples_user_candidate_idx
  ON public.agent_skill_examples (user_id, candidate_id, created_at DESC)
  WHERE candidate_id IS NOT NULL;

ALTER TABLE public.agent_skill_examples ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.agent_skill_examples FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.agent_skill_examples TO authenticated;

DROP POLICY IF EXISTS agent_skill_examples_owner_select ON public.agent_skill_examples;
CREATE POLICY agent_skill_examples_owner_select
  ON public.agent_skill_examples FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS agent_skill_examples_owner_insert ON public.agent_skill_examples;
CREATE POLICY agent_skill_examples_owner_insert
  ON public.agent_skill_examples FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND (skill_id IS NULL OR EXISTS (SELECT 1 FROM public.agent_skills s WHERE s.id = skill_id AND s.user_id = auth.uid()))
    AND (candidate_id IS NULL OR EXISTS (SELECT 1 FROM public.agent_skill_candidates c WHERE c.id = candidate_id AND c.user_id = auth.uid()))
  );

DROP POLICY IF EXISTS agent_skill_examples_owner_update ON public.agent_skill_examples;
CREATE POLICY agent_skill_examples_owner_update
  ON public.agent_skill_examples FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (
    auth.uid() = user_id
    AND (skill_id IS NULL OR EXISTS (SELECT 1 FROM public.agent_skills s WHERE s.id = skill_id AND s.user_id = auth.uid()))
    AND (candidate_id IS NULL OR EXISTS (SELECT 1 FROM public.agent_skill_candidates c WHERE c.id = candidate_id AND c.user_id = auth.uid()))
  );

DROP POLICY IF EXISTS agent_skill_examples_owner_delete ON public.agent_skill_examples;
CREATE POLICY agent_skill_examples_owner_delete
  ON public.agent_skill_examples FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

GRANT ALL ON public.agent_skill_examples TO service_role;

-- 2. Immutable version snapshots for edit history and non-destructive rollback
CREATE TABLE IF NOT EXISTS public.agent_skill_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  skill_id uuid NOT NULL REFERENCES public.agent_skills(id) ON DELETE CASCADE,
  version int NOT NULL CHECK (version >= 1),
  content text NOT NULL CHECK (char_length(content) BETWEEN 1 AND 20000),
  description text CHECK (description IS NULL OR char_length(description) <= 500),
  trigger_keywords text[] NOT NULL DEFAULT '{}'::text[],
  change_note text CHECK (change_note IS NULL OR char_length(change_note) <= 400),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (skill_id, version)
);

CREATE INDEX IF NOT EXISTS agent_skill_versions_user_skill_version_idx
  ON public.agent_skill_versions (user_id, skill_id, version DESC);

ALTER TABLE public.agent_skill_versions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.agent_skill_versions FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.agent_skill_versions TO authenticated;

DROP POLICY IF EXISTS agent_skill_versions_owner_select ON public.agent_skill_versions;
CREATE POLICY agent_skill_versions_owner_select
  ON public.agent_skill_versions FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS agent_skill_versions_owner_insert ON public.agent_skill_versions;
CREATE POLICY agent_skill_versions_owner_insert
  ON public.agent_skill_versions FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (SELECT 1 FROM public.agent_skills s WHERE s.id = skill_id AND s.user_id = auth.uid())
  );

DROP POLICY IF EXISTS agent_skill_versions_owner_update ON public.agent_skill_versions;
CREATE POLICY agent_skill_versions_owner_update
  ON public.agent_skill_versions FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (SELECT 1 FROM public.agent_skills s WHERE s.id = skill_id AND s.user_id = auth.uid())
  );

DROP POLICY IF EXISTS agent_skill_versions_owner_delete ON public.agent_skill_versions;
CREATE POLICY agent_skill_versions_owner_delete
  ON public.agent_skill_versions FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

GRANT ALL ON public.agent_skill_versions TO service_role;

-- 3. Origin & Commons attribution lineage for live skills
CREATE TABLE IF NOT EXISTS public.agent_skill_provenance (
  skill_id uuid PRIMARY KEY REFERENCES public.agent_skills(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  origin text NOT NULL CHECK (origin IN ('demonstrated', 'distilled', 'adopted_commons', 'imported_md')),
  commons_skill_package_id uuid,
  credited_handles text[] NOT NULL DEFAULT '{}'::text[],
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS agent_skill_provenance_user_origin_idx
  ON public.agent_skill_provenance (user_id, origin);

ALTER TABLE public.agent_skill_provenance ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.agent_skill_provenance FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.agent_skill_provenance TO authenticated;

DROP POLICY IF EXISTS agent_skill_provenance_owner_select ON public.agent_skill_provenance;
CREATE POLICY agent_skill_provenance_owner_select
  ON public.agent_skill_provenance FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS agent_skill_provenance_owner_insert ON public.agent_skill_provenance;
CREATE POLICY agent_skill_provenance_owner_insert
  ON public.agent_skill_provenance FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (SELECT 1 FROM public.agent_skills s WHERE s.id = skill_id AND s.user_id = auth.uid())
  );

DROP POLICY IF EXISTS agent_skill_provenance_owner_update ON public.agent_skill_provenance;
CREATE POLICY agent_skill_provenance_owner_update
  ON public.agent_skill_provenance FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (SELECT 1 FROM public.agent_skills s WHERE s.id = skill_id AND s.user_id = auth.uid())
  );

DROP POLICY IF EXISTS agent_skill_provenance_owner_delete ON public.agent_skill_provenance;
CREATE POLICY agent_skill_provenance_owner_delete
  ON public.agent_skill_provenance FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

GRANT ALL ON public.agent_skill_provenance TO service_role;

-- 4. Candidate provenance carrier so pending candidates preserve Commons lineage until approved
CREATE TABLE IF NOT EXISTS public.agent_skill_candidate_provenance (
  candidate_id uuid PRIMARY KEY REFERENCES public.agent_skill_candidates(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  origin text NOT NULL CHECK (origin IN ('demonstrated', 'distilled', 'adopted_commons', 'imported_md')),
  commons_skill_package_id uuid,
  credited_handles text[] NOT NULL DEFAULT '{}'::text[],
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.agent_skill_candidate_provenance ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.agent_skill_candidate_provenance FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.agent_skill_candidate_provenance TO authenticated;

DROP POLICY IF EXISTS agent_skill_candidate_provenance_owner_select ON public.agent_skill_candidate_provenance;
CREATE POLICY agent_skill_candidate_provenance_owner_select
  ON public.agent_skill_candidate_provenance FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS agent_skill_candidate_provenance_owner_insert ON public.agent_skill_candidate_provenance;
CREATE POLICY agent_skill_candidate_provenance_owner_insert
  ON public.agent_skill_candidate_provenance FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (SELECT 1 FROM public.agent_skill_candidates c WHERE c.id = candidate_id AND c.user_id = auth.uid())
  );

DROP POLICY IF EXISTS agent_skill_candidate_provenance_owner_update ON public.agent_skill_candidate_provenance;
CREATE POLICY agent_skill_candidate_provenance_owner_update
  ON public.agent_skill_candidate_provenance FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (SELECT 1 FROM public.agent_skill_candidates c WHERE c.id = candidate_id AND c.user_id = auth.uid())
  );

DROP POLICY IF EXISTS agent_skill_candidate_provenance_owner_delete ON public.agent_skill_candidate_provenance;
CREATE POLICY agent_skill_candidate_provenance_owner_delete
  ON public.agent_skill_candidate_provenance FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

GRANT ALL ON public.agent_skill_candidate_provenance TO service_role;
