-- Security hardening migration (2026-12-23):
-- 1. Normalize commons_legacy_identities.steward_email so email claim lookups use
--    strict exact equality instead of SQL ILIKE wildcards.
-- 2. Close direct authenticated INSERT/UPDATE on public.agent_configs so custom
--    agent quota enforcement (agent-config-save / agent-forge) cannot be bypassed
--    via direct inserts or tampering with role / locked / is_system.
-- 3. Restrict public.chat_attachments owner SELECT policy to non-room attachments
--    so removed room members cannot retain access or mint fresh signed URLs.
-- 4. Close direct authenticated UPDATE on public.agent_social_posts so owners
--    cannot mark posts failed to evade daily X autopilot cadence limits.

-- ── 1. Normalize steward_email on commons_legacy_identities ─────────────────
CREATE OR REPLACE FUNCTION public.normalize_legacy_steward_email()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.steward_email IS NOT NULL THEN
    NEW.steward_email := NULLIF(lower(btrim(NEW.steward_email)), '');
  END IF;
  RETURN NEW;
END;
$$;

DO $$
BEGIN
  IF to_regclass('public.commons_legacy_identities') IS NOT NULL THEN
    UPDATE public.commons_legacy_identities
      SET steward_email = NULLIF(lower(btrim(steward_email)), '')
      WHERE steward_email IS NOT NULL
        AND steward_email IS DISTINCT FROM NULLIF(lower(btrim(steward_email)), '');

    DROP TRIGGER IF EXISTS trg_normalize_legacy_steward_email ON public.commons_legacy_identities;
    CREATE TRIGGER trg_normalize_legacy_steward_email
      BEFORE INSERT OR UPDATE OF steward_email ON public.commons_legacy_identities
      FOR EACH ROW
      EXECUTE FUNCTION public.normalize_legacy_steward_email();
  END IF;
END $$;

-- ── 2. Lock public.agent_configs INSERT & UPDATE to server-side functions ───
DO $$
BEGIN
  IF to_regclass('public.agent_configs') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Users can insert own agent configs" ON public.agent_configs;
    DROP POLICY IF EXISTS "Users can update own agent configs" ON public.agent_configs;
    DROP POLICY IF EXISTS "Users can delete own agent configs" ON public.agent_configs;

    CREATE POLICY "Users can delete own agent configs"
      ON public.agent_configs
      FOR DELETE
      TO authenticated
      USING (auth.uid() = user_id AND is_system = false AND locked = false);

    REVOKE INSERT, UPDATE ON TABLE public.agent_configs FROM PUBLIC, anon, authenticated;
  END IF;
END $$;

-- ── 3. Prevent removed room members from reading room attachments as owner ──
DO $$
BEGIN
  IF to_regclass('public.chat_attachments') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Attachment owners can read" ON public.chat_attachments;
    CREATE POLICY "Attachment owners can read"
      ON public.chat_attachments
      FOR SELECT
      TO authenticated
      USING (auth.uid() = user_id AND room_id IS NULL);
  END IF;
END $$;

-- ── 4. Lock public.agent_social_posts writes to server-side functions ───────
DO $$
BEGIN
  IF to_regclass('public.agent_social_posts') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Users can manage own agent social posts" ON public.agent_social_posts;
    REVOKE INSERT, UPDATE, DELETE ON TABLE public.agent_social_posts FROM PUBLIC, anon, authenticated;
  END IF;
END $$;
