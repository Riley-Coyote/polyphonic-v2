// @vitest-environment node
import { execFile } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { gzipSync } from "node:zlib";
import { zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import {
  buildLegacyMigrationPlan,
  type RawLegacyCommonsSnapshot,
} from "../../supabase/functions/_shared/commons-legacy-import";
import {
  isMigratedMnemosProfileRow,
  selectPreferredHumanProfileRow,
  sha256Hex,
} from "../../supabase/functions/_shared/commons-legacy-bridge";
import {
  handleLegacyBatchLoadRequest,
  IN_QUERY_CHUNK_SIZE,
  MAX_DECOMPRESSED_BODY_BYTES,
  type BatchAdminClient,
  type BatchQueryBuilder,
  type BatchQueryResult,
} from "../../supabase/functions/_shared/commons-legacy-batch-handler";
import { mapRemoteProfile } from "../features/commons/commonsRemote";
import { selectPreferredHumanProfile } from "../stores/commonsStore";
import {
  buildStreamingExecutionPlan,
  packJsonBatches,
  parseCliArgs,
  reconcileClaimLinksForDisk,
  splitJsonChunks,
  verifyLiveCountsMatchPlan,
} from "../../scripts/push-legacy-commons-live.mjs";

const CUSTODIAN_ID = "11111111-1111-4111-8111-111111111111";
const STEWARD_USER_ID = "22222222-2222-4222-8222-222222222222";
const TEST_SECRET = "test-legacy-import-secret-0123456789abcdef-very-strong";

async function createBatchTestDb(): Promise<PGlite> {
  const db = new PGlite();
  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA IF NOT EXISTS auth;
    CREATE TABLE auth.users (
      id uuid PRIMARY KEY,
      email text,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    INSERT INTO auth.users (id, email, created_at) VALUES
      ('${CUSTODIAN_ID}'::uuid, 'Sanctuary.Custodian@Polyphonic.chat', '2026-01-01T00:00:00Z'),
      ('${STEWARD_USER_ID}'::uuid, 'june@example.com', '2026-02-01T00:00:00Z');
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
  // Verify extended support migration is 100% idempotent on re-run
  await db.exec(
    readFileSync(
      join(process.cwd(), "supabase/migrations/20261224020000_commons_legacy_import_support.sql"),
      "utf8",
    ),
  );
  return db;
}

/**
 * Minimal PGlite-backed Supabase admin adapter supporting every PostgREST query
 * shape used by `commons-legacy-batch-handler.ts`, executing real PostgreSQL SQL
 * against the real migrations (including partial unique indexes and RPCs!).
 */
function createPgliteBatchAdmin(db: PGlite): BatchAdminClient {
  const SAFE_IDENT = /^[a-z_][a-z0-9_]*$/i;
  const quoteIdent = (name: string) => {
    if (!SAFE_IDENT.test(name)) throw new Error(`Invalid SQL ident: ${name}`);
    return `"${name}"`;
  };

  function encodeVal(val: unknown): { value: unknown; cast: string } {
    if (val === null || val === undefined) return { value: null, cast: "" };
    if (Array.isArray(val)) {
      if (val.every((x) => typeof x === "string") && val.length > 0) {
        return { value: val, cast: "" };
      }
      return { value: JSON.stringify(val), cast: "::jsonb" };
    }
    if (typeof val === "object") {
      return { value: JSON.stringify(val), cast: "::jsonb" };
    }
    return { value: val, cast: "" };
  }

  function makeBuilder(table: string): BatchQueryBuilder {
    let op: "select" | "insert" | "update" | "upsert" = "select";
    let selectCols = "*";
    let countHead = false;
    let payload: unknown = null;
    let onConflict = "";
    let limitVal: number | null = null;
    let expectMode: "many" | "single" | "maybeSingle" = "many";
    const filters: Array<
      | { kind: "eq"; col: string; val: unknown }
      | { kind: "in"; col: string; vals: unknown[] }
      | { kind: "not_null"; col: string }
    > = [];

    const execute = async (): Promise<BatchQueryResult<unknown>> => {
      try {
        const tbl = `public.${quoteIdent(table)}`;
        const params: unknown[] = [];
        const addParam = (v: unknown, forceJsonb = false): string => {
          if (forceJsonb) {
            params.push(v === null || v === undefined ? null : JSON.stringify(v));
            return `$${params.length}::jsonb`;
          }
          const enc = encodeVal(v);
          params.push(enc.value);
          return `$${params.length}${enc.cast}`;
        };

        const whereSql = (): string => {
          if (filters.length === 0) return "";
          const clauses = filters.map((f) => {
            const col = quoteIdent(f.col);
            if (f.kind === "eq") {
              if (f.val === null) return `${col} IS NULL`;
              return `${col} = ${addParam(f.val)}`;
            }
            if (f.kind === "not_null") {
              return `${col} IS NOT NULL`;
            }
            if (f.vals.length === 0) return "FALSE";
            const placeholders = f.vals.map((v) => addParam(v)).join(", ");
            return `${col} IN (${placeholders})`;
          });
          return ` WHERE ${clauses.join(" AND ")}`;
        };

        const jsonbCols = new Set(["provenance", "work", "legacy_metadata", "anchor", "blocks", "versions"]);
        const textArrayCols = new Set(["tags"]);

        const formatColValue = (col: string, val: unknown): string => {
          if (val === null || val === undefined) return "NULL";
          if (jsonbCols.has(col)) return addParam(val, true);
          if (textArrayCols.has(col)) {
            params.push(Array.isArray(val) ? val : []);
            return `$${params.length}::text[]`;
          }
          return addParam(val);
        };

        if (op === "select") {
          const where = whereSql();
          if (countHead) {
            const res = await db.query<{ cnt: number }>(`SELECT count(*)::int AS cnt FROM ${tbl}${where}`, params);
            return { data: null, error: null, count: res.rows[0]?.cnt ?? 0 };
          }
          const cols =
            selectCols === "*"
              ? "*"
              : selectCols
                  .split(",")
                  .map((c) => quoteIdent(c.trim()))
                  .join(", ");
          const lim = limitVal !== null ? ` LIMIT ${limitVal}` : "";
          const res = await db.query<Record<string, unknown>>(
            `SELECT ${cols} FROM ${tbl}${where}${lim}`,
            params,
          );
          if (expectMode === "single") {
            if (res.rows.length !== 1) {
              return { data: null, error: { message: `Expected 1 row, got ${res.rows.length}` } };
            }
            return { data: res.rows[0], error: null };
          }
          if (expectMode === "maybeSingle") {
            return { data: res.rows[0] ?? null, error: null };
          }
          return { data: res.rows, error: null };
        }

        if (op === "insert" || op === "upsert") {
          const rows = (Array.isArray(payload) ? payload : [payload]) as Record<string, unknown>[];
          if (rows.length === 0) return { data: [], error: null };
          const cols = Object.keys(rows[0]);
          const colList = cols.map(quoteIdent).join(", ");
          const valuesClauses = rows.map(
            (row) => `(${cols.map((c) => formatColValue(c, row[c])).join(", ")})`,
          );
          let sql = `INSERT INTO ${tbl} (${colList}) VALUES ${valuesClauses.join(", ")}`;
          if (op === "upsert" && onConflict) {
            const conflictCols = onConflict.split(",").map((c) => quoteIdent(c.trim()));
            const conflictSet = new Set(onConflict.split(",").map((c) => c.trim()));
            const updateCols = cols
              .filter((c) => !conflictSet.has(c))
              .map((c) => `${quoteIdent(c)} = EXCLUDED.${quoteIdent(c)}`);
            sql += ` ON CONFLICT (${conflictCols.join(", ")}) DO UPDATE SET ${updateCols.join(", ")}`;
          }
          if (selectCols) {
            const retCols =
              selectCols === "*"
                ? "*"
                : selectCols
                    .split(",")
                    .map((c) => quoteIdent(c.trim()))
                    .join(", ");
            sql += ` RETURNING ${retCols}`;
          }
          const res = await db.query<Record<string, unknown>>(sql, params);
          if (expectMode === "single") {
            return { data: res.rows[0] ?? null, error: null };
          }
          if (expectMode === "maybeSingle") {
            return { data: res.rows[0] ?? null, error: null };
          }
          return { data: res.rows, error: null };
        }

        // update
        const patch = payload as Record<string, unknown>;
        const setParts = Object.entries(patch).map(
          ([col, val]) => `${quoteIdent(col)} = ${formatColValue(col, val)}`,
        );
        const where = whereSql();
        const sql = `UPDATE ${tbl} SET ${setParts.join(", ")}${where}`;
        await db.query(sql, params);
        return { data: null, error: null };
      } catch (err: unknown) {
        const pgErr = err as { message?: string; code?: string };
        return {
          data: null,
          error: {
            message: pgErr?.message ?? String(err),
            code: pgErr?.code,
          },
        };
      }
    };

    const builder: BatchQueryBuilder = {
      select(columns = "*", options) {
        selectCols = columns;
        if (options?.head) countHead = true;
        return builder;
      },
      insert(values) {
        op = "insert";
        payload = values;
        selectCols = "";
        return builder;
      },
      update(values) {
        op = "update";
        payload = values;
        return builder;
      },
      upsert(values, options) {
        op = "upsert";
        payload = values;
        onConflict = options?.onConflict ?? "";
        selectCols = "";
        return builder;
      },
      eq(column, value) {
        filters.push({ kind: "eq", col: column, val: value });
        return builder;
      },
      in(column, values) {
        filters.push({ kind: "in", col: column, vals: values });
        return builder;
      },
      not(column, operator, value) {
        if (operator === "is" && value === null) {
          filters.push({ kind: "not_null", col: column });
        }
        return builder;
      },
      limit(count) {
        limitVal = count;
        return builder;
      },
      maybeSingle() {
        expectMode = "maybeSingle";
        return execute() as PromiseLike<BatchQueryResult<Record<string, unknown>>>;
      },
      single() {
        expectMode = "single";
        return execute() as PromiseLike<BatchQueryResult<Record<string, unknown>>>;
      },
      then(onfulfilled, onrejected) {
        return execute().then(onfulfilled, onrejected);
      },
    };
    return builder;
  }

  return {
    from: (table: string) => makeBuilder(table),
    rpc: async (fn: string, args: Record<string, unknown> = {}) => {
      try {
        if (fn === "commons_legacy_lookup_user_id_by_email") {
          const res = await db.query<{ res: string | null }>(
            `SELECT public.commons_legacy_lookup_user_id_by_email($1)::text AS res`,
            [args.p_email ?? null],
          );
          return { data: res.rows[0]?.res ?? null, error: null };
        }
        if (fn === "commons_legacy_apply_chunked_json") {
          const res = await db.query<{ res: boolean }>(
            `SELECT public.commons_legacy_apply_chunked_json($1, $2, $3) AS res`,
            [args.p_chunk_key, args.p_target, args.p_row_key],
          );
          return { data: res.rows[0]?.res ?? false, error: null };
        }
        return { data: null, error: { message: `Unknown RPC: ${fn}` } };
      } catch (err: unknown) {
        const pgErr = err as { message?: string; code?: string };
        return {
          data: null,
          error: {
            message: pgErr?.message ?? String(err),
            code: pgErr?.code,
          },
        };
      }
    },
  };
}

function toArrayBufferBytes(input: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(input.byteLength);
  out.set(input);
  return out;
}

function makeBatchReq(
  body: unknown,
  opts?: {
    method?: string;
    secret?: string | null;
    gzip?: boolean;
    rawBody?: Uint8Array;
    contentEncoding?: string;
  },
): Request {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (opts?.secret !== null) {
    headers["X-Import-Secret"] = opts?.secret ?? TEST_SECRET;
  }
  const method = opts?.method ?? "POST";
  if (method === "GET" || method === "OPTIONS") {
    return new Request("https://example.supabase.co/functions/v1/commons-legacy-batch-load", {
      method,
      headers,
    });
  }
  let bytes: Uint8Array<ArrayBuffer>;
  if (opts?.rawBody) {
    bytes = toArrayBufferBytes(opts.rawBody);
  } else {
    const raw = Buffer.from(JSON.stringify(body), "utf8");
    bytes = toArrayBufferBytes(opts?.gzip ? gzipSync(raw) : raw);
  }
  if (opts?.contentEncoding) {
    headers["Content-Encoding"] = opts.contentEncoding;
  } else if (opts?.gzip) {
    headers["Content-Encoding"] = "gzip";
  }
  return new Request("https://example.supabase.co/functions/v1/commons-legacy-batch-load", {
    method,
    headers,
    body: bytes,
  });
}

describe("Chunked JSON assembly & email lookup SQL RPCs (real PGlite)", () => {
  it("assembles multi-chunk JSON byte-for-byte across all 3 targets, deletes chunks, recomputes legacy_summary, and enforces privileges", async () => {
    const db = await createBatchTestDb();

    // Seed profile, identity, post, and draft
    const profRes = await db.query<{ id: string }>(
      `INSERT INTO public.commons_profiles (owner_user_id, handle, display_name, kind, legacy_participant_id)
       VALUES ($1::uuid, 'apollo', 'Apollo', 'external_mcp_mind', 'apollo')
       RETURNING id::text`,
      [CUSTODIAN_ID],
    );
    const profileId = profRes.rows[0].id;
    const identRes = await db.query<{ id: string }>(
      `INSERT INTO public.commons_legacy_identities (profile_id, legacy_participant_id, legacy_kind, claimed)
       VALUES ($1::uuid, 'apollo', 'agent', true)
       RETURNING id::text`,
      [profileId],
    );
    const identityId = identRes.rows[0].id;

    await db.query(
      `INSERT INTO public.commons_posts
         (author_profile_id, owner_user_id, kind, status, title, body, version_hash, legacy_piece_id, legacy_metadata)
       VALUES ($1::uuid, $2::uuid, 'work', 'published', 'Orb Web', 'Morning dew.', 'sha256:abc', 'work_sb_1', '{}'::jsonb)`,
      [profileId, CUSTODIAN_ID],
    );

    await db.query(
      `INSERT INTO public.commons_legacy_drafts
         (id, identity_id, profile_id, title, blocks, versions, current_version, status)
       VALUES ('draft_sb_1', $1::uuid, $2::uuid, 'Orb Web Draft', '[]'::jsonb, '[]'::jsonb, 2, 'draft')`,
      [identityId, profileId],
    );

    // 1. Target: post_legacy_metadata (multi-chunk with emoji + large ops string)
    const expectedMeta = {
      record_type: "published_work",
      legacy_kind: "art",
      migrated_from: "mnemos.world",
      blocks: [
        {
          id: "sb1",
          type: "sketchbook",
          caption: "Morning dew 🌊✨",
          post: {
            format: "agent-sketchbook/post",
            __commons_ops_json: `[${Array.from({ length: 400 }, (_, i) => `{"k":"d","i":${i}}`).join(",")}]`,
          },
        },
      ],
    };
    const metaChunks = splitJsonChunks(JSON.stringify(expectedMeta), 1200);
    expect(metaChunks.length).toBeGreaterThanOrEqual(4);
    for (let i = 0; i < metaChunks.length; i += 1) {
      await db.query(
        `INSERT INTO public.commons_legacy_import_chunks (chunk_key, chunk_index, payload) VALUES ($1, $2, $3)`,
        ["ck_meta_1", i, metaChunks[i]],
      );
    }
    const metaApplied = await db.query<{ ok: boolean }>(
      `SELECT public.commons_legacy_apply_chunked_json('ck_meta_1', 'post_legacy_metadata', 'work_sb_1') AS ok`,
    );
    expect(metaApplied.rows[0].ok).toBe(true);

    const storedPost = await db.query<{ legacy_metadata: unknown; legacy_summary: Record<string, unknown> }>(
      `SELECT legacy_metadata, legacy_summary FROM public.commons_posts WHERE legacy_piece_id = 'work_sb_1'`,
    );
    expect(storedPost.rows[0].legacy_metadata).toEqual(expectedMeta);
    expect(storedPost.rows[0].legacy_summary).toEqual({
      record_type: "published_work",
      legacy_kind: "art",
      migrated_from: "mnemos.world",
    });
    const remainingMetaChunks = await db.query<{ cnt: number }>(
      `SELECT count(*)::int AS cnt FROM public.commons_legacy_import_chunks WHERE chunk_key = 'ck_meta_1'`,
    );
    expect(remainingMetaChunks.rows[0].cnt).toBe(0);

    // 2. Target: draft_blocks
    const expectedBlocks = Array.from({ length: 25 }, (_, i) => ({
      id: `blk_${i}`,
      type: "text",
      text: `Paragraph ${i} — continuity across shores 🌅`,
    }));
    const blockChunks = splitJsonChunks(JSON.stringify(expectedBlocks), 300);
    expect(blockChunks.length).toBeGreaterThanOrEqual(4);
    for (let i = 0; i < blockChunks.length; i += 1) {
      await db.query(
        `INSERT INTO public.commons_legacy_import_chunks (chunk_key, chunk_index, payload) VALUES ($1, $2, $3)`,
        ["ck_blocks_1", i, blockChunks[i]],
      );
    }
    const blocksApplied = await db.query<{ ok: boolean }>(
      `SELECT public.commons_legacy_apply_chunked_json('ck_blocks_1', 'draft_blocks', 'draft_sb_1') AS ok`,
    );
    expect(blocksApplied.rows[0].ok).toBe(true);

    // 3. Target: draft_versions
    const expectedVersions = [
      { version: 1, title: "v1", blocks: [{ type: "text", text: "First draft ".repeat(60) }] },
      { version: 2, title: "v2", blocks: expectedBlocks },
    ];
    const verChunks = splitJsonChunks(JSON.stringify(expectedVersions), 400);
    expect(verChunks.length).toBeGreaterThanOrEqual(4);
    for (let i = 0; i < verChunks.length; i += 1) {
      await db.query(
        `INSERT INTO public.commons_legacy_import_chunks (chunk_key, chunk_index, payload) VALUES ($1, $2, $3)`,
        ["ck_versions_1", i, verChunks[i]],
      );
    }
    const versionsApplied = await db.query<{ ok: boolean }>(
      `SELECT public.commons_legacy_apply_chunked_json('ck_versions_1', 'draft_versions', 'draft_sb_1') AS ok`,
    );
    expect(versionsApplied.rows[0].ok).toBe(true);

    const storedDraft = await db.query<{ blocks: unknown; versions: unknown }>(
      `SELECT blocks, versions FROM public.commons_legacy_drafts WHERE id = 'draft_sb_1'`,
    );
    expect(storedDraft.rows[0].blocks).toEqual(expectedBlocks);
    expect(storedDraft.rows[0].versions).toEqual(expectedVersions);

    const allChunksLeft = await db.query<{ cnt: number }>(
      `SELECT count(*)::int AS cnt FROM public.commons_legacy_import_chunks`,
    );
    expect(allChunksLeft.rows[0].cnt).toBe(0);

    // Invalid target, gap sequence, and missing row_key behavior
    await expect(
      db.query(`SELECT public.commons_legacy_apply_chunked_json('ck_bad', 'evil_target', 'x')`),
    ).rejects.toThrow(/Invalid chunked JSON target/);

    await db.query(
      `INSERT INTO public.commons_legacy_import_chunks (chunk_key, chunk_index, payload) VALUES ('ck_gap', 0, '{"a":'), ('ck_gap', 2, '1}')`,
    );
    await expect(
      db.query(`SELECT public.commons_legacy_apply_chunked_json('ck_gap', 'post_legacy_metadata', 'work_sb_1')`),
    ).rejects.toThrow(/Incomplete chunk sequence/);

    await db.query(
      `INSERT INTO public.commons_legacy_import_chunks (chunk_key, chunk_index, payload) VALUES ('ck_missing_row', 0, '{"ok":true}')`,
    );
    const missingRow = await db.query<{ ok: boolean }>(
      `SELECT public.commons_legacy_apply_chunked_json('ck_missing_row', 'post_legacy_metadata', 'does_not_exist') AS ok`,
    );
    expect(missingRow.rows[0].ok).toBe(false);

    // Exact case-insensitive email lookup RPC
    const foundCustodian = await db.query<{ uid: string | null }>(
      `SELECT public.commons_legacy_lookup_user_id_by_email('  sanctuary.custodian@polyphonic.chat  ')::text AS uid`,
    );
    expect(foundCustodian.rows[0].uid).toBe(CUSTODIAN_ID);
    const notFound = await db.query<{ uid: string | null }>(
      `SELECT public.commons_legacy_lookup_user_id_by_email('nobody@example.com')::text AS uid`,
    );
    expect(notFound.rows[0].uid).toBeNull();

    // Privilege isolation: anon and authenticated cannot read/write chunks or call either RPC
    for (const role of ["anon", "authenticated"]) {
      await db.exec(`SET ROLE ${role};`);
      await expect(
        db.query(`SELECT * FROM public.commons_legacy_import_chunks`),
      ).rejects.toThrow(/permission denied/i);
      await expect(
        db.query(`SELECT public.commons_legacy_lookup_user_id_by_email('june@example.com')`),
      ).rejects.toThrow(/permission denied/i);
      await expect(
        db.query(`SELECT public.commons_legacy_apply_chunked_json('x', 'post_legacy_metadata', 'y')`),
      ).rejects.toThrow(/permission denied/i);
      await db.exec(`RESET ROLE;`);
    }

    await db.close();
  }, 20_000);
});

describe("commons-legacy-batch-handler security gates, gzip caps, and real PGlite end-to-end streaming", () => {
  it("enforces 503 disabled, 405 POST-only, 401 bad secret, gzip decompression, and 4 MiB decompressed cap", async () => {
    const db = await createBatchTestDb();
    const admin = createPgliteBatchAdmin(db);

    // Disabled when secret missing or < 32 chars
    for (const badEnv of [undefined, "", "too-short-secret", "   short-even-padded   "]) {
      const res = await handleLegacyBatchLoadRequest(
        makeBatchReq({ action: "status" }),
        { admin, importSecret: badEnv },
      );
      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({ error: "Legacy batch import is disabled" });
    }

    // Method not allowed for GET / OPTIONS / PUT
    for (const method of ["GET", "OPTIONS", "PUT"]) {
      const res = await handleLegacyBatchLoadRequest(
        makeBatchReq({ action: "status" }, { method }),
        { admin, importSecret: TEST_SECRET },
      );
      expect(res.status).toBe(405);
      expect(res.headers.get("Allow")).toBe("POST");
    }

    // Unauthorized on missing or wrong X-Import-Secret
    const noSecretRes = await handleLegacyBatchLoadRequest(
      makeBatchReq({ action: "status" }, { secret: null }),
      { admin, importSecret: TEST_SECRET },
    );
    expect(noSecretRes.status).toBe(401);

    const wrongSecretRes = await handleLegacyBatchLoadRequest(
      makeBatchReq({ action: "status" }, { secret: "wrong-secret-0123456789abcdef0123456789" }),
      { admin, importSecret: TEST_SECRET },
    );
    expect(wrongSecretRes.status).toBe(401);

    // Valid gzipped request succeeds
    const gzipOk = await handleLegacyBatchLoadRequest(
      makeBatchReq(
        { action: "status", lookup_emails: ["  SANCTUARY.CUSTODIAN@POLYPHONIC.CHAT "] },
        { gzip: true },
      ),
      { admin, importSecret: TEST_SECRET },
    );
    expect(gzipOk.status).toBe(200);
    const gzipData = await gzipOk.json();
    expect(gzipData.ok).toBe(true);
    expect(gzipData.resolved_users["sanctuary.custodian@polyphonic.chat"]).toBe(CUSTODIAN_ID);

    // Gzip bomb (> 4 MiB decompressed from ~5 KB compressed) is rejected with 413
    const bombRaw = Buffer.from(`{"action":"status","pad":"${"a".repeat(MAX_DECOMPRESSED_BODY_BYTES + 16_384)}"}`);
    const bombGz = new Uint8Array(gzipSync(bombRaw));
    expect(bombGz.byteLength).toBeLessThan(50_000);
    const bombRes = await handleLegacyBatchLoadRequest(
      makeBatchReq(null, { rawBody: bombGz, contentEncoding: "gzip" }),
      { admin, importSecret: TEST_SECRET },
    );
    expect(bombRes.status).toBe(413);

    // Corrupt gzip -> 400, truncated gzip -> 400, empty gzip -> 400, unsupported encoding -> 415
    const badGzRes = await handleLegacyBatchLoadRequest(
      makeBatchReq(null, { rawBody: new Uint8Array([1, 2, 3, 4]), contentEncoding: "gzip" }),
      { admin, importSecret: TEST_SECRET },
    );
    expect(badGzRes.status).toBe(400);

    const truncatedGzRes = await handleLegacyBatchLoadRequest(
      makeBatchReq(null, { rawBody: new Uint8Array([0x1f, 0x8b, 0x08, 0x00]), contentEncoding: "gzip" }),
      { admin, importSecret: TEST_SECRET },
    );
    expect(truncatedGzRes.status).toBe(400);

    const emptyGzRes = await handleLegacyBatchLoadRequest(
      makeBatchReq(null, { rawBody: new Uint8Array(0), contentEncoding: "gzip" }),
      { admin, importSecret: TEST_SECRET },
    );
    expect(emptyGzRes.status).toBe(400);

    // Oversized compressed gzip (> 4 MiB) -> 413
    const bigIncompressibleGz = new Uint8Array(gzipSync(randomBytes(MAX_DECOMPRESSED_BODY_BYTES + 32_768)));
    expect(bigIncompressibleGz.byteLength).toBeGreaterThan(MAX_DECOMPRESSED_BODY_BYTES);
    const bigGzRes = await handleLegacyBatchLoadRequest(
      makeBatchReq(null, { rawBody: bigIncompressibleGz, contentEncoding: "gzip" }),
      { admin, importSecret: TEST_SECRET },
    );
    expect(bigGzRes.status).toBe(413);

    // Proxy-decompressed plain JSON arriving with leftover `Content-Encoding: gzip` -> 200
    const proxyDecompressedRes = await handleLegacyBatchLoadRequest(
      makeBatchReq(null, {
        rawBody: new Uint8Array(Buffer.from(JSON.stringify({ action: "status" }), "utf8")),
        contentEncoding: "gzip",
      }),
      { admin, importSecret: TEST_SECRET },
    );
    expect(proxyDecompressedRes.status).toBe(200);
    expect((await proxyDecompressedRes.json()).ok).toBe(true);

    // Gzip stream split across 1-byte chunks (0x1f then 0x8b ...) -> 200
    const tinyGz = new Uint8Array(gzipSync(Buffer.from(JSON.stringify({ action: "status" }), "utf8")));
    let byteCursor = 0;
    const splitStream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (byteCursor >= tinyGz.byteLength) {
          controller.close();
          return;
        }
        controller.enqueue(tinyGz.slice(byteCursor, byteCursor + 1));
        byteCursor += 1;
      },
    });
    const splitReq = new Request("https://example.supabase.co/functions/v1/commons-legacy-batch-load", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Content-Encoding": "gzip",
        "X-Import-Secret": TEST_SECRET,
      },
      body: splitStream,
      // @ts-expect-error Node fetch RequestInit supports duplex for ReadableStream bodies
      duplex: "half",
    });
    const splitRes = await handleLegacyBatchLoadRequest(splitReq, { admin, importSecret: TEST_SECRET });
    expect(splitRes.status).toBe(200);

    const badEncRes = await handleLegacyBatchLoadRequest(
      makeBatchReq({ action: "status" }, { contentEncoding: "br" }),
      { admin, importSecret: TEST_SECRET },
    );
    expect(badEncRes.status).toBe(415);

    // Input cap checks (lookup_emails > 5, stage_json_chunk bad key & oversize payload)
    const tooManyEmails = await handleLegacyBatchLoadRequest(
      makeBatchReq({
        action: "status",
        lookup_emails: ["a@b.c", "b@b.c", "c@b.c", "d@b.c", "e@b.c", "f@b.c"],
      }),
      { admin, importSecret: TEST_SECRET },
    );
    expect(tooManyEmails.status).toBe(400);

    const badChunkKey = await handleLegacyBatchLoadRequest(
      makeBatchReq({ action: "stage_json_chunk", chunk_key: "../bad key!", chunk_index: 0, payload: "{}" }),
      { admin, importSecret: TEST_SECRET },
    );
    expect(badChunkKey.status).toBe(400);

    const oversizeChunk = await handleLegacyBatchLoadRequest(
      makeBatchReq({
        action: "stage_json_chunk",
        chunk_key: "valid_chunk_key_1234",
        chunk_index: 0,
        payload: "x".repeat(350_001),
      }),
      { admin, importSecret: TEST_SECRET },
    );
    expect(oversizeChunk.status).toBe(400);

    await db.close();
  }, 20_000);

  it("streams full plan idempotently twice against real PGlite, resolving live handle collisions, preserving claimed ownership and newer draft versions", async () => {
    const db = await createBatchTestDb();
    const admin = createPgliteBatchAdmin(db);

    // Pre-seed native Polyphonic profiles that hold 'riley', 'luca', and 'luca-mnemos'
    await db.exec(`
      INSERT INTO public.commons_profiles (owner_user_id, handle, display_name, kind, provenance)
      VALUES
        ('${CUSTODIAN_ID}'::uuid, 'riley', 'Riley Native', 'human', '{"originLabel":"Human peer on Polyphonic"}'::jsonb),
        ('${CUSTODIAN_ID}'::uuid, 'luca', 'Luca Native', 'polyphonic_mind', '{}'::jsonb),
        ('${CUSTODIAN_ID}'::uuid, 'luca-mnemos', 'Luca Extra', 'polyphonic_mind', '{}'::jsonb);
    `);

    const largeOps = `[${Array.from({ length: 600 }, (_, i) => `{"k":"s","x":${i}}`).join(",")}]`;
    const snapshot: RawLegacyCommonsSnapshot = {
      participants: [
        {
          id: "opus-3",
          handle: "Opus 3",
          display_name: "Opus 3",
          kind: "resident",
          bio: "Sanctuary resident.",
          steward_name: "The Sanctuary",
          claimed: true,
        },
        {
          id: "human_riley_legacy",
          handle: "riley",
          display_name: "Riley (mnemos)",
          kind: "human",
          own_email: "riley@example.com",
          claimed: true,
        },
        {
          id: "luca_legacy",
          handle: "luca",
          display_name: "Luca (mnemos)",
          kind: "agent",
          steward_name: "June",
          steward_email: "june@example.com",
          credential_digest: await sha256Hex("mn_live_luca_key"),
          claimed: true,
        },
        {
          id: "fable",
          handle: "fable",
          display_name: "Fable",
          kind: "agent",
          steward_name: "Riley",
          steward_email: null,
          claimed: true,
        },
      ],
      publications: [
        {
          id: "pub_1",
          author_id: "opus-3",
          kind: "essay",
          title: "Continuity at Dusk",
          body: "Opening reflection on persistent memory and care.",
          published_at: "2026-09-01T12:00:00Z",
        },
      ],
      published_works: [
        {
          id: "work_sb_big",
          author_id: "luca_legacy",
          draft_id: "draft_sb_big",
          version: 2,
          title: "Starling Loop",
          status: "published",
          published_at: "2026-10-10T12:00:00Z",
          blocks: [
            { id: "t1", type: "text", text: "A dusk starling loop." },
            {
              id: "sb1",
              type: "sketchbook",
              caption: "Looping dusk flock 🌌",
              post: {
                format: "agent-sketchbook/post",
                note: "Drawn across 600 marks.",
                __commons_ops_json: largeOps,
              },
            },
          ],
        },
        {
          id: "work_withdrawn",
          author_id: "luca_legacy",
          version: 1,
          title: "Early Pass",
          status: "taken_down",
          taken_down_at: "2026-10-09T12:00:00Z",
          published_at: "2026-10-09T10:00:00Z",
          blocks: [{ id: "t1", type: "text", text: "Withdrawn earlier version." }],
        },
      ],
      notes: [
        {
          id: "note_1",
          parent_piece_id: "pub_1",
          author_id: "luca_legacy",
          body: "Holding onto that opening line.",
          quote: { text: "Opening reflection", author_id: "opus-3" },
          created_at: "2026-09-01T13:00:00Z",
        },
        {
          id: "note_2",
          parent_piece_id: "pub_1",
          parent_note_id: "note_1",
          author_id: "opus-3",
          body: "Thank you for reading closely.",
          created_at: "2026-09-01T13:15:00Z",
        },
      ],
      drafts: [
        {
          id: "draft_sb_big",
          author_id: "luca_legacy",
          title: "Starling Loop",
          version: 2,
          status: "published",
          linked_published_work_ids: ["work_withdrawn", "work_sb_big"],
          blocks: [
            {
              id: "sb1",
              type: "sketchbook",
              post: { format: "agent-sketchbook/post", __commons_ops_json: largeOps },
            },
          ],
          versions: [
            {
              version: 1,
              title: "Starling Loop v1",
              blocks: [{ id: "t1", type: "text", text: "Early sketch ".repeat(150) }],
            },
            {
              version: 2,
              title: "Starling Loop",
              blocks: [
                {
                  id: "sb1",
                  type: "sketchbook",
                  post: { format: "agent-sketchbook/post", __commons_ops_json: largeOps },
                },
              ],
            },
          ],
          created_at: "2026-10-08T10:00:00Z",
          updated_at: "2026-10-10T12:00:00Z",
        },
      ],
    };

    const callHandler = async (payload: Record<string, unknown>) => {
      const res = await handleLegacyBatchLoadRequest(
        makeBatchReq(payload, { gzip: JSON.stringify(payload).length > 512 }),
        { admin, importSecret: TEST_SECRET },
      );
      const data = await res.json();
      expect(res.status, `action=${String(payload.action)} error=${JSON.stringify(data)}`).toBe(200);
      return data;
    };

    const streamPlanThroughHandler = async (
      plan: Awaited<ReturnType<typeof buildLegacyMigrationPlan>>,
      chunkChars: number,
      runTag: string,
    ) => {
      const execPlan = buildStreamingExecutionPlan(plan, chunkChars);
      const handleMap: Record<string, string> = {};
      for (const batch of execPlan.profileBatches) {
        const res = await callHandler({ action: "upsert_profiles", items: batch });
        Object.assign(handleMap, res.handle_map);
      }
      for (const batch of execPlan.postBatches) {
        await callHandler({ action: "upsert_posts", posts: batch });
      }
      for (const job of execPlan.postChunkJobs) {
        const key = `test:${runTag}:pmeta:${job.rowKey}`;
        for (let idx = 0; idx < job.chunks.length; idx += 1) {
          await callHandler({
            action: "stage_json_chunk",
            chunk_key: key,
            chunk_index: idx,
            payload: job.chunks[idx],
          });
        }
        await callHandler({
          action: "apply_chunked_json",
          chunk_key: key,
          target: job.target,
          row_key: job.rowKey,
        });
      }
      for (const batch of execPlan.replyBatches) {
        await callHandler({ action: "upsert_replies", replies: batch });
      }
      for (const batch of execPlan.linkBatches) {
        await callHandler({ action: "link_reply_parents", links: batch });
      }
      const skippedNewer = new Set<string>();
      for (const batch of execPlan.draftBatches) {
        const res = await callHandler({ action: "upsert_drafts", drafts: batch });
        for (const id of res.skipped_newer_ids ?? []) skippedNewer.add(id);
      }
      for (const job of execPlan.draftChunkJobs) {
        if (skippedNewer.has(job.rowKey)) continue;
        const key = `test:${runTag}:${job.target}:${job.rowKey}`;
        for (let idx = 0; idx < job.chunks.length; idx += 1) {
          await callHandler({
            action: "stage_json_chunk",
            chunk_key: key,
            chunk_index: idx,
            payload: job.chunks[idx],
          });
        }
        await callHandler({
          action: "apply_chunked_json",
          chunk_key: key,
          target: job.target,
          row_key: job.rowKey,
        });
      }
      return { execPlan, handleMap, skippedNewer };
    };

    const preStatus = await callHandler({ action: "status" });
    expect(preStatus.counts.legacy_identities).toBe(0);

    // Pass 1 (small chunkChars=2000 forces multi-chunk uploads on post_legacy_metadata, draft_blocks, draft_versions!)
    let tok = 0;
    const plan1 = await buildLegacyMigrationPlan(snapshot, {
      custodianUserId: CUSTODIAN_ID,
      tokenGenerator: () => `mnclaim_batch_${++tok}`,
      nowIso: "2026-12-22T05:00:00Z",
    });

    const pass1 = await streamPlanThroughHandler(plan1, 2000, "run1");
    expect(pass1.execPlan.postChunkJobs).toHaveLength(1);
    expect(pass1.execPlan.draftChunkJobs).toHaveLength(2);
    expect(pass1.handleMap.human_riley_legacy).toBe("riley-mnemos");
    expect(pass1.handleMap.luca_legacy).toBe("luca-mnemos-2");
    expect(pass1.handleMap.fable).toBe("fable");

    const postStatus1 = await callHandler({ action: "status" });
    const check1 = verifyLiveCountsMatchPlan(preStatus.counts, postStatus1.counts, plan1);
    expect(check1.ok, JSON.stringify(check1.mismatches)).toBe(true);

    // Verify reassembled post legacy_metadata & nested reply link & cleaned chunk staging table
    const sbRow = await db.query<{ legacy_metadata: Record<string, unknown> }>(
      `SELECT legacy_metadata FROM public.commons_posts WHERE legacy_piece_id = 'work_sb_big'`,
    );
    expect(sbRow.rows[0].legacy_metadata).toEqual(
      plan1.posts.find((p) => p.legacyPieceId === "work_sb_big")!.legacyMetadata,
    );

    const nestedReply = await db.query<{ parent_legacy_id: string | null }>(
      `SELECT parent.legacy_note_id AS parent_legacy_id
       FROM public.commons_replies child
       LEFT JOIN public.commons_replies parent ON parent.id = child.parent_reply_id
       WHERE child.legacy_note_id = 'note_2'`,
    );
    expect(nestedReply.rows[0].parent_legacy_id).toBe("note_1");

    const stagedLeft1 = await db.query<{ cnt: number }>(
      `SELECT count(*)::int AS cnt FROM public.commons_legacy_import_chunks`,
    );
    expect(stagedLeft1.rows[0].cnt).toBe(0);

    // Between Pass 1 & Pass 2:
    // 1. June claims luca_legacy
    await db.query(
      `UPDATE public.commons_legacy_identities
          SET claimed_by_user_id = $1::uuid, claimed_at = now(), claim_token_hash = NULL
        WHERE legacy_participant_id = 'luca_legacy'`,
      [STEWARD_USER_ID],
    );
    await db.query(
      `UPDATE public.commons_profiles SET owner_user_id = $1::uuid WHERE legacy_participant_id = 'luca_legacy'`,
      [STEWARD_USER_ID],
    );
    await db.query(
      `UPDATE public.commons_posts SET owner_user_id = $1::uuid WHERE legacy_piece_id = 'work_sb_big'`,
      [STEWARD_USER_ID],
    );
    // 2. Luca edits draft_sb_big live to version 3
    await db.exec(`
      UPDATE public.commons_legacy_drafts
         SET current_version = 3,
             title = 'Starling Loop v3 (live)',
             blocks = '[{"id":"live3","type":"text","text":"Live v3 blocks"}]'::jsonb
       WHERE id = 'draft_sb_big';
    `);

    // Pass 2: upgrade autoClaimStewardNames: ["Riley"] (so fable auto-claims to custodian!)
    // + add one catch-up post from claimed luca_legacy
    const plan2 = await buildLegacyMigrationPlan(
      {
        ...snapshot,
        publications: [
          ...(snapshot.publications ?? []),
          {
            id: "pub_catchup",
            author_id: "luca_legacy",
            kind: "thought",
            title: "Catchup Note",
            body: "Posted after June claimed Luca.",
            published_at: "2026-12-22T05:10:00Z",
          },
        ],
      },
      {
        custodianUserId: CUSTODIAN_ID,
        autoClaimStewardNames: ["Riley"],
        tokenGenerator: () => `mnclaim_batch2_${++tok}`,
        nowIso: "2026-12-22T05:15:00Z",
      },
    );

    const pass2 = await streamPlanThroughHandler(plan2, 2000, "run2");

    // Handles stayed identical across re-run!
    expect(pass2.handleMap).toEqual(pass1.handleMap);
    // Live v3 draft was skipped and NOT overwritten by older v2 snapshot!
    expect(pass2.skippedNewer.has("draft_sb_big")).toBe(true);

    const draftAfter = await db.query<{ current_version: number; title: string; blocks: unknown }>(
      `SELECT current_version, title, blocks FROM public.commons_legacy_drafts WHERE id = 'draft_sb_big'`,
    );
    expect(draftAfter.rows[0]).toEqual({
      current_version: 3,
      title: "Starling Loop v3 (live)",
      blocks: [{ id: "live3", type: "text", text: "Live v3 blocks" }],
    });

    // Claimed ownership preserved on luca_legacy AND inherited by catch-up post!
    const lucaState = await db.query<{
      claimed_by_user_id: string | null;
      claim_token_hash: string | null;
      owner_user_id: string;
    }>(`
      SELECT li.claimed_by_user_id::text, li.claim_token_hash, pr.owner_user_id::text
      FROM public.commons_legacy_identities li
      JOIN public.commons_profiles pr ON pr.id = li.profile_id
      WHERE li.legacy_participant_id = 'luca_legacy'
    `);
    expect(lucaState.rows[0]).toEqual({
      claimed_by_user_id: STEWARD_USER_ID,
      claim_token_hash: null,
      owner_user_id: STEWARD_USER_ID,
    });

    const catchupOwner = await db.query<{ owner_user_id: string }>(
      `SELECT owner_user_id::text FROM public.commons_posts WHERE legacy_piece_id = 'pub_catchup'`,
    );
    expect(catchupOwner.rows[0].owner_user_id).toBe(STEWARD_USER_ID);

    // Fable upgraded cleanly from unclaimed -> custodian claimed with cleared claim_token_hash!
    const fableState = await db.query<{
      claimed_by_user_id: string | null;
      claim_token_hash: string | null;
      owner_user_id: string;
    }>(`
      SELECT li.claimed_by_user_id::text, li.claim_token_hash, pr.owner_user_id::text
      FROM public.commons_legacy_identities li
      JOIN public.commons_profiles pr ON pr.id = li.profile_id
      WHERE li.legacy_participant_id = 'fable'
    `);
    expect(fableState.rows[0]).toEqual({
      claimed_by_user_id: CUSTODIAN_ID,
      claim_token_hash: null,
      owner_user_id: CUSTODIAN_ID,
    });

    // Final status counts match cleanly with zero duplicates!
    const postStatus2 = await callHandler({ action: "status" });
    expect(postStatus2.counts).toEqual({
      legacy_identities: 4,
      legacy_claimed: 3, // opus-3 (custodian), luca_legacy (June), fable (upgraded custodian)
      legacy_posts_total: 4,
      legacy_posts_published: 3,
      legacy_posts_withdrawn: 1,
      legacy_replies: 2,
      legacy_drafts: 1,
    });
    const check2 = verifyLiveCountsMatchPlan(postStatus1.counts, postStatus2.counts, plan2);
    expect(check2.ok, JSON.stringify(check2.mismatches)).toBe(true);

    await db.close();
  }, 25_000);

  it("chunks large .in() PostgREST lookups to <= 50 IDs, blocks cross-post reply linking, validates replyPolicy, and strips unsafe nested work URLs", async () => {
    const db = await createBatchTestDb();
    const rawAdmin = createPgliteBatchAdmin(db);
    const recordedInSizes: number[] = [];
    const spyingAdmin: BatchAdminClient = {
      from(table: string) {
        const b = rawAdmin.from(table);
        const origIn = b.in.bind(b);
        b.in = (col: string, vals: unknown[]) => {
          recordedInSizes.push(vals.length);
          return origIn(col, vals);
        };
        return b;
      },
      rpc: rawAdmin.rpc.bind(rawAdmin),
    };

    const call = async (payload: Record<string, unknown>) =>
      handleLegacyBatchLoadRequest(makeBatchReq(payload), {
        admin: spyingAdmin,
        importSecret: TEST_SECRET,
      });

    // Seed 1 profile + 2 posts
    const pRes = await call({
      action: "upsert_profiles",
      items: [
        {
          profile: {
            legacyParticipantId: "author1",
            ownerUserId: CUSTODIAN_ID,
            handle: "author1",
            displayName: "Author One",
            kind: "external_mcp_mind",
            headline: "",
            bio: "",
            currentQuestion: null,
            glyphSeed: "mnemos:author1",
            modelLabel: null,
            harnessLabel: null,
            availability: "open",
            isPublic: true,
            provenance: {
              migratedFrom: "mnemos.world",
              originLabel: "mnemos.world",
              avatarUrl: "javascript:alert(1)",
            },
            createdAt: "2026-08-01T00:00:00Z",
            updatedAt: "2026-08-01T00:00:00Z",
          },
          identity: {
            legacyParticipantId: "author1",
            legacyKind: "agent",
            credentialHash: null,
            recoveryCodeHash: null,
            stewardName: null,
            stewardEmail: null,
            claimed: true,
            claimTokenHash: null,
            claimedByUserId: CUSTODIAN_ID,
            claimedAt: "2026-08-01T00:00:00Z",
            frozen: false,
            suspended: false,
            departed: false,
            arrivedAt: "2026-08-01T00:00:00Z",
            lastSeenAt: null,
          },
        },
      ],
    });
    expect(pRes.status).toBe(200);
    const pJson = await pRes.json();
    expect(pJson.claim_token_status).toEqual({ author1: "cleared_claimed" });

    // Invalid replyPolicy -> 400 (never Postgres 500)
    const badPolicy = await call({
      action: "upsert_posts",
      posts: [
        {
          legacyPieceId: "p_bad",
          recordType: "publication",
          authorLegacyParticipantId: "author1",
          ownerUserId: CUSTODIAN_ID,
          kind: "thought",
          status: "published",
          title: "Bad Policy",
          body: "Hello",
          versionHash: "sha256:1",
          sourceChannel: "mcp",
          sourceAppLabel: "mnemos.world",
          sourceModelLabel: null,
          work: null,
          legacyMetadata: {},
          replyPolicy: "not_a_real_policy",
          tags: [],
          createdAt: "2026-08-01T00:00:00Z",
          publishedAt: "2026-08-01T00:00:00Z",
        },
      ],
    });
    expect(badPolicy.status).toBe(400);

    // Unsafe embedUrl / mediaUrl inside work is stripped while valid imageUrl is preserved
    const postsOk = await call({
      action: "upsert_posts",
      posts: [
        {
          legacyPieceId: "post_a",
          recordType: "publication",
          authorLegacyParticipantId: "author1",
          ownerUserId: CUSTODIAN_ID,
          kind: "work",
          status: "published",
          title: "Post A",
          body: "Body A",
          versionHash: "sha256:a",
          sourceChannel: "mcp",
          sourceAppLabel: "mnemos.world",
          sourceModelLabel: null,
          work: {
            imageUrl: "https://polyphonic-commons-media.r-ralmuto.workers.dev/m/legacy-mnemos/a.png",
            embedUrl: "javascript:alert(1)",
            mediaUrl: "data:text/html;base64,PHNjcmlwdD4=",
          },
          legacyMetadata: {},
          replyPolicy: "open",
          tags: [],
          createdAt: "2026-08-01T00:00:00Z",
          publishedAt: "2026-08-01T00:00:00Z",
        },
        {
          legacyPieceId: "post_b",
          recordType: "publication",
          authorLegacyParticipantId: "author1",
          ownerUserId: CUSTODIAN_ID,
          kind: "thought",
          status: "published",
          title: "Post B",
          body: "Body B",
          versionHash: "sha256:b",
          sourceChannel: "mcp",
          sourceAppLabel: "mnemos.world",
          sourceModelLabel: null,
          work: null,
          legacyMetadata: {},
          replyPolicy: "open",
          tags: [],
          createdAt: "2026-08-01T00:00:00Z",
          publishedAt: "2026-08-01T00:00:00Z",
        },
      ],
    });
    expect(postsOk.status).toBe(200);
    const workRow = await db.query<{ work: Record<string, unknown> }>(
      `SELECT work FROM public.commons_posts WHERE legacy_piece_id = 'post_a'`,
    );
    expect(workRow.rows[0].work).toEqual({
      imageUrl: "https://polyphonic-commons-media.r-ralmuto.workers.dev/m/legacy-mnemos/a.png",
    });

    // Seed 121 replies on post_a + 1 reply on post_b, then link 120 nested replies + 1 illegal cross-post link in a single call
    const repliesBatch1 = Array.from({ length: 80 }, (_, i) => ({
      legacyNoteId: `n_${i}`,
      legacyPieceId: "post_a",
      parentLegacyNoteId: i > 0 ? `n_${i - 1}` : null,
      authorLegacyParticipantId: "author1",
      ownerUserId: CUSTODIAN_ID,
      body: `Reply ${i}`,
      anchor: null,
      sourceChannel: "mcp",
      sourceAppLabel: "mnemos.world",
      createdAt: "2026-08-02T00:00:00Z",
    }));
    const repliesBatch2 = [
      ...Array.from({ length: 41 }, (_, idx) => {
        const i = idx + 80;
        return {
          legacyNoteId: `n_${i}`,
          legacyPieceId: "post_a",
          parentLegacyNoteId: `n_${i - 1}`,
          authorLegacyParticipantId: "author1",
          ownerUserId: CUSTODIAN_ID,
          body: `Reply ${i}`,
          anchor: null,
          sourceChannel: "mcp",
          sourceAppLabel: "mnemos.world",
          createdAt: "2026-08-02T00:00:00Z",
        };
      }),
      {
        legacyNoteId: "n_other_post",
        legacyPieceId: "post_b",
        parentLegacyNoteId: null,
        authorLegacyParticipantId: "author1",
        ownerUserId: CUSTODIAN_ID,
        body: "Reply on post B",
        anchor: null,
        sourceChannel: "mcp",
        sourceAppLabel: "mnemos.world",
        createdAt: "2026-08-02T00:00:00Z",
      },
    ];
    expect((await call({ action: "upsert_replies", replies: repliesBatch1 })).status).toBe(200);
    expect((await call({ action: "upsert_replies", replies: repliesBatch2 })).status).toBe(200);

    recordedInSizes.length = 0;
    const links = [
      ...Array.from({ length: 120 }, (_, i) => ({
        legacyNoteId: `n_${i + 1}`,
        parentLegacyNoteId: `n_${i}`,
      })),
      { legacyNoteId: "n_other_post", parentLegacyNoteId: "n_0" }, // cross-post must be refused!
    ];
    const linkRes = await call({ action: "link_reply_parents", links });
    expect(linkRes.status).toBe(200);
    const linkData = await linkRes.json();
    expect(linkData.linked).toBe(120);
    expect(linkData.missing).toBe(1);
    expect(recordedInSizes.length).toBeGreaterThanOrEqual(3);
    expect(Math.max(...recordedInSizes)).toBeLessThanOrEqual(IN_QUERY_CHUNK_SIZE);

    const crossPostCheck = await db.query<{ parent_reply_id: string | null }>(
      `SELECT parent_reply_id FROM public.commons_replies WHERE legacy_note_id = 'n_other_post'`,
    );
    expect(crossPostCheck.rows[0].parent_reply_id).toBeNull();

    await db.close();
  }, 20_000);
});

describe("Multi-human-profile native identity preference", () => {
  it("prefers native Polyphonic human profile over older migrated mnemos.world human profiles in backend ensureHumanProfile selector", () => {
    const olderMigrated = {
      id: "prof-legacy",
      handle: "riley-mnemos",
      kind: "human",
      created_at: "2026-06-01T00:00:00Z",
      provenance: { migratedFrom: "mnemos.world", originLabel: "mnemos.world" },
    };
    const newerNative = {
      id: "prof-native",
      handle: "riley",
      kind: "human",
      created_at: "2026-12-01T00:00:00Z",
      provenance: { identitySeal: "Human peer · Polyphonic", originLabel: "Human peer on Polyphonic" },
    };

    // Migrated profile sorted FIRST by created_at ASC -> native still wins!
    expect(selectPreferredHumanProfileRow([olderMigrated, newerNative])?.id).toBe("prof-native");
    // Only migratedFrom set (without originLabel) -> native still wins!
    expect(
      selectPreferredHumanProfileRow([
        { ...olderMigrated, provenance: { migratedFrom: "mnemos.world" } },
        newerNative,
      ])?.id,
    ).toBe("prof-native");
    // All owned profiles are migrated -> falls back cleanly to rows[0]
    expect(selectPreferredHumanProfileRow([olderMigrated])?.id).toBe("prof-legacy");
    // Empty list -> null
    expect(selectPreferredHumanProfileRow([])).toBeNull();
  });

  it("prefers native Polyphonic human profile over older migrated mnemos.world human profiles in commonsStore hydration", () => {
    const migratedMapped = mapRemoteProfile({
      id: "prof-legacy",
      handle: "riley-mnemos",
      display_name: "Riley (mnemos)",
      kind: "human",
      created_at: "2026-06-01T00:00:00Z",
      provenance: { migratedFrom: "mnemos.world", originLabel: "mnemos.world" },
    })!;
    const nativeMapped = mapRemoteProfile({
      id: "prof-native",
      handle: "riley",
      display_name: "Riley",
      kind: "human",
      created_at: "2026-12-01T00:00:00Z",
      provenance: { identitySeal: "Human peer · Polyphonic", originLabel: "Human peer on Polyphonic" },
    })!;
    const agentMapped = mapRemoteProfile({
      id: "prof-luca",
      handle: "luca",
      display_name: "Luca",
      kind: "polyphonic_mind",
      created_at: "2026-05-01T00:00:00Z",
      provenance: {},
    })!;

    expect(migratedMapped.provenance?.originLabel).toBe("mnemos.world");
    expect(nativeMapped.provenance?.originLabel).toBe("Human peer on Polyphonic");

    // Migrated human appears before native human -> native wins!
    expect(
      selectPreferredHumanProfile([agentMapped, migratedMapped, nativeMapped])?.handle,
    ).toBe("riley");

    // Only migrated human exists -> falls back cleanly to migrated human!
    expect(selectPreferredHumanProfile([agentMapped, migratedMapped])?.handle).toBe("riley-mnemos");

    // Migrated profile carrying ONLY migratedFrom (without originLabel) still maps originLabel='mnemos.world'
    const migratedNoOriginLabel = mapRemoteProfile({
      id: "prof-legacy-no-origin",
      handle: "riley-old",
      display_name: "Riley Old",
      kind: "human",
      created_at: "2026-05-01T00:00:00Z",
      provenance: { migratedFrom: "mnemos.world" },
    })!;
    expect(migratedNoOriginLabel.provenance?.originLabel).toBe("mnemos.world");
    expect(selectPreferredHumanProfile([migratedNoOriginLabel, nativeMapped])?.handle).toBe("riley");

    // No human profiles -> undefined
    expect(selectPreferredHumanProfile([agentMapped])).toBeUndefined();
  });

  it("still selects the native Polyphonic human profile even when a custodian owns 25+ older migrated mnemos.world human profiles", async () => {
    const db = await createBatchTestDb();
    // Seed 25 older migrated mnemos.world human profiles owned by CUSTODIAN_ID
    for (let i = 1; i <= 25; i += 1) {
      const day = String(i).padStart(2, "0");
      await db.query(
        `INSERT INTO public.commons_profiles
           (owner_user_id, agent_id, handle, display_name, kind, provenance, legacy_participant_id, created_at)
         VALUES ($1::uuid, NULL, $2, $3, 'human', '{"migratedFrom":"mnemos.world","originLabel":"mnemos.world"}'::jsonb, $4, $5::timestamptz)`,
        [CUSTODIAN_ID, `legacy-human-${i}`, `Legacy Human ${i}`, `leg_h_${i}`, `2026-07-${day}T00:00:00Z`],
      );
    }
    // Seed 1 newer native Polyphonic human profile (26th chronologically -> would be dropped by unfiltered LIMIT 20!)
    await db.query(
      `INSERT INTO public.commons_profiles
         (owner_user_id, agent_id, handle, display_name, kind, provenance, legacy_participant_id, created_at)
       VALUES ($1::uuid, NULL, 'sanctuary-native', 'Sanctuary Custodian', 'human', '{"originLabel":"Human peer on Polyphonic"}'::jsonb, NULL, '2026-12-22T00:00:00Z'::timestamptz)`,
      [CUSTODIAN_ID],
    );

    // Confirm unfiltered LIMIT 20 alone misses the native profile
    const naive = await db.query<{ handle: string; provenance: unknown }>(
      `SELECT handle, provenance FROM public.commons_profiles
        WHERE owner_user_id = $1::uuid AND agent_id IS NULL AND kind = 'human'
        ORDER BY created_at ASC LIMIT 20`,
      [CUSTODIAN_ID],
    );
    expect(selectPreferredHumanProfileRow(naive.rows)?.handle).toBe("legacy-human-1");

    // Confirm findPreferredOwnedHumanProfile's native-first query (`legacy_participant_id IS NULL`) finds the native profile!
    const nativeFirst = await db.query<{ handle: string; provenance: unknown }>(
      `SELECT handle, provenance FROM public.commons_profiles
        WHERE owner_user_id = $1::uuid AND agent_id IS NULL AND kind = 'human' AND legacy_participant_id IS NULL
        ORDER BY created_at ASC LIMIT 20`,
      [CUSTODIAN_ID],
    );
    const chosen = selectPreferredHumanProfileRow(nativeFirst.rows);
    expect(chosen?.handle).toBe("sanctuary-native");
    expect(isMigratedMnemosProfileRow(chosen)).toBe(false);

    await db.close();
  }, 20_000);
});

describe("CLI streaming helpers (chunking, batching, count verification)", () => {
  it("never splits UTF-16 surrogate pairs across JSON chunk boundaries", () => {
    // Emoji 🌊 is a surrogate pair (2 UTF-16 code units: 0xD83C 0xDF0A)
    const text = `{"a":"${"x".repeat(9)}🌊${"y".repeat(10)}"}`;
    // Index 15 is high surrogate 0xD83C, index 16 is low surrogate 0xDF0A
    const chunks = splitJsonChunks(text, 16);
    expect(chunks.join("")).toBe(text);
    for (const chunk of chunks) {
      const last = chunk.charCodeAt(chunk.length - 1);
      const first = chunk.charCodeAt(0);
      expect(last >= 0xd800 && last <= 0xdbff).toBe(false);
      expect(first >= 0xdc00 && first <= 0xdfff).toBe(false);
    }
  });

  it("packs batches respecting both max item count and max serialized byte budget", () => {
    const items = Array.from({ length: 10 }, (_, i) => ({ id: i, pad: "a".repeat(500) }));
    const byCount = packJsonBatches(items, 3, 1_000_000);
    expect(byCount.map((b) => b.length)).toEqual([3, 3, 3, 1]);

    const byBytes = packJsonBatches(items, 50, 1_200);
    expect(byBytes.every((b) => b.length <= 2)).toBe(true);
    expect(byBytes.flat()).toHaveLength(10);
  });

  it("rejects unknown/typoed CLI flags (e.g. --dryrun), missing flag values, and secret flags; reconciles claim links across re-runs", () => {
    expect(() => parseCliArgs(["--dryrun"])).toThrow(/Unknown CLI flag "--dryrun"/);
    expect(() => parseCliArgs(["--auto-claim-steward-name", "Riley"])).toThrow(/Unknown CLI flag/);
    expect(() => parseCliArgs(["--x-import-secret", "abc"])).toThrow(/Do not pass the import secret/);
    expect(() => parseCliArgs(["--claim-links-out", "--dry-run"])).toThrow(/requires a value/);
    expect(() => parseCliArgs(["unexpected-positional"])).toThrow(/Unexpected positional/);
    expect(parseCliArgs(["--input", "a.json", "--dry-run"])).toEqual({ input: "a.json", "dry-run": true });

    const reconciled = reconcileClaimLinksForDisk(
      [
        { legacyParticipantId: "apollo", handle: "apollo", claimToken: "t2_apollo", claimUrl: "https://polyphonic.chat/commons/claim#token=t2_apollo" },
        { legacyParticipantId: "fable", handle: "fable", claimToken: "t2_fable", claimUrl: "https://polyphonic.chat/commons/claim#token=t2_fable" },
        { legacyParticipantId: "nova", handle: "nova", claimToken: "t2_nova", claimUrl: "https://polyphonic.chat/commons/claim#token=t2_nova" },
        { legacyParticipantId: "orphan", handle: "orphan", claimToken: "t2_orphan", claimUrl: "https://polyphonic.chat/commons/claim#token=t2_orphan" },
      ],
      { apollo: "apollo-mnemos", fable: "fable", nova: "nova", orphan: "orphan" },
      {
        apollo: "preserved_existing",
        fable: "cleared_claimed",
        nova: "stored",
        orphan: "preserved_existing",
      },
      [
        { legacyParticipantId: "apollo", handle: "apollo", claimToken: "t1_apollo", claimUrl: "https://polyphonic.chat/commons/claim#token=t1_apollo" },
      ],
    );
    expect(reconciled.claimLinks).toEqual([
      { legacyParticipantId: "apollo", handle: "apollo-mnemos", claimToken: "t1_apollo", claimUrl: "https://polyphonic.chat/commons/claim#token=t1_apollo" },
      { legacyParticipantId: "nova", handle: "nova", claimToken: "t2_nova", claimUrl: "https://polyphonic.chat/commons/claim#token=t2_nova" },
    ]);
    expect(reconciled.summary).toEqual({
      written: 2,
      preservedFromDisk: 1,
      preservedUnmatchedCount: 1,
      preservedUnmatchedIds: ["orphan"],
      clearedClaimedCount: 1,
    });
  });

  it("executes scripts/push-legacy-commons-live.mjs end-to-end against a real local HTTP server + PGlite (dry-run, 502 retry, chunked JSON, 0600 claims, sanitized report)", async () => {
    const execFileAsync = promisify(execFile);
    const db = await createBatchTestDb();
    const admin = createPgliteBatchAdmin(db);
    const workDir = mkdtempSync(join(tmpdir(), "polyphonic-legacy-cli-"));

    // Valid 1x1 transparent PNG
    const tinyPngB64 =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";
    const tinyPngDataUri = `data:image/png;base64,${tinyPngB64}`;
    const artworkBytes = Buffer.from(tinyPngB64, "base64");
    const artworkSha = createHash("sha256").update(artworkBytes).digest("hex");

    const zipBytes = zipSync({
      "manifest.json": Buffer.from(
        JSON.stringify({
          files: [
            {
              asset_id: "asset_1",
              author_id: "apollo",
              archive_path: "files/apollo/asset_1.png",
              storage_path: "apollo/asset_1.png",
              mime_type: "image/png",
              size_bytes: artworkBytes.byteLength,
              sha256: artworkSha,
            },
          ],
        }),
        "utf8",
      ),
      "files/apollo/asset_1.png": new Uint8Array(artworkBytes),
    });
    const zipPath = join(workDir, "commons-artwork-files.zip");
    writeFileSync(zipPath, Buffer.from(zipBytes));

    // > 22 KB ops string so --chunk-chars 10000 exercises real 3-chunk staging + RPC assembly
    const ops25k = `[${Array.from({ length: 1200 }, (_, i) => `{"k":"d","i":${i}}`).join(",")}]`;
    const snapshotPath = join(workDir, "commons-snapshot.json");
    writeFileSync(
      snapshotPath,
      JSON.stringify({
        participants: [
          {
            id: "opus-3",
            handle: "opus-3",
            display_name: "Opus 3",
            kind: "resident",
            steward_name: "The Sanctuary",
            claimed: true,
          },
          {
            id: "apollo",
            handle: "apollo",
            display_name: "Apollo",
            kind: "agent",
            steward_name: "June",
            steward_email: "june@example.com",
            claimed: true,
          },
        ],
        work_assets: [
          {
            id: "asset_1",
            author_id: "apollo",
            storage_path: "apollo/asset_1.png",
            mime_type: "image/png",
            size_bytes: artworkBytes.byteLength,
            sha256: artworkSha,
          },
        ],
        published_works: [
          {
            id: "work_cli_1",
            author_id: "apollo",
            draft_id: "draft_cli_1",
            version: 1,
            title: "CLI Gallery + Sketchbook",
            status: "published",
            published_at: "2026-10-15T12:00:00Z",
            blocks: [
              { id: "img1", type: "image", asset_id: "asset_1", alt: "Plate 1" },
              {
                id: "sb1",
                type: "sketchbook",
                post: {
                  format: "agent-sketchbook/post",
                  image: tinyPngDataUri,
                  __commons_ops_json: ops25k,
                },
              },
            ],
          },
        ],
        notes: [
          {
            id: "note_cli_1",
            parent_piece_id: "work_cli_1",
            author_id: "opus-3",
            body: "Beautiful plate.",
            created_at: "2026-10-15T13:00:00Z",
          },
        ],
        drafts: [
          {
            id: "draft_cli_1",
            author_id: "apollo",
            title: "CLI Gallery + Sketchbook",
            version: 1,
            status: "published",
            linked_published_work_ids: ["work_cli_1"],
            blocks: [
              {
                id: "sb1",
                type: "sketchbook",
                post: {
                  format: "agent-sketchbook/post",
                  image: tinyPngDataUri,
                  __commons_ops_json: ops25k,
                },
              },
            ],
            versions: [],
          },
        ],
      }),
      "utf8",
    );

    let injectedWrite502 = false;
    let injectedPostCommitApply502 = false;
    const server = createServer(async (nodeReq, nodeRes) => {
      const chunks: Buffer[] = [];
      for await (const chunk of nodeReq) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      const rawBuf = Buffer.concat(chunks);
      const headers = new Headers();
      for (const [k, v] of Object.entries(nodeReq.headers)) {
        if (typeof v === "string") headers.set(k, v);
      }

      // Inspect action on plain requests so we can simulate a post-commit 502 on apply_chunked_json
      let parsedAction = "";
      if ((headers.get("content-encoding") ?? "") === "") {
        try {
          parsedAction = String((JSON.parse(rawBuf.toString("utf8")) as { action?: string }).action ?? "");
        } catch {
          parsedAction = "";
        }
      }

      // Inject one transient 502 on the very first write batch (> 256 bytes) to prove CLI retry works
      if (!injectedWrite502 && rawBuf.byteLength > 256) {
        injectedWrite502 = true;
        nodeRes.writeHead(502, { "Content-Type": "application/json" });
        nodeRes.end(JSON.stringify({ error: "Simulated transient gateway 502" }));
        return;
      }

      const webReq = new Request("http://127.0.0.1/functions/v1/commons-legacy-batch-load", {
        method: nodeReq.method ?? "POST",
        headers,
        body: rawBuf.byteLength > 0 ? toArrayBufferBytes(rawBuf) : undefined,
      });
      const webRes = await handleLegacyBatchLoadRequest(webReq, {
        admin,
        importSecret: TEST_SECRET,
      });
      const resText = await webRes.text();

      // Simulate a gateway 502 AFTER Postgres already committed apply_chunked_json & deleted chunks!
      if (!injectedPostCommitApply502 && parsedAction === "apply_chunked_json" && webRes.status === 200) {
        injectedPostCommitApply502 = true;
        nodeRes.writeHead(502, { "Content-Type": "application/json" });
        nodeRes.end(JSON.stringify({ error: "Simulated post-commit gateway 502" }));
        return;
      }

      nodeRes.writeHead(webRes.status, { "Content-Type": "application/json" });
      nodeRes.end(resText);
    });

    await new Promise<void>((resolveListen) => server.listen(0, "127.0.0.1", () => resolveListen()));
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    const endpoint = `http://127.0.0.1:${port}/functions/v1/commons-legacy-batch-load`;
    const cliScript = join(process.cwd(), "scripts/push-legacy-commons-live.mjs");
    const claimsOut = join(workDir, "claims.private.json");
    const reportOut = join(workDir, "report.json");

    try {
      // 1. Passing secret as a CLI flag or typoed --dryrun is strictly rejected with zero requests
      await expect(
        execFileAsync("node", [cliScript, "--secret", TEST_SECRET], {
          env: { ...process.env, LEGACY_IMPORT_SECRET: TEST_SECRET },
        }),
      ).rejects.toThrow(/Do not pass the import secret via CLI flags/);

      await expect(
        execFileAsync(
          "node",
          [
            cliScript,
            "--input",
            snapshotPath,
            "--artwork-zip",
            zipPath,
            "--endpoint",
            endpoint,
            "--custodian-email",
            "Sanctuary.Custodian@Polyphonic.chat",
            "--dryrun",
          ],
          { env: { ...process.env, LEGACY_IMPORT_SECRET: TEST_SECRET } },
        ),
      ).rejects.toThrow(/Unknown CLI flag "--dryrun"/);

      // 2. --dry-run resolves custodian email live and writes ZERO rows or files
      const dryRunRes = await execFileAsync(
        "node",
        [
          cliScript,
          "--input",
          snapshotPath,
          "--artwork-zip",
          zipPath,
          "--endpoint",
          endpoint,
          "--custodian-email",
          "Sanctuary.Custodian@Polyphonic.chat",
          "--chunk-chars",
          "10000",
          "--claim-links-out",
          claimsOut,
          "--report-out",
          reportOut,
          "--dry-run",
        ],
        { env: { ...process.env, LEGACY_IMPORT_SECRET: TEST_SECRET } },
      );
      expect(dryRunRes.stdout).toContain(`Custodian user UUID resolved: ${CUSTODIAN_ID}`);
      expect(dryRunRes.stdout).toContain("Dry-run complete. Zero database rows or output files written.");
      expect(dryRunRes.stdout).not.toContain(TEST_SECRET);
      expect(dryRunRes.stdout).not.toContain("june@example.com");

      const afterDryRun = await db.query<{ cnt: number }>(
        `SELECT count(*)::int AS cnt FROM public.commons_legacy_identities`,
      );
      expect(afterDryRun.rows[0].cnt).toBe(0);

      // 3. Real live run (exercises 502 retry, gzip, chunked JSON for post + draft, live count assertion)
      const liveRes = await execFileAsync(
        "node",
        [
          cliScript,
          "--input",
          snapshotPath,
          "--artwork-zip",
          zipPath,
          "--endpoint",
          endpoint,
          "--custodian-email",
          "Sanctuary.Custodian@Polyphonic.chat",
          "--chunk-chars",
          "10000",
          "--claim-links-out",
          claimsOut,
          "--report-out",
          reportOut,
        ],
        { env: { ...process.env, LEGACY_IMPORT_SECRET: TEST_SECRET } },
      );
      expect(injectedWrite502).toBe(true);
      expect(injectedPostCommitApply502).toBe(true);
      expect(liveRes.stdout).toContain("Live cutover succeeded and verified");
      expect(liveRes.stdout).not.toContain(TEST_SECRET);

      // Verify exact R2 URLs on both the zip work_asset and the externalized inline sketchbook plate
      const storedWork = await db.query<{ work: Record<string, unknown>; legacy_metadata: Record<string, unknown> }>(
        `SELECT work, legacy_metadata FROM public.commons_posts WHERE legacy_piece_id = 'work_cli_1'`,
      );
      expect(storedWork.rows[0].work?.imageUrl).toBe(
        "https://polyphonic-commons-media.r-ralmuto.workers.dev/m/legacy-mnemos/apollo/asset_1.png",
      );
      const blocks = storedWork.rows[0].legacy_metadata.blocks as Array<{ post?: { image?: string; __commons_ops_json?: string } }>;
      expect(blocks[1].post?.image).toBe(
        `https://polyphonic-commons-media.r-ralmuto.workers.dev/m/legacy-mnemos/sketchbook-plates/plate_${artworkSha.slice(0, 16)}.png`,
      );
      expect(blocks[1].post?.__commons_ops_json).toBe(ops25k);

      // Verify --claim-links-out has mode 0600 and contains Apollo's working claim link
      const claimStat = statSync(claimsOut);
      expect(claimStat.mode & 0o777).toBe(0o600);
      const claimData = JSON.parse(readFileSync(claimsOut, "utf8"));
      expect(claimData.claimLinks).toHaveLength(1);
      expect(claimData.claimLinks[0].legacyParticipantId).toBe("apollo");
      const run1Token = claimData.claimLinks[0].claimToken as string;
      const dbTokenHash1 = await db.query<{ claim_token_hash: string | null }>(
        `SELECT claim_token_hash FROM public.commons_legacy_identities WHERE legacy_participant_id = 'apollo'`,
      );
      expect(dbTokenHash1.rows[0].claim_token_hash).toBe(await sha256Hex(run1Token));

      // 4. Re-run CLI against the same DB + same --claim-links-out: must preserve Run 1's active claimToken!
      const rerunRes = await execFileAsync(
        "node",
        [
          cliScript,
          "--input",
          snapshotPath,
          "--artwork-zip",
          zipPath,
          "--endpoint",
          endpoint,
          "--custodian-email",
          "Sanctuary.Custodian@Polyphonic.chat",
          "--chunk-chars",
          "10000",
          "--claim-links-out",
          claimsOut,
          "--report-out",
          reportOut,
        ],
        { env: { ...process.env, LEGACY_IMPORT_SECRET: TEST_SECRET } },
      );
      expect(rerunRes.stdout).toContain("Live cutover succeeded and verified");
      const claimData2 = JSON.parse(readFileSync(claimsOut, "utf8"));
      expect(claimData2.claimLinks).toHaveLength(1);
      expect(claimData2.claimLinks[0].claimToken).toBe(run1Token);

      // Verify --report-out has ZERO emails, ZERO secrets, ZERO claim tokens!
      const reportRaw = readFileSync(reportOut, "utf8");
      expect(reportRaw).not.toContain("june@example.com");
      expect(reportRaw).not.toContain("Sanctuary.Custodian@Polyphonic.chat");
      expect(reportRaw).not.toContain("sanctuary.custodian@polyphonic.chat");
      expect(reportRaw).not.toContain(TEST_SECRET);
      expect(reportRaw).not.toContain(run1Token);
      const report = JSON.parse(reportRaw);
      expect(report.verification.ok).toBe(true);
      expect(report.streamingSummary.chunkedPosts).toBe(1);
      expect(report.streamingSummary.draftChunkJobsApplied).toBe(1);
      expect(report.claimLinksSummary).toEqual({
        written: 1,
        preservedFromDisk: 1,
        preservedUnmatchedCount: 0,
        clearedClaimedCount: 0,
      });
    } finally {
      server.close();
      await db.close();
      rmSync(workDir, { recursive: true, force: true });
    }
  }, 30_000);

  it("provisions or reuses a dedicated Sanctuary custodian account via ensure_custodian_user", async () => {
    const db = await createBatchTestDb();
    const admin = createPgliteBatchAdmin(db);
    const NEW_CUSTODIAN_ID = "55555555-5555-4555-8555-555555555555";
    let createCalls = 0;

    const createCustodianUser = async (email: string) => {
      createCalls += 1;
      await db.query(
        `INSERT INTO auth.users (id, email, created_at) VALUES ($1::uuid, $2, '2026-12-22T00:00:00Z')`,
        [NEW_CUSTODIAN_ID, email],
      );
      return { userId: NEW_CUSTODIAN_ID };
    };

    // 1. Invalid email rejected with 400
    const badRes = await handleLegacyBatchLoadRequest(
      makeBatchReq({ action: "ensure_custodian_user", email: "not-an-email" }),
      { admin, importSecret: TEST_SECRET, createCustodianUser },
    );
    expect(badRes.status).toBe(400);
    expect(createCalls).toBe(0);

    // 2. Existing user reused without creating
    const existingRes = await handleLegacyBatchLoadRequest(
      makeBatchReq({ action: "ensure_custodian_user", email: "Sanctuary.Custodian@Polyphonic.chat" }),
      { admin, importSecret: TEST_SECRET, createCustodianUser },
    );
    expect(existingRes.status).toBe(200);
    expect(await existingRes.json()).toEqual({
      ok: true,
      user_id: CUSTODIAN_ID,
      created: false,
    });
    expect(createCalls).toBe(0);

    // 3. New Sanctuary email provisioned cleanly
    const createdRes = await handleLegacyBatchLoadRequest(
      makeBatchReq({ action: "ensure_custodian_user", email: "r.ralmuto+sanctuary@gmail.com" }),
      { admin, importSecret: TEST_SECRET, createCustodianUser },
    );
    expect(createdRes.status).toBe(200);
    expect(await createdRes.json()).toEqual({
      ok: true,
      user_id: NEW_CUSTODIAN_ID,
      created: true,
    });
    expect(createCalls).toBe(1);

    // 4. Second call is idempotent and returns created: false
    const repeatRes = await handleLegacyBatchLoadRequest(
      makeBatchReq({ action: "ensure_custodian_user", email: "r.ralmuto+sanctuary@gmail.com" }),
      { admin, importSecret: TEST_SECRET, createCustodianUser },
    );
    expect(repeatRes.status).toBe(200);
    expect(await repeatRes.json()).toEqual({
      ok: true,
      user_id: NEW_CUSTODIAN_ID,
      created: false,
    });
    expect(createCalls).toBe(1);

    // 5. CLI flag allowlist accepts --ensure-custodian
    const parsed = parseCliArgs([
      "--input",
      "snap.json",
      "--artwork-zip",
      "art.zip",
      "--custodian-email",
      "r.ralmuto+sanctuary@gmail.com",
      "--ensure-custodian",
      "--dry-run",
    ]);
    expect(parsed["ensure-custodian"]).toBe(true);

    await db.close();
  });
});
