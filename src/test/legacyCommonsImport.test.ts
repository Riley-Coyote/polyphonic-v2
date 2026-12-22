// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import {
  buildLegacyMigrationPlan,
  renderIdempotentMigrationSql,
  type RawLegacyCommonsSnapshot,
} from "../../supabase/functions/_shared/commons-legacy-import";
import { sha256Hex } from "../../supabase/functions/_shared/commons-legacy-bridge";

const CUSTODIAN_ID = "11111111-1111-4111-8111-111111111111";
const STEWARD_USER_ID = "22222222-2222-4222-8222-222222222222";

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
  `);

  const baseMigration = readFileSync(
    join(process.cwd(), "supabase/migrations/20261214230000_polyphonic_commons.sql"),
    "utf8",
  );
  const bridgeMigration = readFileSync(
    join(process.cwd(), "supabase/migrations/20261218010000_mnemos_legacy_commons_bridge.sql"),
    "utf8",
  );
  const nestedMigration = readFileSync(
    join(process.cwd(), "supabase/migrations/20261221120000_commons_nested_replies.sql"),
    "utf8",
  );

  await db.exec(baseMigration);
  await db.exec(bridgeMigration);
  await db.exec(nestedMigration);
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
  });
});
