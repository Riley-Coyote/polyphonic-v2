-- Wave 0: Shared External Integration Vault, Universal Draft-First Outbox,
-- 24h Untrusted Session Taint Store, and forward SECURITY DEFINER privilege hardening.
--
-- Strict invariants:
-- 1. Zero column alterations on any existing PORTABLE_TABLES.
-- 2. All secrets / OAuth tokens / PKCE verifiers live exclusively in `private.*`
--    as AES-GCM ciphertext sealed in Edge Functions with per-user/record AAD.
-- 3. `public.external_connections`, `public.external_drafts`, and
--    `public.untrusted_session_taints` grant owner SELECT only (writes are service_role).
-- 4. Every SECURITY DEFINER function uses `SET search_path = public, pg_temp`
--    and includes same-file REVOKE EXECUTE from PUBLIC, anon, authenticated.

-- 1. Forward privilege hardening for mnemos_run_digest_build_cohort()
REVOKE EXECUTE ON FUNCTION public.mnemos_run_digest_build_cohort() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mnemos_run_digest_build_cohort() TO service_role;

-- 2. Private schema guard
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA private TO service_role;

-- 3. External integration connections (metadata only; zero secrets in public schema)
CREATE TABLE IF NOT EXISTS public.external_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (length(provider) BETWEEN 1 AND 64),
  label text NOT NULL CHECK (length(label) BETWEEN 1 AND 120),
  account_id text,
  account_handle text,
  workspace_id text,
  status text NOT NULL DEFAULT 'connected'
    CHECK (status IN ('connected', 'identity_only', 'needs_reconnect', 'disabled')),
  granted_scopes text[] NOT NULL DEFAULT '{}',
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  expires_at timestamptz,
  last_synced_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, user_id)
);

CREATE INDEX IF NOT EXISTS external_connections_user_provider_idx
  ON public.external_connections (user_id, provider);
CREATE INDEX IF NOT EXISTS external_connections_user_status_idx
  ON public.external_connections (user_id, status);

ALTER TABLE public.external_connections ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.external_connections FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.external_connections TO authenticated;
GRANT ALL ON public.external_connections TO service_role;

DROP POLICY IF EXISTS external_connections_owner_select ON public.external_connections;
CREATE POLICY external_connections_owner_select
  ON public.external_connections
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

-- 4. Private encrypted credentials with optimistic version + refresh lease
CREATE TABLE IF NOT EXISTS private.external_credentials (
  connection_id uuid PRIMARY KEY REFERENCES public.external_connections(id) ON DELETE CASCADE,
  encrypted_secret text CHECK (encrypted_secret IS NULL OR length(encrypted_secret) <= 131072),
  version bigint NOT NULL DEFAULT 1,
  lease_id uuid,
  lease_until timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

REVOKE ALL ON private.external_credentials FROM PUBLIC, anon, authenticated;
GRANT ALL ON private.external_credentials TO service_role;

-- 5. Private OAuth PKCE + state + browser-binding store
CREATE TABLE IF NOT EXISTS private.external_oauth_states (
  state_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (length(provider) BETWEEN 1 AND 64),
  ticket_hash text UNIQUE,
  binding_hash text,
  pkce_code_challenge text,
  encrypted_payload text NOT NULL CHECK (length(encrypted_payload) <= 131072),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS external_oauth_states_expiry_idx
  ON private.external_oauth_states (expires_at);

REVOKE ALL ON private.external_oauth_states FROM PUBLIC, anon, authenticated;
GRANT ALL ON private.external_oauth_states TO service_role;

-- 6. Universal Draft-First Outbox (version_hash locked; writes service_role only)
CREATE TABLE IF NOT EXISTS public.external_drafts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
  agent_id text NOT NULL DEFAULT 'luca',
  connection_id uuid REFERENCES public.external_connections(id) ON DELETE SET NULL,
  thread_id uuid,
  source_message_id uuid,
  provider text NOT NULL CHECK (length(provider) BETWEEN 1 AND 64),
  action_kind text NOT NULL CHECK (length(action_kind) BETWEEN 1 AND 80),
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 240),
  summary text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  version_hash text NOT NULL CHECK (version_hash ~ '^[0-9a-f]{64}$'),
  untrusted_origin boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'executing', 'executed', 'failed', 'dismissed', 'expired')),
  execution_result jsonb,
  error_message text,
  approved_at timestamptz,
  approved_version_hash text,
  executed_at timestamptz,
  dismissed_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS external_drafts_user_status_idx
  ON public.external_drafts (user_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS external_drafts_user_thread_idx
  ON public.external_drafts (user_id, thread_id)
  WHERE thread_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS external_drafts_user_provider_idx
  ON public.external_drafts (user_id, provider, status);

ALTER TABLE public.external_drafts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.external_drafts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.external_drafts TO authenticated;
GRANT ALL ON public.external_drafts TO service_role;

DROP POLICY IF EXISTS external_drafts_owner_select ON public.external_drafts;
CREATE POLICY external_drafts_owner_select
  ON public.external_drafts
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

CREATE OR REPLACE FUNCTION public.guard_external_draft_connection_owner()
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

DROP TRIGGER IF EXISTS external_drafts_guard_connection_owner ON public.external_drafts;
CREATE TRIGGER external_drafts_guard_connection_owner
  BEFORE INSERT OR UPDATE OF connection_id, user_id
  ON public.external_drafts
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_external_draft_connection_owner();

-- 7. 24-hour rolling untrusted external input taint store
CREATE TABLE IF NOT EXISTS public.untrusted_session_taints (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
  agent_id text NOT NULL DEFAULT 'luca',
  session_key text NOT NULL DEFAULT 'global',
  source_kind text NOT NULL CHECK (length(source_kind) BETWEEN 1 AND 64),
  source_ref text,
  tainted_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '24 hours')
);

CREATE INDEX IF NOT EXISTS untrusted_session_taints_user_agent_exp_idx
  ON public.untrusted_session_taints (user_id, agent_id, expires_at DESC);
CREATE INDEX IF NOT EXISTS untrusted_session_taints_user_session_exp_idx
  ON public.untrusted_session_taints (user_id, session_key, expires_at DESC);

ALTER TABLE public.untrusted_session_taints ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.untrusted_session_taints FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.untrusted_session_taints TO authenticated;
GRANT ALL ON public.untrusted_session_taints TO service_role;

DROP POLICY IF EXISTS untrusted_session_taints_owner_select ON public.untrusted_session_taints;
CREATE POLICY untrusted_session_taints_owner_select
  ON public.untrusted_session_taints
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

-- 8. Service-role-only vault RPC: external_secret
-- Ciphertext is sealed/opened in Edge Functions using AES-GCM with per-user/record AAD.
CREATE OR REPLACE FUNCTION public.external_secret(
  p_action text,
  p_user uuid,
  p_id uuid,
  p_metadata jsonb DEFAULT NULL,
  p_secret text DEFAULT NULL,
  p_version bigint DEFAULT NULL,
  p_lease uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  c public.external_connections;
  s private.external_credentials;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF p_user IS NULL OR p_id IS NULL THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('external:' || p_id::text, 0));

  SELECT * INTO c FROM public.external_connections WHERE id = p_id FOR UPDATE;
  IF FOUND AND c.user_id <> p_user THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  SELECT * INTO s FROM private.external_credentials WHERE connection_id = p_id FOR UPDATE;

  IF p_action = 'get' THEN
    IF c.id IS NULL THEN
      RETURN NULL;
    END IF;
  ELSIF p_action = 'save' THEN
    IF c.id IS NOT NULL AND (p_version IS NULL OR s.version IS NULL OR p_version IS DISTINCT FROM s.version) THEN
      RAISE EXCEPTION 'Connection changed';
    END IF;
    IF c.id IS NULL AND coalesce(p_version, 0) <> 0 THEN
      RAISE EXCEPTION 'Connection changed';
    END IF;
    IF p_secret IS NULL OR length(p_secret) = 0 THEN
      RAISE EXCEPTION 'Missing credential';
    END IF;
    IF p_lease IS NOT NULL AND (s.lease_id IS DISTINCT FROM p_lease OR s.lease_until IS NULL OR s.lease_until <= now()) THEN
      RAISE EXCEPTION 'Refresh lease expired';
    END IF;
    IF c.id IS NOT NULL AND c.provider IS DISTINCT FROM (p_metadata->>'provider') THEN
      RAISE EXCEPTION 'Provider changed';
    END IF;

    INSERT INTO public.external_connections (
      id,
      user_id,
      provider,
      label,
      account_id,
      account_handle,
      workspace_id,
      status,
      granted_scopes,
      metadata,
      expires_at,
      last_error
    )
    VALUES (
      p_id,
      p_user,
      p_metadata->>'provider',
      coalesce(nullif(p_metadata->>'label', ''), p_metadata->>'provider'),
      p_metadata->>'account_id',
      p_metadata->>'account_handle',
      p_metadata->>'workspace_id',
      coalesce(nullif(p_metadata->>'status', ''), 'connected'),
      ARRAY(SELECT jsonb_array_elements_text(coalesce(p_metadata->'granted_scopes', '[]'::jsonb))),
      coalesce(p_metadata->'metadata', '{}'::jsonb),
      nullif(p_metadata->>'expires_at', '')::timestamptz,
      p_metadata->>'last_error'
    )
    ON CONFLICT (id) DO UPDATE SET
      label = EXCLUDED.label,
      account_id = EXCLUDED.account_id,
      account_handle = EXCLUDED.account_handle,
      workspace_id = EXCLUDED.workspace_id,
      status = EXCLUDED.status,
      granted_scopes = EXCLUDED.granted_scopes,
      metadata = EXCLUDED.metadata,
      expires_at = EXCLUDED.expires_at,
      last_error = EXCLUDED.last_error,
      updated_at = now();

    INSERT INTO private.external_credentials (connection_id, encrypted_secret, version, updated_at)
    VALUES (p_id, p_secret, 1, now())
    ON CONFLICT (connection_id) DO UPDATE SET
      encrypted_secret = EXCLUDED.encrypted_secret,
      version = external_credentials.version + 1,
      lease_id = NULL,
      lease_until = NULL,
      updated_at = now();
  ELSIF p_action = 'lease' THEN
    IF p_lease IS NULL OR c.status IS DISTINCT FROM 'connected' OR s.encrypted_secret IS NULL OR s.version IS DISTINCT FROM p_version THEN
      RETURN NULL;
    END IF;
    IF s.lease_until > now() THEN
      RETURN NULL;
    END IF;
    UPDATE private.external_credentials
      SET lease_id = p_lease, lease_until = now() + interval '45 seconds', updated_at = now()
      WHERE connection_id = p_id;
  ELSIF p_action = 'disconnect' THEN
    IF c.id IS NULL THEN
      RETURN NULL;
    END IF;
    UPDATE public.external_connections
      SET status = 'disabled', expires_at = NULL, granted_scopes = '{}', last_error = NULL, updated_at = now()
      WHERE id = p_id;
    UPDATE private.external_credentials
      SET encrypted_secret = NULL, version = version + 1, lease_id = NULL, lease_until = NULL, updated_at = now()
      WHERE connection_id = p_id;
  ELSIF p_action = 'invalidate' THEN
    IF c.id IS NULL OR s.version IS DISTINCT FROM p_version THEN
      RETURN NULL;
    END IF;
    UPDATE public.external_connections
      SET status = 'needs_reconnect', last_error = coalesce(p_metadata->>'last_error', last_error), updated_at = now()
      WHERE id = p_id;
    UPDATE private.external_credentials
      SET lease_id = NULL, lease_until = NULL, updated_at = now()
      WHERE connection_id = p_id;
  ELSE
    RAISE EXCEPTION 'Unknown external vault action';
  END IF;

  SELECT * INTO c FROM public.external_connections WHERE id = p_id;
  SELECT * INTO s FROM private.external_credentials WHERE connection_id = p_id;
  RETURN jsonb_build_object(
    'connection', to_jsonb(c),
    'encrypted_secret', s.encrypted_secret,
    'version', s.version,
    'lease_id', s.lease_id,
    'lease_until', s.lease_until
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.external_secret(text, uuid, uuid, jsonb, text, bigint, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.external_secret(text, uuid, uuid, jsonb, text, bigint, uuid) TO service_role;

-- 9. Service-role-only OAuth state RPC: external_oauth_state
CREATE OR REPLACE FUNCTION public.external_oauth_state(
  p_action text,
  p_state_hash text DEFAULT NULL,
  p_user uuid DEFAULT NULL,
  p_provider text DEFAULT NULL,
  p_ticket_hash text DEFAULT NULL,
  p_binding_hash text DEFAULT NULL,
  p_pkce_challenge text DEFAULT NULL,
  p_payload text DEFAULT NULL,
  p_expires timestamptz DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  t private.external_oauth_states;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  DELETE FROM private.external_oauth_states WHERE expires_at <= now();

  IF p_action = 'create' THEN
    IF p_expires IS NULL OR p_expires <= now() OR p_expires > now() + interval '15 minutes' THEN
      RAISE EXCEPTION 'Invalid expiry';
    END IF;
    INSERT INTO private.external_oauth_states (
      state_hash,
      user_id,
      provider,
      ticket_hash,
      binding_hash,
      pkce_code_challenge,
      encrypted_payload,
      expires_at
    )
    VALUES (
      p_state_hash,
      p_user,
      p_provider,
      p_ticket_hash,
      NULL,
      p_pkce_challenge,
      p_payload,
      p_expires
    )
    RETURNING * INTO t;
  ELSIF p_action = 'bind' THEN
    IF p_ticket_hash IS NULL OR length(p_ticket_hash) = 0 OR p_binding_hash IS NULL OR length(p_binding_hash) = 0 THEN
      RAISE EXCEPTION 'Missing OAuth binding';
    END IF;
    UPDATE private.external_oauth_states
      SET ticket_hash = NULL, binding_hash = p_binding_hash
      WHERE ticket_hash = p_ticket_hash AND expires_at > now()
      RETURNING * INTO t;
  ELSIF p_action = 'consume' THEN
    IF p_state_hash IS NULL OR length(p_state_hash) = 0 OR p_binding_hash IS NULL OR length(p_binding_hash) = 0 THEN
      RETURN NULL;
    END IF;
    DELETE FROM private.external_oauth_states
      WHERE state_hash = p_state_hash
        AND binding_hash = p_binding_hash
        AND binding_hash IS NOT NULL
        AND expires_at > now()
      RETURNING * INTO t;
  ELSIF p_action = 'finish' THEN
    DELETE FROM private.external_oauth_states
      WHERE ticket_hash = p_ticket_hash
        AND user_id = p_user
        AND binding_hash IS NULL
        AND expires_at > now()
      RETURNING * INTO t;
  ELSE
    RAISE EXCEPTION 'Unknown external OAuth action';
  END IF;

  IF t.state_hash IS NULL THEN
    RETURN NULL;
  END IF;

  RETURN to_jsonb(t) - 'ticket_hash' - 'binding_hash';
END;
$$;

REVOKE EXECUTE ON FUNCTION public.external_oauth_state(text, text, uuid, text, text, text, text, text, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.external_oauth_state(text, text, uuid, text, text, text, text, text, timestamptz) TO service_role;
