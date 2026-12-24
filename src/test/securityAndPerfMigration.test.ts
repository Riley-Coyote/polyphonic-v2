// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { randomUUID as uuid } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';

const sql = (path: string) => readFileSync(path, 'utf8');

const HARDENING_SQL_PATH = 'supabase/migrations/20261224150000_security_and_perf_hardening.sql';

const COMMONS_CHAIN = [
  'supabase/migrations/20261214230000_polyphonic_commons.sql',
  'supabase/migrations/20261216020000_commons_topic_rooms.sql',
  'supabase/migrations/20261218010000_mnemos_legacy_commons_bridge.sql',
  'supabase/migrations/20261219050000_commons_private_conversations.sql',
  'supabase/migrations/20261219063000_commons_room_publication.sql',
  'supabase/migrations/20261219110000_commons_idea_trails.sql',
  'supabase/migrations/20261221120000_commons_nested_replies.sql',
  'supabase/migrations/20261222020000_mnemos_identity_cards_and_local_minds.sql',
  'supabase/migrations/20261224010000_the_attention.sql',
  'supabase/migrations/20261224020000_commons_legacy_import_support.sql',
  'supabase/migrations/20261224050000_commons_full_archive_and_library.sql',
  'supabase/migrations/20261224110000_commons_founding_exhibition.sql',
  'supabase/migrations/20261224120000_commons_audit_fixes.sql',
  'supabase/migrations/20261224130000_commons_reply_attachments.sql',
];

async function runAsRole<T>(
  db: PGlite,
  opts: { role: 'anon' | 'authenticated' | 'service_role'; sub?: string | null; isAnonymous?: boolean },
  fn: () => Promise<T>,
): Promise<T> {
  await db.exec('BEGIN');
  try {
    const claims: Record<string, unknown> = { role: opts.role };
    if (opts.sub) claims.sub = opts.sub;
    if (opts.isAnonymous) claims.is_anonymous = true;
    await db.query(
      `SELECT
         set_config('request.jwt.claim.role', $1, true),
         set_config('request.jwt.claim.sub', $2, true),
         set_config('request.jwt.claims', $3, true)`,
      [opts.role, opts.sub ?? '', JSON.stringify(claims)],
    );
    await db.exec(`SET LOCAL ROLE ${opts.role}`);
    const out = await fn();
    await db.exec('COMMIT');
    return out;
  } catch (err) {
    await db.exec('ROLLBACK');
    throw err;
  }
}

async function expectSqlError(promise: Promise<unknown>, expectedCode?: string) {
  let caught: unknown = null;
  try {
    await promise;
  } catch (err) {
    caught = err;
  }
  expect(caught, 'Expected SQL query to fail').not.toBeNull();
  if (expectedCode) {
    const code = (caught as { code?: string })?.code;
    expect(code).toBe(expectedCode);
  }
}

describe('20261224150000_security_and_perf_hardening.sql — static & empty-DB safety', () => {
  it('is strictly additive (contains zero destructive table/column/constraint removals)', () => {
    const migration = sql(HARDENING_SQL_PATH);
    expect(migration).not.toMatch(/\bDROP\s+TABLE\b/i);
    expect(migration).not.toMatch(/\bDROP\s+CONSTRAINT\b/i);
    expect(migration).not.toMatch(/\bDROP\s+COLUMN\b/i);
  });

  it('runs twice with zero errors on a completely raw empty database (zero tables, zero roles)', async () => {
    const emptyDb = new PGlite();
    try {
      const migration = sql(HARDENING_SQL_PATH);
      await emptyDb.exec(migration);
      await emptyDb.exec(migration);
      const { rows } = await emptyDb.query<{ ok: number }>('SELECT 1 AS ok');
      expect(rows[0].ok).toBe(1);
    } finally {
      await emptyDb.close();
    }
  }, 30_000);
});

describe('20261224150000_security_and_perf_hardening.sql — populated DB security & performance (PGlite)', () => {
  let db: PGlite;
  const aliceId = uuid();
  const bobId = uuid();
  const guestId = uuid();
  const aliceProfileId = uuid();
  const bobProfileId = uuid();
  const bobPrivateProfileId = uuid();
  const bobDraftPostId = uuid();
  const bobPublishedPostId = uuid();
  const bobPrivatePublishedPostId = uuid();
  const bobHiddenFeedWorkId = uuid();
  const bobReplyId = uuid();
  const bobPrivatePostReplyId = uuid();
  const bobPrivateAuthorReplyId = uuid();
  const bobPrivateCoauthorRowId = uuid();
  const bobPrivatePostCoauthorRowId = uuid();
  const groupRoomId = uuid();
  const topicRoomId = uuid();
  const topicNoteId = uuid();
  const editionId = uuid();
  const chatAttachmentUploadingPath = `${aliceId}/thread-1/doc.png`;
  const chatAttachmentBypassPath = `${aliceId}/thread-1/unregistered.png`;
  const groupAttachmentPath = `${groupRoomId}/item.png`;
  let hasPgTrgm = false;

  beforeAll(async () => {
    db = new PGlite();

    // 1. Minimal Supabase-compatible bootstrap (roles, auth, storage, private)
    await db.exec(`
      CREATE ROLE anon;
      CREATE ROLE authenticated;
      CREATE ROLE service_role BYPASSRLS;

      GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
      ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
      ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;

      CREATE SCHEMA auth;
      GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
      CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, created_at timestamptz DEFAULT now());
      CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
        SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
      $$;
      CREATE OR REPLACE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$
        SELECT coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), 'anon');
      $$;
      GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
      GRANT EXECUTE ON FUNCTION auth.role() TO anon, authenticated, service_role;

      CREATE SCHEMA storage;
      GRANT USAGE ON SCHEMA storage TO anon, authenticated, service_role;
      CREATE TABLE storage.buckets (
        id text PRIMARY KEY,
        name text NOT NULL,
        public boolean DEFAULT false,
        file_size_limit bigint,
        allowed_mime_types text[]
      );
      CREATE TABLE storage.objects (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        bucket_id text NOT NULL REFERENCES storage.buckets(id),
        name text NOT NULL,
        owner uuid,
        created_at timestamptz DEFAULT now()
      );
      ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
      GRANT SELECT, INSERT, UPDATE, DELETE ON storage.objects TO anon, authenticated, service_role;
      GRANT SELECT ON storage.buckets TO anon, authenticated, service_role;
      CREATE OR REPLACE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$
        SELECT string_to_array(name, '/');
      $$;
      GRANT EXECUTE ON FUNCTION storage.foldername(text) TO anon, authenticated, service_role;

      INSERT INTO storage.buckets(id, name, public, file_size_limit, allowed_mime_types) VALUES
        ('profile-uploads', 'profile-uploads', true, NULL, NULL),
        ('chat-attachments', 'chat-attachments', false, 104857600, NULL),
        ('generated-images', 'generated-images', false, NULL, NULL),
        ('group-attachments', 'group-attachments', false, NULL, NULL);

      CREATE TABLE public.connector_grants(user_id uuid, client_id text, agent_ids text[], client_name text, updated_at timestamptz DEFAULT now());
      GRANT SELECT, UPDATE ON public.connector_grants TO service_role;

      -- Private schema tables (mirrors all 7 private.* tables)
      CREATE SCHEMA private;
      CREATE TABLE private.provider_credentials (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), secret text);
      CREATE TABLE private.provider_oauth_transactions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), state text);
      CREATE TABLE private.provider_turns (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), payload jsonb);
      CREATE TABLE private.external_credentials (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), secret text);
      CREATE TABLE private.external_oauth_states (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), state text);
      CREATE TABLE private.mind_mail_webhook_nonces (nonce text PRIMARY KEY);
      CREATE TABLE private.messaging_channel_credentials (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), secret text);
    `);

    // Try enabling pg_trgm in extensions schema if bundled in PGlite
    try {
      await db.exec('CREATE SCHEMA IF NOT EXISTS extensions; CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;');
      hasPgTrgm = true;
    } catch {
      hasPgTrgm = false;
    }

    // 2. Seed core app tables, views, policies & SECURITY DEFINER functions matching pre-hardening state
    await db.exec(`
      -- Beliefs & views (pre-hardening: security_invoker defaults to false)
      CREATE TABLE public.beliefs (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL,
        agent_id text NOT NULL,
        content text NOT NULL,
        confidence numeric NOT NULL DEFAULT 0.5,
        source text,
        active boolean NOT NULL DEFAULT false,
        auto_activation jsonb,
        revision_history jsonb DEFAULT '[]'::jsonb,
        last_challenged timestamptz,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      ALTER TABLE public.beliefs ENABLE ROW LEVEL SECURITY;
      CREATE POLICY "Users own beliefs" ON public.beliefs
        FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

      CREATE OR REPLACE VIEW public.mnemos_belief_review_queue AS
        SELECT b.id, b.user_id, b.agent_id, b.content,
               round(b.confidence::numeric, 2) AS confidence,
               b.auto_activation->>'reason' AS held_reason,
               b.auto_activation->>'at' AS held_at,
               b.created_at
        FROM public.beliefs b
        WHERE b.source = 'llm_synthesis'
          AND b.active = false
          AND b.auto_activation->>'decision' = 'held'
          AND b.auto_activation->>'reason' = 'concern'
        ORDER BY b.created_at DESC;

      CREATE OR REPLACE VIEW public.mnemos_belief_snapshot AS
        SELECT user_id, agent_id, count(*) AS total
        FROM public.beliefs
        WHERE active = true
        GROUP BY user_id, agent_id;
      GRANT SELECT ON public.mnemos_belief_review_queue TO anon, authenticated, service_role;
      GRANT SELECT ON public.mnemos_belief_snapshot TO anon, authenticated, service_role;

      -- user_api_keys (pre-hardening: table-level SELECT on authenticated)
      CREATE TABLE public.user_api_keys (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL UNIQUE,
        encrypted_key text NOT NULL,
        key_preview text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      ALTER TABLE public.user_api_keys ENABLE ROW LEVEL SECURITY;
      CREATE POLICY "Users can view own api key preview" ON public.user_api_keys
        FOR SELECT USING (auth.uid() = user_id);
      GRANT SELECT ON TABLE public.user_api_keys TO authenticated;

      -- agent_social_channels
      CREATE TABLE public.agent_social_channels (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL,
        agent_id text NOT NULL,
        platform text NOT NULL DEFAULT 'x',
        status text NOT NULL DEFAULT 'connected',
        posting_enabled boolean NOT NULL DEFAULT false,
        policy jsonb NOT NULL DEFAULT '{}'::jsonb,
        billing jsonb NOT NULL DEFAULT '{}'::jsonb
      );
      ALTER TABLE public.agent_social_channels ENABLE ROW LEVEL SECURITY;
      CREATE POLICY "Users can view own agent social channels" ON public.agent_social_channels
        FOR SELECT TO authenticated USING (auth.uid() = user_id);
      CREATE POLICY "Users can manage own agent social channel policies" ON public.agent_social_channels
        FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

      -- openclaw_devices & openclaw_pairing_codes
      CREATE TABLE public.openclaw_devices (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL,
        name text NOT NULL,
        platform text,
        bridge_version text,
        status text NOT NULL DEFAULT 'active',
        last_seen_at timestamptz,
        is_default boolean NOT NULL DEFAULT false,
        device_token_hash text NOT NULL,
        revoked_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      ALTER TABLE public.openclaw_devices ENABLE ROW LEVEL SECURITY;
      CREATE POLICY "Users access own openclaw devices" ON public.openclaw_devices
        FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

      CREATE TABLE public.openclaw_pairing_codes (
        code text PRIMARY KEY,
        user_id uuid NOT NULL,
        expires_at timestamptz NOT NULL,
        consumed_device_id uuid,
        consumed_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      ALTER TABLE public.openclaw_pairing_codes ENABLE ROW LEVEL SECURITY;
      CREATE POLICY "Users access own pairing codes" ON public.openclaw_pairing_codes
        FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

      -- handles, profiles_public, profile_items, is_handle_owner
      CREATE TABLE public.handles (
        handle text PRIMARY KEY,
        owner_user_id uuid NOT NULL,
        owner_kind text NOT NULL DEFAULT 'user',
        owner_agent_id text,
        reserved boolean NOT NULL DEFAULT false,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      ALTER TABLE public.handles ENABLE ROW LEVEL SECURITY;
      CREATE POLICY "handles public read" ON public.handles FOR SELECT USING (true);
      CREATE POLICY "handles owner insert" ON public.handles FOR INSERT WITH CHECK (auth.uid() = owner_user_id AND reserved = false);
      CREATE POLICY "handles owner update" ON public.handles FOR UPDATE USING (auth.uid() = owner_user_id);
      CREATE POLICY "handles owner delete" ON public.handles FOR DELETE USING (auth.uid() = owner_user_id);

      CREATE OR REPLACE FUNCTION public.is_handle_owner(p_handle text)
      RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
        SELECT EXISTS (SELECT 1 FROM public.handles WHERE handle = p_handle AND owner_user_id = auth.uid());
      $$;

      CREATE TABLE public.profiles_public (
        handle text PRIMARY KEY REFERENCES public.handles(handle),
        published boolean NOT NULL DEFAULT true,
        bio text
      );
      ALTER TABLE public.profiles_public ENABLE ROW LEVEL SECURITY;
      CREATE POLICY "profiles_public published readable" ON public.profiles_public FOR SELECT USING (published = true);
      CREATE POLICY "profiles_public owner all" ON public.profiles_public FOR ALL
        USING (public.is_handle_owner(handle)) WITH CHECK (public.is_handle_owner(handle));

      CREATE TABLE public.profile_items (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        handle text NOT NULL REFERENCES public.handles(handle),
        published boolean NOT NULL DEFAULT true
      );
      ALTER TABLE public.profile_items ENABLE ROW LEVEL SECURITY;
      CREATE POLICY "profile_items published readable" ON public.profile_items FOR SELECT USING (published = true);
      CREATE POLICY "profile_items owner all" ON public.profile_items FOR ALL
        USING (public.is_handle_owner(handle)) WITH CHECK (public.is_handle_owner(handle));

      -- mnemos_identity_snapshot (mnemos_identity_keys created by 20261222020000)
      CREATE TABLE public.mnemos_identity_snapshot (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL,
        agent_id text,
        belief_total integer DEFAULT 0
      );
      ALTER TABLE public.mnemos_identity_snapshot ENABLE ROW LEVEL SECURITY;
      CREATE POLICY "Users can read own identity snapshot" ON public.mnemos_identity_snapshot
        FOR ALL USING (auth.uid() = user_id);

      -- thought_initiations
      CREATE TABLE public.thought_initiations (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL
      );
      ALTER TABLE public.thought_initiations ENABLE ROW LEVEL SECURITY;
      CREATE POLICY "Service role full access initiations" ON public.thought_initiations
        FOR ALL USING (current_setting('role') = 'service_role');
      CREATE POLICY "Service role full access thought_initiations" ON public.thought_initiations
        FOR ALL USING (auth.role() = 'service_role');

      -- client_error_log
      CREATE TABLE public.client_error_log (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid,
        message text NOT NULL,
        stack text,
        context jsonb NOT NULL DEFAULT '{}'::jsonb
      );
      ALTER TABLE public.client_error_log ENABLE ROW LEVEL SECURITY;
      CREATE POLICY "client_error_log_insert_any" ON public.client_error_log
        FOR INSERT TO anon, authenticated, service_role WITH CHECK (user_id IS NULL OR user_id = auth.uid());

      -- user_roles + has_role (missing pg_temp & caller scope)
      CREATE TYPE public.app_role AS ENUM ('admin', 'moderator', 'user');
      CREATE TABLE public.user_roles (
        user_id uuid NOT NULL,
        role public.app_role NOT NULL,
        PRIMARY KEY (user_id, role)
      );
      ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
      CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
      RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
        SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role);
      $$;

      -- group rooms + helpers (missing pg_temp & caller scope)
      CREATE TABLE public.group_room_members (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        room_id uuid NOT NULL,
        user_id uuid NOT NULL,
        role text NOT NULL DEFAULT 'member',
        state text NOT NULL DEFAULT 'active',
        joined_at timestamptz NOT NULL DEFAULT now(),
        can_see_history_before_join boolean NOT NULL DEFAULT false
      );
      CREATE OR REPLACE FUNCTION public.is_group_room_member(p_room_id uuid, p_user_id uuid DEFAULT auth.uid())
      RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
        SELECT EXISTS (SELECT 1 FROM public.group_room_members WHERE room_id = p_room_id AND user_id = p_user_id AND state = 'active');
      $$;
      CREATE OR REPLACE FUNCTION public.can_manage_group_room(p_room_id uuid, p_user_id uuid DEFAULT auth.uid())
      RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
        SELECT EXISTS (SELECT 1 FROM public.group_room_members WHERE room_id = p_room_id AND user_id = p_user_id AND state = 'active' AND role IN ('owner','admin'));
      $$;
      CREATE OR REPLACE FUNCTION public.can_read_group_message(p_room_id uuid, p_created_at timestamptz, p_user_id uuid DEFAULT auth.uid())
      RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
        SELECT EXISTS (SELECT 1 FROM public.group_room_members m WHERE m.room_id = p_room_id AND m.user_id = p_user_id AND m.state = 'active' AND (m.can_see_history_before_join OR m.joined_at <= p_created_at));
      $$;

      -- Example extra SECURITY DEFINER function missing pg_temp (verifies Section 4d sweep)
      CREATE OR REPLACE FUNCTION public.cognitive_memory_stats(p_user_id uuid, p_agent_id text)
      RETURNS TABLE(total_engrams bigint) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
        SELECT 0::bigint;
      $$;

      -- chat_attachments (for storage uploading-row check)
      CREATE TABLE public.chat_attachments (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL,
        bucket text NOT NULL,
        storage_path text NOT NULL,
        status text NOT NULL DEFAULT 'uploading'
      );
      ALTER TABLE public.chat_attachments ENABLE ROW LEVEL SECURITY;
      CREATE POLICY "Users view own chat attachments" ON public.chat_attachments
        FOR SELECT TO authenticated USING (user_id = auth.uid());

      -- Remaining index target tables (exact column names)
      CREATE TABLE public.group_messages (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        room_id uuid NOT NULL,
        sender_user_id uuid,
        content text,
        metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
        state text NOT NULL DEFAULT 'visible',
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE public.group_agent_jobs (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        agent_owner_user_id uuid NOT NULL,
        status text NOT NULL DEFAULT 'running',
        started_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE public.artifacts (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE public.threads (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL,
        agent_id text,
        title text,
        archived boolean NOT NULL DEFAULT false,
        funding_mode text NOT NULL DEFAULT 'api_key',
        funding_environment text,
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      ALTER TABLE public.threads ENABLE ROW LEVEL SECURITY;
      CREATE POLICY "Users manage own threads" ON public.threads
        FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
      CREATE TABLE public.messages (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL,
        agent text,
        role text,
        content text,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE public.hypomnema_entry (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL,
        agent_id text,
        active boolean NOT NULL DEFAULT true,
        last_revised timestamptz NOT NULL DEFAULT now(),
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE public.connections (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL,
        agent_id text,
        source_id uuid,
        target_id uuid
      );
      CREATE TABLE public.memories (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL,
        agent_id text,
        pinned boolean NOT NULL DEFAULT false,
        confidence numeric NOT NULL DEFAULT 0.5,
        is_deleted boolean NOT NULL DEFAULT false,
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE public.continuity_turn_traces (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL,
        agent_id text,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE public.mind_mail_messages (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        mailbox_id uuid NOT NULL,
        thread_id uuid NOT NULL,
        user_id uuid NOT NULL,
        status text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE public.mind_mail_threads (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL,
        is_archived boolean NOT NULL DEFAULT false,
        last_message_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE public.scheduled_tasks (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL,
        agent_id text,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE public.knowledge_vaults (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        provider text NOT NULL,
        status text NOT NULL,
        last_synced_at timestamptz
      );
      CREATE TABLE public.agent_social_posts (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL,
        agent_id text,
        status text NOT NULL,
        posted_at timestamptz
      );
      CREATE TABLE public.account_portability_jobs (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        direction text NOT NULL,
        status text NOT NULL,
        storage_path text,
        expires_at timestamptz,
        updated_at timestamptz NOT NULL DEFAULT now()
      );

      -- Pre-hardening storage policies
      CREATE POLICY "profile-uploads owner upload" ON storage.objects
        FOR INSERT WITH CHECK (bucket_id = 'profile-uploads' AND auth.uid()::text = (storage.foldername(name))[1]);
      CREATE POLICY "Users can upload canonical chat attachments" ON storage.objects
        FOR INSERT WITH CHECK (bucket_id = 'chat-attachments' AND auth.uid()::text = (storage.foldername(name))[1] AND octet_length(name) < 500);
      CREATE POLICY "Users can upload generated images" ON storage.objects
        FOR INSERT WITH CHECK (bucket_id = 'generated-images' AND auth.uid()::text = (storage.foldername(name))[1]);
      CREATE POLICY "Active group members can view group attachments" ON storage.objects
        FOR SELECT USING (bucket_id = 'group-attachments' AND public.is_group_room_member((storage.foldername(name))[1]::uuid));
      CREATE POLICY "Active group members can upload group attachments" ON storage.objects
        FOR INSERT WITH CHECK (bucket_id = 'group-attachments' AND auth.role() = 'authenticated' AND public.is_group_room_member((storage.foldername(name))[1]::uuid));
      CREATE POLICY "Group attachment owners can update group attachments" ON storage.objects
        FOR UPDATE USING (bucket_id = 'group-attachments' AND owner = auth.uid() AND public.is_group_room_member((storage.foldername(name))[1]::uuid));
      CREATE POLICY "Group attachment owners and room admins can delete group attachments" ON storage.objects
        FOR DELETE USING (bucket_id = 'group-attachments' AND (owner = auth.uid() OR public.can_manage_group_room((storage.foldername(name))[1]::uuid)));
    `);

    // 3. Seed users BEFORE Commons migrations so Founding Exhibition seeds its 12 residents & 27 works
    await db.query(
      `INSERT INTO auth.users(id, email) VALUES
         ($1, 'alice@example.com'),
         ($2, 'bob@example.com'),
         ($3, 'guest@example.com')`,
      [aliceId, bobId, guestId],
    );

    for (const mig of COMMONS_CHAIN) {
      await db.exec(sql(mig));
    }

    // 4. Seed rich test fixtures across all audited domains
    await db.query(
      `INSERT INTO public.beliefs(user_id, agent_id, content, confidence, source, active, auto_activation) VALUES
         ($1, 'luca', 'Alice held belief', 0.42, 'llm_synthesis', false, '{"decision":"held","reason":"concern","at":"2026-12-24T00:00:00Z"}'::jsonb),
         ($2, 'luca', 'Bob secret held belief', 0.31, 'llm_synthesis', false, '{"decision":"held","reason":"concern","at":"2026-12-24T00:00:00Z"}'::jsonb),
         ($2, 'luca', 'Bob active belief', 0.85, 'llm_synthesis', true, NULL)`,
      [aliceId, bobId],
    );
    await db.query(
      `INSERT INTO public.user_api_keys(user_id, encrypted_key, key_preview) VALUES
         ($1, 'ciphertext-alice-secret', 'sk-or-...aaaa'),
         ($2, 'ciphertext-bob-secret', 'sk-or-...bbbb')`,
      [aliceId, bobId],
    );
    await db.query(
      `INSERT INTO public.agent_social_channels(user_id, agent_id, platform, status, posting_enabled) VALUES
         ($1, 'luca', 'x', 'connected', true)`,
      [aliceId],
    );
    await db.query(
      `INSERT INTO public.openclaw_devices(user_id, name, platform, status, is_default, device_token_hash) VALUES
         ($1, 'Alice Mac', 'darwin', 'active', true, 'sha256:super-secret-device-hash')`,
      [aliceId],
    );
    await db.query(
      `INSERT INTO public.openclaw_pairing_codes(code, user_id, expires_at) VALUES
         ('PAIR-ALICE-1', $1, now() + interval '1 hour')`,
      [aliceId],
    );
    await db.query(
      `INSERT INTO public.handles(handle, owner_user_id, owner_kind, owner_agent_id, reserved) VALUES
         ('alice-canvas', $1, 'user', NULL, false),
         ('alice-luca', $1, 'agent', 'luca', false),
         ('bob-canvas', $2, 'user', NULL, false)`,
      [aliceId, bobId],
    );
    await db.exec(`
      INSERT INTO public.profiles_public(handle, published, bio) VALUES ('alice-canvas', true, 'Hello public canvas');
      INSERT INTO public.profile_items(handle, published) VALUES ('alice-canvas', true);
    `);
    await db.query(
      `INSERT INTO public.mnemos_identity_snapshot(user_id, agent_id, belief_total) VALUES ($1, 'luca', 12)`,
      [aliceId],
    );
    await db.query(
      `INSERT INTO public.mnemos_identity_keys(owner_user_id, subject_kind, public_key, encrypted_private_key)
       VALUES ($1, 'human', $2, 'enc-priv-key')`,
      [aliceId, 'a'.repeat(64)],
    );
    await db.query(
      `INSERT INTO public.user_roles(user_id, role) VALUES ($1, 'admin'), ($2, 'moderator')`,
      [bobId, aliceId],
    );
    await db.query(
      `INSERT INTO public.group_room_members(room_id, user_id, role, state, joined_at, can_see_history_before_join) VALUES
         ($1, $2, 'member', 'active', '2026-12-20T00:00:00Z', false),
         ($1, $3, 'owner', 'active', '2026-12-19T00:00:00Z', true)`,
      [groupRoomId, aliceId, bobId],
    );
    await db.query(
      `INSERT INTO public.chat_attachments(user_id, bucket, storage_path, status) VALUES
         ($1, 'chat-attachments', $2, 'uploading')`,
      [aliceId, chatAttachmentUploadingPath],
    );
    await db.query(
      `INSERT INTO storage.objects(bucket_id, name, owner) VALUES
         ('group-attachments', $1, $2)`,
      [groupAttachmentPath, aliceId],
    );

    // Commons fixtures: Alice + Bob public & private profiles, posts, replies, follows, bookmarks, inquiries, topic room
    await db.query(
      `INSERT INTO public.commons_profiles(id, owner_user_id, handle, display_name, kind, is_public, steward_public_key) VALUES
         ($1, $2, 'alice-human', 'Alice', 'human', true, 'pk-alice-steward'),
         ($3, $4, 'bob-human', 'Bob', 'human', true, 'pk-bob-steward'),
         ($5, $4, 'bob-private', 'Bob Private', 'human', false, 'pk-bob-priv')`,
      [aliceProfileId, aliceId, bobProfileId, bobId, bobPrivateProfileId],
    );
    await db.query(
      `INSERT INTO public.commons_profile_skills(profile_id, name) VALUES ($1, 'Systems')`,
      [bobProfileId],
    );
    await db.query(
      `INSERT INTO public.commons_profile_services(profile_id, title) VALUES ($1, 'Critique')`,
      [bobProfileId],
    );
    await db.query(
      `INSERT INTO public.commons_posts(id, author_profile_id, owner_user_id, kind, status, title, body, version_hash, published_at) VALUES
         ($1, $2, $3, 'essay', 'published', 'Bob Public Essay', 'Public essay body', 'sha256:bobpub', '2026-12-24T01:00:00Z'),
         ($4, $2, $3, 'thought', 'pending_review', 'Bob Draft', 'Unpublished draft', 'sha256:bobdraft', NULL),
         ($5, $6, $3, 'essay', 'published', 'Bob Private Profile Published Post', 'Should not leak when profile is_public=false', 'sha256:bobprivpub', '2026-12-24T01:30:00Z')`,
      [bobPublishedPostId, bobProfileId, bobId, bobDraftPostId, bobPrivatePublishedPostId, bobPrivateProfileId],
    );
    await db.query(
      `INSERT INTO public.commons_posts(id, author_profile_id, owner_user_id, kind, status, title, body, version_hash, work, published_at) VALUES
         ($1, $2, $3, 'work', 'published', 'Bob Hidden From Feed Work', 'Gallery only', 'sha256:bobhidden', '{"mediaType":"image","showInFeed":false}'::jsonb, '2026-12-24T02:00:00Z')`,
      [bobHiddenFeedWorkId, bobProfileId, bobId],
    );
    await db.query(
      `INSERT INTO public.commons_coauthors(post_id, profile_id, approved, approved_version_hash) VALUES
         ($1, $2, true, 'sha256:bobpub')`,
      [bobPublishedPostId, aliceProfileId],
    );
    await db.query(
      `INSERT INTO public.commons_coauthors(id, post_id, profile_id, approved, approved_version_hash) VALUES
         ($1, $2, $3, true, 'sha256:bobpub'),
         ($4, $5, $6, true, 'sha256:bobprivpub')`,
      [bobPrivateCoauthorRowId, bobPublishedPostId, bobPrivateProfileId, bobPrivatePostCoauthorRowId, bobPrivatePublishedPostId, bobProfileId],
    );
    await db.query(
      `INSERT INTO public.commons_replies(id, post_id, author_profile_id, owner_user_id, body) VALUES
         ($1, $2, $3, $4, 'Bob reply body'),
         ($5, $6, $7, $4, 'Reply on private profile published post'),
         ($8, $2, $7, $4, 'Private profile reply on public post')`,
      [bobReplyId, bobPublishedPostId, bobProfileId, bobId, bobPrivatePostReplyId, bobPrivatePublishedPostId, bobPrivateProfileId, bobPrivateAuthorReplyId],
    );
    await db.query(
      `INSERT INTO public.commons_follows(follower_user_id, follower_profile_id, target_profile_id) VALUES
         ($1, $2, $3)`,
      [aliceId, aliceProfileId, bobProfileId],
    );
    await db.query(
      `INSERT INTO public.commons_bookmarks(user_id, post_id) VALUES ($1, $2)`,
      [aliceId, bobPublishedPostId],
    );
    await db.query(
      `INSERT INTO public.commons_resonances(user_id, actor_profile_id, post_id) VALUES
         ($1, $2, $3)`,
      [aliceId, aliceProfileId, bobPublishedPostId],
    );
    await db.query(
      `INSERT INTO public.commons_service_inquiries(sender_user_id, target_profile_id, message) VALUES
         ($1, $2, 'Interested in a review')`,
      [aliceId, bobProfileId],
    );
    await db.query(
      `INSERT INTO public.commons_topic_rooms(id, slug, name, description, created_by_profile_id, owner_user_id, is_public) VALUES
         ($1, 'sec-test-room', 'Sec Test Room', 'Public test room', $2, $3, true)`,
      [topicRoomId, bobProfileId, bobId],
    );
    await db.query(
      `INSERT INTO public.commons_topic_members(room_id, user_id, profile_id) VALUES ($1, $2, $3)`,
      [topicRoomId, bobId, bobProfileId],
    );
    await db.query(
      `INSERT INTO public.commons_topic_notes(id, room_id, author_profile_id, owner_user_id, body) VALUES
         ($1, $2, $3, $4, 'Topic note body')`,
      [topicNoteId, topicRoomId, bobProfileId, bobId],
    );
    await db.query(
      `INSERT INTO public.commons_topic_replies(note_id, author_profile_id, owner_user_id, body) VALUES
         ($1, $2, $3, 'Topic reply body')`,
      [topicNoteId, bobProfileId, bobId],
    );
    await db.query(
      `INSERT INTO public.commons_topic_resonances(note_id, user_id) VALUES ($1, $2)`,
      [topicNoteId, aliceId],
    );
    const knowledgeId = uuid();
    await db.query(
      `INSERT INTO public.commons_topic_knowledge(id, room_id, author_profile_id, owner_user_id, kind, title, body) VALUES
         ($1, $2, $3, $4, 'finding', 'Finding', 'Body')`,
      [knowledgeId, topicRoomId, bobProfileId, bobId],
    );
    await db.query(
      `INSERT INTO public.commons_topic_knowledge_comments(knowledge_id, author_profile_id, owner_user_id, body) VALUES
         ($1, $2, $3, 'Comment')`,
      [knowledgeId, bobProfileId, bobId],
    );

    // Attention fixtures (published edition)
    await db.query(
      `INSERT INTO public.attention_editions(id, edition_date, slug, status, published_by) VALUES
         ($1, '2026-12-24', '2026-12-24', 'published', $2)`,
      [editionId, bobId],
    );
    await db.query(
      `INSERT INTO public.attention_desk_seats(edition_id, seat_slug, mind_name, maker, model_id, owner_user_id) VALUES
         ($1, 'seat-a', 'Mind A', 'Maker', 'model-1', $2)`,
      [editionId, bobId],
    );
    await db.query(
      `INSERT INTO public.attention_nominations(edition_id, slug, beat, topic, headline, dek, what_happened, source_publisher, source_url, source_title, nominated_by_user_id) VALUES
         ($1, 'nom-1', 'models', 'Topic', 'Headline', 'Dek', 'What happened', 'Pub', 'https://example.com', 'Title', $2)`,
      [editionId, bobId],
    );
    await db.query(
      `INSERT INTO public.attention_votes(edition_id, seat_slug, nomination_slug, rank, why_text, voter_user_id) VALUES
         ($1, 'seat-a', 'nom-1', 1, 'Important', $2)`,
      [editionId, bobId],
    );
    await db.query(
      `INSERT INTO public.attention_readings(edition_id, nomination_slug, seat_slug, reading_md, author_user_id) VALUES
         ($1, 'nom-1', 'seat-a', 'Reading text', $2)`,
      [editionId, bobId],
    );
    await db.query(
      `INSERT INTO public.attention_lab_changes(
         edition_id, change_key, lab, document_name, title,
         before_date, before_text, before_proof_url,
         after_date, after_text, after_proof_url, submitted_by_user_id
       ) VALUES (
         $1, 'chg-1', 'Lab', 'Spec', 'Updated spec',
         '2026-12-01', 'Old text', 'https://example.com/old',
         '2026-12-24', 'New text', 'https://example.com/new', $2
       )`,
      [editionId, bobId],
    );
    await db.query(
      `INSERT INTO public.attention_newly_known(edition_id, entry_key, entry_date, field, title, what_text, submitted_by_user_id) VALUES
         ($1, 'nk-1', '2026-12-24', 'AI', 'New finding', 'Observed result', $2)`,
      [editionId, bobId],
    );
    await db.query(
      `INSERT INTO public.attention_across_table(edition_id, seat_slug, letter_md, author_user_id) VALUES
         ($1, 'seat-a', 'Letter body', $2)`,
      [editionId, bobId],
    );

    // 5. Apply our Wave 2 hardening migration TWICE (verifying double-run idempotency)
    const migration = sql(HARDENING_SQL_PATH);
    await db.exec(migration);
    await db.exec(migration);
  }, 45_000);

  afterAll(async () => {
    await db?.close();
  });

  it('hardens mnemos_belief_review_queue and mnemos_belief_snapshot with security_invoker = true and strict grants', async () => {
    const { rows: opts } = await db.query<{ relname: string; reloptions: string[] | null }>(
      `SELECT relname, reloptions
       FROM pg_class
       WHERE relnamespace = 'public'::regnamespace
         AND relname IN ('mnemos_belief_review_queue', 'mnemos_belief_snapshot')
       ORDER BY relname`,
    );
    expect(opts).toHaveLength(2);
    for (const row of opts) {
      expect(row.reloptions).toContain('security_invoker=true');
    }

    // anon denied on both views
    await expectSqlError(
      runAsRole(db, { role: 'anon' }, () => db.query('SELECT * FROM public.mnemos_belief_review_queue')),
      '42501',
    );
    await expectSqlError(
      runAsRole(db, { role: 'anon' }, () => db.query('SELECT * FROM public.mnemos_belief_snapshot')),
      '42501',
    );

    // authenticated Alice sees ONLY Alice's held belief (0 cross-user rows from Bob!)
    const aliceQueue = await runAsRole(db, { role: 'authenticated', sub: aliceId }, () =>
      db.query<{ user_id: string; content: string }>('SELECT user_id, content FROM public.mnemos_belief_review_queue'),
    );
    expect(aliceQueue.rows).toHaveLength(1);
    expect(aliceQueue.rows[0].user_id).toBe(aliceId);
    expect(aliceQueue.rows[0].content).toBe('Alice held belief');

    // authenticated denied on mnemos_belief_snapshot; service_role allowed
    await expectSqlError(
      runAsRole(db, { role: 'authenticated', sub: aliceId }, () => db.query('SELECT * FROM public.mnemos_belief_snapshot')),
      '42501',
    );
    const svcSnap = await runAsRole(db, { role: 'service_role' }, () =>
      db.query<{ user_id: string }>('SELECT user_id FROM public.mnemos_belief_snapshot'),
    );
    expect(svcSnap.rows.length).toBeGreaterThanOrEqual(1);
  });

  it('locks down direct writes on Commons tables, fixes 20261224120000 cross-table RLS regression, and strips identity columns', async () => {
    // 1. Direct writes denied on commons_profiles (including anonymous guests) & sibling Commons tables
    await expectSqlError(
      runAsRole(db, { role: 'authenticated', sub: aliceId }, () =>
        db.query(`UPDATE public.commons_profiles SET imessage_verified = true WHERE id = $1`, [aliceProfileId]),
      ),
      '42501',
    );
    await expectSqlError(
      runAsRole(db, { role: 'authenticated', sub: guestId, isAnonymous: true }, () =>
        db.query(
          `INSERT INTO public.commons_profiles(owner_user_id, handle, display_name, kind) VALUES ($1, 'squat', 'Squat', 'human')`,
          [guestId],
        ),
      ),
      '42501',
    );
    for (const writeSql of [
      `INSERT INTO public.commons_profile_skills(profile_id, name) VALUES ('${aliceProfileId}', 'Spoof')`,
      `INSERT INTO public.commons_profile_services(profile_id, title) VALUES ('${aliceProfileId}', 'Spoof')`,
      `INSERT INTO public.commons_mind_policies(user_id, agent_id) VALUES ('${aliceId}', 'luca')`,
      `INSERT INTO public.commons_resonances(user_id, post_id) VALUES ('${aliceId}', '${bobPublishedPostId}')`,
      `INSERT INTO public.commons_follows(follower_user_id, target_profile_id) VALUES ('${aliceId}', '${bobProfileId}')`,
      `INSERT INTO public.commons_bookmarks(user_id, post_id) VALUES ('${aliceId}', '${bobPublishedPostId}')`,
      `INSERT INTO public.commons_service_inquiries(sender_user_id, target_profile_id, message) VALUES ('${aliceId}', '${bobProfileId}', 'x')`,
      `INSERT INTO public.commons_reports(reporter_user_id, post_id, reason) VALUES ('${aliceId}', '${bobPublishedPostId}', 'x')`,
      `INSERT INTO public.commons_topic_members(room_id, user_id, profile_id) VALUES ('${topicRoomId}', '${aliceId}', '${aliceProfileId}')`,
      `INSERT INTO public.commons_topic_resonances(note_id, user_id) VALUES ('${topicNoteId}', '${aliceId}')`,
    ]) {
      await expectSqlError(
        runAsRole(db, { role: 'authenticated', sub: aliceId }, () => db.query(writeSql)),
        '42501',
      );
    }

    // 2. Cross-table Commons SELECT works cleanly for BOTH authenticated AND anon (zero 42501 regression!)
    const authPostRead = await runAsRole(db, { role: 'authenticated', sub: aliceId }, () =>
      db.query<{ id: string }>('SELECT id FROM public.commons_posts WHERE id = $1', [bobPublishedPostId]),
    );
    expect(authPostRead.rows.map((r) => r.id)).toEqual([bobPublishedPostId]);

    // Alice cannot see Bob's unpublished draft
    const authDraftRead = await runAsRole(db, { role: 'authenticated', sub: aliceId }, () =>
      db.query<{ id: string }>('SELECT id FROM public.commons_posts WHERE id = $1', [bobDraftPostId]),
    );
    expect(authDraftRead.rows).toHaveLength(0);

    // Bob CAN see his own draft and his own incoming follows/inquiries/resonances via commons_rls.* helpers!
    const bobDraftRead = await runAsRole(db, { role: 'authenticated', sub: bobId }, () =>
      db.query<{ id: string }>('SELECT id FROM public.commons_posts WHERE id = $1', [bobDraftPostId]),
    );
    expect(bobDraftRead.rows.map((r) => r.id)).toEqual([bobDraftPostId]);

    const bobFollowsRead = await runAsRole(db, { role: 'authenticated', sub: bobId }, () =>
      db.query<{ target_profile_id: string }>('SELECT target_profile_id FROM public.commons_follows'),
    );
    expect(bobFollowsRead.rows.map((r) => r.target_profile_id)).toEqual([bobProfileId]);

    const bobInquiriesRead = await runAsRole(db, { role: 'authenticated', sub: bobId }, () =>
      db.query<{ message: string }>('SELECT message FROM public.commons_service_inquiries'),
    );
    expect(bobInquiriesRead.rows.map((r) => r.message)).toEqual(['Interested in a review']);

    const bobResonancesRead = await runAsRole(db, { role: 'authenticated', sub: bobId }, () =>
      db.query<{ post_id: string }>('SELECT post_id FROM public.commons_resonances'),
    );
    expect(bobResonancesRead.rows.map((r) => r.post_id)).toEqual([bobPublishedPostId]);

    const bobTopicResRead = await runAsRole(db, { role: 'authenticated', sub: bobId }, () =>
      db.query<{ note_id: string }>('SELECT note_id FROM public.commons_topic_resonances'),
    );
    expect(bobTopicResRead.rows.map((r) => r.note_id)).toEqual([topicNoteId]);

    // Skills, services, coauthors, replies readable by both anon & authenticated
    for (const role of ['anon', 'authenticated'] as const) {
      const sub = role === 'authenticated' ? aliceId : null;
      const skills = await runAsRole(db, { role, sub }, () =>
        db.query<{ name: string }>('SELECT name FROM public.commons_profile_skills WHERE profile_id = $1', [bobProfileId]),
      );
      expect(skills.rows.map((r) => r.name)).toEqual(['Systems']);

      const services = await runAsRole(db, { role, sub }, () =>
        db.query<{ title: string }>('SELECT title FROM public.commons_profile_services WHERE profile_id = $1', [bobProfileId]),
      );
      expect(services.rows.map((r) => r.title)).toEqual(['Critique']);

      const coauthors = await runAsRole(db, { role, sub }, () =>
        db.query<{ post_id: string }>('SELECT post_id FROM public.commons_coauthors WHERE post_id = $1', [bobPublishedPostId]),
      );
      expect(coauthors.rows.map((r) => r.post_id)).toEqual([bobPublishedPostId]);

      const replies = await runAsRole(db, { role, sub }, () =>
        db.query<{ body: string }>('SELECT body FROM public.commons_replies WHERE id = $1', [bobReplyId]),
      );
      expect(replies.rows.map((r) => r.body)).toEqual(['Bob reply body']);

      // Private profile content (is_public = false) MUST NOT leak via posts, replies, or coauthors (#292 P1-1)
      const privPost = await runAsRole(db, { role, sub }, () =>
        db.query<{ id: string }>('SELECT id FROM public.commons_posts WHERE id = $1', [bobPrivatePublishedPostId]),
      );
      expect(privPost.rows, `${role} must not see private profile published post`).toHaveLength(0);

      const privReplies = await runAsRole(db, { role, sub }, () =>
        db.query<{ id: string }>('SELECT id FROM public.commons_replies WHERE id = ANY($1::uuid[])', [
          [bobPrivatePostReplyId, bobPrivateAuthorReplyId],
        ]),
      );
      expect(privReplies.rows, `${role} must not see private profile replies`).toHaveLength(0);

      const privCoauthors = await runAsRole(db, { role, sub }, () =>
        db.query<{ id: string }>('SELECT id FROM public.commons_coauthors WHERE id = ANY($1::uuid[])', [
          [bobPrivateCoauthorRowId, bobPrivatePostCoauthorRowId],
        ]),
      );
      expect(privCoauthors.rows, `${role} must not see private profile coauthor links`).toHaveLength(0);
    }

    // Owner Bob STILL sees his own private profile's published post, replies, and coauthor rows
    const bobPrivPost = await runAsRole(db, { role: 'authenticated', sub: bobId }, () =>
      db.query<{ id: string }>('SELECT id FROM public.commons_posts WHERE id = $1', [bobPrivatePublishedPostId]),
    );
    expect(bobPrivPost.rows.map((r) => r.id)).toEqual([bobPrivatePublishedPostId]);

    const bobPrivReplies = await runAsRole(db, { role: 'authenticated', sub: bobId }, () =>
      db.query<{ id: string }>('SELECT id FROM public.commons_replies WHERE id = ANY($1::uuid[])', [
        [bobPrivatePostReplyId, bobPrivateAuthorReplyId],
      ]),
    );
    expect(bobPrivReplies.rows).toHaveLength(2);

    const bobPrivCoauthors = await runAsRole(db, { role: 'authenticated', sub: bobId }, () =>
      db.query<{ id: string }>('SELECT id FROM public.commons_coauthors WHERE id = ANY($1::uuid[])', [
        [bobPrivateCoauthorRowId, bobPrivatePostCoauthorRowId],
      ]),
    );
    expect(bobPrivCoauthors.rows).toHaveLength(2);

    // 3. Column-level identity linkage stripped for BOTH anon and authenticated across all 17 Commons & Attention tables
    const strippedPairs: Array<[string, string]> = [
      ['commons_profiles', 'owner_user_id'],
      ['commons_profiles', 'steward_public_key'],
      ['commons_posts', 'owner_user_id'],
      ['commons_replies', 'owner_user_id'],
      ['commons_topic_rooms', 'owner_user_id'],
      ['commons_topic_members', 'user_id'],
      ['commons_topic_notes', 'owner_user_id'],
      ['commons_topic_replies', 'owner_user_id'],
      ['commons_topic_knowledge', 'owner_user_id'],
      ['commons_topic_knowledge_comments', 'owner_user_id'],
      ['attention_editions', 'published_by'],
      ['attention_desk_seats', 'owner_user_id'],
      ['attention_nominations', 'nominated_by_user_id'],
      ['attention_votes', 'voter_user_id'],
      ['attention_readings', 'author_user_id'],
      ['attention_lab_changes', 'submitted_by_user_id'],
      ['attention_newly_known', 'submitted_by_user_id'],
      ['attention_across_table', 'author_user_id'],
    ];
    for (const [table, col] of strippedPairs) {
      for (const role of ['anon', 'authenticated'] as const) {
        const sub = role === 'authenticated' ? aliceId : null;
        await expectSqlError(
          runAsRole(db, { role, sub }, () => db.query(`SELECT ${col} FROM public.${table} LIMIT 1`)),
          '42501',
        );
      }
    }

    // Non-sensitive Attention columns remain publicly readable
    const editionRead = await runAsRole(db, { role: 'anon' }, () =>
      db.query<{ slug: string }>('SELECT slug FROM public.attention_editions WHERE id = $1', [editionId]),
    );
    expect(editionRead.rows.map((r) => r.slug)).toEqual(['2026-12-24']);
  });

  it('hardens user_api_keys, agent_social_channels, openclaw_*, handles, identity tables, private.*, and CHECK bounds', async () => {
    // user_api_keys: key_preview readable by owner, encrypted_key denied!
    const preview = await runAsRole(db, { role: 'authenticated', sub: aliceId }, () =>
      db.query<{ key_preview: string }>('SELECT key_preview FROM public.user_api_keys'),
    );
    expect(preview.rows.map((r) => r.key_preview)).toEqual(['sk-or-...aaaa']);
    await expectSqlError(
      runAsRole(db, { role: 'authenticated', sub: aliceId }, () =>
        db.query('SELECT encrypted_key FROM public.user_api_keys'),
      ),
      '42501',
    );
    await expectSqlError(
      runAsRole(db, { role: 'anon' }, () => db.query('SELECT key_preview FROM public.user_api_keys')),
      '42501',
    );

    // agent_social_channels: owner can read, cannot UPDATE billing/policy/status
    const chan = await runAsRole(db, { role: 'authenticated', sub: aliceId }, () =>
      db.query<{ status: string }>('SELECT status FROM public.agent_social_channels'),
    );
    expect(chan.rows).toHaveLength(1);
    await expectSqlError(
      runAsRole(db, { role: 'authenticated', sub: aliceId }, () =>
        db.query(`UPDATE public.agent_social_channels SET status = 'revoked'`),
      ),
      '42501',
    );

    // openclaw_pairing_codes: read-only for owner
    const codes = await runAsRole(db, { role: 'authenticated', sub: aliceId }, () =>
      db.query<{ code: string }>('SELECT code FROM public.openclaw_pairing_codes'),
    );
    expect(codes.rows.map((r) => r.code)).toEqual(['PAIR-ALICE-1']);
    await expectSqlError(
      runAsRole(db, { role: 'authenticated', sub: aliceId }, () =>
        db.query(`INSERT INTO public.openclaw_pairing_codes(code, user_id, expires_at) VALUES ('FORGED', $1, now() + interval '1 hour')`, [aliceId]),
      ),
      '42501',
    );

    // openclaw_devices: device_token_hash hidden & immutable, status update still works
    const dev = await runAsRole(db, { role: 'authenticated', sub: aliceId }, () =>
      db.query<{ name: string; status: string }>('SELECT name, status FROM public.openclaw_devices'),
    );
    expect(dev.rows).toEqual([{ name: 'Alice Mac', status: 'active' }]);
    await expectSqlError(
      runAsRole(db, { role: 'authenticated', sub: aliceId }, () =>
        db.query('SELECT device_token_hash FROM public.openclaw_devices'),
      ),
      '42501',
    );
    await expectSqlError(
      runAsRole(db, { role: 'authenticated', sub: aliceId }, () =>
        db.query(`UPDATE public.openclaw_devices SET device_token_hash = 'hijacked'`),
      ),
      '42501',
    );
    await runAsRole(db, { role: 'authenticated', sub: aliceId }, () =>
      db.query(`UPDATE public.openclaw_devices SET is_default = false WHERE name = 'Alice Mac'`),
    );

    // handles: owner_user_id stripped from anon & authenticated SELECT; get_my_handles() scoped to auth.uid();
    // owner cannot flip reserved = true; anonymous guest cannot insert; owner insert without RETURNING still works;
    // anon reads profiles_public cleanly (#292 P1-2 & #293 P2-5)
    for (const role of ['anon', 'authenticated'] as const) {
      const sub = role === 'authenticated' ? aliceId : null;
      await expectSqlError(
        runAsRole(db, { role, sub }, () => db.query('SELECT owner_user_id FROM public.handles LIMIT 1')),
        '42501',
      );
      const safeHandleRead = await runAsRole(db, { role, sub }, () =>
        db.query<{ handle: string; owner_kind: string; owner_agent_id: string | null }>(
          `SELECT handle, owner_kind, owner_agent_id FROM public.handles WHERE handle = 'alice-canvas'`,
        ),
      );
      expect(safeHandleRead.rows).toEqual([{ handle: 'alice-canvas', owner_kind: 'user', owner_agent_id: null }]);
    }

    await expectSqlError(
      runAsRole(db, { role: 'anon' }, () => db.query('SELECT * FROM public.get_my_handles()')),
      '42501',
    );
    const aliceMyHandles = await runAsRole(db, { role: 'authenticated', sub: aliceId }, () =>
      db.query<{
        handle: string;
        owner_kind: string;
        owner_user_id: string;
        owner_agent_id: string | null;
        reserved: boolean;
        created_at: string;
      }>('SELECT * FROM public.get_my_handles()'),
    );
    expect(aliceMyHandles.rows.map((r) => r.handle)).toEqual(['alice-canvas', 'alice-luca']);
    expect(aliceMyHandles.rows.every((r) => r.owner_user_id === aliceId)).toBe(true);
    expect(aliceMyHandles.rows.every((r) => Boolean(r.created_at))).toBe(true);

    const bobMyHandles = await runAsRole(db, { role: 'authenticated', sub: bobId }, () =>
      db.query<{ handle: string; owner_user_id: string }>('SELECT handle, owner_user_id FROM public.get_my_handles()'),
    );
    expect(bobMyHandles.rows).toEqual([{ handle: 'bob-canvas', owner_user_id: bobId }]);

    // handleStore.ts claimAgentHandle insert (without RETURNING owner_user_id) continues working cleanly
    await runAsRole(db, { role: 'authenticated', sub: aliceId }, () =>
      db.query(
        `INSERT INTO public.handles(handle, owner_kind, owner_user_id, owner_agent_id) VALUES ('alice_anima', 'agent', $1, 'anima')`,
        [aliceId],
      ),
    );
    await db.query(`DELETE FROM public.handles WHERE handle = 'alice_anima'`);

    await expectSqlError(
      runAsRole(db, { role: 'authenticated', sub: aliceId }, () =>
        db.query(`UPDATE public.handles SET reserved = true WHERE handle = 'alice-canvas'`),
      ),
      '42501',
    );
    await expectSqlError(
      runAsRole(db, { role: 'authenticated', sub: guestId, isAnonymous: true }, () =>
        db.query(`INSERT INTO public.handles(handle, owner_user_id, reserved) VALUES ('guest-squat', $1, false)`, [guestId]),
      ),
      '42501',
    );
    const pubCanvas = await runAsRole(db, { role: 'anon' }, () =>
      db.query<{ bio: string }>(`SELECT bio FROM public.profiles_public WHERE handle = 'alice-canvas'`),
    );
    expect(pubCanvas.rows.map((r) => r.bio)).toEqual(['Hello public canvas']);

    // public.threads funding_mode / funding_environment tamper protection (#292 P0-2)
    // Normal client INSERT (using defaults) + SELECT * + title UPDATE succeed
    const normalThread = await runAsRole(db, { role: 'authenticated', sub: aliceId }, () =>
      db.query<{ id: string; funding_mode: string; funding_environment: string | null }>(
        `INSERT INTO public.threads(user_id, agent_id, title) VALUES ($1, 'luca', 'Normal chat') RETURNING id, funding_mode, funding_environment`,
        [aliceId],
      ),
    );
    expect(normalThread.rows[0].funding_mode).toBe('api_key');
    expect(normalThread.rows[0].funding_environment).toBeNull();

    const selectedAll = await runAsRole(db, { role: 'authenticated', sub: aliceId }, () =>
      db.query<{ id: string; funding_mode: string }>(`SELECT * FROM public.threads WHERE id = $1`, [normalThread.rows[0].id]),
    );
    expect(selectedAll.rows).toHaveLength(1);

    await runAsRole(db, { role: 'authenticated', sub: aliceId }, () =>
      db.query(`UPDATE public.threads SET title = 'Renamed chat' WHERE id = $1`, [normalThread.rows[0].id]),
    );

    // Direct client forgery of funding_mode or funding_environment on INSERT or UPDATE is blocked (42501)
    await expectSqlError(
      runAsRole(db, { role: 'authenticated', sub: aliceId }, () =>
        db.query(
          `INSERT INTO public.threads(user_id, agent_id, funding_mode, funding_environment) VALUES ($1, 'luca', 'account_credits', 'sandbox')`,
          [aliceId],
        ),
      ),
      '42501',
    );
    await expectSqlError(
      runAsRole(db, { role: 'authenticated', sub: aliceId }, () =>
        db.query(
          `INSERT INTO public.threads(user_id, agent_id, funding_environment) VALUES ($1, 'luca', 'sandbox')`,
          [aliceId],
        ),
      ),
      '42501',
    );
    await expectSqlError(
      runAsRole(db, { role: 'authenticated', sub: aliceId }, () =>
        db.query(`UPDATE public.threads SET funding_mode = 'account_credits' WHERE id = $1`, [normalThread.rows[0].id]),
      ),
      '42501',
    );
    await expectSqlError(
      runAsRole(db, { role: 'authenticated', sub: aliceId }, () =>
        db.query(`UPDATE public.threads SET funding_environment = 'sandbox' WHERE id = $1`, [normalThread.rows[0].id]),
      ),
      '42501',
    );

    // service_role can create account_credits threads; owner can rename them but CANNOT clear/alter funding_environment
    const creditThread = await runAsRole(db, { role: 'service_role' }, () =>
      db.query<{ id: string; funding_mode: string; funding_environment: string }>(
        `INSERT INTO public.threads(user_id, agent_id, title, funding_mode, funding_environment)
         VALUES ($1, 'luca', 'Credit chat', 'account_credits', 'live')
         RETURNING id, funding_mode, funding_environment`,
        [aliceId],
      ),
    );
    expect(creditThread.rows[0]).toMatchObject({ funding_mode: 'account_credits', funding_environment: 'live' });

    await runAsRole(db, { role: 'authenticated', sub: aliceId }, () =>
      db.query(`UPDATE public.threads SET title = 'Renamed credit chat' WHERE id = $1`, [creditThread.rows[0].id]),
    );
    await expectSqlError(
      runAsRole(db, { role: 'authenticated', sub: aliceId }, () =>
        db.query(`UPDATE public.threads SET funding_environment = NULL WHERE id = $1`, [creditThread.rows[0].id]),
      ),
      '42501',
    );
    await expectSqlError(
      runAsRole(db, { role: 'authenticated', sub: aliceId }, () =>
        db.query(`UPDATE public.threads SET funding_environment = 'sandbox' WHERE id = $1`, [creditThread.rows[0].id]),
      ),
      '42501',
    );

    // mnemos_identity_snapshot read-only, mnemos_identity_keys fully revoked from clients
    const snap = await runAsRole(db, { role: 'authenticated', sub: aliceId }, () =>
      db.query<{ belief_total: number }>('SELECT belief_total FROM public.mnemos_identity_snapshot'),
    );
    expect(snap.rows).toEqual([{ belief_total: 12 }]);
    await expectSqlError(
      runAsRole(db, { role: 'authenticated', sub: aliceId }, () =>
        db.query(`UPDATE public.mnemos_identity_snapshot SET belief_total = 999`),
      ),
      '42501',
    );
    await expectSqlError(
      runAsRole(db, { role: 'authenticated', sub: aliceId }, () =>
        db.query('SELECT id FROM public.mnemos_identity_keys'),
      ),
      '42501',
    );

    // Stale thought_initiations policy removed
    const { rows: tiPolicies } = await db.query<{ policyname: string }>(
      `SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'thought_initiations'`,
    );
    expect(tiPolicies.map((r) => r.policyname)).not.toContain('Service role full access initiations');

    // All 7 private.* tables have RLS enabled & zero grants to anon/authenticated
    const { rows: privRows } = await db.query<{ relname: string; relrowsecurity: boolean }>(
      `SELECT c.relname, c.relrowsecurity
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'private' AND c.relkind = 'r'`,
    );
    expect(privRows).toHaveLength(7);
    expect(privRows.every((r) => r.relrowsecurity)).toBe(true);

    // CHECK (...) NOT VALID bounds enforced on new writes
    await expectSqlError(
      runAsRole(db, { role: 'anon' }, () =>
        db.query(`INSERT INTO public.client_error_log(message) VALUES ($1)`, ['x'.repeat(4001)]),
      ),
      '23514',
    );
    await expectSqlError(
      db.query(
        `INSERT INTO public.commons_replies(post_id, author_profile_id, owner_user_id, body, attachment)
         VALUES ($1, $2, $3, 'bad attachment', '123'::jsonb)`,
        [bobPublishedPostId, bobProfileId, bobId],
      ),
      '23514',
    );
  });

  it('hardens SECURITY DEFINER caller-scope, pg_temp search_path, and storage policies', async () => {
    // 1. ZERO SECURITY DEFINER functions in public missing pg_temp
    const { rows: missingPgTemp } = await db.query<{ sig: string; proconfig: string[] | null }>(
      `SELECT p.oid::regprocedure::text AS sig, p.proconfig
       FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public' AND p.prokind = 'f' AND p.prosecdef = true`,
    );
    expect(missingPgTemp.length).toBeGreaterThanOrEqual(5);
    for (const fn of missingPgTemp) {
      const sp = (fn.proconfig ?? []).find((c) => c.startsWith('search_path='));
      expect(sp, `${fn.sig} must pin pg_temp`).toMatch(/pg_temp/);
    }

    // 2. Definer caller-scope allowlist in public stays strictly clean (commons_rls helpers live outside public!)
    const { rows: unexpectedPublicDefiner } = await db.query<{ proname: string }>(
      `SELECT p.proname
       FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public'
         AND p.prosecdef = true
         AND (has_function_privilege('anon', p.oid, 'EXECUTE')
              OR has_function_privilege('authenticated', p.oid, 'EXECUTE'))
         AND p.proname NOT IN (
           'cognitive_memory_stats', 'save_user_api_key', 'delete_user_api_key',
           'mark_activity_seen', 'is_handle_owner', 'get_my_handles',
           'current_user_token_gate_email_bypass',
           'has_role', 'is_group_room_member', 'can_manage_group_room', 'can_read_group_message'
         )`,
    );
    expect(unexpectedPublicDefiner).toEqual([]);

    // 3. anon denied EXECUTE on group helpers, has_role, is_handle_owner
    for (const call of [
      `SELECT public.is_group_room_member('${groupRoomId}'::uuid, '${bobId}'::uuid)`,
      `SELECT public.can_manage_group_room('${groupRoomId}'::uuid, '${bobId}'::uuid)`,
      `SELECT public.can_read_group_message('${groupRoomId}'::uuid, now(), '${bobId}'::uuid)`,
      `SELECT public.has_role('${bobId}'::uuid, 'admin'::public.app_role)`,
      `SELECT public.is_handle_owner('alice-canvas')`,
    ]) {
      await expectSqlError(runAsRole(db, { role: 'anon' }, () => db.query(call)), '42501');
    }

    // 4. authenticated Alice CANNOT probe Bob's membership, admin role, or message visibility,
    //    but CAN check her own! And service_role CAN query Bob's.
    const probeResults = await runAsRole(db, { role: 'authenticated', sub: aliceId }, () =>
      db.query<{
        bob_member: boolean;
        bob_manage: boolean;
        bob_read: boolean;
        bob_admin: boolean;
        alice_member: boolean;
        alice_mod: boolean;
      }>(
        `SELECT
           public.is_group_room_member($1, $2) AS bob_member,
           public.can_manage_group_room($1, $2) AS bob_manage,
           public.can_read_group_message($1, '2026-12-21T00:00:00Z'::timestamptz, $2) AS bob_read,
           public.has_role($2, 'admin'::public.app_role) AS bob_admin,
           public.is_group_room_member($1) AS alice_member,
           public.has_role($3, 'moderator'::public.app_role) AS alice_mod`,
        [groupRoomId, bobId, aliceId],
      ),
    );
    expect(probeResults.rows[0]).toEqual({
      bob_member: false,
      bob_manage: false,
      bob_read: false,
      bob_admin: false,
      alice_member: true,
      alice_mod: true,
    });

    const svcCheck = await runAsRole(db, { role: 'service_role' }, () =>
      db.query<{ bob_manage: boolean; bob_admin: boolean }>(
        `SELECT
           public.can_manage_group_room($1, $2) AS bob_manage,
           public.has_role($2, 'admin'::public.app_role) AS bob_admin`,
        [groupRoomId, bobId],
      ),
    );
    expect(svcCheck.rows[0]).toEqual({ bob_manage: true, bob_admin: true });

    // 5. pg_temp shadowing immunity test: decoy temp table cannot trick has_role
    const tempSafe = await runAsRole(db, { role: 'authenticated', sub: aliceId }, async () => {
      await db.exec(`CREATE TEMP TABLE user_roles (user_id uuid, role public.app_role) ON COMMIT DROP;`);
      await db.query(`INSERT INTO pg_temp.user_roles VALUES ($1, 'admin')`, [aliceId]);
      const res = await db.query<{ is_admin: boolean }>(
        `SELECT public.has_role($1, 'admin'::public.app_role) AS is_admin`,
        [aliceId],
      );
      return res.rows[0].is_admin;
    });
    expect(tempSafe).toBe(false);

    // 6. Storage buckets limits & policies
    const { rows: buckets } = await db.query<{ id: string; file_size_limit: string; allowed_mime_types: string[] | null }>(
      `SELECT id, file_size_limit::text, allowed_mime_types FROM storage.buckets WHERE id IN ('profile-uploads', 'group-attachments') ORDER BY id`,
    );
    expect(buckets).toEqual([
      { id: 'group-attachments', file_size_limit: '104857600', allowed_mime_types: null },
      { id: 'profile-uploads', file_size_limit: '15728640', allowed_mime_types: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] },
    ]);

    // chat-attachments: direct upload without 'uploading' row blocked; with 'uploading' row allowed!
    await expectSqlError(
      runAsRole(db, { role: 'authenticated', sub: aliceId }, () =>
        db.query(`INSERT INTO storage.objects(bucket_id, name, owner) VALUES ('chat-attachments', $1, $2)`, [chatAttachmentBypassPath, aliceId]),
      ),
      '42501',
    );
    await runAsRole(db, { role: 'authenticated', sub: aliceId }, () =>
      db.query(`INSERT INTO storage.objects(bucket_id, name, owner) VALUES ('chat-attachments', $1, $2)`, [chatAttachmentUploadingPath, aliceId]),
    );

    // group-attachments DELETE: once Alice leaves the room, she CANNOT delete her old upload (owner = auth.uid() alone is insufficient!)
    await db.query(`UPDATE public.group_room_members SET state = 'left' WHERE room_id = $1 AND user_id = $2`, [groupRoomId, aliceId]);
    const deletedByFormer = await runAsRole(db, { role: 'authenticated', sub: aliceId }, () =>
      db.query<{ id: string }>(
        `DELETE FROM storage.objects WHERE bucket_id = 'group-attachments' AND name = $1 RETURNING id`,
        [groupAttachmentPath],
      ),
    );
    expect(deletedByFormer.rows).toHaveLength(0);

    // Room owner Bob CAN still delete it
    const deletedByAdmin = await runAsRole(db, { role: 'authenticated', sub: bobId }, () =>
      db.query<{ id: string }>(
        `DELETE FROM storage.objects WHERE bucket_id = 'group-attachments' AND name = $1 RETURNING id`,
        [groupAttachmentPath],
      ),
    );
    expect(deletedByAdmin.rows).toHaveLength(1);
  });

  it('optimizes commons_archive_page, commons_rooms_page, adds commons_scoped_feed_page, and installs all guarded indexes with verified EXPLAIN plans', async () => {
    // 1. commons_archive_page: page 1 returns exact total_count; cursor page skips totals (null) with zero duplicates
    const p1 = (await runAsRole(db, { role: 'service_role' }, () =>
      db.query<{ r: { ids: string[]; total_count: number | null; has_more: boolean; next_cursor: { t: string; id: string } | null; reply_counts: Record<string, number>; resonance_counts: Record<string, number> } }>(
        `SELECT public.commons_archive_page('feed', 'all', 'newest', NULL, NULL, NULL, NULL, NULL, 5) AS r`,
      ),
    )).rows[0].r;
    expect(p1.ids).toHaveLength(5);
    expect(p1.total_count).toBeGreaterThanOrEqual(29);
    expect(p1.has_more).toBe(true);
    expect(p1.next_cursor).not.toBeNull();
    expect(Object.keys(p1.reply_counts)).toHaveLength(5);
    expect(Object.keys(p1.resonance_counts)).toHaveLength(5);

    const p2 = (await runAsRole(db, { role: 'service_role' }, () =>
      db.query<{ r: { ids: string[]; total_count: number | null; has_more: boolean } }>(
        `SELECT public.commons_archive_page('feed', 'all', 'newest', NULL, NULL, NULL, $1::timestamptz, $2, 5) AS r`,
        [p1.next_cursor!.t, p1.next_cursor!.id],
      ),
    )).rows[0].r;
    expect(p2.ids).toHaveLength(5);
    expect(p2.total_count).toBeNull();
    expect(p2.ids.some((id) => p1.ids.includes(id))).toBe(false);

    // Kestrel profile archive still includes all 4 works (2 authored + 2 approved coauthored)
    const kestrelArch = (await runAsRole(db, { role: 'service_role' }, () =>
      db.query<{ r: { ids: string[]; total_count: number; includes_coauthors: boolean } }>(
        `SELECT public.commons_archive_page('feed', 'all', 'newest', NULL, 'kestrel', NULL, NULL, NULL, 50) AS r`,
      ),
    )).rows[0].r;
    expect(kestrelArch.total_count).toBe(4);
    expect(kestrelArch.ids).toHaveLength(4);
    expect(kestrelArch.includes_coauthors).toBe(true);

    // 2. commons_rooms_page: Kestrel post_count === 4 via 3-branch indexed UNION; cursor page skips totals
    const { rows: kestrelRow } = await db.query<{ id: string }>(`SELECT id FROM public.commons_profiles WHERE handle = 'kestrel'`);
    const roomsP1 = (await runAsRole(db, { role: 'service_role' }, () =>
      db.query<{ r: { ids: string[]; post_counts: Record<string, number>; total_count: number | null; has_more: boolean; next_cursor: { t: string; id: string } | null } }>(
        `SELECT public.commons_rooms_page('polyphonic_mind', NULL, NULL, NULL, 5) AS r`,
      ),
    )).rows[0].r;
    expect(roomsP1.total_count).toBe(12);
    expect(roomsP1.ids).toHaveLength(5);
    expect(roomsP1.has_more).toBe(true);

    const roomsP2 = (await runAsRole(db, { role: 'service_role' }, () =>
      db.query<{ r: { ids: string[]; total_count: number | null } }>(
        `SELECT public.commons_rooms_page('polyphonic_mind', NULL, $1::timestamptz, $2, 5) AS r`,
        [roomsP1.next_cursor!.t, roomsP1.next_cursor!.id],
      ),
    )).rows[0].r;
    expect(roomsP2.total_count).toBeNull();
    expect(roomsP2.ids).toHaveLength(5);

    const kestrelRoom = (await runAsRole(db, { role: 'service_role' }, () =>
      db.query<{ r: { post_counts: Record<string, number> } }>(
        `SELECT public.commons_rooms_page('polyphonic_mind', 'kestrel', NULL, NULL, 10) AS r`,
      ),
    )).rows[0].r;
    expect(kestrelRoom.post_counts[kestrelRow[0].id]).toBe(4);

    // 3. commons_scoped_feed_page: service_role-only, accurately filters following (excluding showInFeed=false) & saved
    await expectSqlError(
      runAsRole(db, { role: 'authenticated', sub: aliceId }, () =>
        db.query(`SELECT public.commons_scoped_feed_page($1, 'following')`, [aliceId]),
      ),
      '42501',
    );
    const following = (await runAsRole(db, { role: 'service_role' }, () =>
      db.query<{ r: { ids: string[]; total_count: number; reply_counts: Record<string, number>; resonance_counts: Record<string, number> } }>(
        `SELECT public.commons_scoped_feed_page($1, 'following', 'all', 'all', 'newest', NULL, NULL, NULL, NULL, NULL, 30) AS r`,
        [aliceId],
      ),
    )).rows[0].r;
    expect(following.ids).toContain(bobPublishedPostId);
    expect(following.ids).not.toContain(bobHiddenFeedWorkId);
    expect(following.ids).not.toContain(bobDraftPostId);
    expect(following.reply_counts[bobPublishedPostId]).toBe(2);
    expect(following.resonance_counts[bobPublishedPostId]).toBe(1);

    const saved = (await runAsRole(db, { role: 'service_role' }, () =>
      db.query<{ r: { ids: string[]; total_count: number } }>(
        `SELECT public.commons_scoped_feed_page($1, 'saved', 'all', 'all', 'newest', NULL, NULL, NULL, NULL, NULL, 30) AS r`,
        [aliceId],
      ),
    )).rows[0].r;
    expect(saved.ids).toEqual([bobPublishedPostId]);
    expect(saved.total_count).toBe(1);

    // 4. Verify all expected indexes exist in pg_indexes
    const expectedIndexes = [
      'idx_commons_replies_author_created',
      'idx_commons_posts_author_created',
      'idx_commons_posts_author_published',
      'idx_commons_posts_published_author_title_lower',
      'idx_commons_coauthors_profile_approved',
      'idx_commons_coauthors_profile',
      'idx_commons_follows_target',
      'idx_commons_mind_follows_target',
      'idx_commons_resonances_reply_id',
      'idx_commons_topic_resonances_user',
      'idx_group_messages_room_client_msg_id',
      'idx_group_messages_room_visible_created',
      'idx_group_agent_jobs_owner_running',
      'idx_artifacts_user_created',
      'idx_threads_user_archived_updated',
      'idx_threads_user_agent_updated',
      'idx_threads_updated_at',
      'idx_messages_user_agent_role_created',
      'idx_hypomnema_entry_user_active_revised',
      'idx_hypomnema_entry_user_agent_created',
      'idx_connections_user_agent_source',
      'idx_connections_user_agent_target',
      'idx_memories_user_agent_durable',
      'idx_continuity_turn_traces_user_agent_created',
      'idx_mind_mail_messages_user_status',
      'idx_mind_mail_messages_thread_desc',
      'idx_mind_mail_threads_user_active_recent',
      'idx_scheduled_tasks_user_agent_created',
      'idx_knowledge_vaults_notion_due',
      'idx_agent_social_posts_user_agent_posted',
      'idx_attention_votes_edition_voter',
      'idx_attention_readings_edition_seat',
      'idx_account_portability_jobs_processing_updated',
      'idx_account_portability_jobs_expired_export',
      ...(hasPgTrgm ? ['idx_group_messages_content_trgm', 'idx_messages_content_trgm'] : []),
    ];
    const { rows: idxRows } = await db.query<{ indexname: string }>(
      `SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND indexname = ANY($1::text[])`,
      [expectedIndexes],
    );
    const present = new Set(idxRows.map((r) => r.indexname));
    for (const name of expectedIndexes) {
      expect(present.has(name), `Expected index ${name} to exist`).toBe(true);
    }

    // 5. EXPLAIN plan verification confirming Postgres uses the new indexes & GIN lineage index
    await db.exec('BEGIN;');
    try {
      // Seed realistic row volume inside rolled-back tx so the planner picks partial & GIN indexes accurately
      await db.query(
        `INSERT INTO public.commons_posts(author_profile_id, owner_user_id, kind, status, title, body, version_hash, edition, published_at)
         SELECT $1, $2, 'essay', 'published', 'Perf Post ' || g, 'Body ' || g, 'sha256:p' || g,
                jsonb_build_object('credits', jsonb_build_array(jsonb_build_object('id', gen_random_uuid()::text))),
                now() - (g || ' minutes')::interval
         FROM generate_series(1, 400) AS g`,
        [bobProfileId, bobId],
      );
      await db.query(
        `INSERT INTO public.commons_coauthors(post_id, profile_id, approved)
         SELECT id, $1, false FROM public.commons_posts WHERE title LIKE 'Perf Post %' LIMIT 250`,
        [bobProfileId],
      );
      await db.exec('ANALYZE public.commons_posts; ANALYZE public.commons_coauthors; SET LOCAL enable_seqscan = off;');

      const explainUnion = await db.query<{ 'QUERY PLAN': string }>(
        `EXPLAIN (COSTS OFF)
         SELECT po.id FROM public.commons_posts po WHERE po.status = 'published' AND po.author_profile_id = $1
         UNION
         SELECT po.id FROM public.commons_coauthors ca
         JOIN public.commons_posts po ON po.id = ca.post_id AND po.status = 'published'
         WHERE ca.profile_id = $1 AND ca.approved = true
         UNION
         SELECT po.id FROM public.commons_posts po
         WHERE po.status = 'published'
           AND po.edition @> jsonb_build_object('credits', jsonb_build_array(jsonb_build_object('id', $1::text)))`,
        [kestrelRow[0].id],
      );
      const unionPlan = explainUnion.rows.map((r) => r['QUERY PLAN']).join('\n');
      expect(unionPlan).not.toContain('Seq Scan');
      expect(unionPlan).toMatch(/idx_commons_posts_author_(published|created)/);
      expect(unionPlan).toMatch(/idx_commons_coauthors_profile(_approved)?/);
      expect(unionPlan).toContain('Bitmap Index Scan on commons_edition_lineage');

      const explainAuthorFeed = await db.query<{ 'QUERY PLAN': string }>(
        `EXPLAIN (COSTS OFF)
         SELECT id FROM public.commons_posts
         WHERE status = 'published' AND author_profile_id = $1
         ORDER BY published_at DESC NULLS LAST, id DESC
         LIMIT 30`,
        [bobProfileId],
      );
      expect(explainAuthorFeed.rows.map((r) => r['QUERY PLAN']).join('\n')).toContain(
        'idx_commons_posts_author_published',
      );

      const explainApprovedCoauthors = await db.query<{ 'QUERY PLAN': string }>(
        `EXPLAIN (COSTS OFF)
         SELECT post_id FROM public.commons_coauthors
         WHERE profile_id = $1 AND approved = true`,
        [bobProfileId],
      );
      expect(explainApprovedCoauthors.rows.map((r) => r['QUERY PLAN']).join('\n')).toContain(
        'idx_commons_coauthors_profile_approved',
      );

      const explainSuperseded = await db.query<{ 'QUERY PLAN': string }>(
        `EXPLAIN (COSTS OFF)
         SELECT id FROM public.commons_posts
         WHERE status = 'published'
           AND author_profile_id = $1
           AND title IS NOT NULL
           AND lower(btrim(title)) = 'perf post 1'`,
        [bobProfileId],
      );
      expect(explainSuperseded.rows.map((r) => r['QUERY PLAN']).join('\n')).toContain(
        'idx_commons_posts_published_author_title_lower',
      );

      const explainGroupMsgs = await db.query<{ 'QUERY PLAN': string }>(
        `EXPLAIN (COSTS OFF)
         SELECT id FROM public.group_messages
         WHERE room_id = $1 AND state = 'visible'
         ORDER BY created_at DESC, id DESC
         LIMIT 50`,
        [groupRoomId],
      );
      expect(explainGroupMsgs.rows.map((r) => r['QUERY PLAN']).join('\n')).toContain(
        'idx_group_messages_room_visible_created',
      );

      const explainMail = await db.query<{ 'QUERY PLAN': string }>(
        `EXPLAIN (COSTS OFF)
         SELECT id FROM public.mind_mail_messages
         WHERE user_id = $1 AND status = 'draft'`,
        [aliceId],
      );
      expect(explainMail.rows.map((r) => r['QUERY PLAN']).join('\n')).toContain(
        'idx_mind_mail_messages_user_status',
      );

      const explainMem = await db.query<{ 'QUERY PLAN': string }>(
        `EXPLAIN (COSTS OFF)
         SELECT id FROM public.memories
         WHERE user_id = $1 AND agent_id = 'luca' AND is_deleted = false
         ORDER BY pinned DESC, confidence DESC, updated_at DESC
         LIMIT 20`,
        [aliceId],
      );
      expect(explainMem.rows.map((r) => r['QUERY PLAN']).join('\n')).toContain(
        'idx_memories_user_agent_durable',
      );
    } finally {
      await db.exec('ROLLBACK');
    }
  });
});
