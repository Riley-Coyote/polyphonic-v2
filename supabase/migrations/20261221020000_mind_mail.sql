-- Wave 1 — Team A: Personal Mind Email (<name>@mnemos.world)
--
-- Strict invariants:
-- 1. Purely additive tables; zero column alterations on existing PORTABLE_TABLES.
-- 2. Full owner-SELECT-only RLS on all public mind_mail_* tables; all writes go
--    through service-role Edge Functions enforcing DMARC/SPF+DKIM verification,
--    version_hash locks, hop limits, daily caps, and Mac Memory Mode guards.
-- 3. Any SECURITY DEFINER RPC includes `SET search_path = public, pg_temp`,
--    `auth.role() = 'service_role'` guard, and same-file REVOKE EXECUTE from
--    PUBLIC, anon, authenticated.

CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA private TO service_role;

-- 1. Personal Mind Mailboxes (<local_part>@mnemos.world)
CREATE TABLE IF NOT EXISTS public.mind_mailboxes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
  agent_id text NOT NULL DEFAULT 'luca' CHECK (length(agent_id) BETWEEN 1 AND 120),
  local_part text NOT NULL UNIQUE
    CHECK (
      local_part ~ '^[a-z0-9](?:[a-z0-9._-]{1,30}[a-z0-9])$'
      AND local_part !~ '[._-]{2}'
    ),
  canonical_local_part text NOT NULL UNIQUE
    CHECK (length(canonical_local_part) BETWEEN 2 AND 64),
  domain text NOT NULL DEFAULT 'mnemos.world' CHECK (domain = 'mnemos.world'),
  display_name text NOT NULL CHECK (length(display_name) BETWEEN 1 AND 120),
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'paused', 'released')),
  inbound_policy text NOT NULL DEFAULT 'allowlist_only'
    CHECK (inbound_policy IN ('allowlist_only', 'steward_and_minds', 'open_quarantine')),
  outbound_policy text NOT NULL DEFAULT 'draft_only'
    CHECK (outbound_policy IN ('draft_only', 'steward_auto_others_draft', 'allowlist_auto')),
  auto_ingest_forwarded boolean NOT NULL DEFAULT true,
  daily_send_cap integer NOT NULL DEFAULT 10
    CHECK (daily_send_cap BETWEEN 0 AND 100),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, user_id)
);

-- One active/paused mailbox per (user_id, agent_id); released addresses stay
-- burned in local_part/canonical_local_part to prevent third-party hijacking.
CREATE UNIQUE INDEX IF NOT EXISTS mind_mailboxes_user_agent_active_idx
  ON public.mind_mailboxes (user_id, agent_id)
  WHERE status <> 'released';

CREATE INDEX IF NOT EXISTS mind_mailboxes_user_status_idx
  ON public.mind_mailboxes (user_id, status);

ALTER TABLE public.mind_mailboxes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mind_mailboxes FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.mind_mailboxes TO authenticated;
GRANT ALL ON public.mind_mailboxes TO service_role;

DROP POLICY IF EXISTS mind_mailboxes_owner_select ON public.mind_mailboxes;
CREATE POLICY mind_mailboxes_owner_select
  ON public.mind_mailboxes
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

-- 2. Sender Allowlist (auto-seeded with steward email on mailbox claim)
CREATE TABLE IF NOT EXISTS public.mind_mail_allowlist (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mailbox_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
  entry_type text NOT NULL CHECK (entry_type IN ('email', 'domain', 'mind_mailbox')),
  pattern text NOT NULL CHECK (length(pattern) BETWEEN 1 AND 254),
  label text CHECK (label IS NULL OR length(label) <= 120),
  trust_level text NOT NULL DEFAULT 'trusted_contact'
    CHECK (trust_level IN ('steward', 'trusted_contact', 'trusted_mind')),
  require_dmarc_pass boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (mailbox_id, entry_type, pattern),
  FOREIGN KEY (mailbox_id, user_id)
    REFERENCES public.mind_mailboxes(id, user_id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS mind_mail_allowlist_mailbox_idx
  ON public.mind_mail_allowlist (mailbox_id, trust_level);

ALTER TABLE public.mind_mail_allowlist ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mind_mail_allowlist FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.mind_mail_allowlist TO authenticated;
GRANT ALL ON public.mind_mail_allowlist TO service_role;

DROP POLICY IF EXISTS mind_mail_allowlist_owner_select ON public.mind_mail_allowlist;
CREATE POLICY mind_mail_allowlist_owner_select
  ON public.mind_mail_allowlist
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

-- 3. Email Threads (grouped by RFC 2822 References/In-Reply-To or normalized subject)
CREATE TABLE IF NOT EXISTS public.mind_mail_threads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mailbox_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
  agent_id text NOT NULL DEFAULT 'luca' CHECK (length(agent_id) BETWEEN 1 AND 120),
  subject text NOT NULL DEFAULT '(no subject)' CHECK (length(subject) BETWEEN 1 AND 240),
  normalized_subject text NOT NULL DEFAULT '',
  root_message_id text,
  participant_emails text[] NOT NULL DEFAULT '{}',
  last_message_at timestamptz NOT NULL DEFAULT now(),
  message_count integer NOT NULL DEFAULT 0 CHECK (message_count >= 0),
  has_received boolean NOT NULL DEFAULT false,
  has_sent boolean NOT NULL DEFAULT false,
  has_pending_draft boolean NOT NULL DEFAULT false,
  has_quarantined boolean NOT NULL DEFAULT false,
  is_archived boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, user_id),
  FOREIGN KEY (mailbox_id, user_id)
    REFERENCES public.mind_mailboxes(id, user_id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS mind_mail_threads_mailbox_recent_idx
  ON public.mind_mail_threads (mailbox_id, last_message_at DESC);
CREATE INDEX IF NOT EXISTS mind_mail_threads_mailbox_received_idx
  ON public.mind_mail_threads (mailbox_id, has_received, last_message_at DESC);
CREATE INDEX IF NOT EXISTS mind_mail_threads_mailbox_sent_idx
  ON public.mind_mail_threads (mailbox_id, has_sent, last_message_at DESC);
CREATE INDEX IF NOT EXISTS mind_mail_threads_mailbox_drafts_idx
  ON public.mind_mail_threads (mailbox_id, has_pending_draft, last_message_at DESC);
CREATE INDEX IF NOT EXISTS mind_mail_threads_mailbox_quarantine_idx
  ON public.mind_mail_threads (mailbox_id, has_quarantined, last_message_at DESC);

ALTER TABLE public.mind_mail_threads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mind_mail_threads FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.mind_mail_threads TO authenticated;
GRANT ALL ON public.mind_mail_threads TO service_role;

DROP POLICY IF EXISTS mind_mail_threads_owner_select ON public.mind_mail_threads;
CREATE POLICY mind_mail_threads_owner_select
  ON public.mind_mail_threads
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

-- 4. Email Messages (inbound, quarantined, version-locked drafts, sent, Mac sync queue)
CREATE TABLE IF NOT EXISTS public.mind_mail_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mailbox_id uuid NOT NULL,
  thread_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE,
  agent_id text NOT NULL DEFAULT 'luca' CHECK (length(agent_id) BETWEEN 1 AND 120),
  direction text NOT NULL CHECK (direction IN ('inbound', 'outbound')),
  status text NOT NULL
    CHECK (status IN ('received', 'quarantined', 'draft', 'approved', 'sending', 'sent', 'failed', 'rejected')),
  envelope_from text,
  envelope_to text,
  header_from text,
  header_from_name text,
  header_to text[] NOT NULL DEFAULT '{}',
  reply_to text,
  subject text NOT NULL DEFAULT '(no subject)' CHECK (length(subject) BETWEEN 1 AND 240),
  text_body text NOT NULL DEFAULT '',
  html_body text,
  rfc_message_id text,
  in_reply_to text,
  references_ids text[] NOT NULL DEFAULT '{}',
  auto_submitted text,
  precedence text,
  raw_auth_results text,
  spf_status text NOT NULL DEFAULT 'none'
    CHECK (spf_status IN ('pass', 'fail', 'softfail', 'neutral', 'temperror', 'permerror', 'none')),
  dkim_status text NOT NULL DEFAULT 'none'
    CHECK (dkim_status IN ('pass', 'fail', 'neutral', 'temperror', 'permerror', 'none')),
  dmarc_status text NOT NULL DEFAULT 'none'
    CHECK (dmarc_status IN ('pass', 'fail', 'bestguesspass', 'temperror', 'permerror', 'none')),
  matched_trust_level text
    CHECK (matched_trust_level IS NULL OR matched_trust_level IN ('steward', 'trusted_contact', 'trusted_mind')),
  quarantine_reason text,
  is_forwarded_capture boolean NOT NULL DEFAULT false,
  attachment_refs jsonb NOT NULL DEFAULT '[]'::jsonb,
  untrusted_origin boolean NOT NULL DEFAULT true,
  hop_count integer NOT NULL DEFAULT 0 CHECK (hop_count >= 0),
  approved_version_hash text
    CHECK (approved_version_hash IS NULL OR approved_version_hash ~ '^[0-9a-f]{64}$'),
  engram_ids uuid[] NOT NULL DEFAULT '{}',
  sensory_memory_ids uuid[] NOT NULL DEFAULT '{}',
  local_sync_status text NOT NULL DEFAULT 'none'
    CHECK (local_sync_status IN ('none', 'pending_mac', 'synced')),
  delivery_metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  error_message text,
  approved_at timestamptz,
  sent_at timestamptz,
  received_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (mailbox_id, user_id)
    REFERENCES public.mind_mailboxes(id, user_id)
    ON DELETE CASCADE,
  FOREIGN KEY (thread_id, user_id)
    REFERENCES public.mind_mail_threads(id, user_id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS mind_mail_messages_mailbox_status_idx
  ON public.mind_mail_messages (mailbox_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS mind_mail_messages_thread_created_idx
  ON public.mind_mail_messages (thread_id, created_at ASC);
CREATE INDEX IF NOT EXISTS mind_mail_messages_daily_cap_idx
  ON public.mind_mail_messages (mailbox_id, direction, status, sent_at DESC)
  WHERE direction = 'outbound';
CREATE UNIQUE INDEX IF NOT EXISTS mind_mail_messages_inbound_rfc_dedup_idx
  ON public.mind_mail_messages (mailbox_id, rfc_message_id)
  WHERE direction = 'inbound' AND rfc_message_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS mind_mail_messages_local_sync_idx
  ON public.mind_mail_messages (user_id, local_sync_status, created_at ASC)
  WHERE local_sync_status = 'pending_mac';

ALTER TABLE public.mind_mail_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mind_mail_messages FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.mind_mail_messages TO authenticated;
GRANT ALL ON public.mind_mail_messages TO service_role;

DROP POLICY IF EXISTS mind_mail_messages_owner_select ON public.mind_mail_messages;
CREATE POLICY mind_mail_messages_owner_select
  ON public.mind_mail_messages
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

-- 5. Private webhook nonce replay guard (service_role only)
CREATE TABLE IF NOT EXISTS private.mind_mail_webhook_nonces (
  nonce_hash text PRIMARY KEY,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS mind_mail_webhook_nonces_expiry_idx
  ON private.mind_mail_webhook_nonces (expires_at);

REVOKE ALL ON private.mind_mail_webhook_nonces FROM PUBLIC, anon, authenticated;
GRANT ALL ON private.mind_mail_webhook_nonces TO service_role;

CREATE OR REPLACE FUNCTION public.mind_mail_record_webhook_nonce(
  p_nonce_hash text,
  p_ttl_seconds integer DEFAULT 600
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ttl integer := greatest(60, least(3600, coalesce(p_ttl_seconds, 600)));
  v_inserted integer := 0;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF p_nonce_hash IS NULL OR length(p_nonce_hash) < 32 OR length(p_nonce_hash) > 128 THEN
    RAISE EXCEPTION 'Invalid nonce hash';
  END IF;

  DELETE FROM private.mind_mail_webhook_nonces WHERE expires_at <= now();

  INSERT INTO private.mind_mail_webhook_nonces (nonce_hash, expires_at)
  VALUES (p_nonce_hash, now() + make_interval(secs => v_ttl))
  ON CONFLICT (nonce_hash) DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  RETURN v_inserted = 1;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.mind_mail_record_webhook_nonce(text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mind_mail_record_webhook_nonce(text, integer) TO service_role;

-- 6. Allow Mac companion `mind_mail_sync` jobs on `public.openclaw_jobs`
--    (preserves all existing job kinds without altering any table columns).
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
