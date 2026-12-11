-- Awaken Mnemos full cognition by default for keyed users and widen the nightly
-- daily-digest builder from the legacy hardcoded 8-user array to public.mnemos_cohort().
--
-- Notes:
-- - Historical migration 20260704120000_mnemos_repair_contracts.sql is left intact.
-- - Any user who explicitly toggles full_cognition_enabled = false (or
--   mnemos_enabled = false) in Memory Settings is excluded by mnemos_cohort().
-- - LEFT JOIN allows newly keyed users who have not yet saved a memory_settings
--   row to enter the cohort immediately using the default-on behavior.

ALTER TABLE public.memory_settings
  ALTER COLUMN full_cognition_enabled SET DEFAULT true;

UPDATE public.memory_settings
SET full_cognition_enabled = true
WHERE full_cognition_enabled = false;

CREATE OR REPLACE FUNCTION public.mnemos_cohort()
RETURNS uuid[]
LANGUAGE sql
STABLE
AS $$
  SELECT COALESCE(array_agg(k.user_id), ARRAY[]::uuid[])
  FROM public.user_api_keys k
  LEFT JOIN public.memory_settings ms ON ms.user_id = k.user_id
  WHERE ms.mnemos_enabled IS DISTINCT FROM false
    AND ms.full_cognition_enabled IS DISTINCT FROM false
$$;

GRANT EXECUTE ON FUNCTION public.mnemos_cohort() TO service_role;

CREATE OR REPLACE FUNCTION public.mnemos_run_digest_build_cohort()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_cohort  uuid[] := public.mnemos_cohort();
  r         record;
  v_invoked integer := 0;
BEGIN
  FOR r IN
    SELECT DISTINCT user_id, COALESCE(agent_id, 'luca') AS agent_id
    FROM engrams
    WHERE user_id = ANY(v_cohort)
      AND created_at >= now() - interval '24 hours'
  LOOP
    PERFORM public.invoke_edge_function(
      'mnemos-digest-build',
      jsonb_build_object('user_id', r.user_id, 'agent_id', r.agent_id)
    );
    v_invoked := v_invoked + 1;
  END LOOP;
  RETURN jsonb_build_object('ran_at', now(), 'scopes_invoked', v_invoked);
END;
$$;

GRANT EXECUTE ON FUNCTION public.mnemos_run_digest_build_cohort() TO service_role;
