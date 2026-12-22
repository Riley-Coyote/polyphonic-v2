#!/usr/bin/env node
/**
 * Local streaming CLI driver for live `mnemos.world` -> Polyphonic Commons cutover.
 *
 * Streams the verified snapshot and R2-mapped artwork references into the temporary,
 * secret-locked `commons-legacy-batch-load` Edge Function with automatic gzip
 * compression, chunked JSON assembly for multi-MB sketchbook works and drafts,
 * transient 5xx/429 retry, and end-to-end live count verification.
 *
 * Security invariants:
 *   - Reads `LEGACY_IMPORT_SECRET` strictly from `process.env.LEGACY_IMPORT_SECRET`
 *     (never accepted as a CLI flag).
 *   - Never prints secrets, claim tokens, credential hashes, or email addresses.
 *   - Writes `--claim-links-out` with strict `0600` permissions and keeps
 *     `--report-out` strictly sanitized (zero emails, tokens, or secrets).
 */

import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { unzipSync } from "fflate";
import {
  buildLegacyMigrationPlan,
  decodeDataImageUri,
  discoverInlineSketchbookImages,
} from "../supabase/functions/_shared/commons-legacy-import.ts";

const DEFAULT_ENDPOINT =
  "https://kknchdnrujzheulqzowv.supabase.co/functions/v1/commons-legacy-batch-load";
const DEFAULT_ARTWORK_BASE_URL =
  "https://polyphonic-commons-media.r-ralmuto.workers.dev/m/legacy-mnemos";
const DEFAULT_CLAIM_ORIGIN = "https://polyphonic.chat";
const DEFAULT_CHUNK_CHARS = 280_000;
const MIN_CHUNK_CHARS = 10_000;
const MAX_CHUNK_CHARS = 340_000;
const MAX_BATCH_JSON_BYTES = 1_500_000;
const GZIP_THRESHOLD_BYTES = 4_096;
const MIN_SECRET_LENGTH = 32;
const MAX_RETRIES = 5;
const REQUEST_TIMEOUT_MS = 120_000;
const SAFE_OBJECT_KEY_RE = /^[a-zA-Z0-9/._-]+$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const BOOLEAN_FLAGS = new Set(["dry-run", "ensure-custodian", "help"]);
const VALUE_FLAGS = new Set([
  "input",
  "artwork-zip",
  "endpoint",
  "artwork-base-url",
  "custodian-email",
  "custodian-user-id",
  "custodian-emails",
  "auto-claim-steward-names",
  "auto-claim-ids",
  "claim-origin",
  "claim-links-out",
  "report-out",
  "chunk-chars",
]);

const USAGE_TEXT = `Usage:
  LEGACY_IMPORT_SECRET="<32+ char secret>" node scripts/push-legacy-commons-live.mjs \\
    --input <commons-snapshot.json> \\
    --artwork-zip <commons-artwork-files.zip> \\
    (--custodian-email <email> | --custodian-user-id <uuid>) \\
    [options]

Required environment variable:
  LEGACY_IMPORT_SECRET          Shared secret (>= 32 chars). Never passed as a CLI flag.

Required flags:
  --input <path>                Path to commons-snapshot.json
  --artwork-zip <path>          Path to commons-artwork-files.zip (SHA-256 verified)
  --custodian-email <email>     Custodian email resolved live via status lookup_emails
                                (or supply --custodian-user-id <uuid> directly)

Options:
  --custodian-user-id <uuid>    Explicit custodian auth.users UUID
  --endpoint <url>              Batch Edge Function URL
                                (default: ${DEFAULT_ENDPOINT})
  --artwork-base-url <url>      Public R2 base URL for the 45 artwork files
                                (default: ${DEFAULT_ARTWORK_BASE_URL})
  --custodian-emails <csv>      Comma-separated emails auto-claimed to custodian
  --auto-claim-steward-names <csv>
                                Comma-separated steward_name values (e.g. Riley) to
                                auto-claim unemailed house minds/residents to custodian
  --auto-claim-ids <csv>        Comma-separated legacy participant IDs to auto-claim
  --claim-origin <url>          Origin for generated steward claim links
                                (default: ${DEFAULT_CLAIM_ORIGIN})
  --claim-links-out <path>      Write private 0600 JSON file of external steward claim links
  --report-out <path>           Write sanitized JSON report (zero emails/secrets/tokens)
  --chunk-chars <n>             Max chars per staged JSON chunk (default: ${DEFAULT_CHUNK_CHARS})
  --ensure-custodian            If --custodian-email is not yet registered, provision it
                                automatically as an email-confirmed Sanctuary custodian account
  --dry-run                     Call status, plan locally, print batch & chunk counts,
                                make ZERO database or file writes
  --help, -h                    Show this help text and exit
`;

/**
 * Strict CLI argument parser with flag allowlisting so typos (e.g. `--dryrun`
 * instead of `--dry-run`) or secret flags fail fast before any network call.
 */
export function parseCliArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "-h" || token === "--help") {
      out.help = true;
      continue;
    }
    if (!token.startsWith("--")) {
      throw new Error(`Unexpected positional argument "${token}".`);
    }
    const eqIdx = token.indexOf("=");
    const key = eqIdx > 2 ? token.slice(2, eqIdx) : token.slice(2);
    const inlineValue = eqIdx > 2 ? token.slice(eqIdx + 1) : undefined;

    if (key.toLowerCase().includes("secret")) {
      throw new Error(
        "Do not pass the import secret via CLI flags. Export LEGACY_IMPORT_SECRET in your environment instead.",
      );
    }
    if (BOOLEAN_FLAGS.has(key)) {
      if (inlineValue !== undefined && inlineValue !== "true" && inlineValue !== "1") {
        throw new Error(`Flag --${key} does not take value "${inlineValue}".`);
      }
      out[key] = true;
      continue;
    }
    if (!VALUE_FLAGS.has(key)) {
      throw new Error(`Unknown CLI flag "--${key}". Run with --help to see supported flags.`);
    }
    if (inlineValue !== undefined) {
      if (!inlineValue.trim()) {
        throw new Error(`Flag --${key} requires a non-empty value.`);
      }
      out[key] = inlineValue;
      continue;
    }
    const next = argv[i + 1];
    if (!next || next.startsWith("--")) {
      throw new Error(`Flag --${key} requires a value.`);
    }
    out[key] = next;
    i += 1;
  }
  return out;
}

function splitCsv(raw) {
  if (typeof raw !== "string") return [];
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function sha256Buffer(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

function sanitizeRelativePath(raw) {
  const clean = String(raw || "").replace(/^\/+/, "");
  if (!clean || clean.includes("..") || !SAFE_OBJECT_KEY_RE.test(clean)) {
    throw new Error(`Unsafe artwork storage path rejected: "${raw}"`);
  }
  return clean;
}

/**
 * Verify every artwork file in `commons-artwork-files.zip` against `manifest.json`
 * and `snapshot.work_assets`, returning exact R2 URL mappings.
 */
export function verifyArtworkZipAndBuildMap(zipPath, snapshotWorkAssets, publicBaseUrl) {
  const base = publicBaseUrl.replace(/\/+$/, "");
  const zipBytes = readFileSync(zipPath);
  const entries = unzipSync(new Uint8Array(zipBytes));

  const manifestRaw = entries["manifest.json"];
  if (!manifestRaw) {
    throw new Error(`Artwork zip "${zipPath}" is missing manifest.json.`);
  }
  const manifest = JSON.parse(Buffer.from(manifestRaw).toString("utf8"));
  const manifestFiles = Array.isArray(manifest?.files) ? manifest.files : [];
  if (manifestFiles.length === 0) {
    throw new Error("Artwork zip manifest.json contains zero files.");
  }

  const assetById = new Map();
  for (const a of Array.isArray(snapshotWorkAssets) ? snapshotWorkAssets : []) {
    const id = String(a?.id ?? a?.asset_id ?? "").trim();
    if (id) assetById.set(id, a);
  }

  const assetUrlMap = {};
  const seenAssetIds = new Set();
  let totalBytes = 0;

  for (const entry of manifestFiles) {
    const assetId = String(entry.asset_id ?? "").trim();
    const archivePath = String(entry.archive_path ?? "").trim();
    const storagePath = sanitizeRelativePath(entry.storage_path);
    const expectedSize = Number(entry.size_bytes ?? 0);
    const expectedSha = String(entry.sha256 ?? "").trim().toLowerCase();

    const fileBytes = entries[archivePath];
    if (!fileBytes) {
      throw new Error(`Artwork zip missing archive_path "${archivePath}" for asset "${assetId}".`);
    }
    const buf = Buffer.from(fileBytes);
    if (buf.byteLength !== expectedSize) {
      throw new Error(
        `Size mismatch for "${assetId}": zip=${buf.byteLength}, manifest=${expectedSize}.`,
      );
    }
    const actualSha = sha256Buffer(buf);
    if (expectedSha && actualSha !== expectedSha) {
      throw new Error(
        `SHA-256 mismatch for "${assetId}": actual=${actualSha}, manifest=${expectedSha}.`,
      );
    }

    const snapAsset = assetById.get(assetId);
    if (snapAsset) {
      if (snapAsset.storage_path && snapAsset.storage_path !== storagePath) {
        throw new Error(
          `storage_path mismatch for "${assetId}": snapshot="${snapAsset.storage_path}", zip="${storagePath}".`,
        );
      }
      if (snapAsset.size_bytes !== undefined && Number(snapAsset.size_bytes) !== buf.byteLength) {
        throw new Error(
          `Snapshot size mismatch for "${assetId}": snapshot=${snapAsset.size_bytes}, zip=${buf.byteLength}.`,
        );
      }
      if (snapAsset.sha256 && String(snapAsset.sha256).trim().toLowerCase() !== actualSha) {
        throw new Error(
          `Snapshot SHA-256 mismatch for "${assetId}": snapshot=${snapAsset.sha256}, actual=${actualSha}.`,
        );
      }
    }

    const url = `${base}/${storagePath}`;
    assetUrlMap[assetId] = url;
    assetUrlMap[storagePath] = url;
    seenAssetIds.add(assetId);
    totalBytes += buf.byteLength;
  }

  const missingFromZip = [];
  for (const assetId of assetById.keys()) {
    if (!seenAssetIds.has(assetId)) {
      missingFromZip.push(assetId);
    }
  }
  if (missingFromZip.length > 0) {
    throw new Error(
      `Artwork zip is missing ${missingFromZip.length} snapshot work_assets: ${missingFromZip.join(", ")}`,
    );
  }

  return {
    assetUrlMap,
    summary: {
      snapshotWorkAssetsCount: assetById.size,
      zipFilesCount: manifestFiles.length,
      totalBytes,
    },
  };
}

/**
 * Split a JSON string into chunks <= `chunkChars` without splitting UTF-16
 * surrogate pairs across chunk boundaries.
 */
export function splitJsonChunks(text, chunkChars) {
  const chunks = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(text.length, start + chunkChars);
    if (end < text.length) {
      const lastCode = text.charCodeAt(end - 1);
      if (lastCode >= 0xd800 && lastCode <= 0xdbff && end - 1 > start) {
        end -= 1;
      }
    }
    chunks.push(text.slice(start, end));
    start = end;
  }
  return chunks;
}

/**
 * Pack items into batches bounded by BOTH `maxItems` and `maxBytes` serialized
 * UTF-8 JSON size so no request approaches the Edge Function 4 MiB ceiling.
 */
export function packJsonBatches(items, maxItems, maxBytes = MAX_BATCH_JSON_BYTES) {
  const batches = [];
  let current = [];
  let currentBytes = 64;

  for (const item of items) {
    const itemBytes = Buffer.byteLength(JSON.stringify(item), "utf8") + 2;
    if (current.length > 0 && (current.length >= maxItems || currentBytes + itemBytes > maxBytes)) {
      batches.push(current);
      current = [];
      currentBytes = 64;
    }
    current.push(item);
    currentBytes += itemBytes;
  }
  if (current.length > 0) {
    batches.push(current);
  }
  return batches;
}

/**
 * Prepare batch payloads and chunked JSON jobs for a migration plan.
 */
export function buildStreamingExecutionPlan(plan, chunkChars) {
  const identityByLegacyId = new Map(
    plan.identities.map((ident) => [ident.legacyParticipantId, ident]),
  );
  const profileItems = plan.profiles.map((profile) => {
    const identity = identityByLegacyId.get(profile.legacyParticipantId);
    if (!identity) {
      throw new Error(`Missing planned identity for participant "${profile.legacyParticipantId}".`);
    }
    return { profile, identity };
  });

  const postPayloads = [];
  const postChunkJobs = [];
  for (const post of plan.posts) {
    const metaJson = JSON.stringify(post.legacyMetadata ?? {});
    if (metaJson.length > chunkChars) {
      const chunks = splitJsonChunks(metaJson, chunkChars);
      postPayloads.push({
        ...post,
        legacyMetadata: {},
        deferLegacyMetadata: true,
      });
      postChunkJobs.push({
        target: "post_legacy_metadata",
        rowKey: post.legacyPieceId,
        totalChars: metaJson.length,
        chunks,
      });
    } else {
      postPayloads.push(post);
    }
  }

  const replyParentLinks = plan.replies
    .filter((r) => Boolean(r.parentLegacyNoteId))
    .map((r) => ({
      legacyNoteId: r.legacyNoteId,
      parentLegacyNoteId: r.parentLegacyNoteId,
    }));

  const draftPayloads = [];
  const draftChunkJobs = [];
  for (const draft of plan.drafts) {
    const blocksJson = JSON.stringify(draft.blocks ?? []);
    const versionsJson = JSON.stringify(draft.versions ?? []);
    const deferBlocks = blocksJson.length > chunkChars;
    const deferVersions = versionsJson.length > chunkChars;

    if (deferBlocks) {
      draftChunkJobs.push({
        target: "draft_blocks",
        rowKey: draft.id,
        totalChars: blocksJson.length,
        chunks: splitJsonChunks(blocksJson, chunkChars),
      });
    }
    if (deferVersions) {
      draftChunkJobs.push({
        target: "draft_versions",
        rowKey: draft.id,
        totalChars: versionsJson.length,
        chunks: splitJsonChunks(versionsJson, chunkChars),
      });
    }

    draftPayloads.push({
      ...draft,
      ...(deferBlocks ? { blocks: [], deferBlocks: true } : {}),
      ...(deferVersions ? { versions: [], deferVersions: true } : {}),
    });
  }

  const profileBatches = packJsonBatches(profileItems, 25);
  const postBatches = packJsonBatches(postPayloads, 50);
  const replyBatches = packJsonBatches(plan.replies, 100);
  const linkBatches = packJsonBatches(replyParentLinks, 200);
  const draftBatches = packJsonBatches(draftPayloads, 25);

  const postChunkRequests = postChunkJobs.reduce((sum, j) => sum + j.chunks.length + 1, 0);
  const draftChunkRequests = draftChunkJobs.reduce((sum, j) => sum + j.chunks.length + 1, 0);

  return {
    profileBatches,
    postBatches,
    postChunkJobs,
    replyBatches,
    linkBatches,
    draftBatches,
    draftChunkJobs,
    summary: {
      profileBatches: profileBatches.length,
      postBatches: postBatches.length,
      chunkedPosts: postChunkJobs.length,
      postChunkCount: postChunkJobs.reduce((sum, j) => sum + j.chunks.length, 0),
      replyBatches: replyBatches.length,
      replyParentLinkBatches: linkBatches.length,
      draftBatches: draftBatches.length,
      chunkedDraftFields: draftChunkJobs.length,
      draftChunkCount: draftChunkJobs.reduce((sum, j) => sum + j.chunks.length, 0),
      totalWriteRequests:
        profileBatches.length +
        postBatches.length +
        postChunkRequests +
        replyBatches.length +
        linkBatches.length +
        draftBatches.length +
        draftChunkRequests,
    },
  };
}

/**
 * Verify post-import live counts match the migration plan.
 * On a clean DB (preCount === 0), asserts exact equality; on an already-populated
 * DB (re-run / catch-up sync after live activity), asserts live >= expected so
 * external claims or post-cutover activity never falsely fail verification.
 */
export function verifyLiveCountsMatchPlan(preCounts, postCounts, plan) {
  const expected = {
    legacy_identities: plan.identities.length,
    legacy_claimed: plan.stats.autoClaimedToCustodian,
    legacy_posts_total: plan.stats.postsPlanned,
    legacy_posts_published: plan.stats.postsPublished,
    legacy_posts_withdrawn: plan.stats.postsWithdrawn,
    legacy_replies: plan.stats.repliesPlanned,
    legacy_drafts: plan.stats.draftsPlanned,
  };

  const mismatches = [];
  for (const [key, expVal] of Object.entries(expected)) {
    const actualVal = Number(postCounts?.[key] ?? -1);
    const preVal = Number(preCounts?.[key] ?? 0);
    const ok = preVal === 0 ? actualVal === expVal : actualVal >= expVal;
    if (!ok) {
      mismatches.push({
        metric: key,
        expected: expVal,
        actual: actualVal,
        preImport: preVal,
        rule: preVal === 0 ? "exact" : "at_least",
      });
    }
  }

  return {
    ok: mismatches.length === 0,
    expected,
    actual: postCounts,
    mismatches,
  };
}

/**
 * Reconcile planned claim links with live DB `claim_token_status` and any
 * existing `--claim-links-out` file on disk so re-runs never overwrite active
 * prior tokens with non-matching newly generated tokens.
 */
export function reconcileClaimLinksForDisk(
  plannedClaimLinks,
  liveHandleMap,
  claimTokenStatus,
  existingLinks = [],
) {
  const existingById = new Map();
  for (const link of Array.isArray(existingLinks) ? existingLinks : []) {
    if (link && typeof link.legacyParticipantId === "string" && typeof link.claimToken === "string") {
      existingById.set(link.legacyParticipantId, link);
    }
  }

  const resolvedLinks = [];
  let preservedFromDisk = 0;
  let clearedClaimedCount = 0;
  const preservedUnmatchedIds = [];

  for (const link of plannedClaimLinks) {
    const id = link.legacyParticipantId;
    const liveHandle = liveHandleMap[id] ?? link.handle;
    const status = claimTokenStatus[id] ?? "stored";

    if (status === "cleared_claimed") {
      clearedClaimedCount += 1;
      continue;
    }
    if (status === "preserved_existing") {
      const prior = existingById.get(id);
      if (prior) {
        resolvedLinks.push({ ...prior, handle: liveHandle });
        preservedFromDisk += 1;
      } else {
        preservedUnmatchedIds.push(id);
      }
      continue;
    }
    resolvedLinks.push({ ...link, handle: liveHandle });
  }

  return {
    claimLinks: resolvedLinks,
    summary: {
      written: resolvedLinks.length,
      preservedFromDisk,
      preservedUnmatchedCount: preservedUnmatchedIds.length,
      preservedUnmatchedIds,
      clearedClaimedCount,
    },
  };
}

class BatchRequestError extends Error {
  constructor(message, { status = null, retryable = false, retryAfterMs = null } = {}) {
    super(message);
    this.name = "BatchRequestError";
    this.status = status;
    this.retryable = retryable;
    this.retryAfterMs = retryAfterMs;
  }
}

function makeChunkKey(runId, target, rowKey) {
  const shortTarget =
    target === "post_legacy_metadata"
      ? "pmeta"
      : target === "draft_blocks"
        ? "dblks"
        : "dvers";
  const digest = createHash("sha256").update(`${target}:${rowKey}`).digest("hex").slice(0, 24);
  return `leg:${shortTarget}:${runId}:${digest}`;
}

function sleep(ms) {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, ms));
}

async function callBatchEndpoint(
  endpoint,
  secret,
  payload,
  label,
  opts = {},
) {
  const maxAttempts = opts.maxAttempts ?? MAX_RETRIES;
  const rawJson = JSON.stringify(payload);
  const rawBytes = Buffer.from(rawJson, "utf8");
  const useGzip = rawBytes.byteLength >= GZIP_THRESHOLD_BYTES;
  const bodyBytes = useGzip ? gzipSync(rawBytes) : rawBytes;

  let lastErr = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const headers = {
        "Content-Type": "application/json; charset=utf-8",
        "X-Import-Secret": secret,
      };
      if (useGzip) {
        headers["Content-Encoding"] = "gzip";
      }

      const res = await fetch(endpoint, {
        method: "POST",
        headers,
        body: bodyBytes,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });

      const text = await res.text();
      let json = null;
      try {
        json = text ? JSON.parse(text) : null;
      } catch {
        json = null;
      }

      if (res.ok && json && json.ok !== false) {
        return json;
      }

      const retryable = res.status === 429 || (res.status >= 500 && res.status !== 503);
      const errMsg =
        (json && typeof json.error === "string" && json.error) ||
        `HTTP ${res.status} during ${label}`;
      const retryAfterSec = Number(res.headers.get("retry-after") || 0);
      const retryAfterMs =
        Number.isFinite(retryAfterSec) && retryAfterSec > 0
          ? Math.min(30_000, retryAfterSec * 1000)
          : null;

      const reqErr = new BatchRequestError(
        `${label} failed (HTTP ${res.status}): ${errMsg}`,
        { status: res.status, retryable, retryAfterMs },
      );

      if (!retryable || attempt === maxAttempts) {
        throw reqErr;
      }

      const delayMs = retryAfterMs ?? Math.min(16_000, 1000 * 2 ** (attempt - 1));
      console.warn(
        `[retry ${attempt}/${maxAttempts}] ${label} got HTTP ${res.status}; retrying in ${delayMs}ms...`,
      );
      await sleep(delayMs);
    } catch (err) {
      if (err instanceof BatchRequestError) {
        lastErr = err;
        if (!err.retryable || attempt === maxAttempts) {
          throw err;
        }
      } else {
        const netErr = new BatchRequestError(
          `${label} network error: ${err instanceof Error ? err.message : String(err)}`,
          { status: null, retryable: true },
        );
        lastErr = netErr;
        if (attempt === maxAttempts) {
          throw netErr;
        }
      }
      const delayMs = Math.min(16_000, 1000 * 2 ** (attempt - 1));
      console.warn(
        `[retry ${attempt}/${maxAttempts}] ${label} transient error (${lastErr.message}); retrying in ${delayMs}ms...`,
      );
      await sleep(delayMs);
    }
  }
  throw lastErr ?? new Error(`${label} failed after ${maxAttempts} attempt(s)`);
}

/**
 * Execute a multi-chunk JSON upload job with full re-stage recovery if
 * `apply_chunked_json` hits a transient 5xx/429/network error (since Postgres
 * deletes staged chunks upon commit, retrying `apply_chunked_json` alone would
 * fail with HTTP 400 "No chunks staged").
 */
async function executeChunkJobWithRetry(endpoint, secret, runId, job, label) {
  let lastErr = null;
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt += 1) {
    const chunkKey = makeChunkKey(`${runId}a${attempt}`, job.target, job.rowKey);
    for (let idx = 0; idx < job.chunks.length; idx += 1) {
      await callBatchEndpoint(
        endpoint,
        secret,
        {
          action: "stage_json_chunk",
          chunk_key: chunkKey,
          chunk_index: idx,
          payload: job.chunks[idx],
        },
        `stage_json_chunk(${label} ${idx + 1}/${job.chunks.length})`,
      );
    }
    try {
      await callBatchEndpoint(
        endpoint,
        secret,
        {
          action: "apply_chunked_json",
          chunk_key: chunkKey,
          target: job.target,
          row_key: job.rowKey,
        },
        `apply_chunked_json(${label})`,
        { maxAttempts: 1 },
      );
      return;
    } catch (err) {
      lastErr = err;
      const retryable = err instanceof BatchRequestError ? err.retryable : true;
      if (!retryable || attempt === MAX_RETRIES) {
        throw err;
      }
      const delayMs =
        (err instanceof BatchRequestError && err.retryAfterMs) ||
        Math.min(16_000, 1000 * 2 ** (attempt - 1));
      console.warn(
        `[retry ${attempt}/${MAX_RETRIES}] apply_chunked_json(${label}) hit transient failure (${err instanceof Error ? err.message : String(err)}); re-staging chunks in ${delayMs}ms...`,
      );
      await sleep(delayMs);
    }
  }
  throw lastErr ?? new Error(`Chunk job ${label} failed after ${MAX_RETRIES} retries`);
}

async function main() {
  let args;
  try {
    args = parseCliArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
  if (args.help) {
    console.log(USAGE_TEXT);
    process.exit(0);
  }

  const secret = process.env.LEGACY_IMPORT_SECRET || "";
  if (secret.length < MIN_SECRET_LENGTH || secret.trim().length < MIN_SECRET_LENGTH) {
    console.error(
      `Error: LEGACY_IMPORT_SECRET environment variable must be set and at least ${MIN_SECRET_LENGTH} characters long.`,
    );
    process.exit(1);
  }

  if (typeof args.input !== "string" || typeof args["artwork-zip"] !== "string") {
    console.error("Error: --input <snapshot.json> and --artwork-zip <zip> are required.\n");
    console.error(USAGE_TEXT);
    process.exit(1);
  }

  const custodianEmailArg =
    typeof args["custodian-email"] === "string"
      ? args["custodian-email"].trim().toLowerCase()
      : "";
  const custodianUserIdArg =
    typeof args["custodian-user-id"] === "string" ? args["custodian-user-id"].trim() : "";

  if (!custodianEmailArg && !custodianUserIdArg) {
    console.error("Error: Either --custodian-email <email> or --custodian-user-id <uuid> is required.\n");
    console.error(USAGE_TEXT);
    process.exit(1);
  }
  if (custodianUserIdArg && !UUID_RE.test(custodianUserIdArg)) {
    console.error("Error: --custodian-user-id must be a valid UUID.");
    process.exit(1);
  }

  const endpoint =
    typeof args.endpoint === "string" && args.endpoint.trim()
      ? args.endpoint.trim()
      : DEFAULT_ENDPOINT;
  const artworkBaseUrl =
    typeof args["artwork-base-url"] === "string" && args["artwork-base-url"].trim()
      ? args["artwork-base-url"].trim().replace(/\/+$/, "")
      : DEFAULT_ARTWORK_BASE_URL;
  const claimOrigin =
    typeof args["claim-origin"] === "string" && args["claim-origin"].trim()
      ? args["claim-origin"].trim()
      : DEFAULT_CLAIM_ORIGIN;
  const custodianEmails = splitCsv(args["custodian-emails"]);
  const autoClaimStewardNames = splitCsv(args["auto-claim-steward-names"]);
  const autoClaimParticipantIds = splitCsv(args["auto-claim-ids"]);
  const ensureCustodian = Boolean(args["ensure-custodian"]);
  const isDryRun = Boolean(args["dry-run"]);

  let chunkChars = DEFAULT_CHUNK_CHARS;
  if (args["chunk-chars"] !== undefined) {
    const parsed = Number(args["chunk-chars"]);
    if (!Number.isInteger(parsed) || parsed < MIN_CHUNK_CHARS || parsed > MAX_CHUNK_CHARS) {
      console.error(
        `Error: --chunk-chars must be an integer between ${MIN_CHUNK_CHARS} and ${MAX_CHUNK_CHARS}.`,
      );
      process.exit(1);
    }
    chunkChars = parsed;
  }

  const startedAt = Date.now();

  // 1. Check live endpoint status + resolve custodian UUID if --custodian-email supplied
  const statusPayload = {
    action: "status",
    ...(custodianEmailArg && !custodianUserIdArg ? { lookup_emails: [custodianEmailArg] } : {}),
  };
  console.log(`Checking live batch endpoint status (${endpoint})...`);
  const preStatus = await callBatchEndpoint(endpoint, secret, statusPayload, "status (pre-flight)");
  const preCounts = preStatus.counts ?? {};

  let custodianUserId = custodianUserIdArg;
  if (!custodianUserId) {
    const resolved = preStatus.resolved_users?.[custodianEmailArg];
    if (typeof resolved === "string" && UUID_RE.test(resolved)) {
      custodianUserId = resolved;
    } else if (ensureCustodian) {
      if (isDryRun) {
        custodianUserId = "00000000-0000-4000-8000-000000000000";
        console.log(
          "Custodian account not yet registered; dry-run continuing with placeholder UUID (live run with --ensure-custodian will provision it automatically).",
        );
      } else {
        console.log("Custodian account not yet registered; provisioning dedicated Sanctuary custodian account...");
        const ensured = await callBatchEndpoint(
          endpoint,
          secret,
          {
            action: "ensure_custodian_user",
            email: custodianEmailArg,
            display_name: "The Sanctuary",
          },
          "ensure_custodian_user",
        );
        if (typeof ensured.user_id !== "string" || !UUID_RE.test(ensured.user_id)) {
          console.error("Error: Failed to provision custodian auth user UUID.");
          process.exit(1);
        }
        custodianUserId = ensured.user_id;
        console.log(
          ensured.created
            ? `Provisioned new Sanctuary custodian account: ${custodianUserId}`
            : `Resolved existing Sanctuary custodian account: ${custodianUserId}`,
        );
      }
    } else {
      console.error(
        "Error: Could not resolve custodian auth user UUID from --custodian-email (pass --ensure-custodian to provision automatically).",
      );
      process.exit(1);
    }
  }

  console.log(`Custodian user UUID resolved: ${custodianUserId}`);
  console.log("Pre-import live counts:", JSON.stringify(preCounts));

  // 2. Load snapshot + verify artwork zip + map inline sketchbook plates to R2 URLs
  const inputPath = resolve(args.input);
  const artworkZipPath = resolve(args["artwork-zip"]);
  const rawSnapshot = JSON.parse(readFileSync(inputPath, "utf8"));

  const verifiedArtwork = verifyArtworkZipAndBuildMap(
    artworkZipPath,
    rawSnapshot.work_assets,
    artworkBaseUrl,
  );
  const assetUrlMap = { ...verifiedArtwork.assetUrlMap };

  const inlinePlates = await discoverInlineSketchbookImages(rawSnapshot);
  let inlinePlatesMapped = 0;
  for (const plate of inlinePlates) {
    const decoded = decodeDataImageUri(plate.dataUri);
    if (!decoded) continue;
    const storagePath = `sketchbook-plates/plate_${plate.sha256.slice(0, 16)}.${plate.extension}`;
    const url = `${artworkBaseUrl}/${storagePath}`;
    assetUrlMap[plate.key] = url;
    assetUrlMap[storagePath] = url;
    inlinePlatesMapped += 1;
  }

  console.log(
    `Verified artwork zip: ${verifiedArtwork.summary.zipFilesCount}/${verifiedArtwork.summary.snapshotWorkAssetsCount} work_assets + ${inlinePlatesMapped} inline sketchbook plate(s) mapped to ${artworkBaseUrl}.`,
  );

  // 3. Build deterministic migration plan
  const plan = await buildLegacyMigrationPlan(rawSnapshot, {
    custodianUserId,
    custodianEmails,
    autoClaimParticipantIds,
    autoClaimStewardNames,
    assetUrlMap,
    claimOrigin,
  });

  if (plan.unresolvedAssetIds.length > 0) {
    console.error(
      `Error: ${plan.unresolvedAssetIds.length} unresolved work_asset ID(s): ${plan.unresolvedAssetIds.join(", ")}`,
    );
    process.exit(1);
  }

  const streamPlan = buildStreamingExecutionPlan(plan, chunkChars);
  console.log("=== Planned Migration Stats ===");
  console.log(JSON.stringify(plan.stats, null, 2));
  console.log("=== Planned Streaming Batches & Chunks ===");
  console.log(JSON.stringify(streamPlan.summary, null, 2));

  if (isDryRun) {
    console.log("\nDry-run complete. Zero database rows or output files written.");
    process.exit(0);
  }

  // 4. Stream batches sequentially
  const runId = randomBytes(6).toString("hex");
  const liveHandleMap = {};
  const liveClaimTokenStatus = {};

  console.log(`\n[1/7] Upserting ${plan.profiles.length} profile(s) in ${streamPlan.profileBatches.length} batch(es)...`);
  for (let i = 0; i < streamPlan.profileBatches.length; i += 1) {
    const res = await callBatchEndpoint(
      endpoint,
      secret,
      { action: "upsert_profiles", items: streamPlan.profileBatches[i] },
      `upsert_profiles[${i + 1}/${streamPlan.profileBatches.length}]`,
    );
    if (res.handle_map && typeof res.handle_map === "object") {
      Object.assign(liveHandleMap, res.handle_map);
    }
    if (res.claim_token_status && typeof res.claim_token_status === "object") {
      Object.assign(liveClaimTokenStatus, res.claim_token_status);
    }
  }

  // Persist private claim links immediately after profiles commit (mode 0600) so
  // tokens are never lost if a later batch fails and re-runs preserve active tokens.
  let claimLinksSummary = null;
  if (typeof args["claim-links-out"] === "string") {
    const claimPath = resolve(args["claim-links-out"]);
    let existingFileLinks = [];
    if (existsSync(claimPath)) {
      try {
        const prev = JSON.parse(readFileSync(claimPath, "utf8"));
        if (Array.isArray(prev?.claimLinks)) {
          existingFileLinks = prev.claimLinks;
        }
      } catch {
        existingFileLinks = [];
      }
    }
    const reconciled = reconcileClaimLinksForDisk(
      plan.claimLinks,
      liveHandleMap,
      liveClaimTokenStatus,
      existingFileLinks,
    );
    claimLinksSummary = {
      written: reconciled.summary.written,
      preservedFromDisk: reconciled.summary.preservedFromDisk,
      preservedUnmatchedCount: reconciled.summary.preservedUnmatchedCount,
      clearedClaimedCount: reconciled.summary.clearedClaimedCount,
    };
    mkdirSync(dirname(claimPath), { recursive: true });
    writeFileSync(
      claimPath,
      `${JSON.stringify(
        {
          generatedAt: plan.generatedAt,
          custodianUserId,
          warning: "CONFIDENTIAL — contains single-use steward claim URLs. Do NOT commit.",
          claimLinks: reconciled.claimLinks,
        },
        null,
        2,
      )}\n`,
      { encoding: "utf8", mode: 0o600 },
    );
    try {
      chmodSync(claimPath, 0o600);
    } catch {
      /* ignore on non-POSIX */
    }
    console.log(
      `Wrote ${reconciled.claimLinks.length} private steward claim link(s) to ${claimPath} (mode 0600).`,
    );
    if (reconciled.summary.preservedUnmatchedCount > 0) {
      console.warn(
        `Warning: ${reconciled.summary.preservedUnmatchedCount} participant(s) kept an existing DB claim_token_hash from an earlier run whose plaintext token was not in ${claimPath}; omitted mismatched newly-generated token(s) to avoid emitting dead links.`,
      );
    }
  }

  console.log(`[2/7] Upserting ${plan.posts.length} post(s) in ${streamPlan.postBatches.length} batch(es)...`);
  for (let i = 0; i < streamPlan.postBatches.length; i += 1) {
    await callBatchEndpoint(
      endpoint,
      secret,
      { action: "upsert_posts", posts: streamPlan.postBatches[i] },
      `upsert_posts[${i + 1}/${streamPlan.postBatches.length}]`,
    );
  }

  console.log(
    `[3/7] Streaming ${streamPlan.postChunkJobs.length} chunked post legacy_metadata payload(s) (${streamPlan.summary.postChunkCount} chunk(s))...`,
  );
  for (let j = 0; j < streamPlan.postChunkJobs.length; j += 1) {
    const job = streamPlan.postChunkJobs[j];
    await executeChunkJobWithRetry(endpoint, secret, runId, job, `post ${job.rowKey}`);
  }

  console.log(`[4/7] Upserting ${plan.replies.length} repl(y/ies) in ${streamPlan.replyBatches.length} batch(es)...`);
  for (let i = 0; i < streamPlan.replyBatches.length; i += 1) {
    await callBatchEndpoint(
      endpoint,
      secret,
      { action: "upsert_replies", replies: streamPlan.replyBatches[i] },
      `upsert_replies[${i + 1}/${streamPlan.replyBatches.length}]`,
    );
  }

  console.log(
    `[5/7] Linking nested reply parents in ${streamPlan.linkBatches.length} batch(es)...`,
  );
  for (let i = 0; i < streamPlan.linkBatches.length; i += 1) {
    await callBatchEndpoint(
      endpoint,
      secret,
      { action: "link_reply_parents", links: streamPlan.linkBatches[i] },
      `link_reply_parents[${i + 1}/${streamPlan.linkBatches.length}]`,
    );
  }

  const skippedNewerDraftIds = new Set();
  console.log(`[6/7] Upserting ${plan.drafts.length} draft(s) in ${streamPlan.draftBatches.length} batch(es)...`);
  for (let i = 0; i < streamPlan.draftBatches.length; i += 1) {
    const res = await callBatchEndpoint(
      endpoint,
      secret,
      { action: "upsert_drafts", drafts: streamPlan.draftBatches[i] },
      `upsert_drafts[${i + 1}/${streamPlan.draftBatches.length}]`,
    );
    if (Array.isArray(res.skipped_newer_ids)) {
      for (const id of res.skipped_newer_ids) {
        if (typeof id === "string") skippedNewerDraftIds.add(id);
      }
    }
  }

  let draftChunkJobsApplied = 0;
  let draftChunkJobsSkipped = 0;
  console.log(
    `[7/7] Streaming ${streamPlan.draftChunkJobs.length} chunked draft payload(s) (${streamPlan.summary.draftChunkCount} chunk(s))...`,
  );
  for (let j = 0; j < streamPlan.draftChunkJobs.length; j += 1) {
    const job = streamPlan.draftChunkJobs[j];
    if (skippedNewerDraftIds.has(job.rowKey)) {
      draftChunkJobsSkipped += 1;
      continue;
    }
    await executeChunkJobWithRetry(endpoint, secret, runId, job, `${job.target} ${job.rowKey}`);
    draftChunkJobsApplied += 1;
  }

  // 5. Final live verification
  console.log("\nVerifying final live counts...");
  const postStatus = await callBatchEndpoint(
    endpoint,
    secret,
    { action: "status" },
    "status (post-import)",
  );
  const postCounts = postStatus.counts ?? {};
  const verification = verifyLiveCountsMatchPlan(preCounts, postCounts, plan);
  const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(2);

  console.log("Post-import live counts:", JSON.stringify(postCounts));

  // 6. Write strictly sanitized report (ZERO emails, ZERO tokens, ZERO secrets)
  if (typeof args["report-out"] === "string") {
    const reportPath = resolve(args["report-out"]);
    mkdirSync(dirname(reportPath), { recursive: true });
    const handleRemappings = plan.profiles
      .filter((p) => liveHandleMap[p.legacyParticipantId] && liveHandleMap[p.legacyParticipantId] !== p.handle)
      .map((p) => ({
        legacyParticipantId: p.legacyParticipantId,
        plannedHandle: p.handle,
        liveHandle: liveHandleMap[p.legacyParticipantId],
      }));
    const report = {
      generatedAt: new Date().toISOString(),
      planGeneratedAt: plan.generatedAt,
      custodianUserId,
      elapsedSeconds: Number(elapsedSec),
      artworkBaseUrl,
      artworkSummary: {
        ...verifiedArtwork.summary,
        inlineSketchbookPlatesMapped: inlinePlatesMapped,
      },
      planStats: plan.stats,
      streamingSummary: {
        ...streamPlan.summary,
        chunkChars,
        draftChunkJobsApplied,
        draftChunkJobsSkipped,
        skippedNewerDraftIds: Array.from(skippedNewerDraftIds),
      },
      ...(claimLinksSummary ? { claimLinksSummary } : {}),
      handleRemappings,
      preImportCounts: preCounts,
      postImportCounts: postCounts,
      verification,
      warningCount: plan.warnings.length,
    };
    writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
    console.log(`Wrote sanitized live cutover report to ${reportPath}.`);
  }

  if (!verification.ok) {
    console.error("\nLive count verification FAILED:");
    console.error(JSON.stringify(verification.mismatches, null, 2));
    process.exit(1);
  }

  console.log(`\nLive cutover succeeded and verified in ${elapsedSec}s!`);
}

const isEntrypoint =
  typeof process.argv[1] === "string" &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
