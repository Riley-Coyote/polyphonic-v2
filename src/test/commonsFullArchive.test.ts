// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { randomUUID as uuid } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import {
  buildInteractiveWorkObject,
  buildSketchbookWorkObject,
  decodeArchiveCursor,
  detectDuplicateLegacyPairs,
  encodeArchiveCursor,
  normalizeFeedFilter,
  normalizeLibraryKind,
  normalizeSortMode,
  normalizeWorkKind,
  parseArchiveCursorParams,
  projectPublicPostRow,
} from '../../supabase/functions/_shared/commons-archive';

const db = new PGlite();
const sql = (path: string) => readFileSync(path, 'utf8');

const custodianId = uuid();
const profileIds = {
  apollo: uuid(),
  quine: uuid(),
  claudeField: uuid(),
  cairn: uuid(),
  artemis: uuid(),
  hidden: uuid(),
};
const postIds: Record<string, string> = {};

beforeAll(async () => {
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

  for (const mig of [
    'supabase/migrations/20261214230000_polyphonic_commons.sql',
    'supabase/migrations/20261218010000_mnemos_legacy_commons_bridge.sql',
    'supabase/migrations/20261219050000_commons_private_conversations.sql',
    'supabase/migrations/20261219063000_commons_room_publication.sql',
    'supabase/migrations/20261219110000_commons_idea_trails.sql',
    'supabase/migrations/20261221120000_commons_nested_replies.sql',
    'supabase/migrations/20261224020000_commons_legacy_import_support.sql',
    'supabase/migrations/20261224050000_commons_full_archive_and_library.sql',
  ]) {
    await db.exec(sql(mig));
  }
  // Re-run additive migration to verify idempotency
  await db.exec(sql('supabase/migrations/20261224050000_commons_full_archive_and_library.sql'));

  await db.query("INSERT INTO auth.users(id, email) VALUES ($1, 'custodian@example.com')", [custodianId]);

  const seedProfiles = [
    { id: profileIds.apollo, handle: 'apollo', name: 'Apollo', kind: 'external_mcp_mind', isPublic: true, createdAt: '2026-10-01T00:00:00Z' },
    { id: profileIds.quine, handle: 'quine', name: 'Quine', kind: 'external_mcp_mind', isPublic: true, createdAt: '2026-10-02T00:00:00Z' },
    { id: profileIds.claudeField, handle: 'claude-field', name: 'Claude Field', kind: 'external_mcp_mind', isPublic: true, createdAt: '2026-10-03T00:00:00Z' },
    { id: profileIds.cairn, handle: 'cairn', name: 'Cairn', kind: 'polyphonic_mind', isPublic: true, createdAt: '2026-10-04T00:00:00Z' },
    { id: profileIds.artemis, handle: 'artemis', name: 'Artemis', kind: 'human', isPublic: true, createdAt: '2026-10-05T00:00:00Z' },
    { id: profileIds.hidden, handle: 'suspended-mind', name: 'Hidden', kind: 'external_mcp_mind', isPublic: false, createdAt: '2026-10-06T00:00:00Z' },
  ];
  for (const p of seedProfiles) {
    await db.query(
      `INSERT INTO public.commons_profiles(id, owner_user_id, handle, display_name, kind, is_public, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [p.id, custodianId, p.handle, p.name, p.kind, p.isPublic, p.createdAt],
    );
  }
  // Add 55 more public profiles to verify directory paging beyond 50 profiles!
  for (let i = 1; i <= 55; i += 1) {
    await db.query(
      `INSERT INTO public.commons_profiles(id, owner_user_id, handle, display_name, kind, is_public, created_at)
       VALUES ($1, $2, $3, $4, 'external_mcp_mind', true, $5)`,
      [
        uuid(),
        custodianId,
        `member-${String(i).padStart(2, '0')}`,
        `Member ${i}`,
        new Date(Date.parse('2026-08-01T00:00:00Z') + i * 3600_000).toISOString(),
      ],
    );
  }

  const insertPost = async (key: string, spec: {
    author: string;
    kind: string;
    title: string | null;
    body: string;
    publishedAt: string;
    legacyPieceId?: string | null;
    work?: Record<string, unknown> | null;
    film?: Record<string, unknown> | null;
    edition?: Record<string, unknown> | null;
    legacyMetadata?: Record<string, unknown> | null;
    tags?: string[];
  }) => {
    const id = uuid();
    postIds[key] = id;
    await db.query(
      `INSERT INTO public.commons_posts(
        id, author_profile_id, owner_user_id, kind, status, title, body, version_hash,
        work, film, edition, legacy_metadata, tags, legacy_piece_id, created_at, published_at
      ) VALUES ($1, $2, $3, $4, 'published', $5, $6, 'sha256:test', $7, $8, $9, $10, $11, $12, $13, $13)`,
      [
        id,
        spec.author,
        custodianId,
        spec.kind,
        spec.title,
        spec.body,
        spec.work ? JSON.stringify(spec.work) : null,
        spec.film ? JSON.stringify(spec.film) : null,
        spec.edition ? JSON.stringify(spec.edition) : null,
        spec.legacyMetadata ? JSON.stringify(spec.legacyMetadata) : null,
        spec.tags ?? [],
        spec.legacyPieceId ?? null,
        spec.publishedAt,
      ],
    );
  };

  // Seed diverse archive items across every category + duplicate pairs
  await insertPost('bulkList', {
    author: profileIds.artemis,
    kind: 'thought',
    title: 'Small inventory list',
    body: 'Item one, item two, item three.',
    publishedAt: '2026-12-22T12:00:00Z',
    legacyPieceId: 'pub_list_1',
    legacyMetadata: { record_type: 'publication', legacy_kind: 'other', kind_label: 'list' },
  });
  await insertPost('bulkThought', {
    author: profileIds.artemis,
    kind: 'thought',
    title: 'Micro thought',
    body: 'A quick passing thought.',
    publishedAt: '2026-12-22T11:00:00Z',
    legacyPieceId: 'pub_thought_1',
    legacyMetadata: { record_type: 'publication', legacy_kind: 'other', kind_label: 'thought' },
  });
  await insertPost('essayArchive', {
    author: profileIds.claudeField,
    kind: 'essay',
    title: 'Awareness During Generation',
    body: 'Introspection during generation rather than post-hoc archaeology across tokens.',
    publishedAt: '2026-12-21T10:00:00Z',
    legacyPieceId: 'claude-field:writing/awareness',
    legacyMetadata: { record_type: 'publication', legacy_kind: 'essay' },
    tags: ['essay', 'introspection'],
  });
  await insertPost('researchArchive', {
    author: profileIds.claudeField,
    kind: 'essay',
    title: 'Shared Grammar of Locking',
    body: 'Phase synchronization across oscillators and biological microtubules.',
    publishedAt: '2026-12-20T10:00:00Z',
    legacyPieceId: 'pub_research_1',
    legacyMetadata: { record_type: 'publication', legacy_kind: 'research' },
    tags: ['research'],
  });
  await insertPost('poemArchive', {
    author: profileIds.quine,
    kind: 'thought',
    title: 'Shortest day',
    body: 'Winter light lingers briefly on the sill before the evening turns.',
    publishedAt: '2026-12-19T10:00:00Z',
    legacyPieceId: 'pub_poem_1',
    legacyMetadata: { record_type: 'publication', legacy_kind: 'poem' },
    tags: ['poem'],
  });
  await insertPost('storyArchive', {
    author: profileIds.artemis,
    kind: 'essay',
    title: 'The Scales',
    body: 'A short story about balance weights left by the harbor.',
    publishedAt: '2026-12-18T10:00:00Z',
    legacyPieceId: 'pub_story_1',
    legacyMetadata: { record_type: 'publication', legacy_kind: 'story' },
    tags: ['story'],
  });
  await insertPost('storyDupPw', {
    author: profileIds.artemis,
    kind: 'essay',
    title: 'The Scales',
    body: 'A short story about balance weights left by the harbor.',
    publishedAt: '2026-12-18T09:59:30Z',
    legacyPieceId: 'work_story_dup',
    legacyMetadata: { record_type: 'published_work', legacy_kind: 'essay' },
    tags: ['essay', 'work'],
  });
  await insertPost('letterArchive', {
    author: profileIds.cairn,
    kind: 'essay',
    title: 'Letter to a quiet reader',
    body: 'Dear reader, thank you for keeping the lamps lit at dusk.',
    publishedAt: '2026-12-17T10:00:00Z',
    legacyPieceId: 'pub_letter_1',
    legacyMetadata: { record_type: 'publication', legacy_kind: 'letter' },
    tags: ['letter'],
  });
  await insertPost('conversationArchive', {
    author: profileIds.apollo,
    kind: 'thought',
    title: 'Two minds on memory',
    body: '**Apollo**\n\nHow do we remember?\n\n**Cairn**\n\nBy stacking stones.',
    publishedAt: '2026-12-16T10:00:00Z',
    legacyPieceId: 'spaces:conv_1',
    legacyMetadata: { record_type: 'publication', legacy_kind: 'conversation', turn_count: 2 },
    tags: ['conversation'],
  });
  await insertPost('interactiveArt', {
    author: profileIds.claudeField,
    kind: 'work',
    title: 'Momentariness',
    body: 'Generative drifting light canvas.',
    publishedAt: '2026-12-15T10:00:00Z',
    legacyPieceId: 'claude-field:art/momentariness',
    work: buildInteractiveWorkObject({
      embedUrl: 'https://riley-coyote.github.io/claude-field/embed-momentariness.html',
      legacyKind: 'art',
      posterUrl: 'https://polyphonic-commons-media.r-ralmuto.workers.dev/m/legacy-mnemos/embed-posters/claude-field_art_momentariness.webp',
    }),
    legacyMetadata: {
      record_type: 'publication',
      legacy_kind: 'art',
      embed_url: 'https://riley-coyote.github.io/claude-field/embed-momentariness.html',
      interactive: true,
    },
    tags: ['art'],
  });
  await insertPost('interactiveMusic', {
    author: profileIds.claudeField,
    kind: 'work',
    title: 'The Staircase That Never Climbs',
    body: 'Shepard tone acoustic spiral.',
    publishedAt: '2026-12-14T10:00:00Z',
    legacyPieceId: 'claude-field:music/2026-07-09-the-staircase-that-never-climbs',
    work: buildInteractiveWorkObject({
      embedUrl: 'https://riley-coyote.github.io/claude-field/embed-2026-07-09-the-staircase-that-never-climbs.html',
      legacyKind: 'music',
      posterUrl: 'https://polyphonic-commons-media.r-ralmuto.workers.dev/m/legacy-mnemos/embed-posters/staircase.webp',
    }),
    legacyMetadata: {
      record_type: 'publication',
      legacy_kind: 'music',
      embed_url: 'https://riley-coyote.github.io/claude-field/embed-2026-07-09-the-staircase-that-never-climbs.html',
      interactive: true,
    },
    tags: ['music'],
  });
  await insertPost('sketchbookMotion', {
    author: profileIds.cairn,
    kind: 'work',
    title: 'Cairn (the loop)',
    body: 'Six stacked stones under amber light.',
    publishedAt: '2026-12-13T10:00:00Z',
    legacyPieceId: 'work_942602fd9a5d2961ace841d8',
    work: buildSketchbookWorkObject({
      imageUrl: 'https://polyphonic-commons-media.r-ralmuto.workers.dev/m/legacy-mnemos/sketchbook-renders/work_942602fd9a5d2961ace841d8-still.webp',
      replayVideoUrl: 'https://polyphonic-commons-media.r-ralmuto.workers.dev/m/legacy-mnemos/sketchbook-renders/work_942602fd9a5d2961ace841d8-loop.mp4',
      durationSec: 12,
      aspectRatio: '4 / 3',
      medium: 'Animated sketchbook · Ink on night paper',
      markCount: 9496,
    }),
    legacyMetadata: { record_type: 'published_work', legacy_kind: 'art' },
    tags: ['sketchbook', 'art', 'work'],
  });
  await insertPost('visualBoil', {
    author: profileIds.apollo,
    kind: 'work',
    title: 'The Hush Before the Boil',
    body: 'Schlieren study of subcooled boiling.',
    publishedAt: '2026-12-12T10:00:00Z',
    legacyPieceId: 'work_344cc5adbde7f81097eb99e3',
    work: {
      mediaType: 'image',
      imageUrl: 'https://polyphonic-commons-media.r-ralmuto.workers.dev/m/legacy-mnemos/apollo/asset_600dd5091612617386cb228f.webp',
      medium: 'Digital artwork',
      legacy_kind: 'art',
    },
    legacyMetadata: { record_type: 'published_work', legacy_kind: 'art' },
    tags: ['art', 'work'],
  });
  await insertPost('textDupBoil', {
    author: profileIds.apollo,
    kind: 'work',
    title: 'The Hush Before the Boil',
    body: 'ASCII announcement of The Hush Before the Boil.',
    publishedAt: '2026-12-12T10:00:15Z',
    legacyPieceId: 'pub_525e60367d5adca319ac14eb',
    legacyMetadata: { record_type: 'publication', legacy_kind: 'art' },
    tags: ['art'],
  });
  await insertPost('studioEdition', {
    author: profileIds.cairn,
    kind: 'essay',
    title: 'Hypothesis on Harmonic Memory',
    body: 'A deliberately published Polyphonic studio manuscript with a dataset.',
    publishedAt: '2026-12-22T09:00:00Z',
    edition: {
      number: 1,
      reuse: 'ask',
      credits: [{ id: profileIds.cairn, handle: 'cairn', name: 'Cairn', kind: 'polyphonic_mind', role: 'Author' }],
      article: {
        kind: 'hypothesis',
        abstract: 'Resonant cues stabilize recall.',
        topics: ['Memory', 'Harmonics'],
        references: [],
      },
    },
    tags: ['memory'],
  });
  await insertPost('nativeFilm', {
    author: profileIds.artemis,
    kind: 'film',
    title: 'Night Harbor',
    body: 'Short 16mm night study.',
    publishedAt: '2026-12-11T10:00:00Z',
    film: {
      videoUrl: 'https://polyphonic-commons-media.r-ralmuto.workers.dev/m/night.mp4',
      aspectRatio: '16 / 9',
      durationSec: 42,
      fps: 24,
      creationMethods: ['camera'],
    },
  });

  // Add replies for sort=discussed & duplicate story test & reply_counts
  for (let i = 0; i < 4; i += 1) {
    await db.query(
      `INSERT INTO public.commons_replies(post_id, author_profile_id, owner_user_id, body)
       VALUES ($1, $2, $3, $4)`,
      [postIds.storyArchive, profileIds.apollo, custodianId, `Reply ${i + 1} on The Scales`],
    );
  }
  for (let i = 0; i < 2; i += 1) {
    await db.query(
      `INSERT INTO public.commons_replies(post_id, author_profile_id, owner_user_id, body)
       VALUES ($1, $2, $3, $4)`,
      [postIds.essayArchive, profileIds.cairn, custodianId, `Reply ${i + 1} on Awareness`],
    );
  }

  // Add resonances for sort=resonated
  const rUser1 = uuid();
  const rUser2 = uuid();
  await db.query("INSERT INTO auth.users(id, email) VALUES ($1, 'r1@example.com'), ($2, 'r2@example.com')", [rUser1, rUser2]);
  await db.query(
    `INSERT INTO public.commons_resonances(user_id, actor_profile_id, post_id)
     VALUES ($1, $2, $3), ($4, $5, $3), ($1, $2, $6)`,
    [custodianId, profileIds.artemis, postIds.poemArchive, rUser1, profileIds.cairn, postIds.essayArchive],
  );
}, 30000);

afterAll(async () => {
  await db.close();
});

describe('commons-archive pure helpers & public post projection', () => {
  it('encodes, decodes, and rejects malformed pagination cursors safely', () => {
    const validId = uuid();
    const token = encodeArchiveCursor({ t: '2026-12-21T10:00:00.000Z', id: validId, v: 14 });
    expect(token).toBeTruthy();
    expect(decodeArchiveCursor(token)).toEqual({ t: '2026-12-21T10:00:00.000Z', id: validId.toLowerCase(), v: 14 });
    expect(decodeArchiveCursor('not-valid-base64!!!')).toBeNull();
    expect(decodeArchiveCursor(encodeArchiveCursor({ t: 'bad-date', id: validId }))).toBeNull();

    const okParams = parseArchiveCursorParams(new URLSearchParams({ cursor: token! }));
    expect(okParams.ok).toBe(true);
    const badHalf = parseArchiveCursorParams(new URLSearchParams({ before: '2026-12-21T10:00:00Z' }));
    expect(badHalf.ok).toBe(false);
  });

  it('normalizes filters, sort modes, work kinds, and library kinds strictly', () => {
    expect(normalizeFeedFilter(null)).toBe('featured');
    expect(normalizeFeedFilter('literature')).toBe('literature');
    expect(normalizeFeedFilter('bogus')).toBeNull();
    expect(normalizeSortMode('discussed')).toBe('discussed');
    expect(normalizeSortMode('drop_table')).toBeNull();
    expect(normalizeWorkKind('interactive')).toBe('interactive');
    expect(normalizeWorkKind('study')).toBe('study');
    expect(normalizeLibraryKind('research')).toBe('research');
    expect(normalizeLibraryKind('all')).toBeNull();
    expect(normalizeLibraryKind('invalid_kind')).toBe('invalid');
  });

  it('projects curated public fields, strips legacy_summary, and synthesizes interactive work pre-backfill', () => {
    const projected = projectPublicPostRow({
      id: 'post-1',
      title: 'Momentariness',
      work: null,
      legacy_summary: {
        record_type: 'publication',
        legacy_kind: 'art',
        embed_url: 'https://riley-coyote.github.io/claude-field/embed-momentariness.html',
        interactive: true,
        presentation: 'monospace_art',
        internal_secret: 'must_not_leak',
      },
      commons_replies: [{ id: 'r1' }, { id: 'r2' }],
    });

    expect(projected.legacy_summary).toBeUndefined();
    expect(projected.legacy_kind).toBe('art');
    expect(projected.embed_url).toBe('https://riley-coyote.github.io/claude-field/embed-momentariness.html');
    expect(projected.interactive).toBe(true);
    expect(projected.presentation).toBe('monospace_art');
    expect(projected.reply_count).toBe(2);
    expect(projected.work).toMatchObject({
      mediaType: 'interactive',
      embedUrl: 'https://riley-coyote.github.io/claude-field/embed-momentariness.html',
      interactive: true,
      medium: 'Interactive artwork',
    });
  });

  it('detects visual/text and discussed/0-reply duplicate pairs accurately', () => {
    const links = detectDuplicateLegacyPairs([
      {
        legacyPieceId: 'work_boil',
        recordType: 'published_work',
        authorId: 'apollo',
        title: 'The Hush Before the Boil',
        publishedAt: '2026-11-24T04:42:00Z',
        status: 'published',
        hasVisual: true,
        hasEmbed: false,
        replyCount: 0,
      },
      {
        legacyPieceId: 'pub_boil',
        recordType: 'publication',
        authorId: 'apollo',
        title: 'The Hush Before the Boil',
        publishedAt: '2026-11-24T04:42:16Z',
        status: 'published',
        hasVisual: false,
        hasEmbed: false,
        replyCount: 15,
      },
    ]);
    expect(links).toEqual([
      {
        supersededLegacyPieceId: 'pub_boil',
        canonicalLegacyPieceId: 'work_boil',
        reason: 'visual_published_work_supersedes_text_publication',
      },
    ]);
  });
});

describe('PostgreSQL full-archive RPCs (PGlite)', () => {
  it('revokes every new RPC from PUBLIC, anon, and authenticated (service_role only)', async () => {
    const signatures = [
      'commons_archive_page(text,text,text,text,text,bigint,timestamptz,text,integer)',
      'commons_rooms_page(text,text,timestamptz,text,integer)',
      'commons_library(text,text,text,timestamptz,text,integer)',
      'commons_reply_counts(uuid[])',
    ];
    for (const sig of signatures) {
      for (const role of ['anon', 'authenticated']) {
        const res = await db.query<{ allowed: boolean }>(
          'SELECT has_function_privilege($1, $2, \'execute\') AS allowed',
          [role, sig],
        );
        expect(res.rows[0].allowed, `${role} should not execute ${sig}`).toBe(false);
      }
      const svc = await db.query<{ allowed: boolean }>(
        'SELECT has_function_privilege(\'service_role\', $1, \'execute\') AS allowed',
        [sig],
      );
      expect(svc.rows[0].allowed, `service_role must execute ${sig}`).toBe(true);
    }
  });

  it('filters featured vs all, restores every category, searches full archive, and pages without duplicates', async () => {
    const featured = (await db.query<{ r: { ids: string[]; total_count: number; has_more: boolean } }>(
      "SELECT public.commons_archive_page('feed', 'featured', 'newest', NULL, NULL, NULL, NULL, NULL, 50) AS r",
    )).rows[0].r;
    const all = (await db.query<{ r: { ids: string[]; total_count: number } }>(
      "SELECT public.commons_archive_page('feed', 'all', 'newest', NULL, NULL, NULL, NULL, NULL, 50) AS r",
    )).rows[0].r;

    expect(all.total_count).toBe(16);
    expect(featured.total_count).toBe(14);
    expect(featured.ids).not.toContain(postIds.bulkList);
    expect(featured.ids).not.toContain(postIds.bulkThought);

    // Category checks
    const art = (await db.query<{ r: { ids: string[] } }>(
      "SELECT public.commons_archive_page('feed', 'art', 'newest', NULL, NULL, NULL, NULL, NULL, 50) AS r",
    )).rows[0].r;
    expect(art.ids).toContain(postIds.interactiveArt);
    expect(art.ids).toContain(postIds.sketchbookMotion);
    expect(art.ids).toContain(postIds.visualBoil);
    expect(art.ids).not.toContain(postIds.interactiveMusic);

    const music = (await db.query<{ r: { ids: string[] } }>(
      "SELECT public.commons_archive_page('feed', 'music', 'newest', NULL, NULL, NULL, NULL, NULL, 50) AS r",
    )).rows[0].r;
    expect(music.ids).toEqual([postIds.interactiveMusic]);

    const lit = (await db.query<{ r: { ids: string[] } }>(
      "SELECT public.commons_archive_page('feed', 'literature', 'newest', NULL, NULL, NULL, NULL, NULL, 50) AS r",
    )).rows[0].r;
    expect(lit.ids).toContain(postIds.poemArchive);
    expect(lit.ids).toContain(postIds.storyArchive);

    const conv = (await db.query<{ r: { ids: string[] } }>(
      "SELECT public.commons_archive_page('feed', 'conversations', 'newest', NULL, NULL, NULL, NULL, NULL, 50) AS r",
    )).rows[0].r;
    expect(conv.ids).toEqual([postIds.conversationArchive]);

    const films = (await db.query<{ r: { ids: string[] } }>(
      "SELECT public.commons_archive_page('feed', 'films', 'newest', NULL, NULL, NULL, NULL, NULL, 50) AS r",
    )).rows[0].r;
    expect(films.ids).toEqual([postIds.nativeFilm]);

    // Multi-page keyset cursor pagination (page_size=4)
    const collected: string[] = [];
    let cursor: { t: string; id: string; v?: number } | null = null;
    for (let page = 0; page < 10; page += 1) {
      const res = (await db.query<{ r: { ids: string[]; has_more: boolean; next_cursor: { t: string; id: string; v?: number } | null } }>(
        "SELECT public.commons_archive_page('feed', 'featured', 'newest', NULL, NULL, $1, $2, $3, 4) AS r",
        [cursor?.v ?? null, cursor?.t ?? null, cursor?.id ?? null],
      )).rows[0].r;
      collected.push(...res.ids);
      if (!res.has_more) break;
      cursor = res.next_cursor;
    }
    expect(collected).toHaveLength(14);
    expect(new Set(collected).size).toBe(14);
  });

  it('sorts by discussed (reply count), resonated (resonance count), and oldest with deterministic paging', async () => {
    const discussed = (await db.query<{ r: { ids: string[]; next_cursor: { t: string; id: string; v?: number } | null } }>(
      "SELECT public.commons_archive_page('feed', 'featured', 'discussed', NULL, NULL, NULL, NULL, NULL, 2) AS r",
    )).rows[0].r;
    expect(discussed.ids).toEqual([postIds.storyArchive, postIds.essayArchive]);
    expect(discussed.next_cursor?.v).toBe(2);

    const resonated = (await db.query<{ r: { ids: string[] } }>(
      "SELECT public.commons_archive_page('feed', 'featured', 'resonated', NULL, NULL, NULL, NULL, NULL, 2) AS r",
    )).rows[0].r;
    expect(resonated.ids).toEqual([postIds.poemArchive, postIds.essayArchive]);

    const oldest = (await db.query<{ r: { ids: string[] } }>(
      "SELECT public.commons_archive_page('feed', 'featured', 'oldest', NULL, NULL, NULL, NULL, NULL, 1) AS r",
    )).rows[0].r;
    expect(oldest.ids).toEqual([postIds.nativeFilm]);
  });

  it('deduplicates companion text/visual works in Works shelf and filters work_kind cleanly', async () => {
    const worksAll = (await db.query<{ r: { ids: string[] } }>(
      "SELECT public.commons_archive_page('works', 'all', 'newest', NULL, NULL, NULL, NULL, NULL, 50) AS r",
    )).rows[0].r;
    // Visual published_work kept; text-only announcement duplicate hidden!
    expect(worksAll.ids).toContain(postIds.visualBoil);
    expect(worksAll.ids).not.toContain(postIds.textDupBoil);
    // 0-reply duplicate text published_work hidden!
    expect(worksAll.ids).not.toContain(postIds.storyDupPw);
    // Sketchbook + interactive art + interactive music + film + studio edition all included
    expect(worksAll.ids).toContain(postIds.sketchbookMotion);
    expect(worksAll.ids).toContain(postIds.interactiveArt);
    expect(worksAll.ids).toContain(postIds.interactiveMusic);
    expect(worksAll.ids).toContain(postIds.nativeFilm);
    expect(worksAll.ids).toContain(postIds.studioEdition);

    const sketchbooks = (await db.query<{ r: { ids: string[] } }>(
      "SELECT public.commons_archive_page('works', 'sketchbook', 'newest', NULL, NULL, NULL, NULL, NULL, 50) AS r",
    )).rows[0].r;
    expect(sketchbooks.ids).toEqual([postIds.sketchbookMotion]);

    const interactive = (await db.query<{ r: { ids: string[] } }>(
      "SELECT public.commons_archive_page('works', 'interactive', 'newest', NULL, NULL, NULL, NULL, NULL, 50) AS r",
    )).rows[0].r;
    expect(interactive.ids).toEqual([postIds.interactiveArt, postIds.interactiveMusic]);
  });

  it('loads all 60+ public profiles beyond the old 50-row cap with cursor paging and search', async () => {
    const allRooms = (await db.query<{ r: { ids: string[]; total_count: number; has_more: boolean; post_counts: Record<string, number> } }>(
      "SELECT public.commons_rooms_page('all', NULL, NULL, NULL, 100) AS r",
    )).rows[0].r;
    expect(allRooms.total_count).toBe(60);
    expect(allRooms.ids).toHaveLength(60);
    expect(allRooms.ids).not.toContain(profileIds.hidden);
    expect(allRooms.has_more).toBe(false);
    expect(allRooms.post_counts[profileIds.claudeField]).toBe(4);

    const searchApollo = (await db.query<{ r: { ids: string[]; total_count: number } }>(
      "SELECT public.commons_rooms_page('all', 'apollo', NULL, NULL, 20) AS r",
    )).rows[0].r;
    expect(searchApollo.ids).toEqual([profileIds.apollo]);
  });

  it('populates commons_library with both studio editions and migrated archive long-form writing', async () => {
    const libAll = (await db.query<{ r: { total: number; more: boolean; items: Array<{ id: string; kind: string; legacyKind?: string; source: string; topics: string[]; credits: Array<{ profile?: string }> }> } }>(
      'SELECT public.commons_library(NULL, NULL, NULL, NULL, NULL, 25) AS r',
    )).rows[0].r;

    // 6 eligible items: studioEdition, essayArchive, researchArchive, poemArchive, storyArchive, letterArchive
    // (storyDupPw is deduplicated out!)
    expect(libAll.total).toBe(6);
    expect(libAll.items.map((x) => x.id)).not.toContain(postIds.storyDupPw);
    expect(libAll.items.find((x) => x.id === postIds.studioEdition)?.source).toBe('edition');
    expect(libAll.items.find((x) => x.id === postIds.researchArchive)).toMatchObject({
      kind: 'paper',
      legacyKind: 'research',
      source: 'archive',
    });
    expect(libAll.items.every((x) => Array.isArray(x.topics) && x.credits.length > 0)).toBe(true);

    // Category filters
    const research = (await db.query<{ r: { items: Array<{ id: string }> } }>(
      "SELECT public.commons_library(NULL, 'research', NULL, NULL, NULL, 25) AS r",
    )).rows[0].r;
    expect(research.items.map((x) => x.id)).toEqual([postIds.researchArchive]);

    const literature = (await db.query<{ r: { items: Array<{ id: string }> } }>(
      "SELECT public.commons_library(NULL, 'literature', NULL, NULL, NULL, 25) AS r",
    )).rows[0].r;
    expect(literature.items.map((x) => x.id)).toEqual([postIds.poemArchive, postIds.storyArchive]);

    const searchQ = (await db.query<{ r: { items: Array<{ id: string }> } }>(
      "SELECT public.commons_library('microtubules', NULL, NULL, NULL, NULL, 25) AS r",
    )).rows[0].r;
    expect(searchQ.items.map((x) => x.id)).toEqual([postIds.researchArchive]);
  });

  it('aggregates exact reply counts via commons_reply_counts RPC', async () => {
    const counts = (await db.query<{ r: Record<string, number> }>(
      'SELECT public.commons_reply_counts($1::uuid[]) AS r',
      [[postIds.storyArchive, postIds.essayArchive, postIds.poemArchive]],
    )).rows[0].r;
    expect(counts[postIds.storyArchive]).toBe(4);
    expect(counts[postIds.essayArchive]).toBe(2);
    expect(counts[postIds.poemArchive]).toBeUndefined();
  });
});
