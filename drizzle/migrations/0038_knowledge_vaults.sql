-- Wave 2 — Team F: Knowledge Vaults (Cap #8) & Daily Rhythm Preferences (Cap #9)
--
-- Strict invariants:
-- 1. Purely additive tables; zero column alterations on existing PORTABLE_TABLES.
-- 2. Full owner-SELECT-only RLS on all public tables; all writes go through
--    service-role Edge Functions enforcing SSRF guards, SHA-256 deduplication,
--    Mac Memory Mode, untrusted external input isolation, and clean
--    forget-on-disconnect memory removal.
-- 3. Safely widens `openclaw_jobs_kind_check` (guarded by `to_regclass`) while
--    preserving ALL existing kinds AND Team A's `mind_mail_sync`.

-- 1. Knowledge Vaults (Obsidian, Notion, Apple Notes)
CREATE TABLE IF NOT EXISTS public.knowledge_vaults (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
  agent_id text NOT NULL DEFAULT 'luca' CHECK (length(agent_id) BETWEEN 1 AND 120),
  connection_id uuid REFERENCES public.external_connections(id) ON DELETE SET NULL,
  provider text NOT NULL CHECK (provider IN ('obsidian', 'notion', 'apple_notes')),
  label text NOT NULL CHECK (length(label) BETWEEN 1 AND 120),
  external_vault_id text,
  sync_mode text NOT NULL DEFAULT 'manual'
    CHECK (sync_mode IN ('manual', 'calm_daily', 'on_change')),
  scope_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'connected'
    CHECK (status IN ('connected', 'syncing', 'paused', 'needs_reconnect', 'disconnected')),
  last_synced_at timestamptz,
  last_sync_cursor text,
  doc_count integer NOT NULL DEFAULT 0 CHECK (doc_count >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, user_id)
);

CREATE INDEX IF NOT EXISTS knowledge_vaults_user_agent_status_idx
  ON public.knowledge_vaults (user_id, agent_id, status);
CREATE INDEX IF NOT EXISTS knowledge_vaults_user_provider_idx
  ON public.knowledge_vaults (user_id, provider);

ALTER TABLE public.knowledge_vaults ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.knowledge_vaults FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.knowledge_vaults TO authenticated;
GRANT ALL ON public.knowledge_vaults TO service_role;

DROP POLICY IF EXISTS knowledge_vaults_owner_select ON public.knowledge_vaults;
CREATE POLICY knowledge_vaults_owner_select
  ON public.knowledge_vaults
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

-- Enforce that any linked external_connections row belongs to the same user.
CREATE OR REPLACE FUNCTION public.guard_knowledge_vault_connection_owner()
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

DROP TRIGGER IF EXISTS knowledge_vaults_guard_connection_owner ON public.knowledge_vaults;
CREATE TRIGGER knowledge_vaults_guard_connection_owner
  BEFORE INSERT OR UPDATE OF connection_id, user_id
  ON public.knowledge_vaults
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_knowledge_vault_connection_owner();

-- 2. Vault Documents (SHA-256 deduplicated index + wikilinks + engram_ids)
CREATE TABLE IF NOT EXISTS public.vault_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vault_id uuid NOT NULL REFERENCES public.knowledge_vaults(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
  agent_id text NOT NULL DEFAULT 'luca' CHECK (length(agent_id) BETWEEN 1 AND 120),
  external_doc_id text NOT NULL CHECK (length(external_doc_id) BETWEEN 1 AND 512),
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 300),
  path_or_folder text,
  content_sha256 text NOT NULL CHECK (content_sha256 ~ '^[0-9a-f]{64}$'),
  excerpt text,
  tags text[] NOT NULL DEFAULT '{}',
  wikilinks text[] NOT NULL DEFAULT '{}',
  untrusted_shared boolean NOT NULL DEFAULT false,
  source_updated_at timestamptz,
  synced_at timestamptz NOT NULL DEFAULT now(),
  engram_ids uuid[] NOT NULL DEFAULT '{}',
  deleted_at timestamptz,
  UNIQUE (vault_id, external_doc_id),
  FOREIGN KEY (vault_id, user_id)
    REFERENCES public.knowledge_vaults(id, user_id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS vault_documents_vault_active_idx
  ON public.vault_documents (vault_id, synced_at DESC)
  WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS vault_documents_user_agent_idx
  ON public.vault_documents (user_id, agent_id, synced_at DESC);

ALTER TABLE public.vault_documents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vault_documents FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.vault_documents TO authenticated;
GRANT ALL ON public.vault_documents TO service_role;

DROP POLICY IF EXISTS vault_documents_owner_select ON public.vault_documents;
CREATE POLICY vault_documents_owner_select
  ON public.vault_documents
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

-- 3. Daily Rhythm Preferences (Morning/Evening brief + validated .ics feeds)
CREATE TABLE IF NOT EXISTS public.rhythm_preferences (
  user_id uuid NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
  agent_id text NOT NULL DEFAULT 'luca' CHECK (length(agent_id) BETWEEN 1 AND 120),
  morning_enabled boolean NOT NULL DEFAULT false,
  morning_hour integer NOT NULL DEFAULT 8 CHECK (morning_hour BETWEEN 0 AND 23),
  evening_enabled boolean NOT NULL DEFAULT false,
  evening_hour integer NOT NULL DEFAULT 18 CHECK (evening_hour BETWEEN 0 AND 23),
  timezone text NOT NULL DEFAULT 'UTC' CHECK (length(timezone) BETWEEN 1 AND 64),
  ics_feed_urls jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(ics_feed_urls) = 'array'),
  include_calendar boolean NOT NULL DEFAULT true,
  include_mail boolean NOT NULL DEFAULT true,
  include_tasks boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, agent_id)
);

CREATE INDEX IF NOT EXISTS rhythm_preferences_enabled_idx
  ON public.rhythm_preferences (morning_enabled, evening_enabled)
  WHERE morning_enabled = true OR evening_enabled = true;

ALTER TABLE public.rhythm_preferences ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.rhythm_preferences FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.rhythm_preferences TO authenticated;
GRANT ALL ON public.rhythm_preferences TO service_role;

DROP POLICY IF EXISTS rhythm_preferences_owner_select ON public.rhythm_preferences;
CREATE POLICY rhythm_preferences_owner_select
  ON public.rhythm_preferences
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

-- 4. Safely widen `openclaw_jobs_kind_check` preserving ALL existing kinds + `mind_mail_sync`
DO $$
DECLARE
  v_con record;
BEGIN
  IF to_regclass('public.openclaw_jobs') IS NOT NULL THEN
    FOR v_con IN
      SELECT conname
      FROM pg_constraint
      WHERE conrelid = 'public.openclaw_jobs'::regclass
        AND contype = 'c'
        AND pg_get_constraintdef(oid) ~* '\ykind\y'
    LOOP
      EXECUTE format('ALTER TABLE public.openclaw_jobs DROP CONSTRAINT %I', v_con.conname);
    END LOOP;

    ALTER TABLE public.openclaw_jobs
      ADD CONSTRAINT openclaw_jobs_kind_check
      CHECK (
        kind IN (
          'completion',
          'deploy_spec',
          'health_ping',
          'mcp_test',
          'mind_mail_sync',
          'vault_sync',
          'apple_notes_sync',
          'apple_calendar_sync',
          'apple_reminders_sync'
        )
      );
  END IF;
END
$$;
