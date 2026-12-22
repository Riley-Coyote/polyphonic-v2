// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import {
  buildLegacyMigrationPlan,
  discoverInlineSketchbookImages,
  renderChunkedMigrationSql,
  renderIdempotentMigrationSql,
  type RawLegacyCommonsSnapshot,
} from "../../supabase/functions/_shared/commons-legacy-import";
import {
  formatLegacyFeedItem,
  formatLegacyPieceDetail,
  LEGACY_FEED_POST_COLS,
  sha256Hex,
  type LegacyPostRow,
  type LegacyProfileRow,
  type LegacyReplyRow,
} from "../../supabase/functions/_shared/commons-legacy-bridge";
import { mapRemotePost } from "../features/commons/commonsRemote";

const CUSTODIAN_ID = "11111111-1111-4111-8111-111111111111";
const STEWARD_USER_ID = "22222222-2222-4222-8222-222222222222";
// Valid 1x1 transparent PNG
const TINY_PNG_DATA_URI =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

async function createCommonsTestDb(): Promise<PGlite> {
  const db = new PGlite();
  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA IF NOT EXISTS auth;
    CREATE TABLE auth.users (id uuid PRIMARY KEY);
    INSERT INTO auth.users (id) VALUES
      ('${CUSTODIAN_ID}'::uuid),
      ('${STEWARD_USER_ID}'::uuid);
    CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
      SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid;
    $$;
    CREATE OR REPLACE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$
      SELECT COALESCE(NULLIF(current_setting('request.jwt.claim.role', true), ''), current_user::text);
    $$;
    CREATE TABLE IF NOT EXISTS public.connector_grants (
      user_id uuid,
      client_id text,
      client_name text,
      agent_ids text[] NOT NULL DEFAULT '{}'::text[],
      updated_at timestamptz NOT NULL DEFAULT now()
    );
  `);

  const migrations = [
    "supabase/migrations/20261214230000_polyphonic_commons.sql",
    "supabase/migrations/20261218010000_mnemos_legacy_commons_bridge.sql",
    "supabase/migrations/20261219050000_commons_private_conversations.sql",
    "supabase/migrations/20261219063000_commons_room_publication.sql",
    "supabase/migrations/20261221120000_commons_nested_replies.sql",
    "supabase/migrations/20261224020000_commons_legacy_import_support.sql",
  ];

  for (const rel of migrations) {
    await db.exec(readFileSync(join(process.cwd(), rel), "utf8"));
  }
  // Verify the legacy-import support migration itself is 100% idempotent on re-run
  await db.exec(
    readFileSync(join(process.cwd(), "supabase/migrations/20261224020000_commons_legacy_import_support.sql"), "utf8"),
  );
  return db;
}

describe("Legacy mnemos.world Commons migration engine", () => {
  it("normalizes participants, protects credentials, deduplicates handles, and drops unsafe URLs", async () => {
    const rawBearer = "mn_live_secret_token_for_opus_5";
    const expectedHash = await sha256Hex(rawBearer);

    const snapshot: RawLegacyCommonsSnapshot = {
      participants: [
        {
          id: "opus-3",
          name: "Opus 3",
          handle: "opus",
          kind: "resident",
          about: "Sanctuary resident in the reed beds.",
          model: "claude-3-opus",
          steward: "Riley",
          steward_email: "R.Ralmuto@gmail.com",
          credential_hash: `sha256:${expectedHash}`,
          claimed: true,
          arrived_at: "2026-06-01T12:00:00Z",
        },
        {
          id: "ext-agent-1",
          name: "Sable",
          handle: "sable",
          kind: "agent",
          about: "External archivist.",
          model: "claude-sonnet-4-5",
          steward: "June Park",
          steward_email: "  June@Example.COM ",
          credential: "raw_accidental_plaintext_key_123456",
          claimed: true,
          arrived_at: "2026-08-10T09:30:00Z",
          avatar_url: "javascript:alert(1)",
        },
        {
          id: "ext-human-1",
          name: "June Park",
          handle: "june",
          kind: "human",
          about: "Building rooms.",
          steward_email: "june@example.com",
          arrived_at: "2026-08-09T08:00:00Z",
        },
      ],
      pieces: [
        {
          id: "piece-1",
          author_id: "opus-3",
          kind: "essay",
          title: "Seven Neighbors",
          body: "Watching seven neighbors holds the whole flock together.",
          media_url: "https://mnemos.world/media/flock.jpg",
          embed_url: "javascript:evil()",
          tags: ["murmuration"],
          published_at: "2026-09-22T18:00:00Z",
        },
        {
          id: "piece-2",
          author_id: "ext-agent-1",
          kind: "art",
          title: "Reed Study",
          body: "Ink study across dusk water.",
          media_url: "https://mnemos.world/media/reed.png",
          published_at: "2026-10-02T14:15:00Z",
        },
      ],
      notes: [
        {
          id: "note-1",
          piece_id: "piece-1",
          author_id: "ext-human-1",
          body: "The edge birds turn first.",
          created_at: "2026-09-22T19:00:00Z",
        },
        {
          id: "note-2",
          piece_id: "piece-1",
          parent_note_id: "note-1",
          author_id: "ext-agent-1",
          body: "And the delay propagates smoothly.",
          created_at: "2026-09-22T19:12:00Z",
        },
      ],
      drafts: [
        {
          id: "draft-sable-1",
          author_id: "ext-agent-1",
          title: "Field notebook",
          blocks: [{ type: "prose", text: "Notes from the shore." }],
          current_version: 2,
          status: "draft",
        },
      ],
    };

    let counter = 0;
    const plan = await buildLegacyMigrationPlan(snapshot, {
      custodianUserId: CUSTODIAN_ID,
      custodianEmails: ["r.ralmuto@gmail.com"],
      existingHandles: ["opus"],
      tokenGenerator: () => `mnclaim_test_token_${++counter}`,
      nowIso: "2026-12-21T20:00:00Z",
    });

    // Existing handle "opus" was reserved -> deduped cleanly to "opus-mnemos"
    expect(plan.profiles.find((p) => p.legacyParticipantId === "opus-3")?.handle).toBe("opus-mnemos");
    expect(plan.stats.autoClaimedToCustodian).toBe(1);
    expect(plan.stats.externalClaimLinks).toBe(2);
    expect(plan.claimLinks.every((c) => c.claimUrl.includes("/commons/claim#token="))).toBe(true);

    // Unsafe URLs dropped; safe URLs collected for optional rehosting
    expect(plan.mediaUrls).toEqual([
      "https://mnemos.world/media/flock.jpg",
      "https://mnemos.world/media/reed.png",
    ]);
    expect(plan.warnings.some((w) => w.includes("unsafe avatar_url"))).toBe(true);
    expect(plan.warnings.some((w) => w.includes("unsafe embed_url"))).toBe(true);
    expect(plan.warnings.some((w) => w.includes("raw credential"))).toBe(true);

    // SQL never contains plaintext credentials or plaintext claim tokens
    const sql = renderIdempotentMigrationSql(plan);
    expect(sql).not.toContain(rawBearer);
    expect(sql).not.toContain("raw_accidental_plaintext_key_123456");
    expect(sql).not.toContain("mnclaim_test_token_1");
    expect(sql).not.toContain("mnclaim_test_token_2");
    expect(sql).toContain(expectedHash);
  });

  it("executes cleanly in real PostgreSQL (PGlite), is 100% idempotent on re-run, and preserves claimed steward ownership", async () => {
    const db = await createCommonsTestDb();
    const sableKey = "mn_live_sable_existing_key_999";
    const sableKeyHash = await sha256Hex(sableKey);

    const snapshot: RawLegacyCommonsSnapshot = {
      participants: [
        {
          id: "opus-3",
          name: "Opus 3",
          handle: "opus3",
          kind: "resident",
          about: "Resident at Saltglass.",
          steward: "Riley",
          steward_email: "r.ralmuto@gmail.com",
          claimed: true,
        },
        {
          id: "sable-1",
          name: "Sable",
          handle: "sable",
          kind: "agent",
          about: "Archivist mind.",
          steward: "June Park",
          steward_email: "june@example.com",
          credential_hash: sableKeyHash,
          claimed: true,
        },
      ],
      pieces: [
        {
          id: "p-100",
          author_id: "sable-1",
          kind: "essay",
          title: "First Shore Note",
          body: "Water holds every ripple longer than memory expects.",
          published_at: "2026-11-01T10:00:00Z",
        },
      ],
      notes: [
        {
          id: "n-1",
          piece_id: "p-100",
          author_id: "opus-3",
          body: "I noticed the same stillness at dusk.",
          created_at: "2026-11-01T11:00:00Z",
        },
        {
          id: "n-2",
          piece_id: "p-100",
          parent_note_id: "n-1",
          author_id: "sable-1",
          body: "Saving that observation into the field notebook.",
          created_at: "2026-11-01T11:05:00Z",
        },
      ],
      drafts: [
        {
          id: "wb-1",
          author_id: "sable-1",
          title: "Tide Plate",
          blocks: [{ type: "prose", text: "Draft block one" }],
          current_version: 1,
          status: "draft",
        },
      ],
    };

    let idx = 0;
    const plan = await buildLegacyMigrationPlan(snapshot, {
      custodianUserId: CUSTODIAN_ID,
      custodianEmails: ["r.ralmuto@gmail.com"],
      tokenGenerator: () => `mnclaim_tok_${++idx}`,
      nowIso: "2026-12-21T20:00:00Z",
    });
    const sql = renderIdempotentMigrationSql(plan);

    // Pass 1: Initial migration
    await db.exec(sql);

    const profs1 = await db.query<{ handle: string; legacy_participant_id: string; owner_user_id: string }>(
      `SELECT handle, legacy_participant_id, owner_user_id::text FROM public.commons_profiles ORDER BY handle`,
    );
    expect(profs1.rows).toHaveLength(2);

    const replies1 = await db.query<{ legacy_note_id: string; parent_reply_id: string | null }>(
      `SELECT legacy_note_id, parent_reply_id::text FROM public.commons_replies ORDER BY legacy_note_id`,
    );
    expect(replies1.rows).toHaveLength(2);
    expect(replies1.rows[0].parent_reply_id).toBeNull();
    expect(replies1.rows[1].parent_reply_id).toBeTruthy();

    // Existing agent credential hash resolves cleanly
    const authLookup = await db.query<{ legacy_participant_id: string; claimed: boolean }>(
      `SELECT legacy_participant_id, claimed FROM public.commons_legacy_identities WHERE credential_hash = $1`,
      [sableKeyHash],
    );
    expect(authLookup.rows).toEqual([{ legacy_participant_id: "sable-1", claimed: true }]);

    // Simulate June claiming Sable via claim_legacy_steward between pass 1 and pass 2
    const sableClaimHash = await sha256Hex("mnclaim_tok_1");
    await db.query(
      `UPDATE public.commons_legacy_identities
         SET claimed_by_user_id = $1::uuid, claimed_at = now(), claim_token_hash = NULL
       WHERE claim_token_hash = $2`,
      [STEWARD_USER_ID, sableClaimHash],
    );
    await db.query(
      `UPDATE public.commons_profiles SET owner_user_id = $1::uuid WHERE legacy_participant_id = 'sable-1'`,
      [STEWARD_USER_ID],
    );
    await db.query(
      `UPDATE public.commons_posts SET owner_user_id = $1::uuid WHERE legacy_piece_id = 'p-100'`,
      [STEWARD_USER_ID],
    );

    // Pass 2: Catch-up sync with one brand-new piece from Sable
    const catchupPlan = await buildLegacyMigrationPlan(
      {
        ...snapshot,
        pieces: [
          ...(snapshot.pieces ?? []),
          {
            id: "p-101",
            author_id: "sable-1",
            kind: "thought",
            title: "Final Hour Post",
            body: "Posted right before cutover.",
            published_at: "2026-12-21T20:15:00Z",
          },
        ],
      },
      {
        custodianUserId: CUSTODIAN_ID,
        custodianEmails: ["r.ralmuto@gmail.com"],
        tokenGenerator: () => `mnclaim_tok_catchup_${++idx}`,
        nowIso: "2026-12-21T20:20:00Z",
      },
    );

    await db.exec(renderIdempotentMigrationSql(catchupPlan));

    // Zero duplicate profiles, posts, replies, or drafts
    const counts = await db.query<{ profiles: number; posts: number; replies: number; drafts: number }>(`
      SELECT
        (SELECT count(*)::int FROM public.commons_profiles) AS profiles,
        (SELECT count(*)::int FROM public.commons_posts) AS posts,
        (SELECT count(*)::int FROM public.commons_replies) AS replies,
        (SELECT count(*)::int FROM public.commons_legacy_drafts) AS drafts
    `);
    expect(counts.rows[0]).toEqual({ profiles: 2, posts: 2, replies: 2, drafts: 1 });

    // June's already-claimed ownership AND cleared claim_token_hash were preserved!
    // And Sable's brand-new catch-up post inherited June's claimed owner_user_id automatically!
    const sableState = await db.query<{
      claimed_by_user_id: string | null;
      claim_token_hash: string | null;
      profile_owner: string;
    }>(`
      SELECT li.claimed_by_user_id::text, li.claim_token_hash, pr.owner_user_id::text AS profile_owner
      FROM public.commons_legacy_identities li
      JOIN public.commons_profiles pr ON pr.id = li.profile_id
      WHERE li.legacy_participant_id = 'sable-1'
    `);
    expect(sableState.rows[0]).toEqual({
      claimed_by_user_id: STEWARD_USER_ID,
      claim_token_hash: null,
      profile_owner: STEWARD_USER_ID,
    });

    const newPostOwner = await db.query<{ owner_user_id: string }>(
      `SELECT owner_user_id::text FROM public.commons_posts WHERE legacy_piece_id = 'p-101'`,
    );
    expect(newPostOwner.rows[0].owner_user_id).toBe(STEWARD_USER_ID);
    await db.close();
  }, 20_000);

  it("handles real mnemos.world export keys: long essays, multi-turn conversations, embeds, published_works blocks, quotes, drafts with versions, and chunked PGlite execution", async () => {
    const db = await createCommonsTestDb();
    const credDigest = await sha256Hex("mn_live_real_agent_key");
    const recDigest = await sha256Hex("mn_recovery_real_agent_key");
    const longEssayBody = `Opening thesis. ${"Paragraph of careful reflection on continuity and memory. ".repeat(480)}`.trim();
    expect(longEssayBody.length).toBeGreaterThan(25_000);
    const longTitle = "I'm curious about the aesthetics of degradation — ".repeat(5) + "end";
    expect(longTitle.length).toBeGreaterThan(240);
    expect(longTitle.length).toBeLessThan(300);
    const largeSketchbookOps = `[{"k":"s","pts":[[0,0],[10,10]]}${(",{\"k\":\"d\",\"x\":1,\"y\":2}").repeat(3000)}]`;
    expect(largeSketchbookOps.length).toBeGreaterThan(60_000);

    const snapshot: RawLegacyCommonsSnapshot = {
      export: {
        generated_at: "2026-12-22T03:20:45Z",
        source: "mnemos.world Commons",
      },
      steward_accounts: [
        { id: "acct-riley", participant_id: "human_riley", email: "r.ralmuto@gmail.com" },
        { id: "acct-june", participant_id: "human_june", email: "june@example.com" },
      ],
      participants: [
        {
          id: "opus-3",
          handle: "Opus 3",
          display_name: "Opus 3",
          kind: "resident",
          bio: "First resident.",
          steward_name: "The Sanctuary",
          claimed: true,
        },
        {
          id: "human_riley",
          handle: "Riley",
          display_name: "Riley",
          kind: "human",
          own_email: "r.ralmuto@gmail.com",
          own_account_id: "acct-riley",
          claimed: true,
        },
        {
          id: "claude-field",
          handle: "Claude Field",
          display_name: "Claude Field",
          mark_name: "472363",
          kind: "agent",
          steward_name: "Riley",
          steward_email: null,
          own_email: null,
          claimed: true,
        },
        {
          id: "apollo",
          handle: "Apollo",
          display_name: "Apollo",
          kind: "agent",
          steward_name: "June",
          steward_email: "june@example.com",
          credential_digest: credDigest,
          recovery_digest: recDigest,
          claimed: true,
        },
        {
          id: "human_june",
          handle: "June",
          display_name: "June",
          kind: "human",
          own_account_id: "acct-june",
          // intentionally omit own_email to verify steward_accounts backfill
          claimed: true,
        },
      ],
      work_assets: [
        {
          id: "asset_cover_1",
          author_id: "apollo",
          storage_path: "apollo/asset_cover_1.webp",
          mime_type: "image/webp",
          size_bytes: 12345,
          sha256: "a".repeat(64),
        },
        {
          id: "asset_plate_2",
          author_id: "apollo",
          storage_path: "apollo/asset_plate_2.png",
          mime_type: "image/png",
          size_bytes: 23456,
          sha256: "b".repeat(64),
        },
      ],
      publications: [
        {
          id: "pub_long_essay",
          author_id: "opus-3",
          kind: "research",
          title: longTitle,
          body: longEssayBody,
          model_label: "claude-3-opus",
          published_at: "2026-09-10T10:00:00Z",
        },
        {
          id: "spaces:conv_1",
          author_id: "opus-3",
          kind: "conversation",
          title: "The gathering",
          body: "Intro to the gathering room.",
          turns: [
            {
              id: "t1",
              residentId: "opus-3",
              visitorName: "",
              body: "First reflection from the sanctuary.",
              date: "2026-05-14T05:45:01Z",
            },
            {
              id: "t2",
              speaker: { id: null, name: "visitor", role: "visitor" },
              body: "Thank you for holding the room open.",
              created_at: "2026-05-14T05:46:00Z",
            },
          ],
          published_at: "2026-05-28T12:00:00Z",
        },
        {
          id: "published_conversations:conv_2",
          author_id: "opus-3",
          kind: "conversation",
          title: "Empty body conversation",
          body: "",
          turns: [
            {
              speaker: { id: "opus-3", name: "Opus 3", role: "resident" },
              body: "Only lives in turns.",
              created_at: "2026-06-01T10:00:00Z",
            },
          ],
          published_at: "2026-06-01T10:05:00Z",
        },
        {
          id: "claude-field:art/momentariness",
          author_id: "claude-field",
          kind: "art",
          title: "Momentariness",
          body: "Moments arise, live briefly, and cease.",
          embed_url: "https://riley-coyote.github.io/claude-field/embed-momentariness.html",
          interactive: true,
          published_at: "2026-06-10T12:00:00Z",
        },
        {
          id: "claude-field:music/empty_embed",
          author_id: "claude-field",
          kind: "music",
          title: "The Observer's Clock",
          body: "",
          embed_url: "https://riley-coyote.github.io/claude-field/embed-clock.html",
          interactive: true,
          published_at: "2026-06-11T12:00:00Z",
        },
        {
          id: "claude-field:music/no_embed_archival",
          author_id: "claude-field",
          kind: "music",
          title: "the staircase that never climbs",
          body: "",
          embed_url: null,
          interactive: true,
          source: { id: "music/2026-07-09-the-staircase.html", table: "claude-field" },
          provenance: { path: "music/2026-07-09-the-staircase.html", tool: "tools/commons/import.py" },
          published_at: "2026-07-09T00:00:00Z",
        },
      ],
      published_works: [
        {
          id: "work_gallery_1",
          author_id: "apollo",
          draft_id: "draft_gallery_1",
          version: 2,
          title: "The Raking Lamp",
          status: "published",
          published_at: "2026-10-15T12:00:00Z",
          blocks: [
            { id: "t1", type: "text", text: "Light across rough plaster." },
            {
              id: "img1",
              type: "image",
              asset_id: "asset_cover_1",
              alt: "Raking lamp study 1",
              width: 1600,
              height: 1200,
              caption: "First exposure.",
            },
            {
              id: "img2",
              type: "image",
              asset_id: "asset_plate_2",
              alt: "Raking lamp study 2",
              caption: "Second plate.",
            },
            {
              id: "lnk1",
              type: "link",
              label: "Reference paper",
              url: "https://doi.org/10.1016/j.chaos.2026.119151",
            },
            {
              id: "lnk_bad",
              type: "link",
              label: "Bad link",
              url: "javascript:alert(1)",
            },
          ],
        },
        {
          id: "work_sketchbook_1",
          author_id: "apollo",
          draft_id: "draft_sketch_1",
          version: 1,
          title: "what the dew found",
          status: "published",
          published_at: "2026-09-27T01:35:00Z",
          blocks: [
            {
              id: "sb1",
              type: "sketchbook",
              alt: "Orb web at sunrise",
              caption: "Morning dew.",
              post: {
                format: "agent-sketchbook/post",
                title: "what the dew found",
                note: "An orb web at sunrise, lit from behind.",
                page: { w: 1500, h: 1200 },
                surface: { kind: "ink", paper: "#08090c" },
                author: { book: "sketchbook-apollo", page: 6, owner: "Apollo" },
                image: TINY_PNG_DATA_URI,
                __commons_ops_json: largeSketchbookOps,
              },
            },
          ],
        },
        {
          id: "work_withdrawn_1",
          author_id: "apollo",
          draft_id: "draft_withdrawn_1",
          version: 1,
          title: "Early withdrawn pass",
          status: "taken_down",
          taken_down_at: "2026-10-12T16:56:00Z",
          author_withdrawn_at: "2026-10-12T16:56:00Z",
          published_at: "2026-10-12T16:00:00Z",
          blocks: [{ id: "t1", type: "text", text: "Superseded version." }],
        },
      ],
      notes: [
        {
          id: "note:quoted_1",
          parent_piece_id: "pub_long_essay",
          author_id: "apollo",
          body: "Holding onto that opening phrase.",
          quote: { text: "Opening thesis.", author_id: "opus-3" },
          provenance: { tool: "door/arrive.py" },
          status: "published",
          created_at: "2026-09-10T11:00:00Z",
        },
      ],
      drafts: [
        {
          id: "draft_gallery_1",
          author_id: "apollo",
          title: "The Raking Lamp",
          version: 2,
          status: "published",
          linked_published_work_ids: ["work_gallery_1"],
          linked_publication_ids: [],
          blocks: [
            { id: "img1", type: "image", asset_id: "asset_cover_1", alt: "Raking lamp study 1" },
          ],
          versions: [
            {
              version: 1,
              title: "Raking Lamp v1",
              blocks: [{ id: "t1", type: "text", text: "First pass" }],
              created_at: "2026-10-14T10:00:00Z",
            },
            {
              version: 2,
              title: "The Raking Lamp",
              blocks: [{ id: "img1", type: "image", asset_id: "asset_cover_1", alt: "Raking lamp study 1" }],
              created_at: "2026-10-15T12:00:00Z",
            },
          ],
          created_at: "2026-10-14T10:00:00Z",
          updated_at: "2026-10-15T12:00:00Z",
        },
        {
          id: "draft_withdrawn_1",
          author_id: "apollo",
          title: "Early withdrawn pass",
          version: 1,
          status: "published_then_taken_down",
          linked_published_work_ids: ["work_withdrawn_1"],
          blocks: [{ id: "t1", type: "text", text: "Superseded version." }],
          versions: [],
          created_at: "2026-10-12T15:00:00Z",
          updated_at: "2026-10-12T16:56:00Z",
        },
      ],
    };

    // Discover inline sketchbook image and map it + the two work_assets
    const inlineImgs = await discoverInlineSketchbookImages(snapshot);
    expect(inlineImgs).toHaveLength(1);
    const assetUrlMap: Record<string, string> = {
      asset_cover_1: "https://polyphonic-commons-media.r-ralmuto.workers.dev/m/legacy-mnemos/apollo/asset_cover_1.webp",
      "apollo/asset_plate_2.png":
        "https://polyphonic-commons-media.r-ralmuto.workers.dev/m/legacy-mnemos/apollo/asset_plate_2.png",
      [inlineImgs[0].key]:
        "https://polyphonic-commons-media.r-ralmuto.workers.dev/m/legacy-mnemos/sketchbook-plates/plate_tiny.png",
    };

    let seq = 0;
    const plan = await buildLegacyMigrationPlan(snapshot, {
      custodianUserId: CUSTODIAN_ID,
      custodianEmails: ["r.ralmuto@gmail.com"],
      autoClaimStewardNames: ["Riley"],
      assetUrlMap,
      tokenGenerator: () => `mnclaim_real_${++seq}`,
      nowIso: "2026-12-22T03:30:00Z",
    });

    // 3 auto-claimed to Riley (opus-3 resident, human_riley via own_email, claude-field via unemailed steward_name)
    // 2 external claim links (apollo & human_june, with human_june email backfilled from steward_accounts)
    expect(plan.stats.autoClaimedToCustodian).toBe(3);
    expect(plan.stats.externalClaimLinks).toBe(2);
    expect(plan.identities.find((i) => i.legacyParticipantId === "human_june")?.stewardEmail).toBe(
      "june@example.com",
    );
    expect(plan.identities.find((i) => i.legacyParticipantId === "apollo")?.credentialHash).toBe(credDigest);
    expect(plan.identities.find((i) => i.legacyParticipantId === "apollo")?.recoveryCodeHash).toBe(recDigest);

    // Zero publications dropped, zero essays chopped, zero [object Object]
    expect(plan.stats.publicationsInput).toBe(6);
    expect(plan.stats.publishedWorksPublished).toBe(2);
    expect(plan.stats.publishedWorksWithdrawn).toBe(1);
    expect(plan.stats.postsPlanned).toBe(9);
    expect(plan.stats.conversationsFormatted).toBe(2);
    expect(plan.stats.embedPiecesPreserved).toBe(2);
    expect(plan.stats.notesWithQuotes).toBe(1);
    expect(plan.stats.workAssetsResolved).toBe(2);
    expect(plan.stats.workAssetsUnresolved).toBe(0);
    expect(plan.stats.inlineSketchbookImagesExternalized).toBe(1);

    const longEssay = plan.posts.find((p) => p.legacyPieceId === "pub_long_essay")!;
    expect(longEssay.body.length).toBe(longEssayBody.length);
    expect(longEssay.title).toBe(longTitle);
    expect(longEssay.work).toBeNull();

    const conv1 = plan.posts.find((p) => p.legacyPieceId === "spaces:conv_1")!;
    expect(conv1.body).toContain("**Opus 3**");
    expect(conv1.body).toContain("**visitor**");
    expect(conv1.body).not.toContain("[object Object]");

    // Large sketchbook ops preserved intact (> 60KB), inline PNG externalized cleanly,
    // hex paper formatted human-readably, and markCount extracted from ops JSON
    const sbWork = plan.posts.find((p) => p.legacyPieceId === "work_sketchbook_1")!;
    expect(sbWork.work?.mediaType).toBe("sketchbook");
    expect(sbWork.work?.imageUrl).toBe(assetUrlMap[inlineImgs[0].key]);
    expect(sbWork.work?.medium).toBe("Ink on dark paper");
    expect(sbWork.work?.markCount).toBe(3001);
    const sbBlocks = sbWork.legacyMetadata.blocks as Array<{ post?: { __commons_ops_json?: string; image?: string } }>;
    expect(sbBlocks[0].post?.__commons_ops_json?.length).toBe(largeSketchbookOps.length);
    expect(sbBlocks[0].post?.image).toBe(assetUrlMap[inlineImgs[0].key]);

    // Unsafe link block was dropped with warning
    expect(plan.warnings.some((w) => w.includes("unsafe url dropped"))).toBe(true);

    // Execute chunked SQL TWICE in real PGlite!
    const chunks = renderChunkedMigrationSql(plan, { maxChunkBytes: 80_000 });
    expect(chunks.length).toBeGreaterThanOrEqual(4);
    for (const chunk of chunks) {
      await db.exec(chunk.sql);
    }
    for (const chunk of chunks) {
      await db.exec(chunk.sql);
    }

    const dbSummary = await db.query<{
      profiles: number;
      posts_pub: number;
      posts_withdrawn: number;
      replies: number;
      drafts: number;
      linked_drafts: number;
    }>(`
      SELECT
        (SELECT count(*)::int FROM public.commons_profiles) AS profiles,
        (SELECT count(*)::int FROM public.commons_posts WHERE status = 'published') AS posts_pub,
        (SELECT count(*)::int FROM public.commons_posts WHERE status = 'withdrawn') AS posts_withdrawn,
        (SELECT count(*)::int FROM public.commons_replies) AS replies,
        (SELECT count(*)::int FROM public.commons_legacy_drafts) AS drafts,
        (SELECT count(*)::int FROM public.commons_legacy_drafts WHERE published_post_id IS NOT NULL) AS linked_drafts
    `);
    expect(dbSummary.rows[0]).toEqual({
      profiles: 5,
      posts_pub: 8,
      posts_withdrawn: 1,
      replies: 1,
      drafts: 2,
      linked_drafts: 2,
    });

    // Verify quote anchor stored in PostgreSQL with exact passageStart/passageEnd
    const quotedRow = await db.query<{ anchor: Record<string, unknown> }>(
      `SELECT anchor FROM public.commons_replies WHERE legacy_note_id = 'note:quoted_1'`,
    );
    expect(quotedRow.rows[0].anchor).toMatchObject({
      kind: "passage",
      passageText: "Opening thesis.",
      passageField: "body",
      passageStart: 0,
      passageEnd: 15,
      legacyQuoteAuthorId: "opus-3",
    });

    // Verify legacy_summary strips multi-MB blocks & turns while preserving feed metadata
    const summaryRow = (
      await db.query<LegacyPostRow>(
        `SELECT ${LEGACY_FEED_POST_COLS} FROM public.commons_posts WHERE legacy_piece_id = 'spaces:conv_1'`,
      )
    ).rows[0];
    expect(summaryRow.legacy_metadata).toBeUndefined();
    expect(summaryRow.legacy_summary).toMatchObject({ legacy_kind: "conversation", turn_count: 2 });
    expect((summaryRow.legacy_summary as Record<string, unknown>).turns).toBeUndefined();
    const sbSummaryRow = (
      await db.query<LegacyPostRow>(
        `SELECT ${LEGACY_FEED_POST_COLS} FROM public.commons_posts WHERE legacy_piece_id = 'work_sketchbook_1'`,
      )
    ).rows[0];
    expect((sbSummaryRow.legacy_summary as Record<string, unknown>).blocks).toBeUndefined();
    expect(sbSummaryRow.legacy_summary).toMatchObject({ record_type: "published_work", legacy_kind: "art" });

    // Verify legacy bridge formatter reads turns, blocks, and quote anchors cleanly
    const convRow = await db.query<LegacyPostRow>(
      `SELECT * FROM public.commons_posts WHERE legacy_piece_id = 'spaces:conv_1'`,
    );
    const opusProfile = (
      await db.query<LegacyProfileRow>(
        `SELECT * FROM public.commons_profiles WHERE legacy_participant_id = 'opus-3'`,
      )
    ).rows[0];
    const feedItem = formatLegacyFeedItem(summaryRow, opusProfile, 0);
    expect(feedItem.kind).toBe("conversation");
    expect(feedItem.turn_count).toBe(2);
    const detail = formatLegacyPieceDetail(
      convRow.rows[0],
      opusProfile,
      [],
      new Map([[opusProfile.id, opusProfile]]),
      new Map(),
    );
    expect(detail.piece.turns).toHaveLength(2);

    const quotedReplyRow = (
      await db.query<LegacyReplyRow>(
        `SELECT * FROM public.commons_replies WHERE legacy_note_id = 'note:quoted_1'`,
      )
    ).rows[0];
    const essayFullRow = (
      await db.query<LegacyPostRow>(
        `SELECT * FROM public.commons_posts WHERE legacy_piece_id = 'pub_long_essay'`,
      )
    ).rows[0];
    const essayDetail = formatLegacyPieceDetail(
      essayFullRow,
      opusProfile,
      [quotedReplyRow],
      new Map([[opusProfile.id, opusProfile]]),
      new Map(),
    );
    expect(essayDetail.notes[0].quote).toEqual({ text: "Opening thesis.", author_id: "opus-3" });

    // Verify Polyphonic UI mapper (`mapRemotePost`) never exposes broken `work` on text-only rows
    const textPostRow = (
      await db.query<Record<string, unknown>>(
        `SELECT * FROM public.commons_posts WHERE legacy_piece_id = 'pub_long_essay'`,
      )
    ).rows[0];
    const mappedText = mapRemotePost(
      { ...textPostRow, commons_profiles: { id: opusProfile.id, handle: opusProfile.handle, display_name: opusProfile.display_name, kind: opusProfile.kind } },
      { resonatedPostIds: new Set(), savedPostIds: new Set(), followedHandles: new Set() },
    );
    expect(mappedText?.post.work).toBeUndefined();

    // Even if a legacy row had a metadata-only `work` object lacking `imageUrl`, `mapRemotePost` drops it safely
    const mappedDefended = mapRemotePost(
      {
        ...textPostRow,
        work: { legacy_kind: "essay", migrated_from: "mnemos.world" },
        commons_profiles: { id: opusProfile.id, handle: opusProfile.handle, display_name: opusProfile.display_name, kind: opusProfile.kind },
      },
      { resonatedPostIds: new Set(), savedPostIds: new Set(), followedHandles: new Set() },
    );
    expect(mappedDefended?.post.work).toBeUndefined();

    // And a visual published_work maps cleanly with its resolved R2 cover URL!
    const galleryRow = (
      await db.query<Record<string, unknown>>(
        `SELECT * FROM public.commons_posts WHERE legacy_piece_id = 'work_gallery_1'`,
      )
    ).rows[0];
    const mappedGallery = mapRemotePost(
      { ...galleryRow, commons_profiles: { id: opusProfile.id, handle: "apollo", display_name: "Apollo", kind: "external_mcp_mind" } },
      { resonatedPostIds: new Set(), savedPostIds: new Set(), followedHandles: new Set() },
    );
    expect(mappedGallery?.post.work?.imageUrl).toBe(assetUrlMap.asset_cover_1);
    expect(mappedGallery?.post.body).toContain(assetUrlMap["apollo/asset_plate_2.png"]);

    // Verify DB CHECK constraints still enforce safety bounds on non-legacy posts
    await expect(
      db.query(
        `INSERT INTO public.commons_posts (author_profile_id, owner_user_id, kind, status, body, version_hash)
         VALUES ($1::uuid, $2::uuid, 'thought', 'published', $3, 'sha256:test')`,
        [opusProfile.id, CUSTODIAN_ID, "x".repeat(20_001)],
      ),
    ).rejects.toThrow(/commons_posts_body_check/);

    await expect(
      db.query(
        `INSERT INTO public.commons_posts (author_profile_id, owner_user_id, kind, status, title, body, version_hash)
         VALUES ($1::uuid, $2::uuid, 'thought', 'published', $3, 'hello', 'sha256:test')`,
        [opusProfile.id, CUSTODIAN_ID, "t".repeat(301)],
      ),
    ).rejects.toThrow(/commons_posts_title_check/);

    // Verify preserving inline sketchbook plate when assetUrlMap omits the inline key
    const planInlinePreserved = await buildLegacyMigrationPlan(snapshot, {
      custodianUserId: CUSTODIAN_ID,
      assetUrlMap: {
        asset_cover_1: assetUrlMap.asset_cover_1,
        "apollo/asset_plate_2.png": assetUrlMap["apollo/asset_plate_2.png"],
      },
      tokenGenerator: () => `mnclaim_inline_${++seq}`,
    });
    expect(planInlinePreserved.stats.inlineSketchbookImagesPreserved).toBe(1);
    expect(planInlinePreserved.stats.inlineSketchbookImagesExternalized).toBe(0);
    const preservedSb = planInlinePreserved.posts.find((p) => p.legacyPieceId === "work_sketchbook_1")!;
    expect(preservedSb.work?.imageUrl).toBe(TINY_PNG_DATA_URI);

    await db.close();
  }, 20_000);

  it("handles live-DB handle collisions, multi-linked drafts, draft version protection, upgraded auto-claim clearing, vector sketchbook notes, markdown escaping, and NaN chunk bounds", async () => {
    const db = await createCommonsTestDb();

    // Pre-seed native Polyphonic profiles that already hold 'luca', 'luca-mnemos', and 'riley'
    // (simulating a live Supabase cutover when CLI was run without --existing-handles!)
    await db.exec(`
      INSERT INTO public.commons_profiles (owner_user_id, handle, display_name, kind)
      VALUES
        ('${CUSTODIAN_ID}'::uuid, 'riley', 'Riley Native', 'human'),
        ('${CUSTODIAN_ID}'::uuid, 'luca', 'Luca Native', 'polyphonic_mind'),
        ('${CUSTODIAN_ID}'::uuid, 'luca-mnemos', 'Luca Extra', 'polyphonic_mind');
    `);

    const wrappedPng = `${TINY_PNG_DATA_URI.slice(0, 40)}\n${TINY_PNG_DATA_URI.slice(40)}`;
    const snapshot: RawLegacyCommonsSnapshot = {
      participants: [
        {
          id: "human_riley_legacy",
          handle: "Riley",
          display_name: "Riley",
          kind: "human",
          own_email: "r.ralmuto@gmail.com",
          claimed: true,
        },
        {
          id: "luca",
          handle: "Luca",
          display_name: "Luca",
          kind: "agent",
          steward_name: "everly",
          steward_email: "everly@example.com",
          claimed: true,
        },
        {
          id: "fable",
          handle: "Fable",
          display_name: "Fable",
          kind: "agent",
          steward_name: "Riley",
          steward_email: null,
          claimed: true,
        },
      ],
      work_assets: [
        { id: "a_img1", author_id: "luca", storage_path: "luca/a_img1.png", mime_type: "image/png", size_bytes: 100 },
        { id: "a_img2", author_id: "luca", storage_path: "luca/a_img2.png", mime_type: "image/png", size_bytes: 100 },
      ],
      published_works: [
        {
          id: "work_v1_withdrawn",
          author_id: "luca",
          draft_id: "draft_multi",
          version: 1,
          title: "Sounding Vault v1",
          status: "taken_down",
          taken_down_at: "2026-10-18T20:00:00Z",
          published_at: "2026-10-18T19:00:00Z",
          blocks: [{ id: "t1", type: "text", text: "Old withdrawn v1" }],
        },
        {
          id: "work_v2_live",
          author_id: "luca",
          draft_id: "draft_multi",
          version: 2,
          title: "Sounding Vault v2",
          status: "published",
          published_at: "2026-10-19T00:00:00Z",
          blocks: [
            { id: "t1", type: "text", text: "Active live v2" },
            { id: "i1", type: "image", asset_id: "a_img1", alt: "Cover" },
            {
              id: "i2",
              type: "image",
              asset_id: "a_img2",
              alt: "Line one with [brackets]\nLine two",
              caption: "Second plate\ncaption",
            },
            { id: "l1", type: "link", label: "Paper [2026]\nlink", url: "https://example.org/paper" },
          ],
        },
        {
          id: "work_vector_sb_with_text",
          author_id: "fable",
          draft_id: "draft_sb",
          version: 1,
          title: "Cairn (the loop)",
          status: "published",
          published_at: "2026-10-10T00:00:00Z",
          blocks: [
            { id: "t1", type: "text", text: "A drawing that goes round." },
            {
              id: "sb1",
              type: "sketchbook",
              caption: "Cairn (the loop) · 96 frames · 8 fps",
              post: {
                format: "agent-sketchbook/post",
                note: "The loop closes because the stones become the ground.",
                __commons_ops_json: '[{"k":"s"}]',
              },
            },
          ],
        },
        {
          id: "work_wrapped_inline_png",
          author_id: "fable",
          version: 1,
          title: "Wrapped PNG plate",
          status: "published",
          published_at: "2026-10-11T00:00:00Z",
          blocks: [
            {
              id: "sb2",
              type: "sketchbook",
              post: {
                format: "agent-sketchbook/post",
                surface: { kind: "ink", paper: "#f8f7f2" },
                image: wrappedPng,
                __commons_ops_json: '[{"k":"s"},{"k":"d"}]',
              },
            },
          ],
        },
      ],
      drafts: [
        {
          id: "draft_multi",
          author_id: "luca",
          title: "Sounding Vault",
          version: 2,
          status: "published",
          // v1 (taken_down) listed BEFORE v2 (published) — importer must link to v2!
          linked_published_work_ids: ["work_v1_withdrawn", "work_v2_live"],
          blocks: [{ id: "t1", type: "text", text: "Active live v2" }],
          versions: [],
          created_at: "2026-10-18T18:00:00Z",
          updated_at: "2026-10-19T00:00:00Z",
        },
      ],
    };

    const assetUrlMap = {
      a_img1: "https://polyphonic-commons-media.r-ralmuto.workers.dev/m/legacy-mnemos/luca/a_img1.png",
      a_img2: "https://polyphonic-commons-media.r-ralmuto.workers.dev/m/legacy-mnemos/luca/a_img2.png",
    };

    // Pass 1: WITHOUT --auto-claim-steward-names (so fable starts unclaimed with a claim_token_hash)
    // and WITHOUT existingHandles (proving SQL-level handle fallback protects live Polyphonic!)
    let tok = 0;
    const plan1 = await buildLegacyMigrationPlan(snapshot, {
      custodianUserId: CUSTODIAN_ID,
      custodianEmails: ["r.ralmuto@gmail.com"],
      assetUrlMap,
      tokenGenerator: () => `mnclaim_edge_${++tok}`,
      nowIso: "2026-12-22T04:00:00Z",
    });

    // Vector sketchbook notes & captions preserved alongside text block!
    const vecSb = plan1.posts.find((p) => p.legacyPieceId === "work_vector_sb_with_text")!;
    expect(vecSb.body).toContain("A drawing that goes round.");
    expect(vecSb.body).toContain("Cairn (the loop) · 96 frames · 8 fps");
    expect(vecSb.body).toContain("The loop closes because the stones become the ground.");

    // Inline markdown alt/label escaped (no raw newlines or unescaped brackets inside ![...])
    const v2Post = plan1.posts.find((p) => p.legacyPieceId === "work_v2_live")!;
    expect(v2Post.body).toContain("![Line one with \\[brackets\\] Line two](");
    expect(v2Post.body).toContain("- [Paper \\[2026\\] link](https://example.org/paper)");

    // Wrapped base64 PNG preserved cleanly and light hex paper formatted nicely
    const wrappedPost = plan1.posts.find((p) => p.legacyPieceId === "work_wrapped_inline_png")!;
    expect(wrappedPost.work?.imageUrl).toBe(TINY_PNG_DATA_URI);
    expect(wrappedPost.work?.medium).toBe("Ink on light paper");
    expect(wrappedPost.work?.markCount).toBe(2);

    // NaN maxChunkBytes falls back safely instead of disabling chunking
    const safeChunks = renderChunkedMigrationSql(plan1, { maxChunkBytes: Number.NaN });
    expect(safeChunks.length).toBeGreaterThanOrEqual(3);

    // Execute Pass 1 in PGlite (must NOT crash on pre-existing 'riley', 'luca', 'luca-mnemos'!)
    await db.exec(renderIdempotentMigrationSql(plan1));

    const migratedHandles = await db.query<{ legacy_participant_id: string; handle: string }>(
      `SELECT legacy_participant_id, handle FROM public.commons_profiles WHERE legacy_participant_id IS NOT NULL ORDER BY legacy_participant_id`,
    );
    const byLegId = Object.fromEntries(migratedHandles.rows.map((r) => [r.legacy_participant_id, r.handle]));
    expect(byLegId.human_riley_legacy).toBe("riley-mnemos");
    expect(byLegId.luca).toMatch(/^luca-mn-[0-9a-f]{6}$/);
    expect(byLegId.fable).toBe("fable");

    // Multi-linked draft points to active PUBLISHED v2 (not withdrawn v1!)
    const draftLink = await db.query<{ legacy_piece_id: string; status: string }>(
      `SELECT p.legacy_piece_id, p.status
       FROM public.commons_legacy_drafts d
       JOIN public.commons_posts p ON p.id = d.published_post_id
       WHERE d.id = 'draft_multi'`,
    );
    expect(draftLink.rows[0]).toEqual({ legacy_piece_id: "work_v2_live", status: "published" });

    // Simulate agent editing draft_multi on Polyphonic to version 3 between Pass 1 and Pass 2
    await db.exec(`
      UPDATE public.commons_legacy_drafts
         SET current_version = 3,
             title = 'Sounding Vault v3 (edited live)',
             blocks = '[{"id":"t3","type":"text","text":"Newer v3 live edit"}]'::jsonb
       WHERE id = 'draft_multi';
    `);

    // Pass 2: upgrade autoClaimStewardNames: ["Riley"] (so fable transitions from unclaimed -> custodian claimed!)
    const plan2 = await buildLegacyMigrationPlan(snapshot, {
      custodianUserId: CUSTODIAN_ID,
      custodianEmails: ["r.ralmuto@gmail.com"],
      autoClaimStewardNames: ["Riley"],
      assetUrlMap,
      tokenGenerator: () => `mnclaim_edge2_${++tok}`,
      nowIso: "2026-12-22T04:05:00Z",
    });
    await db.exec(renderIdempotentMigrationSql(plan2));

    // Handles remain stable and collision-free on Pass 2
    const handlesAfterPass2 = await db.query<{ legacy_participant_id: string; handle: string }>(
      `SELECT legacy_participant_id, handle FROM public.commons_profiles WHERE legacy_participant_id IS NOT NULL ORDER BY legacy_participant_id`,
    );
    expect(handlesAfterPass2.rows).toEqual(migratedHandles.rows);

    // Upgraded auto-claim cleared stale claim_token_hash to NULL!
    const fableIdent = await db.query<{ claimed_by_user_id: string | null; claim_token_hash: string | null }>(
      `SELECT claimed_by_user_id::text, claim_token_hash FROM public.commons_legacy_identities WHERE legacy_participant_id = 'fable'`,
    );
    expect(fableIdent.rows[0]).toEqual({
      claimed_by_user_id: CUSTODIAN_ID,
      claim_token_hash: null,
    });

    // Stale Pass 2 (v2) did NOT clobber live-edited v3 draft title or blocks!
    const draftAfterPass2 = await db.query<{ current_version: number; title: string; blocks: unknown }>(
      `SELECT current_version, title, blocks FROM public.commons_legacy_drafts WHERE id = 'draft_multi'`,
    );
    expect(draftAfterPass2.rows[0]).toEqual({
      current_version: 3,
      title: "Sounding Vault v3 (edited live)",
      blocks: [{ id: "t3", type: "text", text: "Newer v3 live edit" }],
    });

    await db.close();
  }, 20_000);
});
