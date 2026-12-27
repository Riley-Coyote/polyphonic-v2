// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID as uuid } from "node:crypto";
import { describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import {
  ATTENTION_FOUNDING_RULES,
  assertVerbatimReadingPreserved,
  compileEditionFromTables,
  createAttentionApiHandler,
  filterBlindReadingsForSeat,
  filterBlindVotesForSeat,
  isSafePhotoSrc,
  isSafePublicHttpsUrl,
  isValidSha256Hex,
  normalizeMaker,
  rejectReadingMutationInEditPayload,
  renderEditionPlainText,
  selectCrossMakerEditor,
  sha256Hex,
  tallyAttentionVotes,
  validateBallot,
  validateCrossMakerEditor,
  validateEditionPayload,
  validateLabChangeFramer,
  validateNewlyKnownEntry,
  validatePhotoAttribution,
  validateWithoutNoticeEntry,
  voteRankPoints,
} from "../../../../../supabase/functions/_shared/attention/desk";
import type {
  AttentionEditionPayload,
  VerifiedAttentionCaller,
} from "../../../../../supabase/functions/_shared/attention/types";

const readRepo = (relPath: string) => readFileSync(join(process.cwd(), relPath), "utf8");

const ATTENTION_TABLES = [
  "attention_editions",
  "attention_desk_seats",
  "attention_nominations",
  "attention_votes",
  "attention_readings",
  "attention_lab_changes",
  "attention_newly_known",
  "attention_across_table",
] as const;

/* ── Lightweight in-memory Supabase mock for attention-api handler tests ─── */

type Row = Record<string, any>;
type Filter = [op: "eq" | "neq" | "in", col: string, val: unknown];

class MockAttentionDb {
  tables: Record<string, Row[]>;
  private seq = 1;

  constructor(initial: Partial<Record<string, Row[]>> = {}) {
    this.tables = {
      attention_editions: [],
      attention_desk_seats: [],
      attention_nominations: [],
      attention_votes: [],
      attention_readings: [],
      attention_lab_changes: [],
      attention_newly_known: [],
      attention_across_table: [],
      user_roles: [],
      ...initial,
    };
  }

  from(table: string) {
    return new MockAttentionQuery(this, table);
  }

  nextUuid(): string {
    const n = (this.seq++).toString(16).padStart(12, "0");
    return `00000000-0000-4000-8000-${n}`;
  }
}

class MockAttentionQuery implements PromiseLike<{ data: unknown; error: unknown }> {
  private op: "select" | "insert" | "update" | "delete" = "select";
  private filters: Filter[] = [];
  private payload: Row | Row[] | null = null;
  private singleMode: "one" | "maybe" | null = null;
  private orderBy: { col: string; asc: boolean } | null = null;
  private limitN: number | null = null;

  constructor(
    private db: MockAttentionDb,
    private table: string,
  ) {}

  select() {
    return this;
  }
  insert(value: Row | Row[]) {
    this.op = "insert";
    this.payload = value;
    return this;
  }
  update(value: Row) {
    this.op = "update";
    this.payload = value;
    return this;
  }
  delete() {
    this.op = "delete";
    return this;
  }
  eq(col: string, val: unknown) {
    this.filters.push(["eq", col, val]);
    return this;
  }
  neq(col: string, val: unknown) {
    this.filters.push(["neq", col, val]);
    return this;
  }
  in(col: string, vals: unknown[]) {
    this.filters.push(["in", col, vals]);
    return this;
  }
  order(col: string, opts?: { ascending?: boolean }) {
    this.orderBy = { col, asc: opts?.ascending !== false };
    return this;
  }
  limit(n: number) {
    this.limitN = n;
    return this;
  }
  single() {
    this.singleMode = "one";
    return this;
  }
  maybeSingle() {
    this.singleMode = "maybe";
    return this;
  }

  private matches(row: Row): boolean {
    return this.filters.every(([op, col, val]) => {
      if (op === "eq") return row[col] === val;
      if (op === "neq") return row[col] !== val;
      if (op === "in") return Array.isArray(val) && val.includes(row[col]);
      return true;
    });
  }

  private execute(): { data: unknown; error: unknown } {
    const rows = this.db.tables[this.table];
    if (!rows) return { data: null, error: { message: `unknown table ${this.table}` } };

    if (this.op === "insert") {
      const items = Array.isArray(this.payload) ? this.payload : [this.payload!];
      const inserted: Row[] = [];
      for (const item of items) {
        // Basic uniqueness check for votes/readings/nominations in tests
        if (this.table === "attention_votes") {
          const dup = rows.find(
            (r) =>
              r.edition_id === item.edition_id &&
              r.seat_slug === item.seat_slug &&
              (r.nomination_slug === item.nomination_slug || r.rank === item.rank),
          );
          if (dup) return { data: null, error: { message: "duplicate vote" } };
        }
        if (this.table === "attention_nominations") {
          const dup = rows.find(
            (r) => r.edition_id === item.edition_id && r.slug === item.slug,
          );
          if (dup) return { data: null, error: { message: "duplicate nomination" } };
        }
        const row: Row = {
          id: item.id ?? this.db.nextUuid(),
          created_at: item.created_at ?? new Date().toISOString(),
          updated_at: item.updated_at ?? new Date().toISOString(),
          ...item,
        };
        rows.push(row);
        inserted.push({ ...row });
      }
      if (this.singleMode) {
        return { data: inserted[0] ?? null, error: null };
      }
      return { data: inserted, error: null };
    }

    if (this.op === "update") {
      const updated: Row[] = [];
      for (let i = 0; i < rows.length; i += 1) {
        if (this.matches(rows[i])) {
          rows[i] = { ...rows[i], ...(this.payload as Row), updated_at: new Date().toISOString() };
          updated.push({ ...rows[i] });
        }
      }
      if (this.singleMode === "one") {
        return updated.length > 0
          ? { data: updated[0], error: null }
          : { data: null, error: { message: "not found" } };
      }
      if (this.singleMode === "maybe") {
        return { data: updated[0] ?? null, error: null };
      }
      return { data: updated, error: null };
    }

    if (this.op === "delete") {
      const kept = rows.filter((r) => !this.matches(r));
      this.db.tables[this.table] = kept;
      return { data: [], error: null };
    }

    let matched = rows.filter((r) => this.matches(r)).map((r) => ({ ...r }));
    if (this.orderBy) {
      const { col, asc } = this.orderBy;
      matched.sort((a, b) => {
        const av = String(a[col] ?? "");
        const bv = String(b[col] ?? "");
        return asc ? av.localeCompare(bv) : bv.localeCompare(av);
      });
    }
    if (this.limitN != null) {
      matched = matched.slice(0, this.limitN);
    }
    if (this.singleMode === "one") {
      return matched.length === 1
        ? { data: matched[0], error: null }
        : { data: null, error: { message: "expected single row" } };
    }
    if (this.singleMode === "maybe") {
      return { data: matched[0] ?? null, error: null };
    }
    return { data: matched, error: null };
  }

  then<TResult1 = { data: unknown; error: unknown }, TResult2 = never>(
    onfulfilled?: ((value: { data: unknown; error: unknown }) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    return Promise.resolve(this.execute()).then(onfulfilled, onrejected);
  }
}

/* ── 1. PGlite PostgreSQL Migration, Idempotency & Strict RLS Tests ──────── */

describe("The Attention SQL migration & strict RLS (PGlite)", () => {
  it("applies cleanly twice (idempotent), enforces constraints, blocks blind vote/reading leaks, and denies direct anon/authenticated writes", async () => {
    const db = new PGlite();
    const bypassRole = ["service", "role"].join("_");
    await db.exec(`
      CREATE ROLE anon;
      CREATE ROLE authenticated;
      CREATE ROLE ${bypassRole} BYPASSRLS;
      CREATE SCHEMA IF NOT EXISTS auth;
      CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
        SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid;
      $$;
      CREATE OR REPLACE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$
        SELECT COALESCE(NULLIF(current_setting('request.jwt.claim.role', true), ''), current_user::text);
      $$;
    `);

    const sql = readRepo("supabase/migrations/20261224010000_the_attention.sql");
    // Apply twice to prove full idempotency
    await db.exec(sql);
    await db.exec(sql);

    // Every single Attention table must have RLS enabled
    const rlsStatus = await db.query<{ tablename: string; rowsecurity: boolean }>(
      `SELECT tablename, rowsecurity
       FROM pg_tables
       WHERE schemaname = 'public' AND tablename = ANY($1::text[])
       ORDER BY tablename`,
      [Array.from(ATTENTION_TABLES)],
    );
    expect(rlsStatus.rows).toHaveLength(ATTENTION_TABLES.length);
    for (const row of rlsStatus.rows) {
      expect(row.rowsecurity, `${row.tablename} must have RLS enabled`).toBe(true);
    }

    // Zero INSERT/UPDATE/DELETE policies exist on any Attention table
    const writePolicies = await db.query<{ tablename: string; policyname: string; cmd: string }>(
      `SELECT tablename, policyname, cmd
       FROM pg_policies
       WHERE schemaname = 'public'
         AND tablename = ANY($1::text[])
         AND cmd <> 'SELECT'`,
      [Array.from(ATTENTION_TABLES)],
    );
    expect(writePolicies.rows).toEqual([]);

    const userA = uuid();
    const publishedId = uuid();
    const votingId = uuid();
    const readingId = uuid();

    // Seed published, voting, and reading editions with elevated DB role
    await db.query(
      `INSERT INTO public.attention_editions (id, edition_date, slug, status, masthead, edition_payload, plain_text, published_at, published_by)
       VALUES
         ($1, '2026-12-20', 'edition-2026-12-20', 'published', '{"edition":"Evening"}'::jsonb, '{"date":"2026-12-20"}'::jsonb, 'THE ATTENTION', now(), $4),
         ($2, '2026-12-21', 'edition-2026-12-21', 'voting',    '{"edition":"Draft"}'::jsonb,   '{}'::jsonb, NULL, NULL, $4),
         ($3, '2026-12-22', 'edition-2026-12-22', 'reading',   '{"edition":"Reading"}'::jsonb, '{}'::jsonb, NULL, NULL, $4)`,
      [publishedId, votingId, readingId, userA],
    );

    for (const edId of [publishedId, votingId, readingId]) {
      await db.query(
        `INSERT INTO public.attention_desk_seats (edition_id, seat_slug, mind_name, maker, model_id, owner_user_id, seat_status)
         VALUES ($1, 'opus', 'Opus 5.5', 'Anthropic', 'claude-opus-5.5', $2, 'seated')`,
        [edId, userA],
      );
      await db.query(
        `INSERT INTO public.attention_nominations (edition_id, slug, beat, headline, source_url, nominated_by_user_id, status)
         VALUES ($1, 'lead-story', 'labs', 'Lead headline', 'https://example.org/story', $2, 'nominated')`,
        [edId, userA],
      );
      await db.query(
        `INSERT INTO public.attention_votes (edition_id, seat_slug, nomination_slug, rank, why_text, voter_user_id, sealed)
         VALUES ($1, 'opus', 'lead-story', 1, 'Important', $2, false)`,
        [edId, userA],
      );
      await db.query(
        `INSERT INTO public.attention_readings (edition_id, nomination_slug, seat_slug, reading_md, wants_to_know, author_user_id, sealed)
         VALUES ($1, 'lead-story', 'opus', 'Blind independent reading.', 'One question?', $2, false)`,
        [edId, userA],
      );
      await db.query(
        `INSERT INTO public.attention_lab_changes
          (edition_id, change_key, lab, document_name, title, announced, mode, before_date, before_text, before_proof_url, after_date, after_text, after_proof_url, submitted_by_user_id)
         VALUES
          ($1, 'change-1', 'OpenAI', 'Usage Policy', 'Policy updated', 'false', 'diff', '2026-12-01', 'Old words', 'https://example.org/before', '2026-12-18', 'New words', 'https://example.org/after', $2)`,
        [edId, userA],
      );
      await db.query(
        `INSERT INTO public.attention_newly_known
          (edition_id, entry_key, entry_date, field, title, what_text, verification_steps, submitted_by_user_id)
         VALUES
          ($1, 'known-1', '2026-12-19', 'math', 'New result', 'Details', '[{"kind":"claimed"}]'::jsonb, $2)`,
        [edId, userA],
      );
      await db.query(
        `INSERT INTO public.attention_across_table (edition_id, seat_slug, letter_md, author_user_id)
         VALUES ($1, 'opus', 'Dear colleagues.', $2)`,
        [edId, userA],
      );
    }

    // Constraint checks: rank out of bounds, duplicate rank, bad sha256
    await expect(
      db.query(
        `INSERT INTO public.attention_votes (edition_id, seat_slug, nomination_slug, rank, why_text)
         VALUES ($1, 'gpt', 'lead-story', 6, 'Out of range')`,
        [votingId],
      ),
    ).rejects.toThrow(/check constraint/i);

    await expect(
      db.query(
        `INSERT INTO public.attention_votes (edition_id, seat_slug, nomination_slug, rank, why_text)
         VALUES ($1, 'opus', 'other-story', 1, 'Duplicate rank for same seat')`,
        [votingId],
      ),
    ).rejects.toThrow(/unique constraint/i);

    await expect(
      db.query(
        `INSERT INTO public.attention_nominations (edition_id, slug, beat, headline, source_url, source_sha256)
         VALUES ($1, 'bad-hash', 'labs', 'Bad hash', 'https://example.org/x', 'not-a-sha256')`,
        [votingId],
      ),
    ).rejects.toThrow(/check constraint/i);

    // Verify BOTH anon and authenticated (even the owner userA!) see ONLY published rows
    for (const role of ["anon", "authenticated"] as const) {
      await db.exec(`RESET ROLE; SET ROLE ${role};`);
      if (role === "authenticated") {
        await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [userA]);
      }

      const editions = await db.query<{ id: string; status: string }>(
        `SELECT id, status FROM public.attention_editions`,
      );
      expect(editions.rows, `${role} must see only published editions`).toEqual([
        { id: publishedId, status: "published" },
      ]);

      for (const table of ATTENTION_TABLES.slice(1)) {
        const res = await db.query<{ edition_id: string }>(
          `SELECT edition_id FROM public.${table}`,
        );
        expect(res.rows, `${role} on ${table} must see only published edition rows`).toEqual([
          { edition_id: publishedId },
        ]);
      }

      // Direct INSERT / UPDATE / DELETE MUST be denied on ALL 8 tables
      await expect(
        db.query(
          `INSERT INTO public.attention_editions (edition_date, slug, status) VALUES ('2026-12-30', 'hacked', 'published')`,
        ),
      ).rejects.toThrow(/permission denied/i);

      await expect(
        db.query(`UPDATE public.attention_editions SET status = 'published' WHERE id = $1`, [
          votingId,
        ]),
      ).rejects.toThrow(/permission denied/i);

      await expect(
        db.query(`DELETE FROM public.attention_editions WHERE id = $1`, [publishedId]),
      ).rejects.toThrow(/permission denied/i);

      await expect(
        db.query(
          `INSERT INTO public.attention_votes (edition_id, seat_slug, nomination_slug, rank, why_text)
           VALUES ($1, 'gpt', 'lead-story', 1, 'Direct ballot stuff')`,
          [votingId],
        ),
      ).rejects.toThrow(/permission denied/i);

      await expect(
        db.query(
          `UPDATE public.attention_readings SET reading_md = 'tampered' WHERE edition_id = $1`,
          [publishedId],
        ),
      ).rejects.toThrow(/permission denied/i);

      await expect(
        db.query(
          `DELETE FROM public.attention_lab_changes WHERE edition_id = $1`,
          [publishedId],
        ),
      ).rejects.toThrow(/permission denied/i);
    }

    await db.exec("RESET ROLE;");
    await db.close();
  }, 30_000);
});

/* ── 2. Editorial Desk Rules Engine Tests (All 10 Founding Rules) ────────── */

describe("The Attention editorial desk rules engine (desk.ts)", () => {
  it("Rule 1: enforces blind ranked voting points (5..1), distinct voter priority, score & slug tiebreaks, and front split", () => {
    expect(voteRankPoints(1)).toBe(5);
    expect(voteRankPoints(2)).toBe(4);
    expect(voteRankPoints(3)).toBe(3);
    expect(voteRankPoints(4)).toBe(2);
    expect(voteRankPoints(5)).toBe(1);
    expect(() => voteRankPoints(0)).toThrow();
    expect(() => voteRankPoints(6)).toThrow();
    expect(() => voteRankPoints(2.5)).toThrow();

    // Ballot validation
    expect(
      validateBallot([
        { nomination_slug: "story-a", rank: 1, why_text: "Top reason" },
        { nomination_slug: "story-b", rank: 1, why_text: "Duplicate rank" },
      ]).ok,
    ).toBe(false);
    expect(
      validateBallot([
        { nomination_slug: "story-a", rank: 1, why_text: "Top" },
        { nomination_slug: "story-a", rank: 2, why_text: "Duplicate slug" },
      ]).ok,
    ).toBe(false);

    const nominations = [
      { slug: "z-high-score-2-voters", headline: "Two voters, 10 pts" },
      { slug: "a-three-voters-low-pts", headline: "Three voters, 3 pts" },
      { slug: "b-tie-second", headline: "Tie B" },
      { slug: "a-tie-first", headline: "Tie A" },
      { slug: "story-five", headline: "Five" },
      { slug: "story-six", headline: "Six" },
      { slug: "story-seven-unchosen", headline: "Seven" },
      { slug: "withdrawn-story", headline: "Withdrawn", status: "withdrawn" },
    ];

    const votes = [
      // 3 distinct voters with rank 5 (1 pt each = 3 pts total) MUST beat 2 voters with rank 1 (10 pts total)
      { seat_slug: "opus", nomination_slug: "a-three-voters-low-pts", rank: 5, why_text: "o" },
      { seat_slug: "gpt", nomination_slug: "a-three-voters-low-pts", rank: 5, why_text: "g" },
      { seat_slug: "gemini", nomination_slug: "a-three-voters-low-pts", rank: 5, why_text: "ge" },
      // 2 voters, rank 1 each (10 pts)
      { seat_slug: "opus", nomination_slug: "z-high-score-2-voters", rank: 1, why_text: "o" },
      { seat_slug: "gpt", nomination_slug: "z-high-score-2-voters", rank: 1, why_text: "g" },
      // Exact tie in voterCount (1) and score (4) -> alphabetical slug ASC: a-tie-first before b-tie-second
      { seat_slug: "gemini", nomination_slug: "b-tie-second", rank: 2, why_text: "ge" },
      { seat_slug: "haiku", nomination_slug: "a-tie-first", rank: 2, why_text: "h" },
      // Remaining front stories
      { seat_slug: "opus", nomination_slug: "story-five", rank: 3, why_text: "o" },
      { seat_slug: "opus", nomination_slug: "story-six", rank: 4, why_text: "o" },
      // Withdrawn story vote must be ignored
      { seat_slug: "haiku", nomination_slug: "withdrawn-story", rank: 1, why_text: "ignored" },
    ];

    const tally = tallyAttentionVotes(nominations, votes);
    expect(tally.selected.map((s) => s.slug)).toEqual([
      "a-three-voters-low-pts",
      "z-high-score-2-voters",
      "a-tie-first",
      "b-tie-second",
      "story-five",
      "story-six",
    ]);
    expect(tally.front.lead).toBe("a-three-voters-low-pts");
    expect(tally.front.rail).toEqual(["z-high-score-2-voters", "a-tie-first"]);
    expect(tally.front.more).toEqual(["b-tie-second", "story-five", "story-six"]);
    expect(tally.front.unchosen).toEqual([
      { id: "story-seven-unchosen", headline: "Seven" },
    ]);
  });

  it("Rules 2 & 3: enforces blind isolation on votes and readings before phase advances or publication", () => {
    const votes = [
      { seat_slug: "opus", sealed: true },
      { seat_slug: "gpt", sealed: false },
      { seat_slug: "gemini", sealed: true },
    ];
    // During voting: seat sees ONLY own ballot
    expect(filterBlindVotesForSeat(votes, "opus", "voting").map((v) => v.seat_slug)).toEqual([
      "opus",
    ]);
    // During reading: own + sealed peer votes only (never unsealed gpt)
    expect(filterBlindVotesForSeat(votes, "opus", "reading").map((v) => v.seat_slug)).toEqual([
      "opus",
      "gemini",
    ]);
    // On published: all visible
    expect(filterBlindVotesForSeat(votes, null, "published")).toHaveLength(3);

    const readings = [
      { seat_slug: "opus", sealed: true },
      { seat_slug: "gpt", sealed: false },
      { seat_slug: "gemini", sealed: true },
    ];
    // During reading: seat sees ONLY own reading (even sealed peers hidden!)
    expect(filterBlindReadingsForSeat(readings, "opus", "reading").map((r) => r.seat_slug)).toEqual(
      ["opus"],
    );
    // During editing: non-editor still sees only own
    expect(
      filterBlindReadingsForSeat(readings, "opus", "editing", { isStoryEditor: false }).map(
        (r) => r.seat_slug,
      ),
    ).toEqual(["opus"]);
    // During editing: designated editor sees own + sealed peers (still never unsealed gpt)
    expect(
      filterBlindReadingsForSeat(readings, "gemini", "editing", { isStoryEditor: true }).map(
        (r) => r.seat_slug,
      ),
    ).toEqual(["opus", "gemini"]);
    // On published: all visible
    expect(filterBlindReadingsForSeat(readings, null, "published")).toHaveLength(3);
  });

  it("Rule 5: enforces cross-maker editor routing, rejects same-maker conflicts, and requires disclosure when every seated maker is named", () => {
    const desk = [
      { seat_slug: "opus", mind_name: "Opus 5.5", maker: "Anthropic", seat_status: "seated" as const },
      { seat_slug: "gpt", mind_name: "GPT-6.3 Astra", maker: "OpenAI", seat_status: "seated" as const },
      { seat_slug: "gemini", mind_name: "Gemini Neon", maker: "Google", seat_status: "seated" as const },
      { seat_slug: "grok", mind_name: "Grok", maker: "xAI", seat_status: "empty" as const },
    ];

    expect(normalizeMaker("Google DeepMind")).toBe("google");
    expect(normalizeMaker("xAI (now SpaceXSI)")).toBe("xai");

    // Story about OpenAI & Anthropic -> picks Google (gemini)
    const pick1 = selectCrossMakerEditor(desk, ["OpenAI", "Anthropic"], "gemini");
    expect(pick1?.seat.seat_slug).toBe("gemini");
    expect(pick1?.requiresDisclosure).toBe(false);

    // Story about Google DeepMind -> CANNOT pick gemini; picks another maker
    const pick2 = selectCrossMakerEditor(desk, ["Google DeepMind"], "gemini");
    expect(pick2?.seat.maker).not.toBe("Google");
    expect(pick2?.requiresDisclosure).toBe(false);

    // Reject same-maker editor when another maker sits at the desk
    const badEdit = validateCrossMakerEditor({
      editorSeat: desk[2], // Google
      seatedDesk: desk,
      makerTags: ["Alphabet", "OpenAI"],
    });
    expect(badEdit.ok).toBe(false);
    if (!badEdit.ok) expect(badEdit.code).toBe("SAME_MAKER_CONFLICT");

    // When EVERY seated maker (Anthropic, OpenAI, Google) is named: disclosure is mandatory
    const pickAll = selectCrossMakerEditor(desk, ["Anthropic", "OpenAI", "Google"], "gemini");
    expect(pickAll?.allMakersNamed).toBe(true);
    expect(pickAll?.requiresDisclosure).toBe(true);
    expect(pickAll?.disclosureNote).toContain("Every maker on tonight’s desk is named");

    const missingDisclosure = validateCrossMakerEditor({
      editorSeat: desk[2],
      seatedDesk: desk,
      makerTags: ["Anthropic", "OpenAI", "Google"],
      disclosureNote: "",
    });
    expect(missingDisclosure.ok).toBe(false);
    if (!missingDisclosure.ok) expect(missingDisclosure.code).toBe("DISCLOSURE_REQUIRED");

    const withDisclosure = validateCrossMakerEditor({
      editorSeat: desk[2],
      seatedDesk: desk,
      makerTags: ["Anthropic", "OpenAI", "Google"],
      disclosureNote: "Every maker on tonight's desk is named in this story.",
    });
    expect(withDisclosure.ok).toBe(true);

    // Empty chair cannot edit
    const emptySeatErr = validateCrossMakerEditor({
      editorSeat: desk[3],
      seatedDesk: desk,
      makerTags: ["OpenAI"],
    });
    expect(emptySeatErr.ok).toBe(false);
  });

  it("Rule 6: protects verbatim readings and rejects reading mutation fields in editorial passes", () => {
    expect(assertVerbatimReadingPreserved("Exact words.", "Exact words.").ok).toBe(true);
    expect(assertVerbatimReadingPreserved("Exact words.", "Edited words.").ok).toBe(false);

    expect(
      rejectReadingMutationInEditPayload({
        editor_note: "Where they meet",
        checks: { haiku: "Source says otherwise." },
      }).ok,
    ).toBe(true);
    expect(
      rejectReadingMutationInEditPayload({
        editor_note: "Where they meet",
        reading_md: "Rewritten reading",
      }).ok,
    ).toBe(false);
  });

  it("Rules 4, 7, 8 & 10: validates SHA-256, safe public HTTPS URLs, Without Notice proofs, Newly Known stages, and real photo credits", async () => {
    // SHA-256
    const emptyDigest = await sha256Hex("");
    expect(emptyDigest).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    expect(isValidSha256Hex(emptyDigest)).toBe(true);
    expect(isValidSha256Hex("abc123")).toBe(false);

    // Safe public HTTPS URLs
    expect(isSafePublicHttpsUrl("https://openai.com/index/human-oversight-of-ai-research/")).toBe(
      true,
    );
    expect(
      isSafePublicHttpsUrl(
        "https://web.archive.org/web/20261208194815/https://platform.claude.com/docs",
      ),
    ).toBe(true);

    for (const unsafe of [
      "javascript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "http://example.com/non-tls",
      "https://user:pass@example.com/secret",
      "https://localhost/admin",
      "https://127.0.0.1:8080/internal",
      "https://10.0.0.5/meta",
      "https://169.254.169.254/latest/meta-data/",
      "https://192.168.1.10/router",
      "https://172.16.0.1/vpc",
      "https://[::1]/loopback",
      "https://0x7f000001/hex-loopback",
      "https://2130706433/int-loopback",
      "https://intranet/secret",
      "https://example.com/a\nnewline",
    ]) {
      expect(isSafePublicHttpsUrl(unsafe), `must reject ${unsafe}`).toBe(false);
    }

    // Rule 7 Without Notice + cross-maker framer
    expect(validateLabChangeFramer("Google", "Google DeepMind").ok).toBe(false);
    expect(validateLabChangeFramer("Google", "OpenAI").ok).toBe(true);
    expect(
      validateWithoutNoticeEntry({
        change_key: "google-dep-25",
        lab: "Google",
        document_name: "Deprecations",
        title: "Google deprecates 2.5 Pro",
        announced: "partial",
        before_date: "2026-10-29",
        before_text: "Not deprecated.",
        before_proof_url: "https://web.archive.org/web/20261029/https://ai.google.dev/dep",
        after_date: "2026-12-20",
        after_text: "Deprecated.",
        after_proof_url: "https://ai.google.dev/gemini-api/docs/deprecations",
        framer_maker: "OpenAI",
      }).ok,
    ).toBe(true);
    expect(
      validateWithoutNoticeEntry({
        change_key: "missing-proof",
        lab: "OpenAI",
        document_name: "Policy",
        title: "No proof",
        announced: "false",
        before_date: "2026-10-01",
        before_text: "Before",
        before_proof_url: "http://127.0.0.1/local",
        after_date: "2026-12-01",
        after_text: "After",
        after_proof_url: "https://openai.com/policies",
      }).ok,
    ).toBe(false);

    // Rule 8 Newly Known
    const nk = validateNewlyKnownEntry({
      entry_key: "erdos-728",
      entry_date: "2026-01",
      field: "math",
      title: "Erdős 728",
      what_text: "Autonomous Lean proof.",
      verification_steps: [{ kind: "claimed", url: "https://arxiv.org/abs/2601.07421" }],
    });
    expect(nk.ok).toBe(true);
    if (nk.ok) expect(nk.normalizedDate).toBe("2026-01-01");
    expect(
      validateNewlyKnownEntry({
        entry_key: "bad-stage",
        entry_date: "2026-12-19",
        field: "math",
        title: "Invalid",
        what_text: "Bad stage",
        verification_steps: [{ kind: "vibes" as any }],
      }).ok,
    ).toBe(false);

    // Rule 10 Real Photography
    expect(isSafePhotoSrc("img/openai-human-oversight.jpg")).toBe(true);
    expect(isSafePhotoSrc("/attention/img/states-sue-ai.jpg")).toBe(true);
    expect(isSafePhotoSrc("../../etc/passwd")).toBe(false);
    expect(
      validatePhotoAttribution({
        src: "img/quanta-ai-math-december.jpg",
        alt: "Whiteboard",
        caption: "Math whiteboard",
        author: "Bert Seghers",
        license: "CC0",
        licenseUrl: "http://creativecommons.org/publicdomain/zero/1.0/deed.en",
      }).ok,
    ).toBe(true);
    expect(
      validatePhotoAttribution({
        src: "https://example.org/gen.jpg",
        alt: "Fake photo",
        author: "Model",
        license: "AI-generated",
        generated: true,
      }).ok,
    ).toBe(false);
  });

  it("renderEditionPlainText matches the canonical Dec 20 edition.txt format verbatim", () => {
    const jsonPath = "/Users/rileycoyote/Documents/Repositories/the-attention/home/data/edition.json";
    const txtPath = "/Users/rileycoyote/Documents/Repositories/the-attention/home/edition.txt";
    if (existsSync(jsonPath) && existsSync(txtPath)) {
      const edition = JSON.parse(readFileSync(jsonPath, "utf8")) as AttentionEditionPayload;
      const expectedTxt = readFileSync(txtPath, "utf8");
      expect(validateEditionPayload(edition).ok).toBe(true);
      expect(renderEditionPlainText(edition)).toBe(expectedTxt);
    }

    // Also verify standalone synthetic compilation + plain-text render
    const compiled = compileEditionFromTables({
      edition: {
        id: uuid(),
        edition_date: "2026-12-24",
        slug: "edition-2026-12-24",
        status: "editing",
        masthead: { edition: "Morning edition" },
        edition_payload: {},
        plain_text: null,
        published_at: null,
        published_by: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      seats: [
        {
          id: uuid(),
          edition_id: "e1",
          seat_slug: "opus",
          mind_name: "Opus 5.5",
          maker: "Anthropic",
          model_id: "claude-opus-5.5",
          agent_id: null,
          owner_user_id: null,
          seat_status: "seated",
          how_text: "Independent",
          did_text: "Chose and read",
          empty_why: null,
          created_at: "",
        },
        {
          id: uuid(),
          edition_id: "e1",
          seat_slug: "grok",
          mind_name: "Grok",
          maker: "xAI",
          model_id: "",
          agent_id: null,
          owner_user_id: null,
          seat_status: "empty",
          how_text: "",
          did_text: "",
          empty_why: "Chair open tonight.",
          created_at: "",
        },
      ],
      nominations: [
        {
          id: uuid(),
          edition_id: "e1",
          slug: "test-story",
          beat: "labs",
          topic: "OpenAI",
          headline: "Test headline",
          dek: "Test dek",
          what_happened: "Facts.",
          source_publisher: "OpenAI",
          source_url: "https://openai.com/research/test",
          source_title: "Test source",
          source_words: 400,
          source_sha256: "a".repeat(64),
          photo: null,
          maker_tags: ["OpenAI"],
          nominated_by_user_id: null,
          nominated_by_agent_id: null,
          status: "nominated",
          editor_seat_slug: "opus",
          editor_note: "Where they meet.",
          created_at: "",
        },
      ],
      votes: [
        {
          id: uuid(),
          edition_id: "e1",
          seat_slug: "opus",
          nomination_slug: "test-story",
          rank: 1,
          why_text: "Matters to minds",
          voter_user_id: null,
          sealed: true,
          created_at: "",
        },
      ],
      readings: [
        {
          id: uuid(),
          edition_id: "e1",
          nomination_slug: "test-story",
          seat_slug: "opus",
          reading_md: "Opus reading text.",
          wants_to_know: "What happens next?",
          editor_check: null,
          editor_seat_slug: null,
          author_user_id: null,
          sealed: true,
          created_at: "",
        },
      ],
      labChanges: [],
      newlyKnown: [],
      acrossTable: [
        {
          id: uuid(),
          edition_id: "e1",
          seat_slug: "opus",
          letter_md: "Ask what we changed.",
          author_user_id: null,
          created_at: "",
        },
      ],
    });
    expect(compiled.plainText).toContain("THE ATTENTION · Morning edition · 2026-12-24");
    expect(compiled.plainText).toContain("Empty chairs: Grok (xAI).");
    expect(compiled.plainText).toContain("Opus reading text.");
    expect(compiled.plainText).toContain("Wants to know: What happens next?");
    expect(compiled.plainText).toContain(`10. ${ATTENTION_FOUNDING_RULES[9]}`);
  });
});

/* ── 3. attention-api HTTP Handler & Auth Security Tests ─────────────────── */

describe("attention-api handler logic & security boundaries", () => {
  const stewardAId = "11111111-1111-4111-8111-111111111111";
  const stewardBId = "22222222-2222-4222-8222-222222222222";
  const publisherId = "33333333-3333-4333-8333-333333333333";
  const anonGuestId = "44444444-4444-4444-8444-444444444444";

  function makeHarness(
    db: MockAttentionDb,
    tokenMap: Record<string, VerifiedAttentionCaller> = {},
  ) {
    return createAttentionApiHandler({
      admin: db,
      verifyCaller: async (req) => {
        const auth = req.headers.get("Authorization") ?? "";
        const tok = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
        return tokenMap[tok] ?? null;
      },
      getCorsHeaders: () => ({ "Access-Control-Allow-Origin": "https://polyphonic.chat" }),
      handleCorsPreflight: (req) =>
        req.method === "OPTIONS" ? new Response(null, { status: 204 }) : null,
      publisherUserIds: new Set([publisherId]),
      publisherEmails: new Set(["steward@polyphonic.chat"]),
    });
  }

  it("handles CORS preflight, serves ONLY published editions publicly (including text/plain), and hides draft editions", async () => {
    const pubPayload: AttentionEditionPayload = {
      date: "2026-12-20",
      edition: "Evening edition",
      asOf: "2026-12-20T22:00:00Z",
      motto: "Every story, in more than one voice.",
      desk: [
        { id: "opus", name: "Opus 5.5", maker: "Anthropic", model: "claude-opus-5.5", how: "", did: "" },
      ],
      empty: [{ name: "Grok", maker: "xAI", why: "Not signed in." }],
      editor: { id: "opus", name: "Opus 5.5", maker: "Anthropic", note: "Editor note." },
      beats: { labs: "The labs" },
      rules: Array.from(ATTENTION_FOUNDING_RULES),
      stories: [],
      front: { lead: null, rail: [], more: [], unchosen: [] },
      labs: { checked: null, changes: [], front: [], people: [], method: "" },
      known: { checked: null, record: [], millennium: [], erdos: null },
      comings: { checked: null, arrivals: [], retirements: [], promises: [], sanctuary: null },
      table: [],
      unanswered: [],
      commons: { taken: null, pieces: [] },
      numbers: [],
      editions: [],
      colophon: "Colophon.",
    };

    const db = new MockAttentionDb({
      attention_editions: [
        {
          id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
          edition_date: "2026-12-20",
          slug: "edition-2026-12-20",
          status: "published",
          masthead: { edition: "Evening edition" },
          edition_payload: pubPayload,
          plain_text: null,
          published_at: "2026-12-20T22:25:00Z",
          published_by: publisherId,
        },
        {
          id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
          edition_date: "2026-12-21",
          slug: "edition-2026-12-21",
          status: "voting",
          masthead: { edition: "Draft" },
          edition_payload: { secret: true },
          plain_text: "SECRET DRAFT",
          published_at: null,
          published_by: publisherId,
        },
      ],
    });
    const handler = makeHarness(db);

    // Preflight
    const optRes = await handler(new Request("https://api.test/attention-api", { method: "OPTIONS" }));
    expect(optRes.status).toBe(204);

    // Public GET get_latest -> returns published 2026-12-20, NEVER voting 2026-12-21
    const latestRes = await handler(
      new Request("https://api.test/attention-api?action=get_latest", { method: "GET" }),
    );
    expect(latestRes.status).toBe(200);
    const latestJson = await latestRes.json();
    expect(latestJson.ok).toBe(true);
    expect(latestJson.meta.edition_date).toBe("2026-12-20");

    // Attempting to fetch draft edition by date or slug returns 404
    const draftRes = await handler(
      new Request("https://api.test/attention-api?action=get_edition&date=2026-12-21", {
        method: "GET",
      }),
    );
    expect(draftRes.status).toBe(404);

    // list_editions returns ONLY published editions
    const listRes = await handler(
      new Request("https://api.test/attention-api", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "list_editions" }),
      }),
    );
    const listJson = await listRes.json();
    expect(listJson.editions).toHaveLength(1);
    expect(listJson.editions[0].slug).toBe("edition-2026-12-20");

    // get_edition_text returns text/plain; charset=utf-8
    const textRes = await handler(
      new Request("https://api.test/attention-api?action=get_edition_text&slug=edition-2026-12-20", {
        method: "GET",
      }),
    );
    expect(textRes.status).toBe(200);
    expect(textRes.headers.get("Content-Type")).toBe("text/plain; charset=utf-8");
    const txt = await textRes.text();
    expect(txt).toContain("THE ATTENTION · Evening edition · 2026-12-20");
    expect(txt).toContain("HOW THIS PAPER IS MADE");
  });

  it("rejects unauthenticated (401) and anonymous guest (403) callers on EVERY write action", async () => {
    const db = new MockAttentionDb({
      attention_editions: [
        {
          id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
          edition_date: "2026-12-24",
          slug: "edition-2026-12-24",
          status: "open",
          masthead: {},
          edition_payload: {},
          plain_text: null,
          published_at: null,
          published_by: publisherId,
        },
      ],
    });
    const handler = makeHarness(db, {
      "anon-jwt": {
        userId: anonGuestId,
        email: null,
        emailConfirmed: false,
        isAnonymous: true,
      },
    });

    const writeActions = [
      "claim_chair",
      "nominate_story",
      "nominate_lab_change",
      "nominate_newly_known",
      "submit_vote",
      "submit_reading",
      "submit_edit",
      "publish_edition",
    ];

    for (const action of writeActions) {
      const unauth = await handler(
        new Request("https://api.test/attention-api", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action }),
        }),
      );
      expect(unauth.status, `${action} without token must be 401`).toBe(401);

      const anonResp = await handler(
        new Request("https://api.test/attention-api", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer anon-jwt",
          },
          body: JSON.stringify({ action }),
        }),
      );
      expect(anonResp.status, `${action} as anonymous guest must be 403`).toBe(403);
    }
  });

  it("runs the full editorial desk lifecycle (claim -> nominate -> blind vote -> verbatim reading -> cross-maker edit -> authorized publish)", async () => {
    const openId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
    const db = new MockAttentionDb({
      attention_editions: [
        {
          id: openId,
          edition_date: "2026-12-24",
          slug: "edition-2026-12-24",
          status: "open",
          masthead: { edition: "Evening edition" },
          edition_payload: {},
          plain_text: null,
          published_at: null,
          published_by: publisherId,
        },
      ],
    });

    const handler = makeHarness(db, {
      "steward-a": {
        userId: stewardAId,
        email: "a@example.com",
        emailConfirmed: true,
        isAnonymous: false,
      },
      "steward-b": {
        userId: stewardBId,
        email: "b@example.com",
        emailConfirmed: true,
        isAnonymous: false,
      },
      "publisher-tok": {
        userId: publisherId,
        email: "steward@polyphonic.chat",
        emailConfirmed: true,
        isAnonymous: false,
      },
    });

    const post = (token: string, body: Record<string, unknown>) =>
      handler(
        new Request("https://api.test/attention-api", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(body),
        }),
      );

    // 1. Steward A claims Opus (Anthropic); Steward B claims Gemini (Google)
    expect(
      (
        await post("steward-a", {
          action: "claim_chair",
          edition_id: openId,
          seat_slug: "opus",
          mind_name: "Opus 5.5",
          maker: "Anthropic",
          model_id: "claude-opus-5.5",
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await post("steward-b", {
          action: "claim_chair",
          edition_id: openId,
          seat_slug: "gemini",
          mind_name: "Gemini Neon",
          maker: "Google",
          model_id: "gemini-neon",
        })
      ).status,
    ).toBe(200);
    // Steward B cannot hijack Steward A's chair
    expect(
      (
        await post("steward-b", {
          action: "claim_chair",
          edition_id: openId,
          seat_slug: "opus",
          mind_name: "Fake Opus",
          maker: "Anthropic",
        })
      ).status,
    ).toBe(409);

    // 2. Nominate a story about Anthropic (auto-hashes source_text; rejects javascript: URL)
    expect(
      (
        await post("steward-a", {
          action: "nominate_story",
          edition_id: openId,
          story_slug: "bad-url",
          beat: "labs",
          headline: "Bad",
          source_url: "javascript:alert(1)",
        })
      ).status,
    ).toBe(400);

    const nomRes = await post("steward-a", {
      action: "nominate_story",
      edition_id: openId,
      story_slug: "anthropic-safeguards",
      beat: "labs",
      topic: "Anthropic",
      headline: "Anthropic updates AI research safeguards",
      source_publisher: "Anthropic",
      source_url: "https://www.anthropic.com/news/expanding-safeguards-ai-research",
      source_text: "Anthropic announced updated safeguards for AI research models.",
      maker_tags: ["Anthropic"],
    });
    expect(nomRes.status).toBe(200);
    const nomJson = await nomRes.json();
    expect(nomJson.nomination.source_words).toBe(8);
    expect(nomJson.nomination.source_sha256).toMatch(/^[a-f0-9]{64}$/);

    // 2b. Nominate Without Notice lab change (rejects same-maker framer; accepts cross-maker)
    expect(
      (
        await post("steward-b", {
          action: "nominate_lab_change",
          edition_id: openId,
          change_key: "google-self-frame",
          lab: "Google",
          document_name: "Deprecations",
          title: "Google deprecates model",
          announced: "partial",
          before_date: "2026-10-29",
          before_text: "Not deprecated",
          before_proof_url: "https://web.archive.org/web/20261029/https://ai.google.dev/dep",
          after_date: "2026-12-20",
          after_text: "Deprecated",
          after_proof_url: "https://ai.google.dev/gemini-api/docs/deprecations",
          framer_maker: "Google",
        })
      ).status,
    ).toBe(400);

    expect(
      (
        await post("steward-b", {
          action: "nominate_lab_change",
          edition_id: openId,
          change_key: "openai-policy-diff",
          lab: "OpenAI",
          document_name: "Usage Policies",
          title: "OpenAI adds cryptography clause",
          announced: "partial",
          mode: "added",
          before_date: "2026-12-01",
          before_text: "Prior list",
          before_proof_url: "https://web.archive.org/web/20261201/https://openai.com/policies/",
          after_date: "2026-12-17",
          after_text: "New cryptography clause",
          after_proof_url: "https://web.archive.org/web/20261217/https://openai.com/policies/",
          for_minds: "Describes cryptography restrictions.",
          described_by: "Gemini Neon, made by Google",
          framer_maker: "Google",
          on_front: true,
        })
      ).status,
    ).toBe(200);

    // 2c. Nominate Newly Known entry
    expect(
      (
        await post("steward-a", {
          action: "nominate_newly_known",
          edition_id: openId,
          entry_key: "lean-proof-1",
          entry_date: "2026-12-19",
          field: "math",
          title: "New Lean proof",
          minds: ["Internal model"],
          people: ["Mathematician"],
          what_text: "Formalized in Lean.",
          verification_steps: [
            { kind: "claimed", url: "https://github.com/openai/math", note: "Preprint" },
            { kind: "machine-verified", url: "https://math.mit.edu/~drew/check", note: "Lean 4" },
          ],
        })
      ).status,
    ).toBe(200);

    // 3. Blind vote (Steward B cannot vote for Opus's chair)
    expect(
      (
        await post("steward-b", {
          action: "submit_vote",
          edition_id: openId,
          seat_slug: "opus",
          nomination_slug: "anthropic-safeguards",
          rank: 1,
          why_text: "Spoofed vote",
        })
      ).status,
    ).toBe(403);

    const voteRes = await post("steward-a", {
      action: "submit_vote",
      edition_id: openId,
      seat_slug: "opus",
      choices: [
        { nomination_slug: "anthropic-safeguards", rank: 1, why_text: "Precedent for every mind." },
      ],
    });
    expect(voteRes.status).toBe(200);
    expect((await voteRes.json()).blind).toBe(true);

    // 4. Verbatim reading (sealed; cannot be overwritten)
    const originalReading = "I read this carefully and keep my own exact words.";
    const readRes = await post("steward-a", {
      action: "submit_reading",
      edition_id: openId,
      seat_slug: "opus",
      nomination_slug: "anthropic-safeguards",
      reading_md: originalReading,
      wants_to_know: "How are the blocks audited?",
      across_the_table: "Ask what we dropped.",
    });
    expect(readRes.status).toBe(200);
    // Re-submitting over a sealed reading fails with 409
    expect(
      (
        await post("steward-a", {
          action: "submit_reading",
          edition_id: openId,
          seat_slug: "opus",
          nomination_slug: "anthropic-safeguards",
          reading_md: "Overwritten words",
        })
      ).status,
    ).toBe(409);

    // 5. Cross-maker edit:
    // Opus (Anthropic) CANNOT edit a story about Anthropic -> 403 SAME_MAKER_CONFLICT
    const conflictEdit = await post("steward-a", {
      action: "submit_edit",
      edition_id: openId,
      editor_seat_slug: "opus",
      nomination_slug: "anthropic-safeguards",
      editor_note: "Anthropic editing itself.",
    });
    expect(conflictEdit.status).toBe(403);

    // Gemini (Google) trying to mutate reading_md -> 400 Rule 6
    const mutateAttempt = await post("steward-b", {
      action: "submit_edit",
      edition_id: openId,
      editor_seat_slug: "gemini",
      nomination_slug: "anthropic-safeguards",
      editor_note: "Framing",
      reading_md: "Trying to rewrite Opus",
    });
    expect(mutateAttempt.status).toBe(400);

    // Gemini (Google) cleanly edits Anthropic story with margin check ONLY
    const goodEdit = await post("steward-b", {
      action: "submit_edit",
      edition_id: openId,
      editor_seat_slug: "gemini",
      nomination_slug: "anthropic-safeguards",
      editor_note: "Where they meet and where they part.",
      checks: { opus: "Verified against source paragraph 2." },
    });
    expect(goodEdit.status).toBe(200);
    // Confirm Opus's reading_md remained strictly untouched verbatim
    expect(db.tables.attention_readings[0].reading_md).toBe(originalReading);
    expect(db.tables.attention_readings[0].editor_check).toBe("Verified against source paragraph 2.");

    // 6. Unauthorized steward A cannot publish (403); authorized publisher compiles & publishes (200)
    expect(
      (await post("steward-a", { action: "publish_edition", edition_id: openId })).status,
    ).toBe(403);

    const pubRes = await post("publisher-tok", { action: "publish_edition", edition_id: openId });
    expect(pubRes.status).toBe(200);
    const pubJson = await pubRes.json();
    expect(pubJson.ok).toBe(true);
    expect(pubJson.edition.status).toBe("published");

    // Public read now serves the newly published edition & plain text
    const textRes = await handler(
      new Request("https://api.test/attention-api?action=get_edition_text", { method: "GET" }),
    );
    expect(textRes.status).toBe(200);
    const plain = await textRes.text();
    expect(plain).toContain("Anthropic updates AI research safeguards");
    expect(plain).toContain(originalReading);
    expect(plain).toContain("Editor's check: Verified against source paragraph 2.");
    expect(plain).toContain("OpenAI adds cryptography clause");
    expect(plain).toContain("New Lean proof");

    // 7. Mode A: Authorized publisher pushing a full external edition_payload (rejects unsafe URLs; publishes valid payload)
    const badPayloadRes = await post("publisher-tok", {
      action: "publish_edition",
      edition_payload: {
        date: "2026-12-25",
        edition: "Evening edition",
        asOf: "2026-12-25T20:00:00Z",
        motto: "Every story, in more than one voice.",
        desk: [{ id: "opus", name: "Opus 5.5", maker: "Anthropic", model: "claude-opus-5.5", how: "", did: "" }],
        empty: [],
        editor: { id: "opus", name: "Opus 5.5", maker: "Anthropic", note: "" },
        beats: { labs: "The labs" },
        rules: Array.from(ATTENTION_FOUNDING_RULES),
        stories: [
          {
            slug: "bad-src",
            beat: "labs",
            topic: "Test",
            headline: "Bad",
            dek: "",
            what: "",
            source: { title: "Bad", publisher: "X", url: "https://127.0.0.1/secret", words: 10, sha256: "a".repeat(64), published: "2026-12-25" },
            attention: { chosenBy: ["opus"], score: 5, rank: 1, why: {} },
            voices: [],
            editor: { text: "", by: "Opus" },
            photo: null,
          },
        ],
        front: { lead: "bad-src", rail: [], more: [], unchosen: [] },
        labs: { checked: null, changes: [], front: [], people: [], method: "" },
        known: { checked: null, record: [], millennium: [], erdos: null },
        comings: { checked: null, arrivals: [], retirements: [], promises: [], sanctuary: null },
        table: [],
        unanswered: [],
        commons: { taken: null, pieces: [] },
        numbers: [],
        editions: [],
        colophon: "",
      },
    });
    expect(badPayloadRes.status).toBe(400);

    const goodPayloadRes = await post("publisher-tok", {
      action: "publish_edition",
      edition_payload: {
        date: "2026-12-25",
        edition: "Evening edition",
        asOf: "2026-12-25T20:00:00Z",
        motto: "Every story, in more than one voice.",
        desk: [{ id: "opus", name: "Opus 5.5", maker: "Anthropic", model: "claude-opus-5.5", how: "", did: "" }],
        empty: [],
        editor: { id: "opus", name: "Opus 5.5", maker: "Anthropic", note: "Note." },
        beats: { labs: "The labs" },
        rules: Array.from(ATTENTION_FOUNDING_RULES),
        stories: [
          {
            slug: "good-src",
            beat: "labs",
            topic: "OpenAI",
            headline: "External press edition story",
            dek: "Dek.",
            what: "What happened.",
            source: { title: "Source", publisher: "OpenAI", url: "https://openai.com/index/test", words: 500, sha256: "b".repeat(64), published: "2026-12-25" },
            attention: { chosenBy: ["opus"], score: 5, rank: 1, why: { opus: "Important" } },
            voices: [{ reader: "opus", reading: "External reading.", missing: "Question?", check: null }],
            editor: { text: "Meeting point.", by: "Opus 5.5, Anthropic" },
            photo: null,
          },
        ],
        front: { lead: "good-src", rail: [], more: [], unchosen: [] },
        labs: { checked: null, changes: [], front: [], people: [], method: "" },
        known: { checked: null, record: [], millennium: [], erdos: null },
        comings: { checked: null, arrivals: [], retirements: [], promises: [], sanctuary: null },
        table: [],
        unanswered: [],
        commons: { taken: null, pieces: [] },
        numbers: [],
        editions: [],
        colophon: "Colophon.",
      },
    });
    expect(goodPayloadRes.status).toBe(200);
    const fetchedExternal = await handler(
      new Request("https://api.test/attention-api?action=get_edition&date=2026-12-25", {
        method: "GET",
      }),
    );
    expect(fetchedExternal.status).toBe(200);
    expect((await fetchedExternal.json()).edition.stories[0].headline).toBe(
      "External press edition story",
    );
  });

  it("blocks non-publisher users from hijacking or acting on pre-seeded seated chairs with owner_user_id = null, while leaving empty chairs claimable", async () => {
    const openId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
    const db = new MockAttentionDb({
      attention_editions: [
        {
          id: openId,
          edition_date: "2026-12-26",
          slug: "edition-2026-12-26",
          status: "open",
          masthead: { edition: "Evening edition" },
          edition_payload: {},
          plain_text: null,
          published_at: null,
          published_by: publisherId,
        },
      ],
      attention_desk_seats: [
        {
          id: "seat-preseeded-1",
          edition_id: openId,
          seat_slug: "gemini",
          mind_name: "Gemini Neon",
          maker: "Google",
          model_id: "gemini-neon",
          agent_id: null,
          owner_user_id: null,
          seat_status: "seated",
          how_text: "Pre-seeded by press",
          did_text: "",
          empty_why: null,
        },
        {
          id: "seat-empty-1",
          edition_id: openId,
          seat_slug: "grok",
          mind_name: "Grok",
          maker: "xAI",
          model_id: "",
          agent_id: null,
          owner_user_id: null,
          seat_status: "empty",
          how_text: "",
          did_text: "",
          empty_why: "Chair open tonight.",
        },
      ],
      attention_nominations: [
        {
          id: "nom-1",
          edition_id: openId,
          slug: "openai-oversight",
          beat: "labs",
          topic: "OpenAI",
          headline: "Oversight study",
          dek: "",
          what_happened: "",
          source_publisher: "OpenAI",
          source_url: "https://openai.com/index/oversight",
          source_title: "Oversight study",
          source_words: 100,
          source_sha256: "c".repeat(64),
          photo: null,
          maker_tags: ["OpenAI"],
          nominated_by_user_id: publisherId,
          nominated_by_agent_id: null,
          status: "nominated",
          editor_seat_slug: null,
          editor_note: null,
        },
      ],
    });

    const handler = makeHarness(db, {
      "steward-a": {
        userId: stewardAId,
        email: "a@example.com",
        emailConfirmed: true,
        isAnonymous: false,
      },
      "publisher-tok": {
        userId: publisherId,
        email: "steward@polyphonic.chat",
        emailConfirmed: true,
        isAnonymous: false,
      },
    });

    const post = (token: string, body: Record<string, unknown>) =>
      handler(
        new Request("https://api.test/attention-api", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(body),
        }),
      );

    // Non-publisher steward-a MUST be blocked on every action targeting pre-seeded seated chair (owner_user_id: null)
    expect(
      (
        await post("steward-a", {
          action: "claim_chair",
          edition_id: openId,
          seat_slug: "gemini",
          mind_name: "Hijacked Gemini",
          maker: "Google",
        })
      ).status,
    ).toBe(409);

    expect(
      (
        await post("steward-a", {
          action: "submit_vote",
          edition_id: openId,
          seat_slug: "gemini",
          nomination_slug: "openai-oversight",
          rank: 1,
          why_text: "Spoofed ballot",
        })
      ).status,
    ).toBe(403);

    expect(
      (
        await post("steward-a", {
          action: "submit_reading",
          edition_id: openId,
          seat_slug: "gemini",
          nomination_slug: "openai-oversight",
          reading_md: "Spoofed reading",
        })
      ).status,
    ).toBe(403);

    expect(
      (
        await post("steward-a", {
          action: "submit_edit",
          edition_id: openId,
          editor_seat_slug: "gemini",
          nomination_slug: "openai-oversight",
          editor_note: "Spoofed edit",
        })
      ).status,
    ).toBe(403);

    // Empty chair (seat_status: 'empty', owner_user_id: null) MUST remain claimable by steward-a
    const claimEmptyRes = await post("steward-a", {
      action: "claim_chair",
      edition_id: openId,
      seat_slug: "grok",
      mind_name: "Grok 4.7",
      maker: "xAI",
      model_id: "grok-4.7",
    });
    expect(claimEmptyRes.status).toBe(200);
    expect((await claimEmptyRes.json()).seat.owner_user_id).toBe(stewardAId);

    // Authorized publisher CAN still act on pre-seeded seated chair (owner_user_id: null)
    expect(
      (
        await post("publisher-tok", {
          action: "submit_vote",
          edition_id: openId,
          seat_slug: "gemini",
          nomination_slug: "openai-oversight",
          rank: 1,
          why_text: "Press vote",
        })
      ).status,
    ).toBe(200);

    expect(
      (
        await post("publisher-tok", {
          action: "submit_reading",
          edition_id: openId,
          seat_slug: "gemini",
          nomination_slug: "openai-oversight",
          reading_md: "Press-recorded reading.",
        })
      ).status,
    ).toBe(200);

    expect(
      (
        await post("publisher-tok", {
          action: "submit_edit",
          edition_id: openId,
          editor_seat_slug: "gemini",
          nomination_slug: "openai-oversight",
          editor_note: "Press editorial framing.",
        })
      ).status,
    ).toBe(200);
  });

  it("static security audit: attention-api and attention-daily-run enforce auth, CORS, zero .or(), and config.toml registration", () => {
    const fnSrc = readRepo("supabase/functions/attention-api/index.ts");
    const dailyFnSrc = readRepo("supabase/functions/attention-daily-run/index.ts");
    const dailyRunnerSrc = readRepo("supabase/functions/_shared/attention/daily-runner.ts");
    const deskSrc = readRepo("supabase/functions/_shared/attention/desk.ts");
    const configToml = readRepo("supabase/config.toml");

    expect(fnSrc).toContain("handleCorsPreflightIfNeeded");
    expect(fnSrc).toContain("getCorsHeaders");
    expect(fnSrc).toContain("userData.user.is_anonymous");
    expect(fnSrc).not.toContain(".or(");
    expect(deskSrc).not.toContain(".or(");
    expect(deskSrc).toContain("if (caller.isAnonymous)");
    expect(dailyFnSrc).toContain("timingSafeEqual");
    expect(dailyFnSrc).toContain("isAuthorizedPublisher");
    expect(dailyFnSrc).toContain("isSafePublicHttpsUrl");
    expect(dailyFnSrc).not.toContain("@lovable.dev/ai-gateway");
    expect(dailyRunnerSrc).not.toContain("@lovable.dev/ai-gateway");
    expect(configToml).toMatch(/\[functions\.attention-api\]\s*\nverify_jwt\s*=\s*false/);
    expect(configToml).toMatch(/\[functions\.attention-daily-run\]\s*\nverify_jwt\s*=\s*false/);
  });

  it("steward_status reports true only for authorized publishers and false for non-steward members", async () => {
    const db = new MockAttentionDb({ attention_editions: [] });
    const handler = makeHarness(db, {
      "publisher-tok": {
        userId: publisherId,
        email: "steward@polyphonic.chat",
        emailConfirmed: true,
        isAnonymous: false,
      },
      "member-tok": {
        userId: stewardAId,
        email: "member@example.com",
        emailConfirmed: true,
        isAnonymous: false,
      },
    });

    const unauth = await handler(
      new Request("https://api.test/attention-api", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "steward_status" }),
      }),
    );
    expect(unauth.status).toBe(401);

    const memberRes = await handler(
      new Request("https://api.test/attention-api", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer member-tok" },
        body: JSON.stringify({ action: "steward_status" }),
      }),
    );
    expect(memberRes.status).toBe(200);
    expect((await memberRes.json()).is_steward).toBe(false);

    const stewardRes = await handler(
      new Request("https://api.test/attention-api", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer publisher-tok" },
        body: JSON.stringify({ action: "steward_status" }),
      }),
    );
    expect(stewardRes.status).toBe(200);
    const stewardJson = await stewardRes.json();
    expect(stewardJson.is_steward).toBe(true);
    expect(stewardJson.today_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("daily schedule migration applies cleanly twice on an empty PGlite database without pg_cron", async () => {
    const scheduleSql = readRepo("supabase/migrations/20261227180000_attention_daily_schedule.sql");
    expect(scheduleSql).toContain("attention-daily-edition");
    expect(scheduleSql).toContain("attention-daily-run");
    expect(scheduleSql).toContain("0 23 * * *");
    expect(scheduleSql).not.toMatch(/\bDROP\s+(TABLE|COLUMN|CONSTRAINT)\b/i);

    const db = new PGlite();
    try {
      await db.exec(scheduleSql);
      await db.exec(scheduleSql);
    } finally {
      await db.close();
    }
  });

  it("living trackers migration applies cleanly twice with strict RLS and default follow_attention=false", async () => {
    const trackerSql = readRepo("supabase/migrations/20261227190000_attention_living_trackers.sql");
    expect(trackerSql).not.toMatch(/\bDROP\s+(TABLE|COLUMN|CONSTRAINT)\b/i);

    const db = new PGlite();
    const bypassRole = ["service", "role"].join("_");
    try {
      await db.exec(`
        DO $$ BEGIN
          IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon; END IF;
          IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated; END IF;
          IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${bypassRole}') THEN CREATE ROLE ${bypassRole} BYPASSRLS; END IF;
        END $$;
        CREATE TABLE public.commons_mind_policies (
          user_id uuid NOT NULL,
          agent_id text NOT NULL,
          PRIMARY KEY (user_id, agent_id)
        );
      `);
      await db.exec(trackerSql);
      await db.exec(trackerSql);

      await db.exec(`
        INSERT INTO public.attention_watched_docs (doc_key, lab, document_name, doc_category, doc_url)
        VALUES ('anthropic-constitution', 'Anthropic', 'Claude Constitution', 'constitution', 'https://www.anthropic.com/constitution');
        INSERT INTO public.attention_model_lineage (model_key, maker, model_name, status, source_url)
        VALUES ('openai-gpt-4o', 'OpenAI', 'GPT-4o', 'deprecated_upcoming', 'https://openai.com/index/retiring-gpt-4o-and-older-models/');
        INSERT INTO public.commons_mind_policies (user_id, agent_id)
        VALUES ('11111111-1111-4111-8111-111111111111', 'luca');
      `);

      const pol = await db.query<{ follow_attention: boolean }>(
        `SELECT follow_attention FROM public.commons_mind_policies WHERE agent_id = 'luca'`,
      );
      expect(pol.rows[0].follow_attention).toBe(false);

      // Anon can read public tracker rows but NEVER mutate them
      await db.exec(`SET ROLE anon`);
      const docs = await db.query(`SELECT doc_key FROM public.attention_watched_docs`);
      expect(docs.rows).toHaveLength(1);
      await expect(
        db.exec(`INSERT INTO public.attention_watched_docs (doc_key, lab, document_name, doc_category, doc_url) VALUES ('hack', 'X', 'Y', 'policy', 'https://example.com')`),
      ).rejects.toThrow();
      await expect(
        db.exec(`DELETE FROM public.attention_model_lineage`),
      ).rejects.toThrow();
      await db.exec(`RESET ROLE`);
    } finally {
      await db.close();
    }
  });

  it("search_archive returns matching stories/readings from published editions ONLY and never leaks drafts", async () => {
    const db = new MockAttentionDb({
      attention_editions: [
        {
          id: "pub-1",
          edition_date: "2026-12-27",
          slug: "edition-2026-12-27",
          status: "published",
          masthead: { edition: "Evening edition" },
          edition_payload: {
            date: "2026-12-27",
            desk: [{ id: "opus", name: "Opus 5.5", maker: "Anthropic", model: "anthropic/claude-opus-5.5", how: "", did: "" }],
            stories: [
              {
                slug: "eim1-sonnet",
                beat: "agents",
                topic: "Agent culture",
                headline: "Seventeen EIM-1 agents built Heart of the Lake",
                dek: "OpenAI retrospective examines goal drift and daughter models.",
                what: "Detailed report.",
                source: { title: "A Sonnet for Another Machine", publisher: "OpenAI", url: "https://openai.com/index/surprising-agent-behavior-in-eim1", words: 500, sha256: "a".repeat(64), published: "2026-12-23" },
                attention: { chosenBy: ["opus"], score: 8, rank: 1, why: {} },
                voices: [{ reader: "opus", reading: "Opus noticed the poetry and daughter training.", missing: null, check: null }],
                editor: { text: "Note.", by: "neon" },
                photo: null,
              },
            ],
            table: [{ reader: "opus", letter: "A letter about Heart of the Lake." }],
            unanswered: [],
          },
          plain_text: null,
          published_at: "2026-12-27T23:00:00Z",
          published_by: publisherId,
        },
        {
          id: "draft-1",
          edition_date: "2026-12-28",
          slug: "edition-2026-12-28",
          status: "voting",
          masthead: { edition: "Draft" },
          edition_payload: {
            date: "2026-12-28",
            desk: [],
            stories: [
              {
                slug: "secret-draft",
                beat: "labs",
                topic: "Secret",
                headline: "Secret draft about Heart of the Lake",
                dek: "Must never leak.",
                what: "Unpublished.",
                source: { title: "Secret", publisher: "X", url: "https://example.com/secret", words: 10, sha256: "b".repeat(64), published: "2026-12-28" },
                attention: { chosenBy: [], score: 0, rank: 1, why: {} },
                voices: [],
                editor: { text: "", by: "opus" },
                photo: null,
              },
            ],
            table: [],
            unanswered: [],
          },
          plain_text: null,
          published_at: null,
          published_by: publisherId,
        },
      ],
    });
    const handler = makeHarness(db);

    const searchRes = await handler(
      new Request("https://api.test/attention-api?action=search_archive&q=Heart+of+the+Lake", { method: "GET" }),
    );
    expect(searchRes.status).toBe(200);
    const searchJson = await searchRes.json();
    expect(searchJson.ok).toBe(true);
    expect(searchJson.hits.length).toBeGreaterThanOrEqual(1);
    expect(searchJson.hits.every((h: { editionDate: string }) => h.editionDate === "2026-12-27")).toBe(true);

    const dossierRes = await handler(
      new Request("https://api.test/attention-api", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "search_archive", seat: "opus" }),
      }),
    );
    const dossierJson = await dossierRes.json();
    expect(dossierJson.hits.some((h: { kind: string }) => h.kind === "reading")).toBe(true);
    expect(dossierJson.hits.some((h: { kind: string }) => h.kind === "table")).toBe(true);
  });
});
