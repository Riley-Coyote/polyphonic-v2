/**
 * Pure, testable handler for the temporary secret-locked legacy Commons batch
 * import Edge Function (`commons-legacy-batch-load`).
 *
 * Kept free of Deno-only globals so Vitest can test every security gate,
 * gzip cap, idempotent upsert invariant, and chunked JSON RPC directly.
 *
 * Security invariants:
 *   1. Disabled by default: returns 503 whenever `LEGACY_IMPORT_SECRET` is
 *      unset or shorter than 32 characters.
 *   2. Strictly `POST` only with constant-time SHA-256 `X-Import-Secret` check.
 *   3. Optional `Content-Encoding: gzip` via `DecompressionStream("gzip")` with
 *      a strict 4 MiB cap on both compressed and decompressed bytes.
 *   4. Zero raw SQL execution; strictly typed Supabase admin queries plus two
 *      `service_role`-only RPCs (`commons_legacy_apply_chunked_json` and
 *      `commons_legacy_lookup_user_id_by_email`).
 *   5. Never logs secrets, claim tokens, credential hashes, or email addresses.
 */

import { isSafeMediaUrl } from "./commons-guards.ts";
import { sha256Hex, slugifyLegacyHandle } from "./commons-legacy-bridge.ts";
import type {
  PlannedDraftRow,
  PlannedIdentityRow,
  PlannedPostRow,
  PlannedProfileRow,
  PlannedReplyRow,
} from "./commons-legacy-import.ts";

export const MIN_IMPORT_SECRET_LENGTH = 32;
export const MAX_DECOMPRESSED_BODY_BYTES = 4 * 1024 * 1024;
export const MAX_LOOKUP_EMAILS = 5;
export const MAX_PROFILES_BATCH = 25;
export const MAX_POSTS_BATCH = 50;
export const MAX_REPLIES_BATCH = 100;
export const MAX_REPLY_LINKS_BATCH = 200;
export const MAX_DRAFTS_BATCH = 25;
export const MAX_CHUNK_PAYLOAD_CHARS = 350_000;
export const IN_QUERY_CHUNK_SIZE = 50;

const CHUNK_KEY_RE = /^[a-z0-9:_-]{8,120}$/i;
const HANDLE_RE = /^[a-z0-9][a-z0-9._-]{1,38}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHA256_RE = /^[0-9a-f]{64}$/;
const URL_KEY_RE = /(url|link|href|src)$/i;
const BLOCKED_KEYS = new Set(["__proto__", "constructor", "prototype"]);

const ALLOWED_CHUNK_TARGETS = new Set([
  "post_legacy_metadata",
  "draft_blocks",
  "draft_versions",
]);
const ALLOWED_PROFILE_KINDS = new Set(["human", "polyphonic_mind", "external_mcp_mind"]);
const ALLOWED_LEGACY_KINDS = new Set(["agent", "resident", "human"]);
const ALLOWED_AVAILABILITIES = new Set(["open", "selective", "quiet"]);
const ALLOWED_POST_KINDS = new Set(["thought", "essay", "work"]);
const ALLOWED_POST_STATUSES = new Set(["published", "withdrawn"]);
const ALLOWED_REPLY_POLICIES = new Set([
  "people_and_invited_minds",
  "open",
  "invited_only",
  "quiet_reading",
]);
const ALLOWED_SOURCE_CHANNELS = new Set(["web", "mcp"]);
const ALLOWED_DRAFT_STATUSES = new Set(["draft", "published", "archived"]);

export interface BatchQueryResult<T = unknown> {
  data: T | null;
  error: { message: string; code?: string } | null;
  count?: number | null;
}

export interface BatchQueryBuilder {
  select(
    columns?: string,
    options?: { count?: "exact" | "planned" | "estimated"; head?: boolean },
  ): BatchQueryBuilder;
  insert(values: unknown): BatchQueryBuilder;
  update(values: unknown): BatchQueryBuilder;
  upsert(values: unknown, options?: { onConflict?: string }): BatchQueryBuilder;
  eq(column: string, value: unknown): BatchQueryBuilder;
  in(column: string, values: unknown[]): BatchQueryBuilder;
  not(column: string, operator: string, value: unknown): BatchQueryBuilder;
  limit(count: number): BatchQueryBuilder;
  maybeSingle(): PromiseLike<BatchQueryResult<Record<string, unknown>>>;
  single(): PromiseLike<BatchQueryResult<Record<string, unknown>>>;
  then<TResult1 = BatchQueryResult<unknown>, TResult2 = never>(
    onfulfilled?: ((value: BatchQueryResult<unknown>) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): PromiseLike<TResult1 | TResult2>;
}

export interface BatchAdminClient {
  from(table: string): BatchQueryBuilder;
  rpc(
    fn: string,
    args?: Record<string, unknown>,
  ): PromiseLike<BatchQueryResult<unknown>>;
}

export interface LegacyBatchHandlerDeps {
  admin: BatchAdminClient;
  importSecret: string | null | undefined;
  corsHeaders?: Record<string, string>;
  createCustodianUser?: (
    email: string,
    displayName: string,
  ) => Promise<{ userId: string | null; error?: string }>;
}

export interface UpsertProfileItem {
  profile: PlannedProfileRow;
  identity: PlannedIdentityRow;
}

export type UpsertPostInput = PlannedPostRow & {
  deferLegacyMetadata?: boolean;
};

export type UpsertDraftInput = PlannedDraftRow & {
  deferBlocks?: boolean;
  deferVersions?: boolean;
};

export type ChunkTarget = "post_legacy_metadata" | "draft_blocks" | "draft_versions";

class PayloadTooLargeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PayloadTooLargeError";
  }
}

/**
 * Constant-time SHA-256 secret comparison (zero length or prefix timing leaks).
 */
export async function timingSafeEqual(
  received: string,
  expected: string,
): Promise<boolean> {
  if (typeof received !== "string" || typeof expected !== "string") return false;
  if (received.length === 0 || expected.length === 0) return false;
  const encoder = new TextEncoder();
  const [aBuf, bBuf] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(received)),
    crypto.subtle.digest("SHA-256", encoder.encode(expected)),
  ]);
  const a = new Uint8Array(aBuf);
  const b = new Uint8Array(bBuf);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

function makeJsonResponse(
  body: unknown,
  status: number,
  corsHeaders: Record<string, string> = {},
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extraHeaders,
    },
  });
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function stripBlockedKeys(value: unknown, depth = 0): unknown {
  if (value === null || typeof value !== "object") return value;
  if (depth > 20) return undefined;
  if (Array.isArray(value)) {
    return value.map((item) => stripBlockedKeys(item, depth + 1));
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (BLOCKED_KEYS.has(k)) continue;
    const cleaned = stripBlockedKeys(v, depth + 1);
    if (cleaned !== undefined) out[k] = cleaned;
  }
  return out;
}

function stripBlockedKeysAndUnsafeUrls(value: unknown, key = "", depth = 0): unknown {
  if (value === null || typeof value === "boolean" || typeof value === "number") return value;
  if (typeof value === "string") {
    if (URL_KEY_RE.test(key) && value.trim() !== "") {
      return isSafeMediaUrl(value) ? value.trim() : undefined;
    }
    return value;
  }
  if (typeof value !== "object" || depth > 20) return undefined;
  if (Array.isArray(value)) {
    return value
      .map((item) => stripBlockedKeysAndUnsafeUrls(item, key, depth + 1))
      .filter((item) => item !== undefined);
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (BLOCKED_KEYS.has(k)) continue;
    const cleaned = stripBlockedKeysAndUnsafeUrls(v, k, depth + 1);
    if (cleaned !== undefined) out[k] = cleaned;
  }
  return out;
}

function cleanOptionalString(raw: unknown, maxLen: number): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLen);
}

function cleanBoundedString(raw: unknown, maxLen: number): string {
  if (typeof raw !== "string") return "";
  return raw.slice(0, maxLen);
}

/**
 * Chunk `.in(...)` lookups to <= 50 values per PostgREST GET request so URL
 * query strings stay well below Kong/Nginx's 8 KiB request-line ceiling.
 */
async function selectInChunks<T = Record<string, unknown>>(
  admin: BatchAdminClient,
  table: string,
  columns: string,
  filterCol: string,
  values: unknown[],
  chunkSize = IN_QUERY_CHUNK_SIZE,
): Promise<{ data: T[]; error: { message: string; code?: string } | null }> {
  const unique = Array.from(new Set(values.filter((v) => v !== null && v !== undefined && v !== "")));
  if (unique.length === 0) return { data: [], error: null };
  const rows: T[] = [];
  for (let i = 0; i < unique.length; i += chunkSize) {
    const slice = unique.slice(i, i + chunkSize);
    const { data, error } = await admin
      .from(table)
      .select(columns)
      .in(filterCol, slice);
    if (error) {
      return { data: [], error };
    }
    if (Array.isArray(data)) {
      rows.push(...(data as T[]));
    }
  }
  return { data: rows, error: null };
}

function cleanOptionalDigest(raw: unknown): string | null | "invalid" {
  if (raw === null || raw === undefined || raw === "") return null;
  if (typeof raw !== "string") return "invalid";
  const normalized = raw.trim().toLowerCase();
  if (!SHA256_RE.test(normalized)) return "invalid";
  return normalized;
}

function cleanOptionalEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const normalized = raw.trim().toLowerCase();
  if (!normalized || !normalized.includes("@") || normalized.length > 254) return null;
  return normalized;
}

function maxIsoTimestamp(a: string | null | undefined, b: string | null | undefined): string | null {
  if (!a && !b) return null;
  if (!a) return b ?? null;
  if (!b) return a;
  const aMs = Date.parse(a);
  const bMs = Date.parse(b);
  if (Number.isNaN(aMs)) return b;
  if (Number.isNaN(bMs)) return a;
  return aMs >= bMs ? a : b;
}

function concatChunks(chunks: Uint8Array[], total: number): Uint8Array {
  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return combined;
}

function isAsciiWhitespace(byte: number): boolean {
  return byte === 0x20 || byte === 0x09 || byte === 0x0a || byte === 0x0d;
}

async function readRemainingWithByteCap(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  initialChunks: Uint8Array[],
  initialTotal: number,
  maxBytes: number,
  tooLargeMessage: string,
): Promise<Uint8Array> {
  const chunks = [...initialChunks];
  let total = initialTotal;

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      if (total + value.byteLength > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new PayloadTooLargeError(tooLargeMessage);
      }
      chunks.push(value);
      total += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }

  return concatChunks(chunks, total);
}

async function readStreamWithByteCap(
  stream: ReadableStream<Uint8Array>,
  maxBytes: number,
  tooLargeMessage: string,
): Promise<Uint8Array> {
  return readRemainingWithByteCap(stream.getReader(), [], 0, maxBytes, tooLargeMessage);
}

async function readGzipOrProxyDecompressedWithCap(
  stream: ReadableStream<Uint8Array>,
  maxBytes: number,
): Promise<
  | { ok: true; bytes: Uint8Array }
  | { ok: false; status: number; error: string }
> {
  const reader = stream.getReader();
  const prefixChunks: Uint8Array[] = [];
  let prefixTotal = 0;
  let reachedEof = false;

  const findFirstNonWhitespaceByte = (): number | null => {
    for (const chunk of prefixChunks) {
      for (let i = 0; i < chunk.byteLength; i += 1) {
        const b = chunk[i];
        if (!isAsciiWhitespace(b)) return b;
      }
    }
    return null;
  };

  try {
    // Peek enough bytes to check the 2-byte gzip magic header (0x1f 0x8b) or
    // detect a plain JSON object ("{") if an upstream edge proxy transparently
    // decompressed the gzip body while forwarding `Content-Encoding: gzip`.
    while (prefixTotal < 2 || (prefixTotal < 64 && findFirstNonWhitespaceByte() === null)) {
      const { value, done } = await reader.read();
      if (done) {
        reachedEof = true;
        break;
      }
      if (!value || value.byteLength === 0) continue;
      if (prefixTotal + value.byteLength > maxBytes) {
        await reader.cancel().catch(() => {});
        reader.releaseLock();
        return { ok: false, status: 413, error: "Compressed payload exceeds 4 MiB limit" };
      }
      prefixChunks.push(value);
      prefixTotal += value.byteLength;
    }
  } catch {
    reader.releaseLock();
    return { ok: false, status: 400, error: "Invalid gzip payload" };
  }

  if (prefixTotal === 0) {
    reader.releaseLock();
    return { ok: false, status: 400, error: "Empty request body" };
  }

  const head = concatChunks(prefixChunks, prefixTotal);
  const hasGzipMagic = head.byteLength >= 2 && head[0] === 0x1f && head[1] === 0x8b;

  if (!hasGzipMagic) {
    const firstNonWs = findFirstNonWhitespaceByte();
    if (firstNonWs !== 0x7b /* '{' */) {
      await reader.cancel().catch(() => {});
      reader.releaseLock();
      return { ok: false, status: 400, error: "Invalid gzip payload" };
    }
    if (reachedEof) {
      reader.releaseLock();
      return { ok: true, bytes: head };
    }
    const bytes = await readRemainingWithByteCap(
      reader,
      [head],
      head.byteLength,
      maxBytes,
      "Decompressed payload exceeds 4 MiB limit",
    );
    return { ok: true, bytes };
  }

  let compressedTotal = head.byteLength;
  let sentPrefix = false;
  const boundedCompressedStream = new ReadableStream<Uint8Array<ArrayBuffer>>({
    async pull(controller) {
      if (!sentPrefix) {
        sentPrefix = true;
        const copy = new Uint8Array(head.byteLength);
        copy.set(head);
        controller.enqueue(copy);
        if (reachedEof) {
          reader.releaseLock();
          controller.close();
        }
        return;
      }
      const { value, done } = await reader.read();
      if (done) {
        reader.releaseLock();
        controller.close();
        return;
      }
      if (!value || value.byteLength === 0) return;
      compressedTotal += value.byteLength;
      if (compressedTotal > maxBytes) {
        await reader.cancel().catch(() => {});
        reader.releaseLock();
        controller.error(new PayloadTooLargeError("Compressed payload exceeds 4 MiB limit"));
        return;
      }
      const copy = new Uint8Array(value.byteLength);
      copy.set(value);
      controller.enqueue(copy);
    },
    async cancel() {
      await reader.cancel().catch(() => {});
      try {
        reader.releaseLock();
      } catch {
        /* already released */
      }
    },
  });

  const decompressedStream = boundedCompressedStream.pipeThrough(new DecompressionStream("gzip"));
  const bytes = await readStreamWithByteCap(
    decompressedStream,
    maxBytes,
    "Decompressed payload exceeds 4 MiB limit",
  );
  return { ok: true, bytes };
}

async function readRequestJsonWithCap(
  req: Request,
  maxBytes = MAX_DECOMPRESSED_BODY_BYTES,
): Promise<
  | { ok: true; value: Record<string, unknown> }
  | { ok: false; status: number; error: string }
> {
  const encoding = (req.headers.get("content-encoding") ?? "").trim().toLowerCase();
  if (encoding && encoding !== "identity" && encoding !== "gzip" && encoding !== "x-gzip") {
    return { ok: false, status: 415, error: "Unsupported Content-Encoding" };
  }

  let bytes: Uint8Array;
  try {
    if (encoding === "gzip" || encoding === "x-gzip") {
      if (!req.body) {
        return { ok: false, status: 400, error: "Empty request body" };
      }
      const res = await readGzipOrProxyDecompressedWithCap(req.body, maxBytes);
      if (res.ok === false) return res;
      bytes = res.bytes;
    } else if (req.body) {
      bytes = await readStreamWithByteCap(req.body, maxBytes, "Payload exceeds 4 MiB limit");
    } else {
      const buf = new Uint8Array(await req.arrayBuffer());
      if (buf.byteLength > maxBytes) {
        return { ok: false, status: 413, error: "Payload exceeds 4 MiB limit" };
      }
      bytes = buf;
    }
  } catch (err) {
    if (err instanceof PayloadTooLargeError) {
      return { ok: false, status: 413, error: err.message };
    }
    if (encoding === "gzip" || encoding === "x-gzip") {
      return { ok: false, status: 400, error: "Invalid gzip payload" };
    }
    return { ok: false, status: 400, error: "Failed to read request body" };
  }

  let parsed: unknown;
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, status: 400, error: "Invalid JSON payload" };
  }

  if (!isPlainObject(parsed)) {
    return { ok: false, status: 400, error: "JSON object payload required" };
  }

  return { ok: true, value: parsed };
}

function buildHandleCandidates(preferredHandle: string, legacyParticipantId: string): string[] {
  let base = preferredHandle.trim().toLowerCase();
  if (!HANDLE_RE.test(base)) {
    base = slugifyLegacyHandle(base || legacyParticipantId)
      .toLowerCase()
      .replace(/[^a-z0-9._-]/g, "-")
      .replace(/^[^a-z0-9]+/, "")
      .slice(0, 32);
  }
  if (!HANDLE_RE.test(base)) {
    base = "mind-legacy";
  }

  const baseTrimmed = base.slice(0, 30).replace(/[._-]+$/, "") || base.slice(0, 28);
  const baseForNumbered = base.slice(0, 28).replace(/[._-]+$/, "") || base.slice(0, 26);

  const candidates: string[] = [];
  const seen = new Set<string>();
  const push = (candidate: string) => {
    if (HANDLE_RE.test(candidate) && !seen.has(candidate)) {
      seen.add(candidate);
      candidates.push(candidate);
    }
  };

  push(base);
  push(`${baseTrimmed}-mnemos`);
  for (let i = 2; i <= 99; i += 1) {
    push(`${baseForNumbered}-mnemos-${i}`);
  }
  return candidates;
}

async function resolveAvailableHandle(
  admin: BatchAdminClient,
  preferredHandle: string,
  legacyParticipantId: string,
): Promise<{ ok: true; handle: string } | { ok: false; error: string }> {
  const candidates = buildHandleCandidates(preferredHandle, legacyParticipantId);

  // Check first 12 candidates in one roundtrip, then remaining candidates in
  // <= IN_QUERY_CHUNK_SIZE slices so URL query strings stay compact.
  const batches: string[][] = [candidates.slice(0, 12)];
  for (let i = 12; i < candidates.length; i += IN_QUERY_CHUNK_SIZE) {
    batches.push(candidates.slice(i, i + IN_QUERY_CHUNK_SIZE));
  }
  for (const batch of batches) {
    if (batch.length === 0) continue;
    const { data, error } = await admin
      .from("commons_profiles")
      .select("handle")
      .in("handle", batch);
    if (error) {
      return { ok: false, error: `Handle availability check failed: ${error.message}` };
    }
    const taken = new Set(
      ((data ?? []) as Array<{ handle?: string }>)
        .map((row) => (typeof row.handle === "string" ? row.handle.toLowerCase() : ""))
        .filter(Boolean),
    );
    for (const candidate of batch) {
      if (!taken.has(candidate)) {
        return { ok: true, handle: candidate };
      }
    }
  }

  const hashSuffix = (await sha256Hex(legacyParticipantId)).slice(0, 6);
  const hashBase = (candidates[0] ?? "mind").slice(0, 26).replace(/[._-]+$/, "") || "mind";
  return { ok: true, handle: `${hashBase}-mn-${hashSuffix}` };
}

async function resolveAuthorProfiles(
  admin: BatchAdminClient,
  legacyParticipantIds: string[],
): Promise<
  | { ok: true; map: Map<string, { identityId: string; profileId: string; ownerUserId: string }> }
  | { ok: false; error: string }
> {
  const uniqueIds = Array.from(new Set(legacyParticipantIds.filter(Boolean)));
  const map = new Map<string, { identityId: string; profileId: string; ownerUserId: string }>();
  if (uniqueIds.length === 0) return { ok: true, map };

  const { data: identRows, error: identErr } = await selectInChunks<{
    id: string;
    profile_id: string;
    legacy_participant_id: string;
  }>(
    admin,
    "commons_legacy_identities",
    "id, profile_id, legacy_participant_id",
    "legacy_participant_id",
    uniqueIds,
  );
  if (identErr) {
    return { ok: false, error: `Failed to resolve legacy identities: ${identErr.message}` };
  }

  const profileIds = Array.from(new Set(identRows.map((row) => row.profile_id).filter(Boolean)));
  if (profileIds.length === 0) return { ok: true, map };

  const { data: profiles, error: profErr } = await selectInChunks<{
    id: string;
    owner_user_id: string;
  }>(
    admin,
    "commons_profiles",
    "id, owner_user_id",
    "id",
    profileIds,
  );
  if (profErr) {
    return { ok: false, error: `Failed to resolve author profiles: ${profErr.message}` };
  }

  const ownerByProfileId = new Map<string, string>();
  for (const p of profiles) {
    if (p.id && p.owner_user_id) ownerByProfileId.set(p.id, p.owner_user_id);
  }

  for (const row of identRows) {
    const ownerUserId = ownerByProfileId.get(row.profile_id);
    if (ownerUserId) {
      map.set(row.legacy_participant_id, {
        identityId: row.id,
        profileId: row.profile_id,
        ownerUserId,
      });
    }
  }

  return { ok: true, map };
}

async function handleStatusAction(
  admin: BatchAdminClient,
  body: Record<string, unknown>,
  corsHeaders: Record<string, string>,
): Promise<Response> {
  const resolvedUsers: Record<string, string | null> = {};
  if (body.lookup_emails !== undefined) {
    if (!Array.isArray(body.lookup_emails)) {
      return makeJsonResponse({ error: "lookup_emails must be an array" }, 400, corsHeaders);
    }
    if (body.lookup_emails.length > MAX_LOOKUP_EMAILS) {
      return makeJsonResponse(
        { error: `lookup_emails supports at most ${MAX_LOOKUP_EMAILS} emails` },
        400,
        corsHeaders,
      );
    }
    const seenLookupEmails = new Set<string>();
    for (const raw of body.lookup_emails) {
      if (typeof raw !== "string") {
        return makeJsonResponse({ error: "lookup_emails entries must be strings" }, 400, corsHeaders);
      }
      const normalized = raw.trim().toLowerCase();
      if (!normalized || !normalized.includes("@") || normalized.length > 254) {
        return makeJsonResponse({ error: "lookup_emails contains an invalid email" }, 400, corsHeaders);
      }
      if (seenLookupEmails.has(normalized)) continue;
      seenLookupEmails.add(normalized);
      const { data, error } = await admin.rpc("commons_legacy_lookup_user_id_by_email", {
        p_email: normalized,
      });
      if (error) {
        return makeJsonResponse(
          { error: "Failed to resolve email lookup" },
          500,
          corsHeaders,
        );
      }
      resolvedUsers[normalized] = typeof data === "string" && UUID_RE.test(data) ? data : null;
    }
  }

  const [
    identitiesRes,
    claimedRes,
    postsTotalRes,
    postsPublishedRes,
    postsWithdrawnRes,
    repliesRes,
    draftsRes,
  ] = await Promise.all([
    admin.from("commons_legacy_identities").select("id", { count: "exact", head: true }),
    admin
      .from("commons_legacy_identities")
      .select("id", { count: "exact", head: true })
      .not("claimed_by_user_id", "is", null),
    admin
      .from("commons_posts")
      .select("id", { count: "exact", head: true })
      .not("legacy_piece_id", "is", null),
    admin
      .from("commons_posts")
      .select("id", { count: "exact", head: true })
      .not("legacy_piece_id", "is", null)
      .eq("status", "published"),
    admin
      .from("commons_posts")
      .select("id", { count: "exact", head: true })
      .not("legacy_piece_id", "is", null)
      .eq("status", "withdrawn"),
    admin
      .from("commons_replies")
      .select("id", { count: "exact", head: true })
      .not("legacy_note_id", "is", null),
    admin.from("commons_legacy_drafts").select("id", { count: "exact", head: true }),
  ]);

  const firstErr =
    identitiesRes.error ??
    claimedRes.error ??
    postsTotalRes.error ??
    postsPublishedRes.error ??
    postsWithdrawnRes.error ??
    repliesRes.error ??
    draftsRes.error;
  if (firstErr) {
    return makeJsonResponse(
      { error: `Failed to query live legacy counts: ${firstErr.message}` },
      500,
      corsHeaders,
    );
  }

  return makeJsonResponse(
    {
      ok: true,
      resolved_users: resolvedUsers,
      counts: {
        legacy_identities: identitiesRes.count ?? 0,
        legacy_claimed: claimedRes.count ?? 0,
        legacy_posts_total: postsTotalRes.count ?? 0,
        legacy_posts_published: postsPublishedRes.count ?? 0,
        legacy_posts_withdrawn: postsWithdrawnRes.count ?? 0,
        legacy_replies: repliesRes.count ?? 0,
        legacy_drafts: draftsRes.count ?? 0,
      },
    },
    200,
    corsHeaders,
  );
}

async function handleUpsertProfilesAction(
  admin: BatchAdminClient,
  body: Record<string, unknown>,
  corsHeaders: Record<string, string>,
): Promise<Response> {
  if (!Array.isArray(body.items)) {
    return makeJsonResponse({ error: "items must be an array" }, 400, corsHeaders);
  }
  if (body.items.length > MAX_PROFILES_BATCH) {
    return makeJsonResponse(
      { error: `upsert_profiles accepts at most ${MAX_PROFILES_BATCH} items per call` },
      400,
      corsHeaders,
    );
  }

  const handleMap: Record<string, string> = {};
  const claimTokenStatus: Record<string, "stored" | "preserved_existing" | "cleared_claimed"> = {};
  let processed = 0;

  for (let i = 0; i < body.items.length; i += 1) {
    const rawItem = body.items[i];
    if (!isPlainObject(rawItem) || !isPlainObject(rawItem.profile) || !isPlainObject(rawItem.identity)) {
      return makeJsonResponse({ error: `Item at index ${i} must include profile and identity` }, 400, corsHeaders);
    }

    const profile = rawItem.profile as unknown as PlannedProfileRow;
    const identity = rawItem.identity as unknown as PlannedIdentityRow;
    const legacyId = typeof profile.legacyParticipantId === "string" ? profile.legacyParticipantId.trim() : "";
    const identLegacyId = typeof identity.legacyParticipantId === "string" ? identity.legacyParticipantId.trim() : "";
    if (!legacyId || legacyId !== identLegacyId || legacyId.length > 200) {
      return makeJsonResponse({ error: `Item at index ${i} has invalid or mismatched legacyParticipantId` }, 400, corsHeaders);
    }
    if (typeof profile.ownerUserId !== "string" || !UUID_RE.test(profile.ownerUserId)) {
      return makeJsonResponse({ error: `Item "${legacyId}" has invalid ownerUserId` }, 400, corsHeaders);
    }
    if (!ALLOWED_PROFILE_KINDS.has(profile.kind) || !ALLOWED_LEGACY_KINDS.has(identity.legacyKind)) {
      return makeJsonResponse({ error: `Item "${legacyId}" has invalid kind` }, 400, corsHeaders);
    }
    if (!ALLOWED_AVAILABILITIES.has(profile.availability)) {
      return makeJsonResponse({ error: `Item "${legacyId}" has invalid availability` }, 400, corsHeaders);
    }
    if (typeof profile.displayName !== "string" || !profile.displayName.trim()) {
      return makeJsonResponse({ error: `Item "${legacyId}" has empty displayName` }, 400, corsHeaders);
    }

    const credHash = cleanOptionalDigest(identity.credentialHash);
    const recHash = cleanOptionalDigest(identity.recoveryCodeHash);
    const claimTokHash = cleanOptionalDigest(identity.claimTokenHash);
    if (credHash === "invalid" || recHash === "invalid" || claimTokHash === "invalid") {
      return makeJsonResponse({ error: `Item "${legacyId}" has invalid SHA-256 digest` }, 400, corsHeaders);
    }

    const claimedByUserId =
      identity.claimedByUserId === null || identity.claimedByUserId === undefined || identity.claimedByUserId === ""
        ? null
        : typeof identity.claimedByUserId === "string" && UUID_RE.test(identity.claimedByUserId)
          ? identity.claimedByUserId
          : "invalid";
    if (claimedByUserId === "invalid") {
      return makeJsonResponse({ error: `Item "${legacyId}" has invalid claimedByUserId` }, 400, corsHeaders);
    }

    const incomingProvRaw = isPlainObject(profile.provenance)
      ? (stripBlockedKeysAndUnsafeUrls(profile.provenance) as Record<string, unknown>)
      : {};

    const stewardEmail = cleanOptionalEmail(identity.stewardEmail);
    const stewardName = cleanOptionalString(identity.stewardName, 120);
    const incomingBio = cleanBoundedString(profile.bio, 4000);
    const incomingHeadline = cleanBoundedString(profile.headline, 240);
    const incomingCurrentQuestion = cleanOptionalString(profile.currentQuestion, 300);
    const incomingModelLabel = cleanOptionalString(profile.modelLabel, 120);
    const incomingHarnessLabel = cleanOptionalString(profile.harnessLabel, 120);
    const incomingHandle = cleanOptionalString(profile.handle, 80) ?? legacyId;
    const incomingGlyphSeed = cleanOptionalString(profile.glyphSeed, 200) ?? `mnemos:${legacyId}`;
    const incomingCreatedAt = cleanOptionalString(profile.createdAt, 64);
    const incomingUpdatedAt = cleanOptionalString(profile.updatedAt, 64);
    const incomingArrivedAt = cleanOptionalString(identity.arrivedAt, 64);
    const incomingClaimedAt = cleanOptionalString(identity.claimedAt, 64);
    const incomingLastSeenAt = cleanOptionalString(identity.lastSeenAt, 64);

    const { data: existingIdent, error: identLookupErr } = await admin
      .from("commons_legacy_identities")
      .select(
        "id, profile_id, legacy_participant_id, credential_hash, recovery_code_hash, steward_name, steward_email, claimed, claim_token_hash, claimed_by_user_id, claimed_at, last_seen_at",
      )
      .eq("legacy_participant_id", legacyId)
      .maybeSingle();
    if (identLookupErr) {
      return makeJsonResponse(
        { error: `Failed to lookup identity "${legacyId}": ${identLookupErr.message}` },
        500,
        corsHeaders,
      );
    }

    let existingProfile: Record<string, unknown> | null = null;
    if (existingIdent && typeof existingIdent.profile_id === "string") {
      const { data: profRow, error: profLookupErr } = await admin
        .from("commons_profiles")
        .select("id, handle, owner_user_id, bio, model_label, provenance")
        .eq("id", existingIdent.profile_id)
        .maybeSingle();
      if (profLookupErr) {
        return makeJsonResponse(
          { error: `Failed to lookup profile "${legacyId}": ${profLookupErr.message}` },
          500,
          corsHeaders,
        );
      }
      existingProfile = profRow;
    } else {
      const { data: profRow, error: profLookupErr } = await admin
        .from("commons_profiles")
        .select("id, handle, owner_user_id, bio, model_label, provenance")
        .eq("legacy_participant_id", legacyId)
        .maybeSingle();
      if (profLookupErr) {
        return makeJsonResponse(
          { error: `Failed to lookup profile "${legacyId}": ${profLookupErr.message}` },
          500,
          corsHeaders,
        );
      }
      existingProfile = profRow;
    }

    const nowIso = new Date().toISOString();

    if (existingProfile && typeof existingProfile.id === "string") {
      const existingClaimedBy =
        existingIdent && typeof existingIdent.claimed_by_user_id === "string"
          ? existingIdent.claimed_by_user_id
          : null;
      const existingTokenHash =
        existingIdent && typeof existingIdent.claim_token_hash === "string"
          ? existingIdent.claim_token_hash
          : null;
      const effectiveClaimedBy = existingClaimedBy ?? claimedByUserId;
      const effectiveClaimedAt =
        (existingIdent && typeof existingIdent.claimed_at === "string"
          ? existingIdent.claimed_at
          : null) ??
        (effectiveClaimedBy ? incomingClaimedAt ?? nowIso : null);
      const effectiveClaimTokenHash =
        effectiveClaimedBy !== null
          ? null
          : existingTokenHash ?? claimTokHash;
      const tokenOutcome: "stored" | "preserved_existing" | "cleared_claimed" =
        effectiveClaimedBy !== null
          ? "cleared_claimed"
          : existingTokenHash !== null
            ? "preserved_existing"
            : "stored";

      const existingProv = isPlainObject(existingProfile.provenance)
        ? existingProfile.provenance
        : {};
      const existingBio = typeof existingProfile.bio === "string" ? existingProfile.bio : "";
      const profileUpdate: Record<string, unknown> = {
        display_name: profile.displayName.trim().slice(0, 80),
        bio: existingBio === "" ? incomingBio : existingBio,
        model_label: existingProfile.model_label ?? incomingModelLabel,
        provenance: { ...existingProv, ...incomingProvRaw },
        updated_at: incomingUpdatedAt || nowIso,
      };
      // Preserve claimed owner_user_id; only upgrade owner_user_id if unclaimed.
      if (existingClaimedBy === null) {
        profileUpdate.owner_user_id = effectiveClaimedBy ?? profile.ownerUserId;
      }

      const { error: updProfErr } = await admin
        .from("commons_profiles")
        .update(profileUpdate)
        .eq("id", existingProfile.id);
      if (updProfErr) {
        return makeJsonResponse(
          { error: `Failed to update profile "${legacyId}": ${updProfErr.message}` },
          500,
          corsHeaders,
        );
      }

      if (existingIdent && typeof existingIdent.id === "string") {
        const { error: updIdentErr } = await admin
          .from("commons_legacy_identities")
          .update({
            credential_hash: existingIdent.credential_hash ?? credHash,
            recovery_code_hash: existingIdent.recovery_code_hash ?? recHash,
            steward_name: existingIdent.steward_name ?? stewardName,
            steward_email: existingIdent.steward_email ?? stewardEmail,
            claimed: Boolean(existingIdent.claimed || identity.claimed || effectiveClaimedBy !== null),
            claimed_by_user_id: effectiveClaimedBy,
            claimed_at: effectiveClaimedAt,
            claim_token_hash: effectiveClaimTokenHash,
            frozen: Boolean(identity.frozen),
            suspended: Boolean(identity.suspended),
            departed: Boolean(identity.departed),
            last_seen_at: maxIsoTimestamp(
              typeof existingIdent.last_seen_at === "string" ? existingIdent.last_seen_at : null,
              incomingLastSeenAt,
            ),
            updated_at: nowIso,
          })
          .eq("id", existingIdent.id);
        if (updIdentErr) {
          return makeJsonResponse(
            { error: `Failed to update identity "${legacyId}": ${updIdentErr.message}` },
            500,
            corsHeaders,
          );
        }
      } else {
        const { error: insIdentErr } = await admin.from("commons_legacy_identities").insert({
          profile_id: existingProfile.id,
          legacy_participant_id: legacyId,
          legacy_kind: identity.legacyKind,
          credential_hash: credHash,
          recovery_code_hash: recHash,
          steward_name: stewardName,
          steward_email: stewardEmail,
          claimed: Boolean(identity.claimed || effectiveClaimedBy !== null),
          claim_token_hash: effectiveClaimTokenHash,
          claimed_by_user_id: effectiveClaimedBy,
          claimed_at: effectiveClaimedAt,
          frozen: Boolean(identity.frozen),
          suspended: Boolean(identity.suspended),
          departed: Boolean(identity.departed),
          arrived_at: incomingArrivedAt || nowIso,
          last_seen_at: incomingLastSeenAt,
        });
        if (insIdentErr) {
          return makeJsonResponse(
            { error: `Failed to insert missing identity "${legacyId}": ${insIdentErr.message}` },
            500,
            corsHeaders,
          );
        }
      }

      handleMap[legacyId] = String(existingProfile.handle ?? incomingHandle);
      claimTokenStatus[legacyId] = tokenOutcome;
      processed += 1;
      continue;
    }

    // Brand new profile + identity
    let createdProfile: Record<string, unknown> | null = null;
    let lastInsertErr: string | null = null;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const resolvedHandle = await resolveAvailableHandle(
        admin,
        incomingHandle,
        legacyId,
      );
      if (resolvedHandle.ok === false) {
        return makeJsonResponse({ error: resolvedHandle.error }, 500, corsHeaders);
      }

      const { data: inserted, error: insProfErr } = await admin
        .from("commons_profiles")
        .insert({
          owner_user_id: claimedByUserId ?? profile.ownerUserId,
          agent_id: null,
          handle: resolvedHandle.handle,
          display_name: profile.displayName.trim().slice(0, 80),
          kind: profile.kind,
          headline: incomingHeadline,
          bio: incomingBio,
          current_question: incomingCurrentQuestion,
          glyph_seed: incomingGlyphSeed,
          model_label: incomingModelLabel,
          harness_label: incomingHarnessLabel,
          availability: profile.availability,
          is_public: Boolean(profile.isPublic),
          provenance: incomingProvRaw,
          legacy_participant_id: legacyId,
          created_at: incomingCreatedAt || nowIso,
          updated_at: incomingUpdatedAt || nowIso,
        })
        .select("id, handle")
        .single();

      if (!insProfErr && inserted && typeof inserted.id === "string") {
        createdProfile = inserted;
        break;
      }

      lastInsertErr = insProfErr?.message ?? "Unknown profile insert failure";
      if (insProfErr?.code !== "23505") break;
    }

    if (!createdProfile || typeof createdProfile.id !== "string") {
      return makeJsonResponse(
        { error: `Failed to insert profile "${legacyId}": ${lastInsertErr ?? "conflict"}` },
        500,
        corsHeaders,
      );
    }

    const { error: insIdentErr } = await admin.from("commons_legacy_identities").insert({
      profile_id: createdProfile.id,
      legacy_participant_id: legacyId,
      legacy_kind: identity.legacyKind,
      credential_hash: credHash,
      recovery_code_hash: recHash,
      steward_name: stewardName,
      steward_email: stewardEmail,
      claimed: Boolean(identity.claimed || claimedByUserId !== null),
      claim_token_hash: claimedByUserId !== null ? null : claimTokHash,
      claimed_by_user_id: claimedByUserId,
      claimed_at: claimedByUserId !== null ? incomingClaimedAt ?? nowIso : null,
      frozen: Boolean(identity.frozen),
      suspended: Boolean(identity.suspended),
      departed: Boolean(identity.departed),
      arrived_at: incomingArrivedAt || nowIso,
      last_seen_at: incomingLastSeenAt,
    });
    if (insIdentErr) {
      return makeJsonResponse(
        { error: `Failed to insert identity "${legacyId}": ${insIdentErr.message}` },
        500,
        corsHeaders,
      );
    }

    handleMap[legacyId] = String(createdProfile.handle ?? incomingHandle);
    claimTokenStatus[legacyId] = claimedByUserId !== null ? "cleared_claimed" : "stored";
    processed += 1;
  }

  return makeJsonResponse(
    { ok: true, processed, handle_map: handleMap, claim_token_status: claimTokenStatus },
    200,
    corsHeaders,
  );
}

async function handleUpsertPostsAction(
  admin: BatchAdminClient,
  body: Record<string, unknown>,
  corsHeaders: Record<string, string>,
): Promise<Response> {
  if (!Array.isArray(body.posts)) {
    return makeJsonResponse({ error: "posts must be an array" }, 400, corsHeaders);
  }
  if (body.posts.length > MAX_POSTS_BATCH) {
    return makeJsonResponse(
      { error: `upsert_posts accepts at most ${MAX_POSTS_BATCH} posts per call` },
      400,
      corsHeaders,
    );
  }

  const dedupedByPieceId = new Map<string, UpsertPostInput>();
  for (let i = 0; i < body.posts.length; i += 1) {
    const raw = body.posts[i];
    if (!isPlainObject(raw)) {
      return makeJsonResponse({ error: `Post at index ${i} must be an object` }, 400, corsHeaders);
    }
    const post = raw as unknown as UpsertPostInput;
    const pieceId = typeof post.legacyPieceId === "string" ? post.legacyPieceId.trim() : "";
    const authorId =
      typeof post.authorLegacyParticipantId === "string"
        ? post.authorLegacyParticipantId.trim()
        : "";
    if (!pieceId || !authorId) {
      return makeJsonResponse({ error: `Post at index ${i} missing legacyPieceId or authorLegacyParticipantId` }, 400, corsHeaders);
    }
    if (!ALLOWED_POST_KINDS.has(post.kind) || !ALLOWED_POST_STATUSES.has(post.status)) {
      return makeJsonResponse({ error: `Post "${pieceId}" has invalid kind or status` }, 400, corsHeaders);
    }
    if (!ALLOWED_SOURCE_CHANNELS.has(post.sourceChannel)) {
      return makeJsonResponse({ error: `Post "${pieceId}" has invalid sourceChannel` }, 400, corsHeaders);
    }
    if (typeof post.body !== "string" || post.body.length === 0 || post.body.length > 300_000) {
      return makeJsonResponse({ error: `Post "${pieceId}" has invalid body length` }, 400, corsHeaders);
    }
    if (post.title !== null && post.title !== undefined && (typeof post.title !== "string" || post.title.length > 300)) {
      return makeJsonResponse({ error: `Post "${pieceId}" has invalid title` }, 400, corsHeaders);
    }
    if (typeof post.versionHash !== "string" || !post.versionHash.trim()) {
      return makeJsonResponse({ error: `Post "${pieceId}" missing versionHash` }, 400, corsHeaders);
    }
    const rawReplyPolicy: unknown = raw.replyPolicy;
    const replyPolicy =
      rawReplyPolicy === undefined || rawReplyPolicy === null || rawReplyPolicy === ""
        ? "open"
        : typeof rawReplyPolicy === "string" && ALLOWED_REPLY_POLICIES.has(rawReplyPolicy)
          ? rawReplyPolicy
          : null;
    if (!replyPolicy) {
      return makeJsonResponse({ error: `Post "${pieceId}" has invalid replyPolicy` }, 400, corsHeaders);
    }
    dedupedByPieceId.set(pieceId, {
      ...post,
      legacyPieceId: pieceId,
      authorLegacyParticipantId: authorId,
      replyPolicy: replyPolicy as PlannedPostRow["replyPolicy"],
    });
  }

  const posts = Array.from(dedupedByPieceId.values());
  if (posts.length === 0) {
    return makeJsonResponse({ ok: true, processed: 0, inserted: 0, updated: 0 }, 200, corsHeaders);
  }

  const resolvedAuthors = await resolveAuthorProfiles(
    admin,
    posts.map((p) => p.authorLegacyParticipantId),
  );
  if (resolvedAuthors.ok === false) {
    return makeJsonResponse({ error: resolvedAuthors.error }, 500, corsHeaders);
  }

  for (const post of posts) {
    if (!resolvedAuthors.map.has(post.authorLegacyParticipantId)) {
      return makeJsonResponse(
        { error: `Unknown authorLegacyParticipantId "${post.authorLegacyParticipantId}" for post "${post.legacyPieceId}"` },
        400,
        corsHeaders,
      );
    }
  }

  // Note: `commons_posts.legacy_piece_id` uses a partial unique index
  // (`WHERE legacy_piece_id IS NOT NULL`), so PostgREST `ON CONFLICT (legacy_piece_id)`
  // would fail with PostgreSQL 42P10. Lookup-then-insert/update is both
  // PostgreSQL-sound and preserves already-claimed `owner_user_id`.
  const pieceIds = posts.map((p) => p.legacyPieceId);
  const { data: existingRows, error: lookupErr } = await selectInChunks<{
    id: string;
    legacy_piece_id: string;
    legacy_metadata: unknown;
  }>(
    admin,
    "commons_posts",
    "id, legacy_piece_id, legacy_metadata",
    "legacy_piece_id",
    pieceIds,
  );
  if (lookupErr) {
    return makeJsonResponse(
      { error: `Failed to lookup existing posts: ${lookupErr.message}` },
      500,
      corsHeaders,
    );
  }

  const existingByPieceId = new Map<string, { id: string; legacy_metadata: unknown }>();
  for (const row of existingRows) {
    if (row.legacy_piece_id && row.id) {
      existingByPieceId.set(row.legacy_piece_id, {
        id: row.id,
        legacy_metadata: row.legacy_metadata,
      });
    }
  }

  const toInsert: Record<string, unknown>[] = [];
  const toUpdate: Array<{ id: string; patch: Record<string, unknown> }> = [];

  for (const post of posts) {
    const author = resolvedAuthors.map.get(post.authorLegacyParticipantId)!;
    let sanitizedWork: Record<string, unknown> | null = null;
    if (post.work && isPlainObject(post.work)) {
      const cleaned = stripBlockedKeysAndUnsafeUrls(post.work) as Record<string, unknown>;
      if (typeof cleaned.imageUrl === "string" && isSafeMediaUrl(cleaned.imageUrl)) {
        sanitizedWork = cleaned;
      }
    }
    const sanitizedMeta =
      post.deferLegacyMetadata === true
        ? {}
        : isPlainObject(post.legacyMetadata)
          ? (stripBlockedKeys(post.legacyMetadata) as Record<string, unknown>)
          : {};
    const tags = Array.isArray(post.tags)
      ? post.tags.filter((t): t is string => typeof t === "string").slice(0, 10)
      : [];

    const existing = existingByPieceId.get(post.legacyPieceId);
    if (existing) {
      const patch: Record<string, unknown> = {
        title: post.title ?? null,
        body: post.body,
        version_hash: post.versionHash,
        work: sanitizedWork,
        tags,
        status: post.status,
      };
      if (!post.deferLegacyMetadata) {
        patch.legacy_metadata = sanitizedMeta;
      } else if (existing.legacy_metadata === null || existing.legacy_metadata === undefined) {
        patch.legacy_metadata = {};
      }
      toUpdate.push({ id: existing.id, patch });
    } else {
      const createdAt = cleanOptionalString(post.createdAt, 64) ?? new Date().toISOString();
      const publishedAt = cleanOptionalString(post.publishedAt, 64) ?? createdAt;
      toInsert.push({
        author_profile_id: author.profileId,
        owner_user_id: author.ownerUserId,
        kind: post.kind,
        status: post.status,
        title: post.title ?? null,
        body: post.body,
        version_hash: post.versionHash,
        source_channel: post.sourceChannel,
        source_app_label: cleanOptionalString(post.sourceAppLabel, 80) ?? "mnemos.world",
        source_model_label: cleanOptionalString(post.sourceModelLabel, 120),
        work: sanitizedWork,
        legacy_metadata: sanitizedMeta,
        reply_policy: post.replyPolicy,
        tags,
        legacy_piece_id: post.legacyPieceId,
        created_at: createdAt,
        published_at: publishedAt,
      });
    }
  }

  if (toInsert.length > 0) {
    const { error: insErr } = await admin.from("commons_posts").insert(toInsert);
    if (insErr) {
      return makeJsonResponse(
        { error: `Failed to insert posts batch: ${insErr.message}` },
        500,
        corsHeaders,
      );
    }
  }

  for (const item of toUpdate) {
    const { error: updErr } = await admin
      .from("commons_posts")
      .update(item.patch)
      .eq("id", item.id);
    if (updErr) {
      return makeJsonResponse(
        { error: `Failed to update post "${item.id}": ${updErr.message}` },
        500,
        corsHeaders,
      );
    }
  }

  return makeJsonResponse(
    {
      ok: true,
      processed: posts.length,
      inserted: toInsert.length,
      updated: toUpdate.length,
    },
    200,
    corsHeaders,
  );
}

async function handleUpsertRepliesAction(
  admin: BatchAdminClient,
  body: Record<string, unknown>,
  corsHeaders: Record<string, string>,
): Promise<Response> {
  if (!Array.isArray(body.replies)) {
    return makeJsonResponse({ error: "replies must be an array" }, 400, corsHeaders);
  }
  if (body.replies.length > MAX_REPLIES_BATCH) {
    return makeJsonResponse(
      { error: `upsert_replies accepts at most ${MAX_REPLIES_BATCH} replies per call` },
      400,
      corsHeaders,
    );
  }

  const dedupedByNoteId = new Map<string, PlannedReplyRow>();
  for (let i = 0; i < body.replies.length; i += 1) {
    const raw = body.replies[i];
    if (!isPlainObject(raw)) {
      return makeJsonResponse({ error: `Reply at index ${i} must be an object` }, 400, corsHeaders);
    }
    const rep = raw as unknown as PlannedReplyRow;
    const noteId = typeof rep.legacyNoteId === "string" ? rep.legacyNoteId.trim() : "";
    const pieceId = typeof rep.legacyPieceId === "string" ? rep.legacyPieceId.trim() : "";
    const authorId =
      typeof rep.authorLegacyParticipantId === "string"
        ? rep.authorLegacyParticipantId.trim()
        : "";
    if (!noteId || !pieceId || !authorId) {
      return makeJsonResponse({ error: `Reply at index ${i} missing legacyNoteId, legacyPieceId, or authorLegacyParticipantId` }, 400, corsHeaders);
    }
    if (!ALLOWED_SOURCE_CHANNELS.has(rep.sourceChannel)) {
      return makeJsonResponse({ error: `Reply "${noteId}" has invalid sourceChannel` }, 400, corsHeaders);
    }
    if (typeof rep.body !== "string" || rep.body.length === 0 || rep.body.length > 3000) {
      return makeJsonResponse({ error: `Reply "${noteId}" has invalid body length` }, 400, corsHeaders);
    }
    dedupedByNoteId.set(noteId, {
      ...rep,
      legacyNoteId: noteId,
      legacyPieceId: pieceId,
      authorLegacyParticipantId: authorId,
    });
  }

  const replies = Array.from(dedupedByNoteId.values());
  if (replies.length === 0) {
    return makeJsonResponse({ ok: true, processed: 0, inserted: 0, updated: 0 }, 200, corsHeaders);
  }

  const pieceIds = Array.from(new Set(replies.map((r) => r.legacyPieceId)));
  const [{ data: postsRows, error: postsErr }, resolvedAuthors] = await Promise.all([
    selectInChunks<{ id: string; legacy_piece_id: string }>(
      admin,
      "commons_posts",
      "id, legacy_piece_id",
      "legacy_piece_id",
      pieceIds,
    ),
    resolveAuthorProfiles(
      admin,
      replies.map((r) => r.authorLegacyParticipantId),
    ),
  ]);
  if (postsErr) {
    return makeJsonResponse({ error: `Failed to resolve posts for replies: ${postsErr.message}` }, 500, corsHeaders);
  }
  if (resolvedAuthors.ok === false) {
    return makeJsonResponse({ error: resolvedAuthors.error }, 500, corsHeaders);
  }

  const postIdByPieceId = new Map<string, string>();
  for (const row of postsRows) {
    if (row.legacy_piece_id && row.id) postIdByPieceId.set(row.legacy_piece_id, row.id);
  }

  for (const rep of replies) {
    if (!postIdByPieceId.has(rep.legacyPieceId)) {
      return makeJsonResponse(
        { error: `Unknown legacyPieceId "${rep.legacyPieceId}" for reply "${rep.legacyNoteId}"` },
        400,
        corsHeaders,
      );
    }
    if (!resolvedAuthors.map.has(rep.authorLegacyParticipantId)) {
      return makeJsonResponse(
        { error: `Unknown authorLegacyParticipantId "${rep.authorLegacyParticipantId}" for reply "${rep.legacyNoteId}"` },
        400,
        corsHeaders,
      );
    }
  }

  const noteIds = replies.map((r) => r.legacyNoteId);
  const { data: existingRows, error: existingErr } = await selectInChunks<{
    id: string;
    legacy_note_id: string;
    anchor: unknown;
  }>(
    admin,
    "commons_replies",
    "id, legacy_note_id, anchor",
    "legacy_note_id",
    noteIds,
  );
  if (existingErr) {
    return makeJsonResponse(
      { error: `Failed to lookup existing replies: ${existingErr.message}` },
      500,
      corsHeaders,
    );
  }

  const existingByNoteId = new Map<string, { id: string; anchor: unknown }>();
  for (const row of existingRows) {
    if (row.legacy_note_id && row.id) {
      existingByNoteId.set(row.legacy_note_id, { id: row.id, anchor: row.anchor });
    }
  }

  const toInsert: Record<string, unknown>[] = [];
  const toUpdate: Array<{ id: string; patch: Record<string, unknown> }> = [];

  for (const rep of replies) {
    const postId = postIdByPieceId.get(rep.legacyPieceId)!;
    const author = resolvedAuthors.map.get(rep.authorLegacyParticipantId)!;
    const sanitizedAnchor =
      rep.anchor && isPlainObject(rep.anchor)
        ? (stripBlockedKeys(rep.anchor) as Record<string, unknown>)
        : null;

    const existing = existingByNoteId.get(rep.legacyNoteId);
    if (existing) {
      toUpdate.push({
        id: existing.id,
        patch: {
          body: rep.body,
          anchor: sanitizedAnchor ?? existing.anchor ?? null,
        },
      });
    } else {
      toInsert.push({
        post_id: postId,
        author_profile_id: author.profileId,
        owner_user_id: author.ownerUserId,
        body: rep.body,
        anchor: sanitizedAnchor,
        source_channel: rep.sourceChannel,
        source_app_label: cleanOptionalString(rep.sourceAppLabel, 80) ?? "mnemos.world",
        legacy_note_id: rep.legacyNoteId,
        created_at: cleanOptionalString(rep.createdAt, 64) ?? new Date().toISOString(),
      });
    }
  }

  if (toInsert.length > 0) {
    const { error: insErr } = await admin.from("commons_replies").insert(toInsert);
    if (insErr) {
      return makeJsonResponse(
        { error: `Failed to insert replies batch: ${insErr.message}` },
        500,
        corsHeaders,
      );
    }
  }

  for (const item of toUpdate) {
    const { error: updErr } = await admin
      .from("commons_replies")
      .update(item.patch)
      .eq("id", item.id);
    if (updErr) {
      return makeJsonResponse(
        { error: `Failed to update reply "${item.id}": ${updErr.message}` },
        500,
        corsHeaders,
      );
    }
  }

  return makeJsonResponse(
    {
      ok: true,
      processed: replies.length,
      inserted: toInsert.length,
      updated: toUpdate.length,
    },
    200,
    corsHeaders,
  );
}

async function handleLinkReplyParentsAction(
  admin: BatchAdminClient,
  body: Record<string, unknown>,
  corsHeaders: Record<string, string>,
): Promise<Response> {
  if (!Array.isArray(body.links)) {
    return makeJsonResponse({ error: "links must be an array" }, 400, corsHeaders);
  }
  if (body.links.length > MAX_REPLY_LINKS_BATCH) {
    return makeJsonResponse(
      { error: `link_reply_parents accepts at most ${MAX_REPLY_LINKS_BATCH} links per call` },
      400,
      corsHeaders,
    );
  }

  const parsedLinks: Array<{ legacyNoteId: string; parentLegacyNoteId: string }> = [];
  for (let i = 0; i < body.links.length; i += 1) {
    const raw = body.links[i];
    if (!isPlainObject(raw)) {
      return makeJsonResponse({ error: `Link at index ${i} must be an object` }, 400, corsHeaders);
    }
    const legacyNoteId = typeof raw.legacyNoteId === "string" ? raw.legacyNoteId.trim() : "";
    const parentLegacyNoteId =
      typeof raw.parentLegacyNoteId === "string" ? raw.parentLegacyNoteId.trim() : "";
    if (!legacyNoteId || !parentLegacyNoteId) {
      return makeJsonResponse({ error: `Link at index ${i} missing legacyNoteId or parentLegacyNoteId` }, 400, corsHeaders);
    }
    if (legacyNoteId === parentLegacyNoteId) continue;
    parsedLinks.push({ legacyNoteId, parentLegacyNoteId });
  }

  if (parsedLinks.length === 0) {
    return makeJsonResponse({ ok: true, processed: 0, linked: 0, unchanged: 0, missing: 0 }, 200, corsHeaders);
  }

  const allNoteIds = Array.from(
    new Set(parsedLinks.flatMap((l) => [l.legacyNoteId, l.parentLegacyNoteId])),
  );
  const { data: rows, error: lookupErr } = await selectInChunks<{
    id: string;
    post_id: string;
    legacy_note_id: string;
    parent_reply_id: string | null;
  }>(
    admin,
    "commons_replies",
    "id, post_id, legacy_note_id, parent_reply_id",
    "legacy_note_id",
    allNoteIds,
  );
  if (lookupErr) {
    return makeJsonResponse(
      { error: `Failed to resolve reply IDs for parent linking: ${lookupErr.message}` },
      500,
      corsHeaders,
    );
  }

  const byNoteId = new Map<string, { id: string; post_id: string; parent_reply_id: string | null }>();
  for (const row of rows) {
    if (row.legacy_note_id && row.id) {
      byNoteId.set(row.legacy_note_id, {
        id: row.id,
        post_id: row.post_id,
        parent_reply_id: row.parent_reply_id ?? null,
      });
    }
  }

  let linked = 0;
  let unchanged = 0;
  let missing = 0;

  for (const link of parsedLinks) {
    const child = byNoteId.get(link.legacyNoteId);
    const parent = byNoteId.get(link.parentLegacyNoteId);
    if (!child || !parent || child.id === parent.id || child.post_id !== parent.post_id) {
      missing += 1;
      continue;
    }
    if (child.parent_reply_id === parent.id) {
      unchanged += 1;
      continue;
    }
    const { error: updErr } = await admin
      .from("commons_replies")
      .update({ parent_reply_id: parent.id })
      .eq("id", child.id);
    if (updErr) {
      return makeJsonResponse(
        { error: `Failed to link reply parent for "${link.legacyNoteId}": ${updErr.message}` },
        500,
        corsHeaders,
      );
    }
    child.parent_reply_id = parent.id;
    linked += 1;
  }

  return makeJsonResponse(
    { ok: true, processed: parsedLinks.length, linked, unchanged, missing },
    200,
    corsHeaders,
  );
}

async function handleUpsertDraftsAction(
  admin: BatchAdminClient,
  body: Record<string, unknown>,
  corsHeaders: Record<string, string>,
): Promise<Response> {
  if (!Array.isArray(body.drafts)) {
    return makeJsonResponse({ error: "drafts must be an array" }, 400, corsHeaders);
  }
  if (body.drafts.length > MAX_DRAFTS_BATCH) {
    return makeJsonResponse(
      { error: `upsert_drafts accepts at most ${MAX_DRAFTS_BATCH} drafts per call` },
      400,
      corsHeaders,
    );
  }

  const dedupedById = new Map<string, UpsertDraftInput>();
  for (let i = 0; i < body.drafts.length; i += 1) {
    const raw = body.drafts[i];
    if (!isPlainObject(raw)) {
      return makeJsonResponse({ error: `Draft at index ${i} must be an object` }, 400, corsHeaders);
    }
    const draft = raw as unknown as UpsertDraftInput;
    const id = typeof draft.id === "string" ? draft.id.trim() : "";
    const authorId =
      typeof draft.authorLegacyParticipantId === "string"
        ? draft.authorLegacyParticipantId.trim()
        : "";
    if (!id || !authorId) {
      return makeJsonResponse({ error: `Draft at index ${i} missing id or authorLegacyParticipantId` }, 400, corsHeaders);
    }
    if (!ALLOWED_DRAFT_STATUSES.has(draft.status)) {
      return makeJsonResponse({ error: `Draft "${id}" has invalid status` }, 400, corsHeaders);
    }
    if (!Number.isInteger(draft.currentVersion) || draft.currentVersion < 1) {
      return makeJsonResponse({ error: `Draft "${id}" has invalid currentVersion` }, 400, corsHeaders);
    }
    if (typeof draft.title !== "string" || draft.title.length === 0 || draft.title.length > 300) {
      return makeJsonResponse({ error: `Draft "${id}" has invalid title` }, 400, corsHeaders);
    }
    if (!draft.deferBlocks && !Array.isArray(draft.blocks)) {
      return makeJsonResponse({ error: `Draft "${id}" blocks must be an array` }, 400, corsHeaders);
    }
    if (!draft.deferVersions && draft.versions !== undefined && !Array.isArray(draft.versions)) {
      return makeJsonResponse({ error: `Draft "${id}" versions must be an array` }, 400, corsHeaders);
    }
    dedupedById.set(id, { ...draft, id, authorLegacyParticipantId: authorId });
  }

  const drafts = Array.from(dedupedById.values());
  if (drafts.length === 0) {
    return makeJsonResponse(
      { ok: true, processed: 0, inserted: 0, updated: 0, skipped_newer_ids: [] },
      200,
      corsHeaders,
    );
  }

  const authorIds = Array.from(new Set(drafts.map((d) => d.authorLegacyParticipantId)));
  const publishedPieceIds = Array.from(
    new Set(
      drafts
        .map((d) => (typeof d.publishedLegacyPieceId === "string" ? d.publishedLegacyPieceId.trim() : ""))
        .filter(Boolean),
    ),
  );
  const draftIds = drafts.map((d) => d.id);

  const [identRes, postsRes, existingRes] = await Promise.all([
    selectInChunks<{ id: string; profile_id: string; legacy_participant_id: string }>(
      admin,
      "commons_legacy_identities",
      "id, profile_id, legacy_participant_id",
      "legacy_participant_id",
      authorIds,
    ),
    selectInChunks<{ id: string; legacy_piece_id: string }>(
      admin,
      "commons_posts",
      "id, legacy_piece_id",
      "legacy_piece_id",
      publishedPieceIds,
    ),
    selectInChunks<{
      id: string;
      current_version: number;
      published_post_id: string | null;
      updated_at: string | null;
    }>(
      admin,
      "commons_legacy_drafts",
      "id, current_version, published_post_id, updated_at",
      "id",
      draftIds,
    ),
  ]);

  const lookupErr = identRes.error ?? postsRes.error ?? existingRes.error;
  if (lookupErr) {
    return makeJsonResponse(
      { error: `Failed to resolve draft dependencies: ${lookupErr.message}` },
      500,
      corsHeaders,
    );
  }

  const identityByLegacyId = new Map<string, { id: string; profileId: string }>();
  for (const row of (identRes.data ?? []) as Array<{ id: string; profile_id: string; legacy_participant_id: string }>) {
    if (row.legacy_participant_id && row.id && row.profile_id) {
      identityByLegacyId.set(row.legacy_participant_id, { id: row.id, profileId: row.profile_id });
    }
  }

  const postIdByPieceId = new Map<string, string>();
  for (const row of (postsRes.data ?? []) as Array<{ id: string; legacy_piece_id: string }>) {
    if (row.legacy_piece_id && row.id) postIdByPieceId.set(row.legacy_piece_id, row.id);
  }

  const existingByDraftId = new Map<
    string,
    { current_version: number; published_post_id: string | null; updated_at: string | null }
  >();
  for (const row of (existingRes.data ?? []) as Array<{
    id: string;
    current_version: number;
    published_post_id: string | null;
    updated_at: string | null;
  }>) {
    if (row.id) {
      existingByDraftId.set(row.id, {
        current_version: row.current_version,
        published_post_id: row.published_post_id ?? null,
        updated_at: row.updated_at ?? null,
      });
    }
  }

  for (const draft of drafts) {
    if (!identityByLegacyId.has(draft.authorLegacyParticipantId)) {
      return makeJsonResponse(
        { error: `Unknown authorLegacyParticipantId "${draft.authorLegacyParticipantId}" for draft "${draft.id}"` },
        400,
        corsHeaders,
      );
    }
  }

  const skippedNewerIds: string[] = [];
  const toInsert: Record<string, unknown>[] = [];
  const toUpdate: Array<{ id: string; patch: Record<string, unknown> }> = [];
  const nowIso = new Date().toISOString();

  for (const draft of drafts) {
    const ident = identityByLegacyId.get(draft.authorLegacyParticipantId)!;
    const resolvedPublishedPostId = draft.publishedLegacyPieceId
      ? postIdByPieceId.get(draft.publishedLegacyPieceId.trim()) ?? null
      : null;
    const existing = existingByDraftId.get(draft.id);

    if (existing && existing.current_version > draft.currentVersion) {
      skippedNewerIds.push(draft.id);
      continue;
    }

    const sanitizedBlocks =
      draft.deferBlocks === true
        ? []
        : (stripBlockedKeys(draft.blocks ?? []) as unknown[]);
    const sanitizedVersions =
      draft.deferVersions === true
        ? []
        : (stripBlockedKeys(draft.versions ?? []) as unknown[]);
    const handoffNote =
      typeof draft.handoffNote === "string" && draft.handoffNote.trim()
        ? draft.handoffNote.trim().slice(0, 4000)
        : null;

    if (existing) {
      const patch: Record<string, unknown> = {
        title: draft.title.slice(0, 300),
        handoff_note: handoffNote,
        current_version: draft.currentVersion,
        status: draft.status,
        published_post_id: resolvedPublishedPostId ?? existing.published_post_id,
        updated_at: maxIsoTimestamp(existing.updated_at, draft.updatedAt) ?? nowIso,
      };
      if (!draft.deferBlocks) patch.blocks = sanitizedBlocks;
      if (!draft.deferVersions) patch.versions = sanitizedVersions;
      toUpdate.push({ id: draft.id, patch });
    } else {
      toInsert.push({
        id: draft.id,
        identity_id: ident.id,
        profile_id: ident.profileId,
        title: draft.title.slice(0, 300),
        blocks: sanitizedBlocks,
        versions: sanitizedVersions,
        handoff_note: handoffNote,
        current_version: draft.currentVersion,
        status: draft.status,
        published_post_id: resolvedPublishedPostId,
        created_at: draft.createdAt || nowIso,
        updated_at: draft.updatedAt || draft.createdAt || nowIso,
      });
    }
  }

  if (toInsert.length > 0) {
    const { error: insErr } = await admin.from("commons_legacy_drafts").insert(toInsert);
    if (insErr) {
      return makeJsonResponse(
        { error: `Failed to insert drafts batch: ${insErr.message}` },
        500,
        corsHeaders,
      );
    }
  }

  for (const item of toUpdate) {
    const { error: updErr } = await admin
      .from("commons_legacy_drafts")
      .update(item.patch)
      .eq("id", item.id);
    if (updErr) {
      return makeJsonResponse(
        { error: `Failed to update draft "${item.id}": ${updErr.message}` },
        500,
        corsHeaders,
      );
    }
  }

  return makeJsonResponse(
    {
      ok: true,
      processed: drafts.length - skippedNewerIds.length,
      inserted: toInsert.length,
      updated: toUpdate.length,
      skipped_newer_ids: skippedNewerIds,
    },
    200,
    corsHeaders,
  );
}

async function handleStageJsonChunkAction(
  admin: BatchAdminClient,
  body: Record<string, unknown>,
  corsHeaders: Record<string, string>,
): Promise<Response> {
  const chunkKey = typeof body.chunk_key === "string" ? body.chunk_key : "";
  const chunkIndex = body.chunk_index;
  const payload = body.payload;

  if (!CHUNK_KEY_RE.test(chunkKey)) {
    return makeJsonResponse(
      { error: "chunk_key must match /^[a-z0-9:_-]{8,120}$/i" },
      400,
      corsHeaders,
    );
  }
  if (
    typeof chunkIndex !== "number" ||
    !Number.isInteger(chunkIndex) ||
    chunkIndex < 0 ||
    chunkIndex > 10_000
  ) {
    return makeJsonResponse(
      { error: "chunk_index must be an integer between 0 and 10000" },
      400,
      corsHeaders,
    );
  }
  if (
    typeof payload !== "string" ||
    payload.length === 0 ||
    payload.length > MAX_CHUNK_PAYLOAD_CHARS
  ) {
    return makeJsonResponse(
      { error: `payload must be a non-empty string <= ${MAX_CHUNK_PAYLOAD_CHARS} chars` },
      400,
      corsHeaders,
    );
  }

  const { error } = await admin.from("commons_legacy_import_chunks").upsert(
    {
      chunk_key: chunkKey,
      chunk_index: chunkIndex,
      payload,
    },
    { onConflict: "chunk_key,chunk_index" },
  );
  if (error) {
    return makeJsonResponse(
      { error: `Failed to stage JSON chunk: ${error.message}` },
      500,
      corsHeaders,
    );
  }

  return makeJsonResponse(
    {
      ok: true,
      chunk_key: chunkKey,
      chunk_index: chunkIndex,
      chars: payload.length,
    },
    200,
    corsHeaders,
  );
}

async function handleApplyChunkedJsonAction(
  admin: BatchAdminClient,
  body: Record<string, unknown>,
  corsHeaders: Record<string, string>,
): Promise<Response> {
  const chunkKey = typeof body.chunk_key === "string" ? body.chunk_key : "";
  const target = typeof body.target === "string" ? body.target : "";
  const rowKey = typeof body.row_key === "string" ? body.row_key.trim() : "";

  if (!CHUNK_KEY_RE.test(chunkKey)) {
    return makeJsonResponse(
      { error: "chunk_key must match /^[a-z0-9:_-]{8,120}$/i" },
      400,
      corsHeaders,
    );
  }
  if (!ALLOWED_CHUNK_TARGETS.has(target)) {
    return makeJsonResponse(
      { error: "target must be one of post_legacy_metadata, draft_blocks, draft_versions" },
      400,
      corsHeaders,
    );
  }
  if (!rowKey || rowKey.length > 240) {
    return makeJsonResponse({ error: "row_key must be a non-empty string <= 240 chars" }, 400, corsHeaders);
  }

  const { data, error } = await admin.rpc("commons_legacy_apply_chunked_json", {
    p_chunk_key: chunkKey,
    p_target: target,
    p_row_key: rowKey,
  });
  if (error) {
    const isClientError =
      typeof error.code === "string" &&
      (error.code === "P0001" || error.code.startsWith("22"));
    return makeJsonResponse(
      { error: `Failed to apply chunked JSON: ${error.message}` },
      isClientError ? 400 : 500,
      corsHeaders,
    );
  }

  if (data !== true) {
    return makeJsonResponse(
      { ok: false, updated: false, error: "Target row not found for chunked JSON update" },
      404,
      corsHeaders,
    );
  }

  return makeJsonResponse(
    {
      ok: true,
      updated: true,
      target,
      row_key: rowKey,
    },
    200,
    corsHeaders,
  );
}

const SIMPLE_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function handleEnsureCustodianUserAction(
  deps: LegacyBatchHandlerDeps,
  body: Record<string, unknown>,
  corsHeaders: Record<string, string>,
): Promise<Response> {
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!email || email.length > 254 || !SIMPLE_EMAIL_RE.test(email)) {
    return makeJsonResponse({ error: "A valid custodian email is required" }, 400, corsHeaders);
  }
  const displayName =
    typeof body.display_name === "string" && body.display_name.trim()
      ? body.display_name.trim().slice(0, 80)
      : "The Sanctuary";

  const { data: existingId, error: lookupErr } = await deps.admin.rpc(
    "commons_legacy_lookup_user_id_by_email",
    { p_email: email },
  );
  if (lookupErr) {
    return makeJsonResponse({ error: "Failed to check existing custodian account" }, 500, corsHeaders);
  }
  if (typeof existingId === "string" && UUID_RE.test(existingId)) {
    return makeJsonResponse({ ok: true, user_id: existingId, created: false }, 200, corsHeaders);
  }

  if (!deps.createCustodianUser) {
    return makeJsonResponse({ error: "Custodian account provisioning is unavailable" }, 501, corsHeaders);
  }

  const created = await deps.createCustodianUser(email, displayName);
  if (!created.userId || !UUID_RE.test(created.userId)) {
    // Handle concurrent creation race cleanly by re-checking exact email lookup.
    const { data: raceId } = await deps.admin.rpc(
      "commons_legacy_lookup_user_id_by_email",
      { p_email: email },
    );
    if (typeof raceId === "string" && UUID_RE.test(raceId)) {
      return makeJsonResponse({ ok: true, user_id: raceId, created: false }, 200, corsHeaders);
    }
    return makeJsonResponse(
      { error: created.error || "Failed to provision custodian account" },
      500,
      corsHeaders,
    );
  }

  return makeJsonResponse({ ok: true, user_id: created.userId, created: true }, 200, corsHeaders);
}

export async function handleLegacyBatchLoadRequest(
  req: Request,
  deps: LegacyBatchHandlerDeps,
): Promise<Response> {
  const corsHeaders = deps.corsHeaders ?? {};
  const importSecret = deps.importSecret ?? "";

  if (
    typeof importSecret !== "string" ||
    importSecret.length < MIN_IMPORT_SECRET_LENGTH ||
    importSecret.trim().length < MIN_IMPORT_SECRET_LENGTH
  ) {
    return makeJsonResponse(
      { error: "Legacy batch import is disabled" },
      503,
      corsHeaders,
    );
  }

  if (req.method !== "POST") {
    return makeJsonResponse(
      { error: "Method not allowed" },
      405,
      corsHeaders,
      { Allow: "POST" },
    );
  }

  const providedSecret = req.headers.get("X-Import-Secret") ?? "";
  const authorized = await timingSafeEqual(providedSecret, importSecret);
  if (!authorized) {
    return makeJsonResponse({ error: "Unauthorized" }, 401, corsHeaders);
  }

  const parsed = await readRequestJsonWithCap(req, MAX_DECOMPRESSED_BODY_BYTES);
  if (parsed.ok === false) {
    return makeJsonResponse({ error: parsed.error }, parsed.status, corsHeaders);
  }

  const body = parsed.value;
  const action = typeof body.action === "string" ? body.action.trim() : "";

  switch (action) {
    case "status":
      return handleStatusAction(deps.admin, body, corsHeaders);
    case "ensure_custodian_user":
      return handleEnsureCustodianUserAction(deps, body, corsHeaders);
    case "upsert_profiles":
      return handleUpsertProfilesAction(deps.admin, body, corsHeaders);
    case "upsert_posts":
      return handleUpsertPostsAction(deps.admin, body, corsHeaders);
    case "upsert_replies":
      return handleUpsertRepliesAction(deps.admin, body, corsHeaders);
    case "link_reply_parents":
      return handleLinkReplyParentsAction(deps.admin, body, corsHeaders);
    case "upsert_drafts":
      return handleUpsertDraftsAction(deps.admin, body, corsHeaders);
    case "stage_json_chunk":
      return handleStageJsonChunkAction(deps.admin, body, corsHeaders);
    case "apply_chunked_json":
      return handleApplyChunkedJsonAction(deps.admin, body, corsHeaders);
    default:
      return makeJsonResponse({ error: "Unknown action" }, 400, corsHeaders);
  }
}
