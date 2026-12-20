-- Wave 2 — Team H: Personal Capture Tokens & Lock-Screen Quick Capture
--
-- Strict invariants:
-- 1. Purely additive tables; zero column alterations on existing PORTABLE_TABLES.
-- 2. `public.personal_capture_tokens` stores SHA-256 `token_hash` only (never raw
--    tokens) and restricts `authenticated` SELECT via BOTH owner RLS AND explicit
--    column-level grants that exclude `token_hash`. All mutations go through
--    service-role Edge Functions (`capture-tokens-manage`, `quick-capture`).
-- 3. `public.quick_capture_items` grants owner SELECT only; mutations via service_role.
-- 4. Every SECURITY DEFINER function sets `search_path = public, pg_temp`, enforces
--    `auth.role() = 'service_role'`, and includes same-file REVOKE EXECUTE from
--    PUBLIC, anon, authenticated.

-- 1. Personal capture tokens for Apple Shortcuts / iPhone Action Button
CREATE TABLE IF NOT EXISTS public.personal_capture_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
  agent_id text NOT NULL DEFAULT 'luca' CHECK (length(agent_id) BETWEEN 1 AND 120),
  label text NOT NULL DEFAULT 'iPhone Action Button' CHECK (length(label) BETWEEN 1 AND 120),
  token_prefix text NOT NULL CHECK (length(token_prefix) BETWEEN 6 AND 32),
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  scopes text[] NOT NULL DEFAULT '{"capture:write","capture:media"}'
    CHECK (
      cardinality(scopes) >= 1
      AND scopes <@ ARRAY['capture:write', 'capture:media', 'capture:ask']::text[]
    ),
  allow_quick_ask boolean NOT NULL DEFAULT false,
  usage_count bigint NOT NULL DEFAULT 0 CHECK (usage_count >= 0),
  last_used_at timestamptz,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS personal_capture_tokens_user_active_idx
  ON public.personal_capture_tokens (user_id, created_at DESC)
  WHERE revoked_at IS NULL;

ALTER TABLE public.personal_capture_tokens ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.personal_capture_tokens FROM PUBLIC, anon, authenticated;
GRANT SELECT (
  id,
  user_id,
  agent_id,
  label,
  token_prefix,
  scopes,
  allow_quick_ask,
  usage_count,
  last_used_at,
  expires_at,
  revoked_at,
  created_at
) ON public.personal_capture_tokens TO authenticated;
GRANT ALL ON public.personal_capture_tokens TO service_role;

DROP POLICY IF EXISTS personal_capture_tokens_owner_select ON public.personal_capture_tokens;
CREATE POLICY personal_capture_tokens_owner_select
  ON public.personal_capture_tokens
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

-- 2. Quick capture items (text, URLs, Lock-Screen photos & voice memos, Mac sync queue)
CREATE TABLE IF NOT EXISTS public.quick_capture_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
  agent_id text NOT NULL DEFAULT 'luca' CHECK (length(agent_id) BETWEEN 1 AND 120),
  token_id uuid REFERENCES public.personal_capture_tokens(id) ON DELETE SET NULL,
  mode text NOT NULL DEFAULT 'capture' CHECK (mode IN ('capture', 'ask')),
  text_body text,
  source_url text,
  tags text[] NOT NULL DEFAULT '{}',
  attachment_id uuid REFERENCES public.chat_attachments(id) ON DELETE SET NULL,
  sensory_memory_id uuid,
  engram_id uuid,
  local_sync_status text NOT NULL DEFAULT 'none'
    CHECK (local_sync_status IN ('none', 'pending_mac', 'synced')),
  reply_text text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS quick_capture_items_user_created_idx
  ON public.quick_capture_items (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS quick_capture_items_token_created_idx
  ON public.quick_capture_items (token_id, created_at DESC)
  WHERE token_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS quick_capture_items_local_sync_idx
  ON public.quick_capture_items (user_id, local_sync_status, created_at ASC)
  WHERE local_sync_status = 'pending_mac';

ALTER TABLE public.quick_capture_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.quick_capture_items FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.quick_capture_items TO authenticated;
GRANT ALL ON public.quick_capture_items TO service_role;

DROP POLICY IF EXISTS quick_capture_items_owner_select ON public.quick_capture_items;
CREATE POLICY quick_capture_items_owner_select
  ON public.quick_capture_items
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

-- 3. Service-only atomic capture token verification + usage counter increment
CREATE OR REPLACE FUNCTION public.touch_personal_capture_token(
  p_token_hash text
)
RETURNS TABLE (
  id uuid,
  user_id uuid,
  agent_id text,
  label text,
  token_prefix text,
  scopes text[],
  allow_quick_ask boolean,
  usage_count bigint,
  expires_at timestamptz,
  revoked_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}$' THEN
    RETURN;
  END IF;

  RETURN QUERY
  UPDATE public.personal_capture_tokens t
     SET usage_count = t.usage_count + 1,
         last_used_at = now()
   WHERE t.token_hash = p_token_hash
     AND t.revoked_at IS NULL
     AND (t.expires_at IS NULL OR t.expires_at > now())
  RETURNING
    t.id,
    t.user_id,
    t.agent_id,
    t.label,
    t.token_prefix,
    t.scopes,
    t.allow_quick_ask,
    t.usage_count,
    t.expires_at,
    t.revoked_at;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.touch_personal_capture_token(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.touch_personal_capture_token(text) TO service_role;
