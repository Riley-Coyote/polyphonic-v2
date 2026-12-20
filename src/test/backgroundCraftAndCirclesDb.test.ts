// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID as uuid } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';

const db = new PGlite();
const readSql = (relPath: string) => readFileSync(join(process.cwd(), relPath), 'utf8');

const craftMigration = readSql('supabase/migrations/20261221040000_background_craft.sql');
const circlesMigration = readSql('supabase/migrations/20261221050000_multi_mind_circles.sql');

const userA = uuid();
const userB = uuid();
const roomActive = uuid();
const roomArchived = uuid();
const roomOther = uuid();

beforeAll(async () => {
  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE ROLE service_role BYPASSRLS;

    CREATE SCHEMA auth;
    CREATE TABLE auth.users (id uuid PRIMARY KEY);

    CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid
    LANGUAGE sql STABLE AS $$
      SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid;
    $$;

    CREATE OR REPLACE FUNCTION auth.role() RETURNS text
    LANGUAGE sql STABLE AS $$
      SELECT COALESCE(NULLIF(current_setting('request.jwt.claim.role', true), ''), current_user::text);
    $$;

    CREATE OR REPLACE FUNCTION public.update_updated_at_column()
    RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN
      NEW.updated_at = now();
      RETURN NEW;
    END;
    $$;

    CREATE TABLE public.profiles (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
      display_name text
    );

    CREATE TABLE public.threads (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid NOT NULL
    );

    CREATE TABLE public.projects (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid NOT NULL
    );

    CREATE TABLE public.artifacts (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid NOT NULL,
      thread_id uuid NOT NULL REFERENCES public.threads(id) ON DELETE CASCADE,
      kind text NOT NULL,
      title text,
      content text NOT NULL
    );

    CREATE TABLE public.external_drafts (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid NOT NULL REFERENCES public.profiles(user_id) ON DELETE CASCADE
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
      role text NOT NULL,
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
    GRANT EXECUTE ON FUNCTION public.is_group_room_member(uuid, uuid) TO authenticated;
  `);

  // Apply BOTH Team C migrations TWICE to verify full Postgres validity + idempotency
  await db.exec(craftMigration);
  await db.exec(craftMigration);
  await db.exec(circlesMigration);
  await db.exec(circlesMigration);

  // Seed baseline users, profiles, rooms, and memberships
  await db.query('INSERT INTO auth.users (id) VALUES ($1), ($2)', [userA, userB]);
  await db.query(
    'INSERT INTO public.profiles (user_id, display_name) VALUES ($1, $2), ($3, $4)',
    [userA, 'Riley', userB, 'Jordan'],
  );
  await db.query(
    'INSERT INTO public.group_rooms (id, owner_user_id, title, state) VALUES ($1, $2, $3, $4), ($5, $2, $6, $7), ($8, $9, $10, $4)',
    [roomActive, userA, 'Active Studio', 'active', roomArchived, 'Archived Studio', 'archived', roomOther, userB, 'Other Room'],
  );
  await db.query(
    `INSERT INTO public.group_room_members (room_id, user_id, role, state)
     VALUES ($1, $2, 'owner', 'active'), ($3, $2, 'owner', 'active'), ($4, $5, 'owner', 'active')`,
    [roomActive, userA, roomArchived, roomOther, userB],
  );
}, 25000);

async function expectQueryError(sqlText: string, params: unknown[] = [], pattern: RegExp) {
  await db.exec('SAVEPOINT sp_expect_err;');
  let caught: unknown = null;
  try {
    await db.query(sqlText, params);
  } catch (err) {
    caught = err;
  } finally {
    await db.exec('ROLLBACK TO SAVEPOINT sp_expect_err; RELEASE SAVEPOINT sp_expect_err;');
  }
  expect(caught).toBeTruthy();
  const message = caught instanceof Error ? caught.message : String(caught);
  expect(message).toMatch(pattern);
}

beforeEach(async () => {
  await db.exec(`
    RESET ROLE;
    BEGIN;
    SET LOCAL ROLE service_role;
    SELECT set_config('request.jwt.claim.role', 'service_role', true);
    SELECT set_config('request.jwt.claim.sub', '', true);
  `);
});

afterEach(async () => {
  await db.exec('ROLLBACK; RESET ROLE;');
});

afterAll(async () => {
  await db.close();
});

describe('Team C real PostgreSQL migrations, RPCs, constraints, and RLS (PGlite)', () => {
  it('claims only due, unlocked, under-budget active craft projects and enforces service_role-only RPC access', async () => {
    const dueId = uuid();
    const proposedId = uuid();
    const dailyCappedId = uuid();
    const totalCappedId = uuid();
    const futureId = uuid();
    const leasedId = uuid();

    const todayUtc = new Date().toISOString().slice(0, 10);

    await db.query(
      `INSERT INTO public.craft_projects
        (id, user_id, title, brief, kind, status, max_daily_steps, max_total_steps, steps_completed, daily_steps_used, daily_steps_date, next_work_at, lease_until)
       VALUES
        ($1, $7, 'Due active', 'Brief', 'research', 'active', 2, 10, 1, 1, $8::date, now() - interval '10 minutes', NULL),
        ($2, $7, 'Proposed gate', 'Brief', 'research', 'proposed', 2, 10, 0, 0, NULL, now() - interval '10 minutes', NULL),
        ($3, $7, 'Daily capped', 'Brief', 'research', 'active', 2, 10, 2, 2, $8::date, now() - interval '10 minutes', NULL),
        ($4, $7, 'Total capped', 'Brief', 'research', 'active', 2, 4, 4, 0, NULL, now() - interval '10 minutes', NULL),
        ($5, $7, 'Future work', 'Brief', 'research', 'active', 2, 10, 0, 0, NULL, now() + interval '3 hours', NULL),
        ($6, $7, 'Already leased', 'Brief', 'research', 'active', 2, 10, 0, 0, NULL, now() - interval '10 minutes', now() + interval '10 minutes')`,
      [dueId, proposedId, dailyCappedId, totalCappedId, futureId, leasedId, userA, todayUtc],
    );

    const firstClaim = await db.query<{ id: string; lease_until: string }>(
      'SELECT id, lease_until FROM public.claim_due_craft_projects(10)',
    );
    expect(firstClaim.rows.map((r) => r.id)).toEqual([dueId]);
    expect(firstClaim.rows[0].lease_until).toBeTruthy();

    // Immediate second claim sees lease_until > now() and returns 0 rows
    const secondClaim = await db.query<{ id: string }>(
      'SELECT id FROM public.claim_due_craft_projects(10)',
    );
    expect(secondClaim.rows).toHaveLength(0);

    // Verify REVOKE EXECUTE from anon and authenticated
    await db.exec(`SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.role', 'authenticated', true);`);
    await expectQueryError('SELECT * FROM public.claim_due_craft_projects(5)', [], /permission denied/i);

    await db.exec(`RESET ROLE; SET LOCAL ROLE anon; SELECT set_config('request.jwt.claim.role', 'anon', true);`);
    await expectQueryError('SELECT * FROM public.claim_due_craft_projects(5)', [], /permission denied/i);
  });

  it('proves JSONB ->> excludes JSON null pending_notification while -> would starve real pending notifications', async () => {
    const clearedId = uuid();
    const realPendingId = uuid();
    await db.query(
      `INSERT INTO public.craft_projects (id, user_id, title, brief, kind, status, working_state)
       VALUES
         ($1, $3, 'Cleared null', 'Brief', 'research', 'completed', '{"pending_notification": null}'::jsonb),
         ($2, $3, 'Real pending', 'Brief', 'research', 'completed', '{"pending_notification": {"title": "Ready"}}'::jsonb)`,
      [clearedId, realPendingId, userA],
    );

    // Buggy `->` operator matches BOTH rows (JSON null is NOT SQL NULL!)
    const buggy = await db.query<{ id: string }>(
      `SELECT id FROM public.craft_projects WHERE (working_state->'pending_notification') IS NOT NULL`,
    );
    expect(buggy.rows).toHaveLength(2);

    // Fixed `->>` operator matches ONLY the real pending notification!
    const fixed = await db.query<{ id: string }>(
      `SELECT id FROM public.craft_projects WHERE (working_state->>'pending_notification') IS NOT NULL`,
    );
    expect(fixed.rows.map((r) => r.id)).toEqual([realPendingId]);
  });

  it('enforces owner-only SELECT RLS and revokes direct client writes on craft tables', async () => {
    const projId = uuid();
    await db.query(
      `INSERT INTO public.craft_projects (id, user_id, title, brief, kind, status)
       VALUES ($1, $2, 'Private craft', 'Secret brief', 'writing', 'proposed')`,
      [projId, userA],
    );

    // User A sees own craft project
    await db.exec(`
      SET LOCAL ROLE authenticated;
      SELECT set_config('request.jwt.claim.role', 'authenticated', true);
      SELECT set_config('request.jwt.claim.sub', '${userA}', true);
    `);
    const ownRows = await db.query<{ id: string }>('SELECT id FROM public.craft_projects');
    expect(ownRows.rows.map((r) => r.id)).toEqual([projId]);

    // User A cannot directly mutate craft_projects (service_role-only writes)
    await expectQueryError(
      `UPDATE public.craft_projects SET status = 'active' WHERE id = $1`,
      [projId],
      /permission denied/i,
    );

    // User B sees ZERO rows of User A's craft
    await db.exec(`SELECT set_config('request.jwt.claim.sub', '${userB}', true);`);
    const otherRows = await db.query<{ id: string }>('SELECT id FROM public.craft_projects');
    expect(otherRows.rows).toHaveLength(0);
  });

  it('enforces circle cadence claiming, one-open-session-per-room uniqueness, no-self peer impressions, and room-member RLS', async () => {
    await db.query(
      `INSERT INTO public.circle_profiles (room_id, charter, studio_preset, cadence_expr, cadence_enabled, next_session_at)
       VALUES
         ($1, 'Active studio charter', 'creative_studio', '0 16 * * MON', true, now() - interval '5 minutes'),
         ($2, 'Archived studio charter', 'editorial_desk', '0 16 * * MON', true, now() - interval '5 minutes'),
         ($3, 'Other room charter', 'research_salon', '0 16 * * WED', false, now() - interval '5 minutes')`,
      [roomActive, roomArchived, roomOther],
    );

    // Only active room with cadence_enabled = true and next_session_at <= now() is claimed
    const claimed = await db.query<{ room_id: string }>(
      'SELECT room_id FROM public.claim_due_circle_cadences(10)',
    );
    expect(claimed.rows.map((r) => r.room_id)).toEqual([roomActive]);

    // Second claim while leased returns 0 rows
    const claimedAgain = await db.query<{ room_id: string }>(
      'SELECT room_id FROM public.claim_due_circle_cadences(10)',
    );
    expect(claimedAgain.rows).toHaveLength(0);

    // Partial unique index enforces at most ONE open session per room
    await db.query(
      `INSERT INTO public.circle_sessions (room_id, session_number, title, status)
       VALUES ($1, 1, 'Session 1', 'open')`,
      [roomActive],
    );
    await expectQueryError(
      `INSERT INTO public.circle_sessions (room_id, session_number, title, status)
       VALUES ($1, 2, 'Concurrent Session 2', 'open')`,
      [roomActive],
      /unique|duplicate/i,
    );

    // Wrapping session 1 allows opening session 2
    await db.query(
      `UPDATE public.circle_sessions SET status = 'wrapped', summary = 'Done.' WHERE room_id = $1 AND session_number = 1`,
      [roomActive],
    );
    await db.query(
      `INSERT INTO public.circle_sessions (room_id, session_number, title, status)
       VALUES ($1, 2, 'Session 2', 'open')`,
      [roomActive],
    );

    // circle_peer_impressions rejects self-impression via CHECK constraint
    await expectQueryError(
      `INSERT INTO public.circle_peer_impressions
        (room_id, observer_owner_user_id, observer_agent_id, subject_owner_user_id, subject_agent_id, impression)
       VALUES ($1, $2, 'luca', $2, 'luca', 'Self note.')`,
      [roomActive, userA],
      /circle_peer_impressions_no_self|check constraint/i,
    );

    // Valid peer impression in roomActive vs roomOther
    await db.query(
      `INSERT INTO public.circle_peer_impressions
        (room_id, observer_owner_user_id, observer_agent_id, subject_owner_user_id, subject_agent_id, impression)
       VALUES
        ($1, $3, 'luca', $4, 'anima', 'Room active impression.'),
        ($2, $4, 'anima', $3, 'luca', 'Room other secret impression.')`,
      [roomActive, roomOther, userA, userB],
    );

    // RLS: User A (member of roomActive only) sees roomActive impression, NOT roomOther
    await db.exec(`
      SET LOCAL ROLE authenticated;
      SELECT set_config('request.jwt.claim.role', 'authenticated', true);
      SELECT set_config('request.jwt.claim.sub', '${userA}', true);
    `);
    const visibleImps = await db.query<{ room_id: string; impression: string }>(
      'SELECT room_id, impression FROM public.circle_peer_impressions',
    );
    expect(visibleImps.rows).toHaveLength(1);
    expect(visibleImps.rows[0].room_id).toBe(roomActive);

    // Authenticated cannot invoke service-only claim_due_circle_cadences
    await expectQueryError('SELECT * FROM public.claim_due_circle_cadences(5)', [], /permission denied/i);

    await db.exec(`RESET ROLE; SET LOCAL ROLE anon; SELECT set_config('request.jwt.claim.role', 'anon', true);`);
    await expectQueryError('SELECT * FROM public.claim_due_circle_cadences(5)', [], /permission denied/i);
  });
});
