-- Wave 1 / Team C — Capability 4: Recurring Multi-Mind Circles
--
-- Additive tables extending `public.group_rooms` without altering `group_rooms`
-- or any existing PORTABLE_TABLES.
--
-- Privacy invariants:
-- 1. All reads under RLS require active room membership via
--    `public.is_group_room_member(room_id)`.
-- 2. `public.circle_peer_impressions` is STRICTLY scoped to `room_id` and
--    synthesized exclusively from room-visible turns in that room.
-- 3. All mutations flow through service-role Edge Functions (`circle-session-manage`
--    and `circle-cadence-tick`) enforcing membership & manager authorization.
-- 4. Every SECURITY DEFINER helper uses `SET search_path = public, pg_temp` and
--    includes same-file REVOKE EXECUTE from PUBLIC, anon, authenticated.

-- 1. circle_profiles (1:1 additive extension on group_rooms)
CREATE TABLE IF NOT EXISTS public.circle_profiles (
  room_id uuid PRIMARY KEY REFERENCES public.group_rooms(id) ON DELETE CASCADE,
  charter text NOT NULL DEFAULT '' CHECK (length(charter) <= 4000),
  studio_preset text
    CHECK (
      studio_preset IS NULL
      OR studio_preset IN ('creative_studio', 'editorial_desk', 'research_salon', 'critique_table', 'custom')
    ),
  cadence_expr text CHECK (cadence_expr IS NULL OR length(cadence_expr) <= 120),
  cadence_enabled boolean NOT NULL DEFAULT false,
  next_session_at timestamptz,
  current_session_id uuid,
  max_cadence_turns integer NOT NULL DEFAULT 4 CHECK (max_cadence_turns BETWEEN 1 AND 8),
  lease_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS circle_profiles_due_cadence_idx
  ON public.circle_profiles (next_session_at, lease_until)
  WHERE cadence_enabled = true;

DROP TRIGGER IF EXISTS circle_profiles_updated_at ON public.circle_profiles;
CREATE TRIGGER circle_profiles_updated_at
  BEFORE UPDATE ON public.circle_profiles
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

ALTER TABLE public.circle_profiles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.circle_profiles FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.circle_profiles TO authenticated;
GRANT ALL ON public.circle_profiles TO service_role;

DROP POLICY IF EXISTS circle_profiles_room_member_select ON public.circle_profiles;
CREATE POLICY circle_profiles_room_member_select
  ON public.circle_profiles
  FOR SELECT
  TO authenticated
  USING (public.is_group_room_member(room_id));

-- 2. circle_cast_roles
CREATE TABLE IF NOT EXISTS public.circle_cast_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.group_rooms(id) ON DELETE CASCADE,
  owner_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  agent_id text NOT NULL CHECK (length(agent_id) BETWEEN 1 AND 120),
  studio_role text NOT NULL DEFAULT '' CHECK (length(studio_role) <= 160),
  stance_note text NOT NULL DEFAULT '' CHECK (length(stance_note) <= 1200),
  speaking_order integer NOT NULL DEFAULT 0 CHECK (speaking_order >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (room_id, owner_user_id, agent_id)
);

CREATE INDEX IF NOT EXISTS circle_cast_roles_room_order_idx
  ON public.circle_cast_roles (room_id, speaking_order, created_at);

DROP TRIGGER IF EXISTS circle_cast_roles_updated_at ON public.circle_cast_roles;
CREATE TRIGGER circle_cast_roles_updated_at
  BEFORE UPDATE ON public.circle_cast_roles
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

ALTER TABLE public.circle_cast_roles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.circle_cast_roles FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.circle_cast_roles TO authenticated;
GRANT ALL ON public.circle_cast_roles TO service_role;

DROP POLICY IF EXISTS circle_cast_roles_room_member_select ON public.circle_cast_roles;
CREATE POLICY circle_cast_roles_room_member_select
  ON public.circle_cast_roles
  FOR SELECT
  TO authenticated
  USING (public.is_group_room_member(room_id));

-- 3. circle_sessions
CREATE TABLE IF NOT EXISTS public.circle_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.group_rooms(id) ON DELETE CASCADE,
  session_number integer NOT NULL CHECK (session_number >= 1),
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 240),
  agenda text NOT NULL DEFAULT '' CHECK (length(agenda) <= 3000),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'wrapped')),
  summary text,
  open_threads jsonb NOT NULL DEFAULT '[]'::jsonb,
  decisions jsonb NOT NULL DEFAULT '[]'::jsonb,
  started_by_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  wrapped_by_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  wrapped_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (room_id, session_number)
);

CREATE INDEX IF NOT EXISTS circle_sessions_room_number_idx
  ON public.circle_sessions (room_id, session_number DESC);
CREATE INDEX IF NOT EXISTS circle_sessions_room_status_idx
  ON public.circle_sessions (room_id, status, started_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS circle_sessions_one_open_per_room_idx
  ON public.circle_sessions (room_id)
  WHERE status = 'open';

DROP TRIGGER IF EXISTS circle_sessions_updated_at ON public.circle_sessions;
CREATE TRIGGER circle_sessions_updated_at
  BEFORE UPDATE ON public.circle_sessions
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

ALTER TABLE public.circle_profiles
  DROP CONSTRAINT IF EXISTS circle_profiles_current_session_fk;
ALTER TABLE public.circle_profiles
  ADD CONSTRAINT circle_profiles_current_session_fk
  FOREIGN KEY (current_session_id) REFERENCES public.circle_sessions(id) ON DELETE SET NULL;

ALTER TABLE public.circle_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.circle_sessions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.circle_sessions TO authenticated;
GRANT ALL ON public.circle_sessions TO service_role;

DROP POLICY IF EXISTS circle_sessions_room_member_select ON public.circle_sessions;
CREATE POLICY circle_sessions_room_member_select
  ON public.circle_sessions
  FOR SELECT
  TO authenticated
  USING (public.is_group_room_member(room_id));

-- 4. circle_peer_impressions (strictly room_id-scoped)
CREATE TABLE IF NOT EXISTS public.circle_peer_impressions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.group_rooms(id) ON DELETE CASCADE,
  observer_owner_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  observer_agent_id text NOT NULL CHECK (length(observer_agent_id) BETWEEN 1 AND 120),
  subject_owner_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  subject_agent_id text NOT NULL CHECK (length(subject_agent_id) BETWEEN 1 AND 120),
  impression text NOT NULL CHECK (length(impression) BETWEEN 1 AND 1600),
  last_session_id uuid REFERENCES public.circle_sessions(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (room_id, observer_owner_user_id, observer_agent_id, subject_owner_user_id, subject_agent_id),
  CONSTRAINT circle_peer_impressions_no_self CHECK (
    NOT (observer_owner_user_id = subject_owner_user_id AND observer_agent_id = subject_agent_id)
  )
);

CREATE INDEX IF NOT EXISTS circle_peer_impressions_room_observer_idx
  ON public.circle_peer_impressions (room_id, observer_owner_user_id, observer_agent_id);

DROP TRIGGER IF EXISTS circle_peer_impressions_updated_at ON public.circle_peer_impressions;
CREATE TRIGGER circle_peer_impressions_updated_at
  BEFORE UPDATE ON public.circle_peer_impressions
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

ALTER TABLE public.circle_peer_impressions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.circle_peer_impressions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.circle_peer_impressions TO authenticated;
GRANT ALL ON public.circle_peer_impressions TO service_role;

DROP POLICY IF EXISTS circle_peer_impressions_room_member_select ON public.circle_peer_impressions;
CREATE POLICY circle_peer_impressions_room_member_select
  ON public.circle_peer_impressions
  FOR SELECT
  TO authenticated
  USING (public.is_group_room_member(room_id));

-- 5. circle_pinned_artifacts (Studio Board)
CREATE TABLE IF NOT EXISTS public.circle_pinned_artifacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.group_rooms(id) ON DELETE CASCADE,
  session_id uuid REFERENCES public.circle_sessions(id) ON DELETE SET NULL,
  artifact_id uuid REFERENCES public.artifacts(id) ON DELETE SET NULL,
  source_message_id uuid REFERENCES public.group_messages(id) ON DELETE SET NULL,
  pinned_by_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 240),
  kind text NOT NULL DEFAULT 'markdown'
    CHECK (kind IN ('html', 'react', 'svg', 'mermaid', 'markdown', 'simulation', 'note')),
  excerpt text CHECK (excerpt IS NULL OR length(excerpt) <= 1000),
  content text NOT NULL DEFAULT '' CHECK (length(content) <= 120000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS circle_pinned_artifacts_room_created_idx
  ON public.circle_pinned_artifacts (room_id, created_at DESC);

DROP TRIGGER IF EXISTS circle_pinned_artifacts_updated_at ON public.circle_pinned_artifacts;
CREATE TRIGGER circle_pinned_artifacts_updated_at
  BEFORE UPDATE ON public.circle_pinned_artifacts
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

ALTER TABLE public.circle_pinned_artifacts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.circle_pinned_artifacts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.circle_pinned_artifacts TO authenticated;
GRANT ALL ON public.circle_pinned_artifacts TO service_role;

DROP POLICY IF EXISTS circle_pinned_artifacts_room_member_select ON public.circle_pinned_artifacts;
CREATE POLICY circle_pinned_artifacts_room_member_select
  ON public.circle_pinned_artifacts
  FOR SELECT
  TO authenticated
  USING (public.is_group_room_member(room_id));

-- 6. Service-only lease-claiming RPC for recurring circle sessions (`circle-cadence-tick`)
CREATE OR REPLACE FUNCTION public.claim_due_circle_cadences(p_limit integer DEFAULT 6)
RETURNS SETOF public.circle_profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_limit integer;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  v_limit := GREATEST(1, LEAST(COALESCE(p_limit, 6), 25));

  RETURN QUERY
  WITH due AS (
    SELECT cp.room_id
    FROM public.circle_profiles cp
    JOIN public.group_rooms gr ON gr.id = cp.room_id
    WHERE cp.cadence_enabled = true
      AND gr.state = 'active'
      AND cp.next_session_at IS NOT NULL
      AND cp.next_session_at <= now()
      AND (cp.lease_until IS NULL OR cp.lease_until <= now())
    ORDER BY cp.next_session_at ASC
    LIMIT v_limit
    FOR UPDATE OF cp SKIP LOCKED
  )
  UPDATE public.circle_profiles cp
  SET
    lease_until = now() + interval '15 minutes',
    updated_at = now()
  FROM due
  WHERE cp.room_id = due.room_id
  RETURNING cp.*;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.claim_due_circle_cadences(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_due_circle_cadences(integer) TO service_role;
