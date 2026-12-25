import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it, vi } from 'vitest';

const observabilityHoisted = vi.hoisted(() => ({
  insertedRows: [] as Array<Record<string, unknown>>,
}));

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: (table: string) => ({
      insert: (row: Record<string, unknown>) => {
        if (table === 'client_error_log') {
          observabilityHoisted.insertedRows.push(row);
        }
        return Promise.resolve({ data: null, error: null });
      },
    }),
  },
}));

import { reportError, sanitizeLogUrl, scrubSensitiveTokens } from '@/lib/observability';

const MIGRATION_PATH = resolve(
  process.cwd(),
  'supabase/migrations/20261225090000_post_publish_security_and_sync.sql',
);
const MIGRATION_SQL = readFileSync(MIGRATION_PATH, 'utf8');

function readRepoFile(relPath: string): string {
  return readFileSync(resolve(process.cwd(), relPath), 'utf8');
}

describe('Post-publish security & sync hardening (20261225090000)', () => {
  it('is strictly additive and contains zero destructive table/column/constraint drops', () => {
    expect(MIGRATION_SQL).not.toMatch(/\bDROP\s+TABLE\b/i);
    expect(MIGRATION_SQL).not.toMatch(/\bDROP\s+COLUMN\b/i);
    expect(MIGRATION_SQL).not.toMatch(/\bDROP\s+CONSTRAINT\b/i);
    expect(MIGRATION_SQL).not.toMatch(/\bTRUNCATE\b/i);
  });

  it('applies cleanly twice on a raw empty PGlite database (double-run idempotent)', async () => {
    const db = new PGlite();
    await db.exec(`
      DO $$ BEGIN
        CREATE ROLE anon NOLOGIN;
      EXCEPTION WHEN duplicate_object THEN NULL; END $$;
      DO $$ BEGIN
        CREATE ROLE authenticated NOLOGIN;
      EXCEPTION WHEN duplicate_object THEN NULL; END $$;
      DO $$ BEGIN
        CREATE ROLE service_role NOLOGIN;
      EXCEPTION WHEN duplicate_object THEN NULL; END $$;
    `);
    await db.exec(MIGRATION_SQL);
    await db.exec(MIGRATION_SQL);
    await db.close();
  });

  it('verifies TO authenticated sync, billing_apply_refund clawback, skill example attribution, and group-attachments RLS in PGlite', async () => {
    const db = new PGlite();
    const ALICE = '11111111-1111-4111-8111-111111111111';
    const BOB = '22222222-2222-4222-8222-222222222222';
    const ROOM = '33333333-3333-4333-8333-333333333333';
    const WALLET = '44444444-4444-4444-8444-444444444444';
    const SKILL_A = '55555555-5555-4555-8555-555555555555';
    const MSG_BOB = '66666666-6666-4666-8666-666666666666';

    await db.exec(`
      DO $$ BEGIN CREATE ROLE anon NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
      DO $$ BEGIN CREATE ROLE authenticated NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
      DO $$ BEGIN CREATE ROLE service_role NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
      GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

      CREATE SCHEMA IF NOT EXISTS auth;
      GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
      CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
        SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid;
      $$;
      CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$
        SELECT COALESCE(NULLIF(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb);
      $$;
      GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
      GRANT EXECUTE ON FUNCTION auth.jwt() TO anon, authenticated, service_role;

      CREATE SCHEMA IF NOT EXISTS storage;
      GRANT USAGE ON SCHEMA storage TO anon, authenticated, service_role;
      CREATE OR REPLACE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$
        SELECT string_to_array(name, '/');
      $$;
      GRANT EXECUTE ON FUNCTION storage.foldername(text) TO anon, authenticated, service_role;

      -- Legacy table + PUBLIC-scoped policy calling has_role (simulating pre-sync live state)
      CREATE OR REPLACE FUNCTION public.has_role(p_user_id uuid, p_role text)
      RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
        SELECT false;
      $$;
      REVOKE ALL ON FUNCTION public.has_role(uuid, text) FROM PUBLIC, anon;
      GRANT EXECUTE ON FUNCTION public.has_role(uuid, text) TO authenticated, service_role;

      CREATE TABLE public.profiles (id uuid PRIMARY KEY, name text);
      ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
      GRANT SELECT ON public.profiles TO anon, authenticated;
      CREATE POLICY "Admins can view all profiles" ON public.profiles
        FOR SELECT USING (public.has_role(auth.uid(), 'admin'));

      -- Billing tables
      CREATE TABLE public.billing_wallets (
        id uuid PRIMARY KEY,
        environment text NOT NULL,
        merged_into uuid,
        monthly_balance integer NOT NULL DEFAULT 0 CHECK (monthly_balance >= 0),
        topup_balance integer NOT NULL DEFAULT 0 CHECK (topup_balance >= 0),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE public.billing_ledger (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        wallet_id uuid NOT NULL REFERENCES public.billing_wallets(id),
        entry_kind text NOT NULL CHECK (entry_kind IN ('trial_grant', 'monthly_grant', 'topup', 'debit', 'merge')),
        payment_source text NOT NULL,
        external_tx_id text UNIQUE,
        monthly_delta integer NOT NULL DEFAULT 0,
        topup_delta integer NOT NULL DEFAULT 0,
        credits integer NOT NULL,
        breakdown jsonb NOT NULL DEFAULT '{}'::jsonb,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      INSERT INTO public.billing_wallets (id, environment, monthly_balance, topup_balance)
      VALUES ('${WALLET}', 'live', 300, 500);

      -- Skill examples & parent tables
      CREATE TABLE public.messages (id uuid PRIMARY KEY, user_id uuid NOT NULL);
      CREATE TABLE public.agent_skills (id uuid PRIMARY KEY, user_id uuid NOT NULL, agent_id text NOT NULL);
      CREATE TABLE public.agent_skill_candidates (id uuid PRIMARY KEY, user_id uuid NOT NULL, agent_id text NOT NULL);
      CREATE TABLE public.agent_skill_examples (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL,
        agent_id text NOT NULL,
        skill_id uuid REFERENCES public.agent_skills(id),
        candidate_id uuid REFERENCES public.agent_skill_candidates(id),
        source_message_id uuid REFERENCES public.messages(id),
        input_example text
      );
      ALTER TABLE public.agent_skill_examples ENABLE ROW LEVEL SECURITY;
      GRANT SELECT ON public.messages, public.agent_skills, public.agent_skill_candidates TO authenticated;
      GRANT SELECT, INSERT, UPDATE, DELETE ON public.agent_skill_examples TO authenticated;
      INSERT INTO public.messages (id, user_id) VALUES ('${MSG_BOB}', '${BOB}');
      INSERT INTO public.agent_skills (id, user_id, agent_id) VALUES ('${SKILL_A}', '${ALICE}', 'luca');

      -- Group rooms storage + messages
      CREATE TABLE public.group_messages (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        room_id uuid NOT NULL,
        state text NOT NULL DEFAULT 'visible',
        attachments jsonb NOT NULL DEFAULT '[]'::jsonb,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      GRANT SELECT ON public.group_messages TO authenticated;
      CREATE OR REPLACE FUNCTION public.is_group_room_member(p_room_id uuid, p_user_id uuid DEFAULT auth.uid())
      RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
        SELECT p_room_id = '${ROOM}'::uuid AND p_user_id IN ('${ALICE}'::uuid, '${BOB}'::uuid);
      $$;
      CREATE OR REPLACE FUNCTION public.can_read_group_message(p_room_id uuid, p_created_at timestamptz, p_user_id uuid DEFAULT auth.uid())
      RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
        SELECT p_room_id = '${ROOM}'::uuid AND p_user_id IN ('${ALICE}'::uuid, '${BOB}'::uuid);
      $$;
      GRANT EXECUTE ON FUNCTION public.is_group_room_member(uuid, uuid) TO authenticated, service_role;
      GRANT EXECUTE ON FUNCTION public.can_read_group_message(uuid, timestamptz, uuid) TO authenticated, service_role;

      CREATE TABLE storage.objects (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        bucket_id text NOT NULL,
        name text NOT NULL,
        owner uuid
      );
      ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
      GRANT SELECT ON storage.objects TO authenticated;
      INSERT INTO storage.objects (bucket_id, name, owner) VALUES
        ('group-attachments', '${ROOM}/shared.png', '${ALICE}'),
        ('group-attachments', '${ROOM}/unshared-draft.png', '${ALICE}');
      INSERT INTO public.group_messages (room_id, state, attachments) VALUES
        ('${ROOM}', 'visible', '[{"bucket":"group-attachments","path":"${ROOM}/shared.png"}]'::jsonb);
    `);

    // Apply migration twice (idempotent check)
    await db.exec(MIGRATION_SQL);
    await db.exec(MIGRATION_SQL);

    // 1. Legacy policy calling has_role was narrowed to authenticated, so anon SELECT no longer hits 42501
    const polRow = await db.query<{ roles: string[] }>(
      `SELECT roles FROM pg_policies WHERE schemaname = 'public' AND tablename = 'profiles' AND policyname = 'Admins can view all profiles'`,
    );
    expect(polRow.rows[0].roles).toEqual(['authenticated']);
    await db.exec('BEGIN; SET LOCAL ROLE anon;');
    const anonProfiles = await db.query('SELECT * FROM public.profiles');
    expect(anonProfiles.rows).toEqual([]);
    await db.exec('ROLLBACK;');

    // 2. billing_apply_refund deducts refunded topup credits idempotently and spills overflow to monthly_balance
    const refund1 = await db.query<{ applied: boolean; deducted_topup: number; deducted_monthly: number; remaining_balance: number }>(
      `SELECT * FROM public.billing_apply_refund('${WALLET}', 'live', 'refund:live:ch_1:1500', 500, 0, '{"charge_id":"ch_1"}'::jsonb)`,
    );
    expect(refund1.rows[0]).toEqual({
      applied: true,
      deducted_topup: 500,
      deducted_monthly: 0,
      remaining_balance: 300,
    });
    // Replay same external_tx_id must be a no-op
    const refundReplay = await db.query<{ applied: boolean; remaining_balance: number }>(
      `SELECT applied, remaining_balance FROM public.billing_apply_refund('${WALLET}', 'live', 'refund:live:ch_1:1500', 500, 0, '{}'::jsonb)`,
    );
    expect(refundReplay.rows[0]).toEqual({ applied: false, remaining_balance: 300 });
    // Dispute on already-spent topup spills into monthly_balance and clamps safely at 0
    const refundOverflow = await db.query<{ applied: boolean; deducted_topup: number; deducted_monthly: number; remaining_balance: number }>(
      `SELECT * FROM public.billing_apply_refund('${WALLET}', 'live', 'dispute:live:dp_1', 500, 0, '{"dispute":true}'::jsonb)`,
    );
    expect(refundOverflow.rows[0]).toEqual({
      applied: true,
      deducted_topup: 0,
      deducted_monthly: 300,
      remaining_balance: 0,
    });

    // Ensure authenticated/anon cannot execute billing_apply_refund
    await db.exec(`BEGIN; SET LOCAL ROLE authenticated;`);
    await expect(
      db.query(`SELECT * FROM public.billing_apply_refund('${WALLET}', 'live', 'evil', 1, 0, '{}'::jsonb)`),
    ).rejects.toThrow();
    await db.exec('ROLLBACK;');

    // 3. agent_skill_examples rejects mismatched agent_id or cross-user source_message_id
    await db.exec(`BEGIN; SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '${ALICE}', true);`);
    await expect(
      db.query(`INSERT INTO public.agent_skill_examples (user_id, agent_id, skill_id, input_example) VALUES ('${ALICE}', 'wrong-agent', '${SKILL_A}', 'x')`),
    ).rejects.toThrow(/row-level security/i);
    await db.exec('ROLLBACK;');

    await db.exec(`BEGIN; SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '${ALICE}', true);`);
    await expect(
      db.query(`INSERT INTO public.agent_skill_examples (user_id, agent_id, skill_id, source_message_id, input_example) VALUES ('${ALICE}', 'luca', '${SKILL_A}', '${MSG_BOB}', 'x')`),
    ).rejects.toThrow(/row-level security/i);
    await db.exec('ROLLBACK;');

    await db.exec(`BEGIN; SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '${ALICE}', true);`);
    await db.query(`INSERT INTO public.agent_skill_examples (user_id, agent_id, skill_id, input_example) VALUES ('${ALICE}', 'luca', '${SKILL_A}', 'valid')`);
    await db.exec('ROLLBACK;');

    // 4. group-attachments hides unshared drafts from other members while showing shared files and own drafts
    await db.exec(`BEGIN; SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '${BOB}', true);`);
    const bobFiles = await db.query<{ name: string }>(`SELECT name FROM storage.objects ORDER BY name`);
    expect(bobFiles.rows.map((r) => r.name)).toEqual([`${ROOM}/shared.png`]);
    await db.exec('ROLLBACK;');

    await db.exec(`BEGIN; SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '${ALICE}', true);`);
    const aliceFiles = await db.query<{ name: string }>(`SELECT name FROM storage.objects ORDER BY name`);
    expect(aliceFiles.rows.map((r) => r.name)).toEqual([`${ROOM}/shared.png`, `${ROOM}/unshared-draft.png`]);
    await db.exec('ROLLBACK;');

    await db.close();
  });

  it('scrubs password-reset codes and tokens from client_error_log URLs, messages, and stacks', () => {
    expect(
      sanitizeLogUrl('https://polyphonic.chat/reset-password?code=secret-pkce-123&token_hash=abc#access_token=jwt999&type=recovery'),
    ).toBe('https://polyphonic.chat/reset-password');
    expect(
      scrubSensitiveTokens('Failed at https://polyphonic.chat/reset-password?code=secret123#access_token=tok456 with mnclaim_abcdef123456'),
    ).toBe('Failed at https://polyphonic.chat/reset-password?code=[redacted]#access_token=[redacted] with [redacted]');

    observabilityHoisted.insertedRows.length = 0;
    const origUrl = window.location.href;
    window.history.replaceState({}, '', '/reset-password?code=super-secret-code#access_token=super-secret-jwt&type=recovery');
    try {
      reportError(new Error('Recovery failed for ?token_hash=secret_hash_val'), 'manual');
      expect(observabilityHoisted.insertedRows).toHaveLength(1);
      const row = observabilityHoisted.insertedRows[0];
      const ctx = row.context as { href?: string; route?: string };
      expect(ctx.href).toMatch(/\/reset-password$/);
      expect(ctx.href).not.toContain('super-secret-code');
      expect(ctx.href).not.toContain('super-secret-jwt');
      expect(String(row.message)).not.toContain('secret_hash_val');
      expect(String(row.message)).toContain('[redacted]');
    } finally {
      window.history.replaceState({}, '', origUrl);
    }
  });

  it('verifies Stripe refund webhooks, atomic group invite claim, and terminal OpenClaw job immutability', () => {
    const webhook = readRepoFile('supabase/functions/payments-webhook/index.ts');
    expect(webhook).toContain('case "charge.refunded":');
    expect(webhook).toContain('case "charge.dispute.created":');
    expect(webhook).toContain('reconcileChargeRefund(');

    const acceptInvite = readRepoFile('supabase/functions/group-room-accept-invite/index.ts');
    expect(acceptInvite).toContain('.eq("status", "pending")');
    expect(acceptInvite.indexOf('.eq("status", "pending")')).toBeLessThan(
      acceptInvite.indexOf('.from("group_room_members")'),
    );
    expect(acceptInvite).toContain('role: "member"');
    expect(acceptInvite).toContain('can_see_history_before_join: false');

    const openclawResult = readRepoFile('supabase/functions/openclaw-register-result/index.ts');
    expect(openclawResult).toContain('if (TERMINAL.has(job.status))');
    expect(openclawResult).toContain('.in("status", ["queued", "running"])');
  });
});
