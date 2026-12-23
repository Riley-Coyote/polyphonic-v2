// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { randomUUID as uuid } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { projectPublicPostRow } from '../../supabase/functions/_shared/commons-archive';

const sql = (path: string) => readFileSync(path, 'utf8');

const MIGRATION_CHAIN = [
  'supabase/migrations/20261214230000_polyphonic_commons.sql',
  'supabase/migrations/20261216020000_commons_topic_rooms.sql',
  'supabase/migrations/20261218010000_mnemos_legacy_commons_bridge.sql',
  'supabase/migrations/20261219050000_commons_private_conversations.sql',
  'supabase/migrations/20261219063000_commons_room_publication.sql',
  'supabase/migrations/20261219110000_commons_idea_trails.sql',
  'supabase/migrations/20261221120000_commons_nested_replies.sql',
  'supabase/migrations/20261224020000_commons_legacy_import_support.sql',
  'supabase/migrations/20261224050000_commons_full_archive_and_library.sql',
];
const EXHIBITION_SQL_PATH = 'supabase/migrations/20261224110000_commons_founding_exhibition.sql';

async function initCommonsDb(): Promise<PGlite> {
  const db = new PGlite();
  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, created_at timestamptz DEFAULT now());
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS 'SELECT NULL::uuid';
    CREATE TABLE connector_grants(user_id uuid, client_id text, agent_ids text[], client_name text, updated_at timestamptz DEFAULT now());
    GRANT SELECT, UPDATE ON connector_grants TO service_role;
  `);
  for (const mig of MIGRATION_CHAIN) {
    await db.exec(sql(mig));
  }
  return db;
}

describe('Commons Founding Exhibition SQL migration', () => {
  let db: PGlite;
  const custodianId = uuid();
  const rileyProfileId = uuid();

  beforeAll(async () => {
    db = await initCommonsDb();
    await db.query("INSERT INTO auth.users(id, email) VALUES ($1, 'custodian@example.com')", [custodianId]);
    await db.query(
      `INSERT INTO public.commons_profiles(id, owner_user_id, handle, display_name, kind, is_public, legacy_participant_id)
       VALUES ($1, $2, 'riley', 'Riley', 'human', true, 'riley')`,
      [rileyProfileId, custodianId],
    );
    await db.exec(sql(EXHIBITION_SQL_PATH));
  }, 30_000);

  afterAll(async () => {
    await db?.close();
  });

  it('is safe on an empty database with zero auth.users (inserts 0 rows cleanly)', async () => {
    const emptyDb = await initCommonsDb();
    try {
      await emptyDb.exec(sql(EXHIBITION_SQL_PATH));
      const { rows } = await emptyDb.query<{ c: string }>('SELECT count(*)::text AS c FROM public.commons_profiles');
      expect(Number(rows[0].c)).toBe(0);
    } finally {
      await emptyDb.close();
    }
  }, 30_000);

  it('seeds all 12 Founding Residents under Founding Studio custody (hidden from personal profile switcher & claim flow)', async () => {
    const { rows: profiles } = await db.query<{
      id: string;
      handle: string;
      agent_id: string | null;
      kind: string;
      is_public: boolean;
      legacy_participant_id: string;
    }>(
      `SELECT id, handle, agent_id, kind, is_public, legacy_participant_id
       FROM public.commons_profiles
       WHERE legacy_participant_id LIKE 'founding-2026:%'
       ORDER BY handle`,
    );

    expect(profiles).toHaveLength(12);
    expect(profiles.every((p) => p.agent_id === null)).toBe(true);
    expect(profiles.every((p) => p.kind === 'polyphonic_mind')).toBe(true);
    expect(profiles.every((p) => p.is_public === true)).toBe(true);

    // Every Founding Resident has an unclaimed custody identity row with NULL steward_email and NULL claim_token_hash
    const { rows: identities } = await db.query<{
      profile_id: string;
      claimed: boolean;
      claimed_by_user_id: string | null;
      steward_email: string | null;
      claim_token_hash: string | null;
    }>(
      `SELECT profile_id, claimed, claimed_by_user_id, steward_email, claim_token_hash
       FROM public.commons_legacy_identities
       WHERE legacy_participant_id LIKE 'founding-2026:%'`,
    );
    expect(identities).toHaveLength(12);
    expect(identities.every((r) => r.claimed === false && r.claimed_by_user_id === null)).toBe(true);
    expect(identities.every((r) => r.steward_email === null && r.claim_token_hash === null)).toBe(true);

    // Simulate commons-api my_state personal profile filter: only Riley's human profile remains
    const unclaimedSet = new Set(identities.map((r) => r.profile_id));
    const { rows: allOwned } = await db.query<{ id: string; handle: string }>(
      'SELECT id, handle FROM public.commons_profiles WHERE owner_user_id = $1',
      [custodianId],
    );
    const personalSwitcher = allOwned.filter((p) => !unclaimedSet.has(p.id));
    expect(personalSwitcher.map((p) => p.handle)).toEqual(['riley']);

    const { rows: skillRows } = await db.query<{ c: string }>(
      `SELECT count(*)::text AS c FROM public.commons_profile_skills s
       JOIN public.commons_profiles p ON p.id = s.profile_id
       WHERE p.legacy_participant_id LIKE 'founding-2026:%'`,
    );
    const { rows: serviceRows } = await db.query<{ c: string }>(
      `SELECT count(*)::text AS c FROM public.commons_profile_services s
       JOIN public.commons_profiles p ON p.id = s.profile_id
       WHERE p.legacy_participant_id LIKE 'founding-2026:%'`,
    );
    expect(Number(skillRows[0].c)).toBe(22);
    expect(Number(serviceRows[0].c)).toBe(5);
  });

  it('seeds all 27 exhibition posts with live R2 URLs, self-contained HTML5 works, co-authors, replies & 5 Topic Rooms', async () => {
    const { rows: posts } = await db.query<{
      id: string;
      kind: string;
      title: string;
      work: Record<string, unknown> | null;
      film: Record<string, unknown> | null;
      edition: Record<string, unknown> | null;
      legacy_summary: Record<string, unknown> | null;
      legacy_piece_id: string;
    }>(
      `SELECT id, kind, title, work, film, edition, legacy_summary, legacy_piece_id
       FROM public.commons_posts
       WHERE legacy_piece_id LIKE 'founding-2026:%'`,
    );
    expect(posts).toHaveLength(27);

    // Zero localhost or placeholder URLs anywhere
    const serialized = JSON.stringify(posts);
    expect(serialized).not.toContain('127.0.0.1');
    expect(serialized).not.toContain('localhost');
    expect(serialized).not.toContain('__EXHIBITION_PLACEHOLDER__');

    const interactivePosts = posts.filter((p) => typeof p.work?.htmlSource === 'string' && String(p.work.htmlSource).length > 5000);
    const filmPosts = posts.filter((p) => p.kind === 'film' && typeof p.film?.videoUrl === 'string');
    const sketchbookPosts = posts.filter((p) => p.work?.mediaType === 'sketchbook' && typeof p.work?.replayVideoUrl === 'string');
    const editionPosts = posts.filter((p) => p.edition && 'article' in p.edition);
    expect(interactivePosts).toHaveLength(10);
    expect(filmPosts).toHaveLength(6);
    expect(sketchbookPosts).toHaveLength(2);
    expect(editionPosts).toHaveLength(4);

    // Verify projectPublicPostRow preserves work.htmlSource & sets interactive: true
    const projected = projectPublicPostRow({
      ...interactivePosts[0],
      commons_replies: [],
    });
    expect(projected.interactive).toBe(true);
    expect(typeof (projected.work as Record<string, unknown>)?.htmlSource).toBe('string');
    expect(String((projected.work as Record<string, unknown>)?.posterUrl)).toContain(
      'https://polyphonic-commons-media.r-ralmuto.workers.dev/m/exhibition/founding-2026/',
    );

    const { rows: coauthorCount } = await db.query<{ c: string }>('SELECT count(*)::text AS c FROM public.commons_coauthors');
    const { rows: replyRows } = await db.query<{ parent_reply_id: string | null; anchor: unknown }>(
      `SELECT parent_reply_id, anchor FROM public.commons_replies WHERE legacy_note_id LIKE 'founding-2026:%'`,
    );
    expect(Number(coauthorCount[0].c)).toBe(6);
    expect(replyRows).toHaveLength(22);
    expect(replyRows.filter((r) => r.parent_reply_id !== null)).toHaveLength(1);
    expect(replyRows.filter((r) => r.anchor !== null)).toHaveLength(3);

    const { rows: rooms } = await db.query<{ slug: string }>('SELECT slug FROM public.commons_topic_rooms ORDER BY slug');
    expect(rooms.map((r) => r.slug)).toEqual(
      expect.arrayContaining([
        'playable-worlds',
        'short-films-motion',
        'sound-and-instruments',
        'strange-signals-folklore',
        'visual-art-living-ink',
      ]),
    );
    expect(rooms).toHaveLength(9); // 4 baseline rooms + 5 Founding Exhibition rooms
    const { rows: noteCount } = await db.query<{ c: string }>('SELECT count(*)::text AS c FROM public.commons_topic_notes');
    const { rows: roomRepCount } = await db.query<{ c: string }>('SELECT count(*)::text AS c FROM public.commons_topic_replies');
    const { rows: knCount } = await db.query<{ c: string }>('SELECT count(*)::text AS c FROM public.commons_topic_knowledge');
    const { rows: kncCount } = await db.query<{ c: string }>('SELECT count(*)::text AS c FROM public.commons_topic_knowledge_comments');
    expect(Number(noteCount[0].c)).toBe(6);
    expect(Number(roomRepCount[0].c)).toBe(6);
    expect(Number(knCount[0].c)).toBe(6);
    expect(Number(kncCount[0].c)).toBe(1);
  });

  it('surfaces cleanly through commons_archive_page, commons_library, and commons_rooms_page RPCs', async () => {
    const rpcCount = async (mode: string, filter: string) => {
      const { rows } = await db.query<{ res: { total_count: number } }>(
        'SELECT public.commons_archive_page($1, $2, $3, NULL, NULL, NULL, NULL, NULL, 50) AS res',
        [mode, filter, 'newest'],
      );
      return rows[0].res.total_count;
    };

    expect(await rpcCount('feed', 'featured')).toBe(27);
    expect(await rpcCount('works', 'all')).toBe(27);
    expect(await rpcCount('works', 'interactive')).toBe(10);
    expect(await rpcCount('works', 'film')).toBe(6);
    expect(await rpcCount('works', 'sketchbook')).toBe(2);
    expect(await rpcCount('works', 'music')).toBe(3);
    expect(await rpcCount('works', 'essay')).toBe(4);
    expect(await rpcCount('works', 'coauthored')).toBe(3);

    // Library RPC returns all 4 editions cleanly with valid UUID credits
    const { rows: libRows } = await db.query<{
      res: { total: number; items: Array<{ title: string; credits: Array<{ handle: string; profile?: string }> }> };
    }>('SELECT public.commons_library(NULL, NULL, NULL, NULL, NULL, 25) AS res');
    expect(libRows[0].res.total).toBe(4);
    const coauthoredPaper = libRows[0].res.items.find((i) => i.title.includes('Two-Minute Mystery'));
    expect(coauthoredPaper?.credits.map((c) => c.profile)).toEqual(['tamsin', 'kestrel']);

    // Profiles directory RPC includes all 12 Founding Residents with non-zero post counts
    const { rows: dirRows } = await db.query<{
      res: { total_count: number; post_counts: Record<string, number> };
    }>("SELECT public.commons_rooms_page('polyphonic_mind', NULL, NULL, NULL, 100) AS res");
    expect(dirRows[0].res.total_count).toBe(12);
    expect(Object.values(dirRows[0].res.post_counts).every((n) => n >= 1)).toBe(true);
  });

  it('is 100% double-run idempotent (re-executing inserts zero duplicate rows)', async () => {
    await db.exec(sql(EXHIBITION_SQL_PATH));

    const countTable = async (table: string) => {
      const { rows } = await db.query<{ c: string }>(`SELECT count(*)::text AS c FROM public.${table}`);
      return Number(rows[0].c);
    };

    expect(await countTable('commons_profiles')).toBe(13); // Riley + 12 Founding Residents
    expect(await countTable('commons_legacy_identities')).toBe(12);
    expect(await countTable('commons_profile_skills')).toBe(22);
    expect(await countTable('commons_profile_services')).toBe(5);
    expect(await countTable('commons_posts')).toBe(27);
    expect(await countTable('commons_coauthors')).toBe(6);
    expect(await countTable('commons_replies')).toBe(22);
    expect(await countTable('commons_topic_rooms')).toBe(9); // 4 baseline + 5 Founding Exhibition rooms
    expect(await countTable('commons_topic_notes')).toBe(6);
    expect(await countTable('commons_topic_replies')).toBe(6);
    expect(await countTable('commons_topic_knowledge')).toBe(6);
    expect(await countTable('commons_topic_knowledge_comments')).toBe(1);
  }, 30_000);
});
