-- Wave 2 — Team E: More Everyday Messaging Bridges (Telegram, Discord, Slack, WhatsApp)
--
-- Strict invariants:
-- 1. 100% additive new tables; zero alterations to existing PORTABLE_TABLES.
-- 2. All bot tokens / channel secrets live exclusively in `private.messaging_channel_credentials`
--    as AES-GCM ciphertext sealed via Wave 0 `ExternalVaultCipher` (zero anon/authenticated grants).
-- 3. `public.messaging_pair_codes` stores SHA-256 hashes ONLY (never raw codes);
--    authenticated users may SELECT non-sensitive metadata for their own codes only
--    (never `code_hash`), while all writes are service_role-only.
-- 4. `public.messaging_event_receipts` is strictly service-role-only for idempotent dedup.
-- 5. Every SECURITY DEFINER function uses `SET search_path = public, pg_temp` and includes
--    same-file `REVOKE EXECUTE ... FROM PUBLIC, anon, authenticated; GRANT EXECUTE ... TO service_role;`.

-- 1. Private schema guard
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA private TO service_role;

-- 2. Self-contained updated_at trigger helper (invoker rights, pinned search_path)
CREATE OR REPLACE FUNCTION public.messaging_touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- 3. Messaging channel links (owner SELECT RLS only; all writes via service_role)
CREATE TABLE IF NOT EXISTS public.messaging_channel_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
  agent_id text NOT NULL DEFAULT 'luca' CHECK (length(agent_id) BETWEEN 1 AND 128),
  platform text NOT NULL CHECK (platform IN ('telegram', 'discord', 'slack', 'whatsapp')),
  external_account_id text NOT NULL CHECK (length(external_account_id) BETWEEN 1 AND 256),
  external_workspace_id text CHECK (external_workspace_id IS NULL OR length(external_workspace_id) <= 256),
  external_channel_id text CHECK (external_channel_id IS NULL OR length(external_channel_id) <= 256),
  external_username text CHECK (external_username IS NULL OR length(external_username) <= 256),
  status text NOT NULL DEFAULT 'pending_pair'
    CHECK (status IN ('pending_pair', 'active', 'paused', 'revoked')),
  dm_only boolean NOT NULL DEFAULT true,
  allow_group_mentions boolean NOT NULL DEFAULT false,
  proactive_delivery_enabled boolean NOT NULL DEFAULT false,
  quiet_hours_respected boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS messaging_channel_links_platform_account_channel_uidx
  ON public.messaging_channel_links (platform, external_account_id, COALESCE(external_channel_id, ''));

CREATE INDEX IF NOT EXISTS messaging_channel_links_user_platform_status_idx
  ON public.messaging_channel_links (user_id, platform, status);

CREATE INDEX IF NOT EXISTS messaging_channel_links_user_agent_idx
  ON public.messaging_channel_links (user_id, agent_id);

DROP TRIGGER IF EXISTS messaging_channel_links_touch_updated_at ON public.messaging_channel_links;
CREATE TRIGGER messaging_channel_links_touch_updated_at
  BEFORE UPDATE ON public.messaging_channel_links
  FOR EACH ROW
  EXECUTE FUNCTION public.messaging_touch_updated_at();

ALTER TABLE public.messaging_channel_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.messaging_channel_links FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.messaging_channel_links TO authenticated;
GRANT ALL ON public.messaging_channel_links TO service_role;

DROP POLICY IF EXISTS messaging_channel_links_owner_select ON public.messaging_channel_links;
CREATE POLICY messaging_channel_links_owner_select
  ON public.messaging_channel_links
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

-- 4. Private encrypted channel credentials (zero anon/authenticated grants)
CREATE TABLE IF NOT EXISTS private.messaging_channel_credentials (
  link_id uuid PRIMARY KEY REFERENCES public.messaging_channel_links(id) ON DELETE CASCADE,
  encrypted_secret text NOT NULL CHECK (length(encrypted_secret) BETWEEN 1 AND 131072),
  version bigint NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now()
);

REVOKE ALL ON private.messaging_channel_credentials FROM PUBLIC, anon, authenticated;
GRANT ALL ON private.messaging_channel_credentials TO service_role;

-- 5. Single-use high-entropy pairing codes (SHA-256 hash stored only; 15-min TTL)
CREATE TABLE IF NOT EXISTS public.messaging_pair_codes (
  code_hash text PRIMARY KEY CHECK (code_hash ~ '^[0-9a-f]{64}$'),
  user_id uuid NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
  agent_id text NOT NULL DEFAULT 'luca' CHECK (length(agent_id) BETWEEN 1 AND 128),
  platform text NOT NULL CHECK (platform IN ('telegram', 'discord', 'slack', 'whatsapp')),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS messaging_pair_codes_user_platform_idx
  ON public.messaging_pair_codes (user_id, platform, created_at DESC);

CREATE INDEX IF NOT EXISTS messaging_pair_codes_expires_idx
  ON public.messaging_pair_codes (expires_at);

ALTER TABLE public.messaging_pair_codes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.messaging_pair_codes FROM PUBLIC, anon, authenticated;
-- Owner SELECT on non-sensitive metadata ONLY (explicitly excludes code_hash)
GRANT SELECT (user_id, agent_id, platform, expires_at, consumed_at, created_at)
  ON public.messaging_pair_codes TO authenticated;
GRANT ALL ON public.messaging_pair_codes TO service_role;

DROP POLICY IF EXISTS messaging_pair_codes_owner_select ON public.messaging_pair_codes;
CREATE POLICY messaging_pair_codes_owner_select
  ON public.messaging_pair_codes
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

-- 6. Idempotent webhook event deduplication receipts (strictly service_role only)
CREATE TABLE IF NOT EXISTS public.messaging_event_receipts (
  platform text NOT NULL CHECK (platform IN ('telegram', 'discord', 'slack', 'whatsapp')),
  external_event_id text NOT NULL CHECK (length(external_event_id) BETWEEN 1 AND 256),
  received_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (platform, external_event_id)
);

CREATE INDEX IF NOT EXISTS messaging_event_receipts_received_at_idx
  ON public.messaging_event_receipts (received_at DESC);

ALTER TABLE public.messaging_event_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.messaging_event_receipts FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.messaging_event_receipts TO service_role;

-- 7. External thread <-> Polyphonic thread bindings
CREATE TABLE IF NOT EXISTS public.messaging_thread_bindings (
  link_id uuid NOT NULL REFERENCES public.messaging_channel_links(id) ON DELETE CASCADE,
  external_thread_id text NOT NULL CHECK (length(external_thread_id) BETWEEN 1 AND 256),
  thread_id uuid NOT NULL REFERENCES public.threads(id) ON DELETE CASCADE,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (link_id, external_thread_id)
);

CREATE INDEX IF NOT EXISTS messaging_thread_bindings_thread_id_idx
  ON public.messaging_thread_bindings (thread_id);

DROP TRIGGER IF EXISTS messaging_thread_bindings_touch_updated_at ON public.messaging_thread_bindings;
CREATE TRIGGER messaging_thread_bindings_touch_updated_at
  BEFORE UPDATE ON public.messaging_thread_bindings
  FOR EACH ROW
  EXECUTE FUNCTION public.messaging_touch_updated_at();

CREATE OR REPLACE FUNCTION public.guard_messaging_thread_binding_owner()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_link_user uuid;
  v_thread_user uuid;
BEGIN
  SELECT user_id INTO v_link_user
  FROM public.messaging_channel_links
  WHERE id = NEW.link_id;

  SELECT user_id INTO v_thread_user
  FROM public.threads
  WHERE id = NEW.thread_id;

  IF v_link_user IS NULL OR v_thread_user IS NULL OR v_link_user <> v_thread_user THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS messaging_thread_bindings_guard_owner ON public.messaging_thread_bindings;
CREATE TRIGGER messaging_thread_bindings_guard_owner
  BEFORE INSERT OR UPDATE OF link_id, thread_id
  ON public.messaging_thread_bindings
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_messaging_thread_binding_owner();

ALTER TABLE public.messaging_thread_bindings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.messaging_thread_bindings FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.messaging_thread_bindings TO authenticated;
GRANT ALL ON public.messaging_thread_bindings TO service_role;

DROP POLICY IF EXISTS messaging_thread_bindings_owner_select ON public.messaging_thread_bindings;
CREATE POLICY messaging_thread_bindings_owner_select
  ON public.messaging_thread_bindings
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.messaging_channel_links l
      WHERE l.id = link_id
        AND l.user_id = auth.uid()
    )
  );

-- 8. Service-role-only RPC for encrypted channel credentials (AES-GCM ciphertext sealed in Edge Functions)
CREATE OR REPLACE FUNCTION public.messaging_channel_credential(
  p_action text,
  p_user uuid,
  p_link_id uuid,
  p_secret text DEFAULT NULL,
  p_version bigint DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_link public.messaging_channel_links;
  v_cred private.messaging_channel_credentials;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF p_user IS NULL OR p_link_id IS NULL THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('msg_cred:' || p_link_id::text, 0));

  SELECT * INTO v_link
  FROM public.messaging_channel_links
  WHERE id = p_link_id
  FOR UPDATE;

  IF NOT FOUND OR v_link.user_id <> p_user THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  SELECT * INTO v_cred
  FROM private.messaging_channel_credentials
  WHERE link_id = p_link_id
  FOR UPDATE;

  IF p_action = 'get' THEN
    IF v_cred.link_id IS NULL THEN
      RETURN NULL;
    END IF;
  ELSIF p_action = 'save' THEN
    IF p_secret IS NULL OR length(p_secret) = 0 THEN
      RAISE EXCEPTION 'Missing credential';
    END IF;
    IF v_cred.link_id IS NOT NULL AND p_version IS NOT NULL AND p_version IS DISTINCT FROM v_cred.version THEN
      RAISE EXCEPTION 'Credential changed';
    END IF;

    INSERT INTO private.messaging_channel_credentials (link_id, encrypted_secret, version, updated_at)
    VALUES (p_link_id, p_secret, 1, now())
    ON CONFLICT (link_id) DO UPDATE SET
      encrypted_secret = EXCLUDED.encrypted_secret,
      version = messaging_channel_credentials.version + 1,
      updated_at = now();
  ELSIF p_action = 'delete' THEN
    DELETE FROM private.messaging_channel_credentials
    WHERE link_id = p_link_id;
    RETURN jsonb_build_object('deleted', true, 'link_id', p_link_id);
  ELSE
    RAISE EXCEPTION 'Unknown messaging credential action';
  END IF;

  SELECT * INTO v_cred
  FROM private.messaging_channel_credentials
  WHERE link_id = p_link_id;

  IF v_cred.link_id IS NULL THEN
    RETURN NULL;
  END IF;

  RETURN jsonb_build_object(
    'link_id', v_cred.link_id,
    'user_id', v_link.user_id,
    'encrypted_secret', v_cred.encrypted_secret,
    'version', v_cred.version,
    'updated_at', v_cred.updated_at
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.messaging_channel_credential(text, uuid, uuid, text, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.messaging_channel_credential(text, uuid, uuid, text, bigint) TO service_role;

-- 9. Service-role-only atomic pairing consumption RPC (prevents race/replay & cross-user hijack)
CREATE OR REPLACE FUNCTION public.messaging_consume_pair_code(
  p_code_hash text,
  p_platform text,
  p_external_account_id text,
  p_external_workspace_id text DEFAULT NULL,
  p_external_channel_id text DEFAULT NULL,
  p_external_username text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_code public.messaging_pair_codes;
  v_existing public.messaging_channel_links;
  v_link public.messaging_channel_links;
  v_norm_channel text := NULLIF(btrim(COALESCE(p_external_channel_id, '')), '');
  v_norm_workspace text := NULLIF(btrim(COALESCE(p_external_workspace_id, '')), '');
  v_norm_username text := NULLIF(btrim(COALESCE(p_external_username, '')), '');
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF p_code_hash IS NULL OR p_code_hash !~ '^[0-9a-f]{64}$' THEN
    RETURN NULL;
  END IF;
  IF p_platform IS NULL OR p_platform NOT IN ('telegram', 'discord', 'slack', 'whatsapp') THEN
    RETURN NULL;
  END IF;
  IF p_external_account_id IS NULL OR length(btrim(p_external_account_id)) = 0 THEN
    RETURN NULL;
  END IF;

  PERFORM pg_advisory_xact_lock(
    hashtextextended('msg_pair:' || p_platform || ':' || btrim(p_external_account_id) || ':' || COALESCE(v_norm_channel, ''), 0)
  );

  -- Check whether this external account+channel is already actively owned by a different user
  SELECT * INTO v_existing
  FROM public.messaging_channel_links
  WHERE platform = p_platform
    AND external_account_id = btrim(p_external_account_id)
    AND COALESCE(external_channel_id, '') = COALESCE(v_norm_channel, '')
  FOR UPDATE;

  -- Atomically claim single-use, unexpired code matching platform
  UPDATE public.messaging_pair_codes
  SET consumed_at = now()
  WHERE code_hash = p_code_hash
    AND platform = p_platform
    AND consumed_at IS NULL
    AND expires_at > now()
  RETURNING * INTO v_code;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  IF v_existing.id IS NOT NULL THEN
    IF v_existing.user_id <> v_code.user_id AND v_existing.status IN ('active', 'paused') THEN
      RAISE EXCEPTION 'External channel already linked to another account';
    END IF;

    IF v_existing.user_id <> v_code.user_id OR v_existing.status = 'revoked' THEN
      DELETE FROM private.messaging_channel_credentials WHERE link_id = v_existing.id;
    END IF;

    IF v_existing.user_id <> v_code.user_id
       OR v_existing.status = 'revoked'
       OR v_existing.agent_id IS DISTINCT FROM v_code.agent_id THEN
      DELETE FROM public.messaging_thread_bindings WHERE link_id = v_existing.id;
    END IF;

    UPDATE public.messaging_channel_links
    SET user_id = v_code.user_id,
        agent_id = v_code.agent_id,
        external_workspace_id = COALESCE(v_norm_workspace, external_workspace_id),
        external_username = COALESCE(v_norm_username, external_username),
        status = 'active',
        dm_only = CASE WHEN v_existing.user_id <> v_code.user_id OR v_existing.status = 'revoked' THEN true ELSE dm_only END,
        allow_group_mentions = CASE WHEN v_existing.user_id <> v_code.user_id OR v_existing.status = 'revoked' THEN false ELSE allow_group_mentions END,
        proactive_delivery_enabled = CASE WHEN v_existing.user_id <> v_code.user_id OR v_existing.status = 'revoked' THEN false ELSE proactive_delivery_enabled END,
        quiet_hours_respected = CASE WHEN v_existing.user_id <> v_code.user_id OR v_existing.status = 'revoked' THEN true ELSE quiet_hours_respected END,
        updated_at = now()
    WHERE id = v_existing.id
    RETURNING * INTO v_link;
  ELSE
    INSERT INTO public.messaging_channel_links (
      user_id,
      agent_id,
      platform,
      external_account_id,
      external_workspace_id,
      external_channel_id,
      external_username,
      status
    )
    VALUES (
      v_code.user_id,
      v_code.agent_id,
      p_platform,
      btrim(p_external_account_id),
      v_norm_workspace,
      v_norm_channel,
      v_norm_username,
      'active'
    )
    RETURNING * INTO v_link;
  END IF;

  RETURN to_jsonb(v_link);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.messaging_consume_pair_code(text, text, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.messaging_consume_pair_code(text, text, text, text, text, text) TO service_role;
