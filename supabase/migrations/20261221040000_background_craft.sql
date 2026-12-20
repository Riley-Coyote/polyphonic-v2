-- Wave 1 / Team C — Capability 3: Multi-Day Background Craft
--
-- Additive schema only: zero alterations to existing tables or PORTABLE_TABLES.
-- All writes go through service-role Edge Functions (`craft-manage`, `craft-tick`,
-- and the `propose_craft_project` planner tool). Authenticated users have owner
-- SELECT access under RLS.
-- Service-only SECURITY DEFINER RPC `claim_due_craft_projects` enforces
-- `SET search_path = public, pg_temp`, `FOR UPDATE SKIP LOCKED` lease locking,
-- and same-file REVOKE EXECUTE from PUBLIC, anon, authenticated.

-- 1. craft_projects
CREATE TABLE IF NOT EXISTS public.craft_projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
  agent_id text NOT NULL DEFAULT 'luca' CHECK (length(agent_id) BETWEEN 1 AND 80),
  thread_id uuid REFERENCES public.threads(id) ON DELETE SET NULL,
  project_id uuid REFERENCES public.projects(id) ON DELETE SET NULL,
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 240),
  brief text NOT NULL CHECK (length(brief) BETWEEN 1 AND 8000),
  kind text NOT NULL DEFAULT 'research'
    CHECK (kind IN ('research', 'art', 'writing', 'build', 'synthesis')),
  status text NOT NULL DEFAULT 'proposed'
    CHECK (status IN ('proposed', 'active', 'paused', 'awaiting_feedback', 'completed', 'cancelled', 'budget_paused')),
  target_days integer NOT NULL DEFAULT 3 CHECK (target_days BETWEEN 1 AND 30),
  max_daily_steps integer NOT NULL DEFAULT 2 CHECK (max_daily_steps BETWEEN 1 AND 8),
  max_total_steps integer NOT NULL DEFAULT 16 CHECK (max_total_steps BETWEEN 1 AND 120),
  steps_completed integer NOT NULL DEFAULT 0 CHECK (steps_completed >= 0),
  daily_steps_used integer NOT NULL DEFAULT 0 CHECK (daily_steps_used >= 0),
  daily_steps_date date,
  current_milestone_index integer NOT NULL DEFAULT 0 CHECK (current_milestone_index >= 0),
  working_state jsonb NOT NULL DEFAULT '{}'::jsonb,
  next_work_at timestamptz,
  notify_on_milestone boolean NOT NULL DEFAULT false,
  notify_on_complete boolean NOT NULL DEFAULT true,
  lease_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS craft_projects_user_status_idx
  ON public.craft_projects (user_id, status, updated_at DESC);
CREATE INDEX IF NOT EXISTS craft_projects_user_agent_idx
  ON public.craft_projects (user_id, agent_id, status, updated_at DESC);
CREATE INDEX IF NOT EXISTS craft_projects_due_active_idx
  ON public.craft_projects (next_work_at, lease_until)
  WHERE status = 'active';

DROP TRIGGER IF EXISTS craft_projects_updated_at ON public.craft_projects;
CREATE TRIGGER craft_projects_updated_at
  BEFORE UPDATE ON public.craft_projects
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

ALTER TABLE public.craft_projects ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.craft_projects FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.craft_projects TO authenticated;
GRANT ALL ON public.craft_projects TO service_role;

DROP POLICY IF EXISTS craft_projects_owner_select ON public.craft_projects;
CREATE POLICY craft_projects_owner_select
  ON public.craft_projects
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

-- 2. craft_milestones
CREATE TABLE IF NOT EXISTS public.craft_milestones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  craft_project_id uuid NOT NULL REFERENCES public.craft_projects(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
  milestone_index integer NOT NULL CHECK (milestone_index >= 0),
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 240),
  description text,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'in_progress', 'completed', 'skipped')),
  artifact_id uuid REFERENCES public.artifacts(id) ON DELETE SET NULL,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (craft_project_id, milestone_index)
);

CREATE INDEX IF NOT EXISTS craft_milestones_project_idx
  ON public.craft_milestones (craft_project_id, milestone_index);
CREATE INDEX IF NOT EXISTS craft_milestones_user_status_idx
  ON public.craft_milestones (user_id, status);

DROP TRIGGER IF EXISTS craft_milestones_updated_at ON public.craft_milestones;
CREATE TRIGGER craft_milestones_updated_at
  BEFORE UPDATE ON public.craft_milestones
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

ALTER TABLE public.craft_milestones ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.craft_milestones FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.craft_milestones TO authenticated;
GRANT ALL ON public.craft_milestones TO service_role;

DROP POLICY IF EXISTS craft_milestones_owner_select ON public.craft_milestones;
CREATE POLICY craft_milestones_owner_select
  ON public.craft_milestones
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

-- 3. craft_work_logs
CREATE TABLE IF NOT EXISTS public.craft_work_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  craft_project_id uuid NOT NULL REFERENCES public.craft_projects(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
  agent_id text NOT NULL DEFAULT 'luca' CHECK (length(agent_id) BETWEEN 1 AND 80),
  step_number integer NOT NULL DEFAULT 0 CHECK (step_number >= 0),
  milestone_index integer NOT NULL DEFAULT 0 CHECK (milestone_index >= 0),
  action_kind text NOT NULL DEFAULT 'step' CHECK (length(action_kind) BETWEEN 1 AND 64),
  summary text NOT NULL CHECK (length(summary) BETWEEN 1 AND 4000),
  tools_used text[] NOT NULL DEFAULT '{}',
  artifact_id uuid REFERENCES public.artifacts(id) ON DELETE SET NULL,
  external_draft_id uuid REFERENCES public.external_drafts(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'completed'
    CHECK (status IN ('completed', 'skipped', 'awaiting_feedback', 'budget_paused', 'error')),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS craft_work_logs_project_created_idx
  ON public.craft_work_logs (craft_project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS craft_work_logs_user_created_idx
  ON public.craft_work_logs (user_id, created_at DESC);

ALTER TABLE public.craft_work_logs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.craft_work_logs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.craft_work_logs TO authenticated;
GRANT ALL ON public.craft_work_logs TO service_role;

DROP POLICY IF EXISTS craft_work_logs_owner_select ON public.craft_work_logs;
CREATE POLICY craft_work_logs_owner_select
  ON public.craft_work_logs
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

-- 4. Service-only lease-claiming RPC for background craft cron (`craft-tick`)
CREATE OR REPLACE FUNCTION public.claim_due_craft_projects(p_limit integer DEFAULT 6)
RETURNS SETOF public.craft_projects
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_limit integer;
  v_today date := (now() AT TIME ZONE 'UTC')::date;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  v_limit := GREATEST(1, LEAST(COALESCE(p_limit, 6), 25));

  RETURN QUERY
  WITH due AS (
    SELECT cp.id
    FROM public.craft_projects cp
    WHERE cp.status = 'active'
      AND cp.steps_completed < cp.max_total_steps
      AND (
        cp.daily_steps_date IS NULL
        OR cp.daily_steps_date < v_today
        OR cp.daily_steps_used < cp.max_daily_steps
      )
      AND (cp.next_work_at IS NULL OR cp.next_work_at <= now())
      AND (cp.lease_until IS NULL OR cp.lease_until <= now())
    ORDER BY COALESCE(cp.next_work_at, cp.created_at) ASC
    LIMIT v_limit
    FOR UPDATE SKIP LOCKED
  )
  UPDATE public.craft_projects cp
  SET
    lease_until = now() + interval '15 minutes',
    updated_at = now()
  FROM due
  WHERE cp.id = due.id
  RETURNING cp.*;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.claim_due_craft_projects(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_due_craft_projects(integer) TO service_role;
