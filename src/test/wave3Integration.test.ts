// @vitest-environment node
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID as uuid } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import {
  FEATURE_AGENT_ROOM_TABS,
  FEATURE_CONNECTED_APPS_SECTIONS,
  FEATURE_IMPORTS_TAB_SLOTS,
  FEATURE_PROFILE_SCHEDULE_TABS,
  FEATURE_PROFILE_VIEW_SLOTS,
  FEATURE_PUBLISH_MODAL_DESTINATIONS,
  FEATURE_ROUTES,
  FEATURE_SETTINGS_RAIL_LINKS,
  FEATURE_SLOT_BUNDLES,
  normalizeShellRoutePrefix,
} from '../features/registry';
import {
  ALL_TOOL_PLUGINS,
  TOOL_PLUGIN_SLOTS,
  findToolPlugin,
  getRegisteredDraftExecutor,
} from '../../supabase/functions/_shared/tools/registry';
import {
  EXCLUDED_PORTABILITY_TABLES,
  PORTABLE_TABLES,
} from '../../supabase/functions/_shared/account-portability/archive';
import {
  DEFERRED_WAVE_USER_TABLES,
  EXCLUDED_WAVE_SECRET_AND_OPERATIONAL_TABLES,
} from '../../supabase/functions/_shared/account-portability/columns';
import {
  isSessionTainted,
  recordUntrustedTaint,
  type TaintDbClient,
  type TaintQuery,
} from '../../supabase/functions/_shared/untrusted-input';
import {
  createExternalDraft,
  type DraftDbClient,
} from '../../supabase/functions/_shared/external-vault/drafts';

const readRepo = (relPath: string): string => readFileSync(join(process.cwd(), relPath), 'utf8');

const WAVE_MIGRATIONS = [
  '20261221010000_wave0_external_platform.sql',
  '20261221020000_mind_mail.sql',
  '20261221030000_sensory_memory.sql',
  '20261221040000_background_craft.sql',
  '20261221050000_multi_mind_circles.sql',
  '20261221060000_commons_native_collab_and_skills.sql',
  '20261221070000_habits_by_example.sql',
  '20261221080000_messaging_bridges.sql',
  '20261221090000_knowledge_vaults.sql',
  '20261221100000_taste_and_publishing.sql',
  '20261221110000_personal_capture_tokens.sql',
  '20261221120000_commons_nested_replies.sql',
  '20261221130000_commons_rls_server_only_writes.sql',
  '20261222010000_mind_mail_client_fields.sql',
  '20261222020000_mnemos_identity_cards_and_local_minds.sql',
] as const;

const WAVE_EDGE_FUNCTIONS = [
  'bridge-discord',
  'bridge-slack',
  'bridge-telegram',
  'bridge-whatsapp',
  'capture-tokens-manage',
  'circle-cadence-tick',
  'circle-session-manage',
  'commons-collab-turn',
  'craft-manage',
  'craft-tick',
  'figma-context',
  'github-builder',
  'messaging-bridge-manage',
  'mind-email-inbound',
  'mind-email-manage',
  'mind-email-send',
  'publish-dispatch',
  'quick-capture',
  'rhythm-brief-run',
  'rhythm-manage',
  'sensory-memory-ingest',
  'sensory-memory-manage',
  'skills-teach',
  'taste-sync',
  'vault-ingest',
  'vault-sync-notion',
] as const;

/** Extract names of SECURITY DEFINER functions defined by a SQL migration file across any schema. */
function extractDefinerFunctionNames(sql: string): string[] {
  const names: string[] = [];
  for (const m of sql.matchAll(/create\s+(?:or\s+replace\s+)?function\s+(?:[a-z_][a-z0-9_]*\.)?(\w+)\s*\(/gi)) {
    const start = m.index ?? 0;
    const open = sql.slice(start).match(/\$\w*\$/);
    if (!open || open.index === undefined) continue;
    const bodyStart = start + open.index + open[0].length;
    const bodyEnd = sql.indexOf(open[0], bodyStart);
    const end = sql.indexOf(';', bodyEnd + open[0].length);
    const attributes =
      sql.slice(start, start + open.index) +
      sql.slice(bodyEnd, end === -1 ? undefined : end);
    if (/security\s+definer/i.test(attributes)) {
      names.push(m[1].toLowerCase());
    }
  }
  return names;
}

/** Adapt pgvector syntax for PGlite without changing any DDL, RLS, or RPC privilege semantics. */
function adaptMigrationForPglite(filename: string, rawSql: string): string {
  if (filename !== '20261221030000_sensory_memory.sql') return rawSql;
  return rawSql
    .replace(/CREATE EXTENSION IF NOT EXISTS vector;/gi, '')
    .replace(/CREATE INDEX IF NOT EXISTS sensory_memories_embedding_cosine_idx[\s\S]*?;/gi, '')
    .replace(/vector\(1536\)/gi, 'extensions.mock_vec');
}

/* ──────────────── 1. Unified Sequential 11-Migration PGlite Verification ──────────────── */

describe('Wave 3 unified sequential 11-migration PostgreSQL verification (PGlite)', () => {
  const db = new PGlite();

  beforeAll(async () => {
    // 1. Minimal pre-existing Supabase platform roles, auth/extensions schemas, and baseline tables.
    await db.exec(`
      CREATE ROLE anon;
      CREATE ROLE authenticated;
      CREATE ROLE service_role BYPASSRLS;

      CREATE SCHEMA IF NOT EXISTS auth;
      CREATE SCHEMA IF NOT EXISTS extensions;

      CREATE DOMAIN extensions.mock_vec AS double precision[];
      CREATE FUNCTION extensions.vec_dist(a extensions.mock_vec, b extensions.mock_vec)
        RETURNS double precision LANGUAGE sql IMMUTABLE AS $$ SELECT 0.12::double precision $$;
      CREATE OPERATOR extensions.<=> (
        LEFTARG = extensions.mock_vec,
        RIGHTARG = extensions.mock_vec,
        FUNCTION = extensions.vec_dist
      );

      SET search_path TO public, extensions;
      GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
      GRANT USAGE ON SCHEMA extensions TO anon, authenticated, service_role;

      CREATE TABLE auth.users (id uuid PRIMARY KEY);
      CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
        SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid;
      $$;
      CREATE OR REPLACE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$
        SELECT COALESCE(NULLIF(current_setting('request.jwt.claim.role', true), ''), current_user::text);
      $$;

      CREATE OR REPLACE FUNCTION public.update_updated_at_column()
      RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        NEW.updated_at = now();
        RETURN NEW;
      END;
      $$;

      CREATE OR REPLACE FUNCTION public.mnemos_run_digest_build_cohort()
      RETURNS void LANGUAGE sql AS $$ SELECT; $$;

      CREATE TABLE public.profiles (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
        display_name text
      );

      CREATE TABLE public.connector_grants (
        user_id uuid,
        client_id text,
        agent_ids text[],
        client_name text,
        updated_at timestamptz DEFAULT now()
      );
      GRANT SELECT, INSERT, UPDATE ON public.connector_grants TO service_role;

      CREATE TABLE public.projects (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL
      );

      CREATE TABLE public.threads (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL DEFAULT gen_random_uuid()
      );

      CREATE TABLE public.messages (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        thread_id uuid REFERENCES public.threads(id) ON DELETE CASCADE
      );

      CREATE TABLE public.chat_attachments (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL DEFAULT gen_random_uuid()
      );

      CREATE TABLE public.engrams (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL DEFAULT gen_random_uuid()
      );

      CREATE TABLE public.artifacts (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL,
        thread_id uuid REFERENCES public.threads(id) ON DELETE CASCADE,
        kind text NOT NULL DEFAULT 'document',
        title text,
        content text NOT NULL DEFAULT ''
      );

      CREATE TABLE public.group_rooms (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        owner_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
        title text NOT NULL DEFAULT 'Untitled room',
        state text NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'archived'))
      );

      CREATE TABLE public.group_room_members (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        room_id uuid NOT NULL REFERENCES public.group_rooms(id) ON DELETE CASCADE,
        user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
        role text NOT NULL DEFAULT 'member',
        state text NOT NULL DEFAULT 'active',
        UNIQUE (room_id, user_id)
      );

      CREATE TABLE public.group_messages (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        room_id uuid NOT NULL REFERENCES public.group_rooms(id) ON DELETE CASCADE,
        role text NOT NULL DEFAULT 'user',
        content text NOT NULL DEFAULT '',
        state text NOT NULL DEFAULT 'visible'
      );

      CREATE OR REPLACE FUNCTION public.is_group_room_member(
        p_room_id uuid,
        p_user_id uuid DEFAULT auth.uid()
      )
      RETURNS boolean
      LANGUAGE sql
      STABLE
      SECURITY DEFINER
      SET search_path = public
      AS $$
        SELECT EXISTS (
          SELECT 1
          FROM public.group_room_members m
          JOIN public.group_rooms r ON r.id = m.room_id
          WHERE m.room_id = p_room_id
            AND m.user_id = p_user_id
            AND m.state = 'active'
            AND r.state = 'active'
        );
      $$;

      -- Pre-existing openclaw_jobs table with the original 4-kind CHECK constraint.
      CREATE TABLE public.openclaw_jobs (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
        kind text NOT NULL CHECK (kind IN ('completion', 'deploy_spec', 'health_ping', 'mcp_test')),
        payload jsonb NOT NULL DEFAULT '{}'::jsonb,
        created_at timestamptz NOT NULL DEFAULT now()
      );
    `);

    // 2. Pre-existing Skills & Commons baseline migrations required before Wave 1 Team D.
    await db.exec(readRepo('supabase/migrations/20260428063000_b7316974-71d6-4599-a105-3e06b6f8db26.sql'));
    await db.exec(
      readRepo('supabase/migrations/20260630090000_one_luca_runtime_last_chat_target.sql').replace(
        /ALTER TABLE public\.user_settings[\s\S]*?COMMENT ON COLUMN public\.user_settings\.last_chat_target_id[\s\S]*?;/,
        '',
      ),
    );
    await db.exec(readRepo('supabase/migrations/20261214230000_polyphonic_commons.sql'));
    await db.exec(readRepo('drizzle/migrations/0020_commons_server_only_access.sql'));
    await db.exec(readRepo('supabase/migrations/20261219050000_commons_private_conversations.sql'));
    await db.exec(readRepo('supabase/migrations/20261219063000_commons_room_publication.sql'));
    await db.exec(readRepo('supabase/migrations/20261219110000_commons_idea_trails.sql'));

    // 3. Replay ALL 11 Wave 0-2 migrations sequentially in exact filename order.
    const actualFiles = readdirSync(join(process.cwd(), 'supabase/migrations'))
      .filter((f) => (f.startsWith('20261221') || f.startsWith('20261222')) && f.endsWith('.sql'))
      .sort();
    expect(actualFiles).toEqual([...WAVE_MIGRATIONS]);

    for (const file of WAVE_MIGRATIONS) {
      const raw = readRepo(`supabase/migrations/${file}`);
      await db.exec(adaptMigrationForPglite(file, raw));
    }
  }, 45_000);

  afterAll(async () => {
    await db.close();
  });

  it('replays all 11 migrations cleanly with zero DDL/trigger/index/constraint conflicts and stays idempotent', async () => {
    // Re-applying every migration in order proves strict idempotency (no duplicate
    // constraint/index/policy/trigger/function failures across waves).
    for (const file of WAVE_MIGRATIONS) {
      const raw = readRepo(`supabase/migrations/${file}`);
      await expect(db.exec(adaptMigrationForPglite(file, raw))).resolves.toBeDefined();
    }
  });

  it('accepts all 4 original and all 5 new openclaw_jobs kinds while rejecting unknown kinds', async () => {
    const userId = uuid();
    await db.query('INSERT INTO auth.users (id) VALUES ($1)', [userId]);

    const allowedKinds = [
      'completion',
      'deploy_spec',
      'health_ping',
      'mcp_test',
      'mind_mail_sync',
      'vault_sync',
      'apple_notes_sync',
      'apple_calendar_sync',
      'apple_reminders_sync',
    ];

    for (const kind of allowedKinds) {
      const res = await db.query<{ kind: string }>(
        'INSERT INTO public.openclaw_jobs (user_id, kind) VALUES ($1, $2) RETURNING kind',
        [userId, kind],
      );
      expect(res.rows[0]?.kind).toBe(kind);
    }

    await expect(
      db.query(
        'INSERT INTO public.openclaw_jobs (user_id, kind) VALUES ($1, $2)',
        [userId, 'unsupported_rogue_kind'],
      ),
    ).rejects.toThrow(/openclaw_jobs_kind_check|check constraint/i);
  });

  it('denies PUBLIC, anon, and authenticated EXECUTE on every SECURITY DEFINER RPC across all 11 migrations', async () => {
    const definerNames = new Set<string>();
    for (const file of WAVE_MIGRATIONS) {
      const sql = readRepo(`supabase/migrations/${file}`);
      for (const fn of extractDefinerFunctionNames(sql)) {
        definerNames.add(fn);
      }
    }
    expect(definerNames.size).toBeGreaterThanOrEqual(10);

    // Query EVERY SECURITY DEFINER function across all non-system schemas directly from `pg_proc`
    // (not just SQL regex matches), excluding only our pre-existing RLS helper stub.
    const { rows } = await db.query<{
      oid: number;
      nspname: string;
      proname: string;
      signature: string;
      secdef: boolean;
      public_exec: boolean;
      anon_exec: boolean;
      auth_exec: boolean;
      service_exec: boolean;
      ret_type: string;
    }>(
      `SELECT
         p.oid,
         n.nspname,
         p.proname,
         pg_get_function_identity_arguments(p.oid) AS signature,
         p.prosecdef AS secdef,
         has_function_privilege('public', p.oid, 'EXECUTE') AS public_exec,
         has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec,
         has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_exec,
         has_function_privilege('service_role', p.oid, 'EXECUTE') AS service_exec,
         pg_catalog.format_type(p.prorettype, NULL) AS ret_type
       FROM pg_proc p
       JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname NOT IN ('pg_catalog', 'information_schema', 'auth', 'extensions')
         AND p.prosecdef = true
         AND p.proname NOT IN ('is_group_room_member')
       ORDER BY n.nspname, p.proname`,
    );

    expect(rows.length).toBeGreaterThanOrEqual(definerNames.size);
    for (const expectedName of definerNames) {
      expect(rows.some((r) => r.proname === expectedName), `Expected ${expectedName} in pg_proc`).toBe(true);
    }
    for (const row of rows) {
      expect(row.secdef, `${row.proname}(${row.signature}) should be SECURITY DEFINER`).toBe(true);
      expect(row.public_exec, `PUBLIC must not execute ${row.proname}(${row.signature})`).toBe(false);
      expect(row.anon_exec, `anon must not execute ${row.proname}(${row.signature})`).toBe(false);
      expect(row.auth_exec, `authenticated must not execute ${row.proname}(${row.signature})`).toBe(false);
      if (row.ret_type !== 'trigger') {
        expect(row.service_exec, `service_role must be able to execute ${row.proname}(${row.signature})`).toBe(true);
      }
    }

    // Also verify Wave 0's forward REVOKE on public.mnemos_run_digest_build_cohort()
    const cohort = await db.query<{ pub: boolean; anon: boolean; auth: boolean; svc: boolean }>(
      `SELECT
         has_function_privilege('public', 'public.mnemos_run_digest_build_cohort()'::regprocedure, 'EXECUTE') AS pub,
         has_function_privilege('anon', 'public.mnemos_run_digest_build_cohort()'::regprocedure, 'EXECUTE') AS anon,
         has_function_privilege('authenticated', 'public.mnemos_run_digest_build_cohort()'::regprocedure, 'EXECUTE') AS auth,
         has_function_privilege('service_role', 'public.mnemos_run_digest_build_cohort()'::regprocedure, 'EXECUTE') AS svc`,
    );
    expect(cohort.rows[0]).toEqual({ pub: false, anon: false, auth: false, svc: true });
  });

  it('keeps every commons_* table strictly service-role-only with RLS enabled', async () => {
    const { rows } = await db.query<{
      tablename: string;
      rowsecurity: boolean;
      public_priv: boolean;
      anon_priv: boolean;
      auth_priv: boolean;
      svc_select: boolean;
    }>(
      `SELECT
         t.tablename,
         t.rowsecurity,
         (
           has_table_privilege('public', format('public.%I', t.tablename), 'SELECT') OR
           has_table_privilege('public', format('public.%I', t.tablename), 'INSERT') OR
           has_table_privilege('public', format('public.%I', t.tablename), 'UPDATE') OR
           has_table_privilege('public', format('public.%I', t.tablename), 'DELETE')
         ) AS public_priv,
         (
           has_table_privilege('anon', format('public.%I', t.tablename), 'SELECT') OR
           has_table_privilege('anon', format('public.%I', t.tablename), 'INSERT') OR
           has_table_privilege('anon', format('public.%I', t.tablename), 'UPDATE') OR
           has_table_privilege('anon', format('public.%I', t.tablename), 'DELETE')
         ) AS anon_priv,
         (
           has_table_privilege('authenticated', format('public.%I', t.tablename), 'SELECT') OR
           has_table_privilege('authenticated', format('public.%I', t.tablename), 'INSERT') OR
           has_table_privilege('authenticated', format('public.%I', t.tablename), 'UPDATE') OR
           has_table_privilege('authenticated', format('public.%I', t.tablename), 'DELETE')
         ) AS auth_priv,
         has_table_privilege('service_role', format('public.%I', t.tablename), 'SELECT') AS svc_select
       FROM pg_tables t
       WHERE t.schemaname = 'public'
         AND t.tablename LIKE 'commons_%'
       ORDER BY t.tablename`,
    );

    expect(rows.length).toBeGreaterThanOrEqual(8);
    expect(rows.some((r) => r.tablename === 'commons_skill_packages')).toBe(true);
    for (const row of rows) {
      expect(row.rowsecurity, `${row.tablename} must have RLS enabled`).toBe(true);
      expect(row.public_priv, `PUBLIC must have zero privileges on ${row.tablename}`).toBe(false);
      expect(row.anon_priv, `anon must have zero privileges on ${row.tablename}`).toBe(false);
      expect(row.auth_priv, `authenticated must have zero privileges on ${row.tablename}`).toBe(false);
      expect(row.svc_select, `service_role must have access on ${row.tablename}`).toBe(true);
    }
  });

  it('keeps every private.* table inaccessible to PUBLIC, anon, and authenticated roles', async () => {
    const { rows } = await db.query<{
      tablename: string;
      public_usage: boolean;
      anon_usage: boolean;
      auth_usage: boolean;
      public_dml: boolean;
      anon_dml: boolean;
      auth_dml: boolean;
    }>(
      `SELECT
         t.tablename,
         has_schema_privilege('public', 'private', 'USAGE') AS public_usage,
         has_schema_privilege('anon', 'private', 'USAGE') AS anon_usage,
         has_schema_privilege('authenticated', 'private', 'USAGE') AS auth_usage,
         (
           has_table_privilege('public', format('private.%I', t.tablename), 'SELECT') OR
           has_table_privilege('public', format('private.%I', t.tablename), 'INSERT') OR
           has_table_privilege('public', format('private.%I', t.tablename), 'UPDATE') OR
           has_table_privilege('public', format('private.%I', t.tablename), 'DELETE')
         ) AS public_dml,
         (
           has_table_privilege('anon', format('private.%I', t.tablename), 'SELECT') OR
           has_table_privilege('anon', format('private.%I', t.tablename), 'INSERT') OR
           has_table_privilege('anon', format('private.%I', t.tablename), 'UPDATE') OR
           has_table_privilege('anon', format('private.%I', t.tablename), 'DELETE')
         ) AS anon_dml,
         (
           has_table_privilege('authenticated', format('private.%I', t.tablename), 'SELECT') OR
           has_table_privilege('authenticated', format('private.%I', t.tablename), 'INSERT') OR
           has_table_privilege('authenticated', format('private.%I', t.tablename), 'UPDATE') OR
           has_table_privilege('authenticated', format('private.%I', t.tablename), 'DELETE')
         ) AS auth_dml
       FROM pg_tables t
       WHERE t.schemaname = 'private'
       ORDER BY t.tablename`,
    );

    expect(rows.map((r) => r.tablename)).toEqual(
      expect.arrayContaining([
        'external_credentials',
        'external_oauth_states',
        'messaging_channel_credentials',
        'mind_mail_webhook_nonces',
      ]),
    );
    for (const row of rows) {
      expect(row.public_usage).toBe(false);
      expect(row.anon_usage).toBe(false);
      expect(row.auth_usage).toBe(false);
      expect(row.public_dml).toBe(false);
      expect(row.anon_dml).toBe(false);
      expect(row.auth_dml).toBe(false);
    }
  });
});

/* ──────────────── 2. Cross-Team Frontend & Backend Registry Invariants ──────────────── */

describe('Wave 3 cross-team collision, ordering, and portability invariants', () => {
  it('registers all 8 frontend teams strictly via React.lazy() with zero duplicate IDs, paths, or tabs', () => {
    const REACT_LAZY = Symbol.for('react.lazy');
    expect(FEATURE_SLOT_BUNDLES.map((b) => b.team)).toEqual([
      'teamA',
      'teamB',
      'teamC',
      'teamD',
      'teamE',
      'teamF',
      'teamG',
      'teamH',
    ]);

    const assertUnique = (label: string, values: string[]) => {
      const seen = new Set<string>();
      const dupes: string[] = [];
      for (const v of values) {
        if (seen.has(v)) dupes.push(v);
        seen.add(v);
      }
      expect(dupes, `Duplicate ${label}`).toEqual([]);
    };

    assertUnique('route IDs', FEATURE_ROUTES.map((r) => r.id));
    assertUnique('route paths', FEATURE_ROUTES.map((r) => normalizeShellRoutePrefix(r.path)));
    assertUnique('agentRoomTab IDs', FEATURE_AGENT_ROOM_TABS.map((t) => t.id));
    assertUnique('profileScheduleTab IDs', FEATURE_PROFILE_SCHEDULE_TABS.map((t) => t.id));
    assertUnique('importsTabSlot IDs', FEATURE_IMPORTS_TAB_SLOTS.map((s) => s.id));
    assertUnique('profileViewSlot IDs', FEATURE_PROFILE_VIEW_SLOTS.map((s) => s.id));
    assertUnique('publishDestination IDs', FEATURE_PUBLISH_MODAL_DESTINATIONS.map((d) => d.id));
    assertUnique('settingsRailLink IDs', FEATURE_SETTINGS_RAIL_LINKS.map((l) => l.id));
    assertUnique('settingsRailLink paths', FEATURE_SETTINGS_RAIL_LINKS.map((l) => l.path));
    assertUnique('connectedAppsSection IDs', FEATURE_CONNECTED_APPS_SECTIONS.map((s) => s.id));

    // No collisions with built-in Agent Room or Profile Schedule tabs.
    const builtinAgentRoomTabs = new Set(['room', 'gallery', 'sketchbook', 'builds', 'writing', 'memory', 'configure']);
    for (const tab of FEATURE_AGENT_ROOM_TABS) {
      expect(builtinAgentRoomTabs.has(tab.id), `Agent room tab "${tab.id}" collides with built-in`).toBe(false);
    }
    for (const tab of FEATURE_PROFILE_SCHEDULE_TABS) {
      expect(tab.id).not.toBe('schedule');
    }

    // Verify every single registered component is React.lazy() so initial bundle stays < 500 KiB gzip.
    const allComponents = [
      ...FEATURE_ROUTES.map((r) => ({ id: r.id, component: r.component })),
      ...FEATURE_AGENT_ROOM_TABS.map((t) => ({ id: t.id, component: t.component })),
      ...FEATURE_CONNECTED_APPS_SECTIONS.map((s) => ({ id: s.id, component: s.component })),
      ...FEATURE_PROFILE_SCHEDULE_TABS.map((t) => ({ id: t.id, component: t.component })),
      ...FEATURE_IMPORTS_TAB_SLOTS.map((s) => ({ id: s.id, component: s.component })),
      ...FEATURE_PROFILE_VIEW_SLOTS.map((s) => ({ id: s.id, component: s.component })),
      ...FEATURE_PUBLISH_MODAL_DESTINATIONS.map((d) => ({ id: d.id, component: d.component })),
    ];
    for (const entry of allComponents) {
      expect(
        (entry.component as unknown as { $$typeof?: symbol }).$$typeof,
        `Slot "${entry.id}" must be wrapped in React.lazy()`,
      ).toBe(REACT_LAZY);
    }
  });

  it('enforces strict non-colliding order and sequential section numbering (04..11) on Connected Apps sections', () => {
    const orders = FEATURE_CONNECTED_APPS_SECTIONS.map((s) => s.order ?? 100);
    expect(new Set(orders).size).toBe(orders.length);
    for (let i = 1; i < orders.length; i += 1) {
      expect(orders[i]).toBeGreaterThan(orders[i - 1]);
    }

    const expectedNumbers = FEATURE_CONNECTED_APPS_SECTIONS.map((_, idx) =>
      String(idx + 4).padStart(2, '0'),
    );
    expect(FEATURE_CONNECTED_APPS_SECTIONS.map((s) => s.sectionNumber)).toEqual(expectedNumbers);

    // Cross-check the actual TSX source of every ConnectedAppsSection component against its slot sectionNumber.
    const componentSources: Record<string, string> = {
      'mind-mail-summary': 'src/features/mind-mail/MindMailConnectedSection.tsx',
      'messaging-channels-summary': 'src/features/messaging-channels/MessagingChannelsConnectedSection.tsx',
      'knowledge-vaults': 'src/features/vaults/KnowledgeVaultsConnectedSection.tsx',
      'daily-rhythm': 'src/features/rhythm/DailyRhythmConnectedSection.tsx',
      'taste-culture-sources': 'src/features/taste/TasteConnectedSection.tsx',
      'figma-and-publishing': 'src/features/publishing/FigmaAndPublishingConnectedSection.tsx',
      'teamH-github-builder': 'src/features/github-builder/GithubBuilderSettingsSection.tsx',
      'teamH-capture-tokens': 'src/features/portability/CaptureTokensSettingsSection.tsx',
    };

    expect(Object.keys(componentSources).sort()).toEqual(
      FEATURE_CONNECTED_APPS_SECTIONS.map((s) => s.id).sort(),
    );

    for (const slot of FEATURE_CONNECTED_APPS_SECTIONS) {
      const src = readRepo(componentSources[slot.id]);
      expect(src, `${slot.id} component should render number="${slot.sectionNumber}"`).toContain(
        `number="${slot.sectionNumber}"`,
      );
    }
  });

  it('has zero duplicate tool names, aliases, built-in collisions, or draft executor keys across all 8 backend teams', () => {
    expect(TOOL_PLUGIN_SLOTS.map((s) => s.team)).toEqual([
      'teamA',
      'teamB',
      'teamC',
      'teamD',
      'teamE',
      'teamF',
      'teamG',
      'teamH',
    ]);

    const animaSrc = readRepo('supabase/functions/anima-tool-execute/index.ts');
    const schemaBlock = animaSrc.slice(
      animaSrc.indexOf('const TOOL_SCHEMAS'),
      animaSrc.indexOf('function ', animaSrc.indexOf('const TOOL_SCHEMAS')),
    );
    const builtinToolNames = new Set(
      [...schemaBlock.matchAll(/name:\s*"([a-z0-9_]+)"/g)].map((m) => m[1]),
    );
    expect(builtinToolNames.size).toBeGreaterThanOrEqual(12);

    const seenNamesAndAliases = new Map<string, string>();
    for (const slot of TOOL_PLUGIN_SLOTS) {
      for (const tool of slot.tools) {
        expect(
          builtinToolNames.has(tool.name),
          `Tool "${tool.name}" (${slot.team}) collides with built-in tool`,
        ).toBe(false);
        expect(
          seenNamesAndAliases.has(tool.name),
          `Duplicate tool name "${tool.name}" (first in ${seenNamesAndAliases.get(tool.name)}, again in ${slot.team})`,
        ).toBe(false);
        seenNamesAndAliases.set(tool.name, slot.team);
        expect(findToolPlugin(tool.name)?.name).toBe(tool.name);

        for (const alias of tool.aliases ?? []) {
          expect(
            builtinToolNames.has(alias),
            `Alias "${alias}" (${slot.team}) collides with built-in tool`,
          ).toBe(false);
          expect(
            seenNamesAndAliases.has(alias),
            `Duplicate tool alias "${alias}" (first in ${seenNamesAndAliases.get(alias)}, again in ${slot.team})`,
          ).toBe(false);
          seenNamesAndAliases.set(alias, slot.team);
          expect(findToolPlugin(alias)?.name).toBe(tool.name);
        }
      }
    }
    expect(ALL_TOOL_PLUGINS.length).toBeGreaterThanOrEqual(25);

    const seenExecutors = new Map<string, string>();
    for (const slot of TOOL_PLUGIN_SLOTS) {
      for (const rawKey of Object.keys(slot.draftExecutors ?? {})) {
        const key = rawKey.trim().toLowerCase();
        expect(key).toMatch(/^[a-z0-9_]+:[a-z0-9_]+$/);
        expect(
          seenExecutors.has(key),
          `Duplicate draft executor "${key}" (first in ${seenExecutors.get(key)}, again in ${slot.team})`,
        ).toBe(false);
        seenExecutors.set(key, slot.team);
        const [provider, actionKind] = key.split(':');
        expect(typeof getRegisteredDraftExecutor(provider, actionKind)).toBe('function');
      }
    }
    expect(seenExecutors.size).toBeGreaterThanOrEqual(18);
  });

  it('merges all 26 new Edge Functions into supabase/config.toml with zero duplicates and zero leftover function.toml files', () => {
    const leftover = readdirSync(join(process.cwd(), 'supabase/functions'), { withFileTypes: true })
      .filter((e) => e.isDirectory() && !e.name.startsWith('_'))
      .filter((e) => existsSync(join(process.cwd(), `supabase/functions/${e.name}/function.toml`)))
      .map((e) => e.name);
    expect(leftover).toEqual([]);

    const configToml = readRepo('supabase/config.toml');
    const matches = [...configToml.matchAll(/^\s*\[functions\.([^\]]+)\]\s*\n\s*verify_jwt\s*=\s*(\w+)/gm)];
    const seen = new Set<string>();
    const dupes: string[] = [];
    const byName = new Map<string, string>();
    for (const m of matches) {
      if (seen.has(m[1])) dupes.push(m[1]);
      seen.add(m[1]);
      byName.set(m[1], m[2]);
    }
    expect(dupes).toEqual([]);

    for (const fn of WAVE_EDGE_FUNCTIONS) {
      expect(byName.get(fn), `${fn} must be registered with verify_jwt = false in supabase/config.toml`).toBe('false');
    }
  });

  it('classifies every new Wave 0-2 table for account portability and keeps every secret/hash/commons table excluded', () => {
    const portableSet = new Set(PORTABLE_TABLES.map((t) => t.name));
    const excludedSet = new Set<string>(EXCLUDED_PORTABILITY_TABLES);
    const deferredSet = new Set<string>(DEFERRED_WAVE_USER_TABLES);

    // Every newly excluded secret/hash/operational table must be in EXCLUDED_PORTABILITY_TABLES and NOT in PORTABLE_TABLES.
    for (const tbl of EXCLUDED_WAVE_SECRET_AND_OPERATIONAL_TABLES) {
      expect(excludedSet.has(tbl), `${tbl} must be listed in EXCLUDED_PORTABILITY_TABLES`).toBe(true);
      const bareName = tbl.replace(/^private\./, '');
      expect(portableSet.has(tbl)).toBe(false);
      expect(portableSet.has(bareName)).toBe(false);
    }

    // Every table created by the 11 migrations must be accounted for in either excluded or deferred classification.
    const createdTables: string[] = [];
    for (const file of WAVE_MIGRATIONS) {
      const sql = readRepo(`supabase/migrations/${file}`);
      for (const m of sql.matchAll(/CREATE\s+TABLE(?:\s+IF\s+NOT\s+EXISTS)?\s+([a-z0-9_.]+)/gi)) {
        createdTables.push(m[1].toLowerCase());
      }
    }
    expect(createdTables.length).toBeGreaterThanOrEqual(35);
    for (const fullName of createdTables) {
      const normalized = fullName.startsWith('public.') ? fullName.slice('public.'.length) : fullName;
      expect(
        excludedSet.has(normalized) || deferredSet.has(normalized) || portableSet.has(normalized),
        `Table ${fullName} is unclassified in account portability`,
      ).toBe(true);
    }
  });

  it('propagates 24h untrusted sensory taint consistently across Team B -> Wave 0 external drafts using canonical thread:<id> keys', async () => {
    const teamBSrc = readRepo('supabase/functions/_shared/tools/slots/teamB.ts');
    const chatMultiSrc = readRepo('supabase/functions/chat-multi/index.ts');
    expect(teamBSrc).toContain('`thread:${ctx.threadId}`');
    expect(chatMultiSrc).toContain('`thread:${thread_id}`');

    // Verify end-to-end taint propagation (including backward-compat bare thread ID rows)
    const taints: Array<Record<string, unknown>> = [];
    const drafts: Array<Record<string, unknown>> = [];

    const mockDb = {
      from(table: string) {
        if (table === 'untrusted_session_taints') {
          const filters: Array<(r: Record<string, unknown>) => boolean> = [];
          const q: TaintQuery = {
            select: () => q,
            insert: async (val) => {
              taints.push({ ...val });
              return { data: val, error: null };
            },
            eq: (col, val) => {
              filters.push((r) => r[col] === val);
              return q;
            },
            in: (col, vals) => {
              filters.push((r) => vals.includes(r[col]));
              return q;
            },
            gt: (col, val) => {
              filters.push((r) => String(r[col] ?? '') > String(val));
              return q;
            },
            order: () => q,
            limit: async (n) => ({
              data: taints.filter((r) => filters.every((fn) => fn(r))).slice(0, n),
              error: null,
            }),
          };
          return q;
        }
        if (table === 'external_drafts') {
          return {
            insert: (val: Record<string, unknown>) => {
              const row = {
                id: uuid(),
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
                ...val,
              };
              drafts.push(row);
              return {
                select: () => ({
                  single: async () => ({ data: row, error: null }),
                }),
              };
            },
          };
        }
        throw new Error(`Unexpected table ${table}`);
      },
    } as unknown as TaintDbClient & DraftDbClient;

    const userId = uuid();
    const threadId = uuid();
    const legacyThreadId = uuid();

    // 1. Canonical thread:<id> taint recorded on sensory recall propagates to createExternalDraft.
    await recordUntrustedTaint(mockDb, {
      userId,
      agentId: 'luca',
      sessionKey: `thread:${threadId}`,
      sourceKind: 'sensory_memory',
      sourceRef: 'sm-1',
    });
    const draft = await createExternalDraft(mockDb, {
      userId,
      agentId: 'luca',
      threadId,
      provider: 'github_builder',
      actionKind: 'create_issue',
      title: 'Follow-up issue',
      payload: { repo: 'polyphonic/app', title: 'Follow-up' },
    });
    expect(draft.untrusted_origin).toBe(true);

    // 2. Defense-in-depth: a pre-existing bare-UUID taint row is ALSO caught when checking `thread:<id>`.
    await recordUntrustedTaint(mockDb, {
      userId,
      agentId: 'luca',
      sessionKey: legacyThreadId,
      sourceKind: 'sensory_memory',
      sourceRef: 'sm-legacy',
    });
    const legacyCheck = await isSessionTainted(mockDb, {
      userId,
      agentId: 'luca',
      sessionKey: `thread:${legacyThreadId}`,
    });
    expect(legacyCheck.tainted).toBe(true);
    expect(legacyCheck.latestSourceKind).toBe('sensory_memory');
  });

  it('keeps all Wave 1-2 feature stylesheets free of nonexistent theme tokens', () => {
    const waveCssFiles = [
      'src/features/circles/CirclePanels.css',
      'src/features/commons/collaborations/collaborations.css',
      'src/features/craft/CraftWorkshopPanel.css',
      'src/features/github-builder/github-builder.css',
      'src/features/habits/habits.css',
      'src/features/messaging-channels/channels.css',
      'src/features/mind-mail/mind-mail.css',
      'src/features/portability/portability.css',
      'src/features/publishing/publishing.css',
      'src/features/rhythm/DailyRhythmPanel.css',
      'src/features/sensory-memory/sensory-memory.css',
      'src/features/taste/taste.css',
      'src/features/vaults/KnowledgeVaultsPanel.css',
      'src/components/drafts/ExternalDraftCard.css',
    ];

    const forbiddenTokens = ['--bg-base', '--mn-bg', '--mn-base', '--ch-muted'];
    for (const rel of waveCssFiles) {
      const css = readRepo(rel);
      for (const token of forbiddenTokens) {
        expect(css, `${rel} must not reference nonexistent token ${token}`).not.toContain(`var(${token}`);
      }
    }

    // Commons collaborations CSS must use Commons' real `--ch-panel` token (not `--ch-surface`).
    const collabCss = readRepo('src/features/commons/collaborations/collaborations.css');
    expect(collabCss).not.toContain('var(--ch-surface');
    expect(collabCss).toContain('var(--ch-panel');

    // Habits active tab pill must not alias `--surface-raised` (which equals `--surface-2` on the track).
    const habitsCss = readRepo('src/features/habits/habits.css');
    expect(habitsCss).not.toContain('var(--surface-raised');
  });
});
