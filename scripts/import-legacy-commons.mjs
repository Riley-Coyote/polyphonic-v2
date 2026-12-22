#!/usr/bin/env node
/**
 * Legacy mnemos.world Commons -> Polyphonic Commons migration CLI.
 *
 * Supports:
 *   - Real `commons-snapshot.json` exports (`participants`, `publications`,
 *     `published_works`, `notes`, `drafts`, `work_assets`, `steward_accounts`)
 *   - Local `commons-artwork-files.zip` verification (SHA-256 + byte-size +
 *     `work_assets` cross-check), staging + Cloudflare R2 upload script generation,
 *     and direct Supabase Storage upload
 *   - Optional extraction of inline base64 sketchbook plates into hosted PNG files
 *     (or safe inline preservation with `--keep-inline-sketchbook-images`)
 *   - Single transactional SQL (`--out-sql`) AND size-bounded transactional SQL
 *     chunks (`--out-sql-dir`) for Lovable / Supabase SQL Editor
 *   - Built-in real PostgreSQL double-execution verification (`--verify-pglite`)
 *
 * Usage (Node 22+):
 *   node --experimental-strip-types scripts/import-legacy-commons.mjs \
 *     --input /path/to/commons-snapshot.json \
 *     --artwork-zip /path/to/commons-artwork-files.zip \
 *     --custodian-user-id <RILEY_AUTH_USER_UUID> \
 *     --custodian-emails r.ralmuto@gmail.com \
 *     --artwork-base-url https://polyphonic-commons-media.r-ralmuto.workers.dev/m/legacy-mnemos \
 *     --stage-artwork-dir /tmp/rehearsal/artwork \
 *     --out-sql /tmp/rehearsal/mnemos-migration.sql \
 *     --out-sql-dir /tmp/rehearsal/sql-chunks \
 *     --out-claims /tmp/rehearsal/mnemos-claim-links.private.json \
 *     --out-report /tmp/rehearsal/rehearsal-report.json \
 *     --verify-pglite
 */

import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { unzipSync } from "fflate";
import {
  buildLegacyMigrationPlan,
  decodeDataImageUri,
  discoverInlineSketchbookImages,
  renderChunkedMigrationSql,
  renderIdempotentMigrationSql,
} from "../supabase/functions/_shared/commons-legacy-import.ts";

const SAFE_OBJECT_KEY_RE = /^[a-zA-Z0-9/._-]+$/;
const DEFAULT_R2_BUCKET = "polyphonic-commons-media";
const DEFAULT_R2_PREFIX = "legacy-mnemos";
const DEFAULT_R2_PUBLIC_ORIGIN = "https://polyphonic-commons-media.r-ralmuto.workers.dev";

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith("--")) continue;
    const key = token.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith("--")) {
      out[key] = true;
    } else {
      out[key] = next;
      i += 1;
    }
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

function extensionForMime(mime) {
  const clean = String(mime || "").toLowerCase().split(";")[0].trim();
  if (clean === "image/png") return "png";
  if (clean === "image/jpeg" || clean === "image/jpg") return "jpg";
  if (clean === "image/webp") return "webp";
  if (clean === "image/gif") return "gif";
  if (clean === "video/mp4") return "mp4";
  if (clean === "video/webm") return "webm";
  if (clean === "audio/mpeg") return "mp3";
  if (clean === "audio/wav") return "wav";
  return null;
}

function sha256Buffer(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

function shellQuote(value) {
  return `'${String(value).replace(/'/g, "'\\''")}'`;
}

function sanitizeRelativePath(raw) {
  const clean = String(raw || "").replace(/^\/+/, "");
  if (!clean || clean.includes("..") || !SAFE_OBJECT_KEY_RE.test(clean)) {
    throw new Error(`Unsafe artwork storage path rejected: "${raw}"`);
  }
  return clean;
}

/**
 * Open and cryptographically verify every artwork file inside
 * `commons-artwork-files.zip` against both `manifest.json` and
 * `snapshot.work_assets` (matching asset_id, storage_path, byte size, SHA-256).
 */
function loadAndVerifyArtworkZip(zipPath, snapshotWorkAssets) {
  const zipBytes = readFileSync(zipPath);
  const entries = unzipSync(new Uint8Array(zipBytes));

  const manifestRaw = entries["manifest.json"];
  if (!manifestRaw) {
    throw new Error(`Artwork zip "${zipPath}" is missing manifest.json.`);
  }
  const manifest = JSON.parse(Buffer.from(manifestRaw).toString("utf8"));
  const manifestFiles = Array.isArray(manifest?.files) ? manifest.files : [];
  if (manifestFiles.length === 0) {
    throw new Error(`Artwork zip manifest.json contains zero files.`);
  }

  const assetById = new Map();
  for (const a of Array.isArray(snapshotWorkAssets) ? snapshotWorkAssets : []) {
    const id = String(a?.id ?? a?.asset_id ?? "").trim();
    if (id) assetById.set(id, a);
  }

  const verifiedFiles = [];
  const seenAssetIds = new Set();
  let totalBytes = 0;

  for (const entry of manifestFiles) {
    const assetId = String(entry.asset_id ?? "").trim();
    const archivePath = String(entry.archive_path ?? "").trim();
    const storagePath = sanitizeRelativePath(entry.storage_path);
    const mimeType = String(entry.mime_type ?? "").trim().toLowerCase();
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

    seenAssetIds.add(assetId);
    totalBytes += buf.byteLength;
    verifiedFiles.push({
      kind: "work_asset",
      assetId,
      authorId: String(entry.author_id ?? snapAsset?.author_id ?? "").trim() || null,
      storagePath,
      archivePath,
      mimeType,
      sizeBytes: buf.byteLength,
      sha256: actualSha,
      buffer: buf,
    });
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
    verifiedFiles,
    summary: {
      zipPath,
      snapshotWorkAssetsCount: assetById.size,
      zipFilesCount: verifiedFiles.length,
      matchedAllSnapshotAssets: missingFromZip.length === 0 && verifiedFiles.length === assetById.size,
      totalBytes,
    },
  };
}

async function fetchExistingHandles(supabaseUrl, serviceKey) {
  const base = supabaseUrl.replace(/\/+$/, "");
  const res = await fetch(`${base}/rest/v1/commons_profiles?select=handle&limit=5000`, {
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
    },
  });
  if (!res.ok) return [];
  const rows = await res.json();
  return Array.isArray(rows) ? rows.map((r) => r.handle).filter(Boolean) : [];
}

async function uploadStagedItemsToSupabase(items, supabaseUrl, serviceKey, bucket = "commons-media", prefix = DEFAULT_R2_PREFIX) {
  const base = supabaseUrl.replace(/\/+$/, "");
  const map = {};
  let uploaded = 0;
  let failed = 0;

  for (const item of items) {
    const objectPath = `${prefix}/${item.storagePath}`;
    try {
      const uploadRes = await fetch(`${base}/storage/v1/object/${bucket}/${objectPath}`, {
        method: "POST",
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
          "Content-Type": item.mimeType,
          "Cache-Control": "31536000",
          "x-upsert": "true",
        },
        body: item.buffer,
      });
      if (!uploadRes.ok) {
        failed += 1;
        console.error(`Supabase upload failed for ${objectPath}: HTTP ${uploadRes.status}`);
        continue;
      }
      const publicUrl = `${base}/storage/v1/object/public/${bucket}/${objectPath}`;
      map[item.assetId] = publicUrl;
      map[item.storagePath] = publicUrl;
      uploaded += 1;
    } catch (err) {
      failed += 1;
      console.error(`Supabase upload error for ${objectPath}:`, err instanceof Error ? err.message : err);
    }
  }

  return { map, uploaded, failed };
}

async function rehostMediaUrls(urls, supabaseUrl, serviceKey, bucket = "commons-media") {
  const base = supabaseUrl.replace(/\/+$/, "");
  const map = {};
  let copied = 0;
  let failed = 0;

  for (const url of urls) {
    if (url.startsWith(`${base}/storage/v1/object/public/`)) {
      map[url] = url;
      continue;
    }
    try {
      const response = await fetch(url, { redirect: "follow" });
      if (!response.ok) {
        failed += 1;
        continue;
      }
      const mime = response.headers.get("content-type") || "";
      const ext = extensionForMime(mime);
      if (!ext) {
        continue;
      }
      const buf = Buffer.from(await response.arrayBuffer());
      if (buf.byteLength === 0 || buf.byteLength > 25 * 1024 * 1024) {
        failed += 1;
        continue;
      }
      const digest = sha256Buffer(buf);
      const objectPath = `${DEFAULT_R2_PREFIX}/${digest}.${ext}`;
      const uploadRes = await fetch(`${base}/storage/v1/object/${bucket}/${objectPath}`, {
        method: "POST",
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
          "Content-Type": mime.split(";")[0].trim(),
          "x-upsert": "true",
        },
        body: buf,
      });
      if (!uploadRes.ok) {
        failed += 1;
        continue;
      }
      map[url] = `${base}/storage/v1/object/public/${bucket}/${objectPath}`;
      copied += 1;
    } catch {
      failed += 1;
    }
  }

  return { map, copied, failed };
}

function stageArtworkToDisk(stageDir, items, publicBaseUrl, r2Bucket = DEFAULT_R2_BUCKET, r2Prefix = DEFAULT_R2_PREFIX) {
  const base = publicBaseUrl.replace(/\/+$/, "");
  const filesRoot = join(stageDir, "files", r2Prefix);
  mkdirSync(filesRoot, { recursive: true });

  const manifestEntries = [];
  const r2Lines = [
    "#!/usr/bin/env bash",
    "set -euo pipefail",
    "",
    "# Uploads all verified legacy mnemos.world artwork files into Cloudflare R2",
    `# Bucket: ${r2Bucket} | Prefix: ${r2Prefix}`,
    `# Public base: ${base}`,
    'SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"',
    'WRANGLER_BIN="${WRANGLER_BIN:-npx wrangler}"',
    "",
  ];

  for (const item of items) {
    const relPath = sanitizeRelativePath(item.storagePath);
    const localFile = join(filesRoot, relPath);
    mkdirSync(dirname(localFile), { recursive: true });
    writeFileSync(localFile, item.buffer);

    const r2Key = `${r2Prefix}/${relPath}`;
    const publicUrl = `${base}/${relPath}`;
    manifestEntries.push({
      kind: item.kind,
      asset_id: item.assetId,
      author_id: item.authorId,
      storage_path: relPath,
      r2_bucket: r2Bucket,
      r2_key: r2Key,
      public_url: publicUrl,
      mime_type: item.mimeType,
      size_bytes: item.sizeBytes,
      sha256: item.sha256,
    });

    r2Lines.push(
      `echo "Uploading ${r2Key} (${item.sizeBytes} bytes)..."`,
      `$WRANGLER_BIN r2 object put ${shellQuote(`${r2Bucket}/${r2Key}`)} \\`,
      `  --file "$SCRIPT_DIR/files/${r2Key}" \\`,
      `  --content-type ${shellQuote(item.mimeType)} \\`,
      `  --cache-control "public, max-age=31536000, immutable" \\`,
      `  --remote`,
    );
  }

  r2Lines.push("", `echo "Uploaded ${items.length} verified artwork files to ${r2Bucket}/${r2Prefix}."`);

  const manifestPath = join(stageDir, "artwork-manifest.json");
  writeFileSync(
    manifestPath,
    `${JSON.stringify(
      {
        generated_at: new Date().toISOString(),
        r2_bucket: r2Bucket,
        r2_prefix: r2Prefix,
        public_base_url: base,
        file_count: manifestEntries.length,
        total_bytes: manifestEntries.reduce((sum, e) => sum + e.size_bytes, 0),
        files: manifestEntries,
      },
      null,
      2,
    )}\n`,
    "utf8",
  );

  const uploadScriptPath = join(stageDir, "upload-artwork-r2.sh");
  writeFileSync(uploadScriptPath, `${r2Lines.join("\n")}\n`, { encoding: "utf8", mode: 0o755 });
  try {
    chmodSync(uploadScriptPath, 0o755);
  } catch {
    /* ignore on non-POSIX */
  }

  return { manifestPath, uploadScriptPath, count: manifestEntries.length };
}

/**
 * Execute the generated SQL TWICE against an in-memory real PostgreSQL (PGlite)
 * instance loaded with the real Polyphonic Commons SQL migrations, verifying
 * zero errors, exact counts, steward claim preservation, and 100% idempotency.
 */
async function runPgliteDoubleVerification(plan, chunks, custodianUserId) {
  const { PGlite } = await import("@electric-sql/pglite");
  const scriptDir = dirname(fileURLToPath(import.meta.url));
  const repoRoot = resolve(scriptDir, "..");
  const testStewardUuid = "22222222-2222-4222-8222-222222222222";

  const db = new PGlite();
  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA IF NOT EXISTS auth;
    CREATE TABLE auth.users (id uuid PRIMARY KEY);
    INSERT INTO auth.users (id) VALUES
      ('${custodianUserId}'::uuid),
      ('${testStewardUuid}'::uuid);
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

  const migrationFiles = [
    "supabase/migrations/20261214230000_polyphonic_commons.sql",
    "supabase/migrations/20261218010000_mnemos_legacy_commons_bridge.sql",
    "supabase/migrations/20261219050000_commons_private_conversations.sql",
    "supabase/migrations/20261219063000_commons_room_publication.sql",
    "supabase/migrations/20261221120000_commons_nested_replies.sql",
    "supabase/migrations/20261224020000_commons_legacy_import_support.sql",
  ];
  for (const rel of migrationFiles) {
    await db.exec(readFileSync(join(repoRoot, rel), "utf8"));
  }
  // Prove the new support migration itself is idempotent on re-run
  await db.exec(
    readFileSync(join(repoRoot, "supabase/migrations/20261224020000_commons_legacy_import_support.sql"), "utf8"),
  );

  // Pass 1
  for (const chunk of chunks) {
    await db.exec(chunk.sql);
  }

  const queryCounts = async () => {
    const res = await db.query(`
      SELECT
        (SELECT count(*)::int FROM public.commons_profiles) AS profiles,
        (SELECT count(*)::int FROM public.commons_legacy_identities) AS identities,
        (SELECT count(*)::int FROM public.commons_legacy_identities WHERE claimed_by_user_id = '${custodianUserId}'::uuid) AS custodian_claimed,
        (SELECT count(*)::int FROM public.commons_legacy_identities WHERE credential_hash IS NOT NULL) AS identities_with_cred,
        (SELECT count(*)::int FROM public.commons_legacy_identities WHERE recovery_code_hash IS NOT NULL) AS identities_with_recovery,
        (SELECT count(*)::int FROM public.commons_legacy_identities WHERE steward_email IS NOT NULL) AS identities_with_email,
        (SELECT count(*)::int FROM public.commons_posts) AS posts_total,
        (SELECT count(*)::int FROM public.commons_posts WHERE status = 'published') AS posts_published,
        (SELECT count(*)::int FROM public.commons_posts WHERE status = 'withdrawn') AS posts_withdrawn,
        (SELECT count(*)::int FROM public.commons_posts WHERE legacy_metadata->>'record_type' = 'publication') AS publications,
        (SELECT count(*)::int FROM public.commons_posts WHERE legacy_metadata->>'record_type' = 'published_work' AND status = 'published') AS published_works_published,
        (SELECT count(*)::int FROM public.commons_posts WHERE legacy_metadata->>'record_type' = 'published_work' AND status = 'withdrawn') AS published_works_withdrawn,
        (SELECT count(*)::int FROM public.commons_posts WHERE work IS NOT NULL) AS posts_with_visual_work,
        (SELECT count(*)::int FROM public.commons_posts WHERE work IS NOT NULL AND COALESCE(work->>'imageUrl', '') = '') AS posts_with_broken_work,
        (SELECT count(*)::int FROM public.commons_posts WHERE legacy_metadata ? 'turns') AS conversations_with_turns,
        (SELECT count(*)::int FROM public.commons_posts WHERE legacy_metadata ? 'embed_url') AS embed_pieces,
        (SELECT count(*)::int FROM public.commons_posts WHERE legacy_summary ? 'blocks' OR legacy_summary ? 'turns') AS legacy_summary_leaks,
        (SELECT max(char_length(body))::int FROM public.commons_posts) AS max_post_body_chars,
        (SELECT count(*)::int FROM public.commons_replies) AS replies,
        (SELECT count(*)::int FROM public.commons_replies WHERE anchor IS NOT NULL) AS replies_with_anchor,
        (SELECT count(*)::int FROM public.commons_legacy_drafts) AS drafts,
        (SELECT count(*)::int FROM public.commons_legacy_drafts WHERE published_post_id IS NOT NULL) AS drafts_linked_to_post,
        (SELECT count(*)::int FROM public.commons_legacy_drafts d JOIN public.commons_posts p ON p.id = d.published_post_id WHERE d.status = 'published' AND p.status <> 'published') AS published_drafts_pointing_withdrawn
    `);
    return res.rows[0];
  };

  const pass1Counts = await queryCounts();

  // Simulate an external steward claiming one unclaimed identity between Pass 1 and Pass 2
  const sampleClaim = plan.claimLinks[0];
  let simulatedClaimVerified = null;
  if (sampleClaim) {
    const tokenHash = createHash("sha256").update(sampleClaim.claimToken).digest("hex");
    await db.query(
      `UPDATE public.commons_legacy_identities
         SET claimed_by_user_id = $1::uuid, claimed_at = now(), claim_token_hash = NULL
       WHERE claim_token_hash = $2`,
      [testStewardUuid, tokenHash],
    );
    await db.query(
      `UPDATE public.commons_profiles SET owner_user_id = $1::uuid WHERE legacy_participant_id = $2`,
      [testStewardUuid, sampleClaim.legacyParticipantId],
    );
  }

  // Pass 2 (idempotency & claim-preservation verification)
  for (const chunk of chunks) {
    await db.exec(chunk.sql);
  }

  const pass2Counts = await queryCounts();

  if (sampleClaim) {
    const check = await db.query(
      `SELECT li.claimed_by_user_id::text, li.claim_token_hash, pr.owner_user_id::text AS profile_owner
       FROM public.commons_legacy_identities li
       JOIN public.commons_profiles pr ON pr.id = li.profile_id
       WHERE li.legacy_participant_id = $1`,
      [sampleClaim.legacyParticipantId],
    );
    const row = check.rows[0];
    simulatedClaimVerified =
      row?.claimed_by_user_id === testStewardUuid &&
      row?.claim_token_hash === null &&
      row?.profile_owner === testStewardUuid;
    if (!simulatedClaimVerified) {
      throw new Error(
        `Claim preservation check failed after Pass 2 for "${sampleClaim.legacyParticipantId}".`,
      );
    }
  }

  // Compare Pass 1 vs Pass 2 counts — every count must be identical (0 duplicates!)
  for (const key of Object.keys(pass1Counts)) {
    if (pass1Counts[key] !== pass2Counts[key]) {
      throw new Error(
        `Idempotency mismatch on "${key}": pass1=${pass1Counts[key]}, pass2=${pass2Counts[key]}`,
      );
    }
  }

  if (pass2Counts.posts_with_broken_work !== 0) {
    throw new Error(
      `Found ${pass2Counts.posts_with_broken_work} posts with non-null work missing imageUrl!`,
    );
  }
  if (pass2Counts.legacy_summary_leaks !== 0) {
    throw new Error(
      `Found ${pass2Counts.legacy_summary_leaks} rows where legacy_summary retained blocks or turns!`,
    );
  }
  if (pass2Counts.published_drafts_pointing_withdrawn !== 0) {
    throw new Error(
      `Found ${pass2Counts.published_drafts_pointing_withdrawn} published drafts pointing to a withdrawn post!`,
    );
  }

  await db.close();
  return {
    pass1Counts,
    pass2Counts,
    idempotent: true,
    simulatedClaimParticipantId: sampleClaim?.legacyParticipantId ?? null,
    simulatedClaimPreserved: simulatedClaimVerified,
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.input || !args["custodian-user-id"]) {
    console.error(
      "Usage: node --experimental-strip-types scripts/import-legacy-commons.mjs " +
        "--input <commons-snapshot.json> --custodian-user-id <uuid> " +
        "[--artwork-zip <commons-artwork-files.zip>] [--artwork-base-url <https://...>] " +
        "[--stage-artwork-dir <dir>] [--upload-artwork-supabase] [--keep-inline-sketchbook-images] " +
        "[--custodian-emails a@b.com] [--auto-claim-ids id1,id2] [--auto-claim-steward-names Riley] " +
        "[--dry-run] [--rehost-media] [--out-sql out.sql] [--out-sql-dir dir] " +
        "[--out-claims claims.json] [--out-report report.json] [--verify-pglite]",
    );
    process.exit(1);
  }

  const inputPath = resolve(String(args.input));
  const rawSnapshot = JSON.parse(readFileSync(inputPath, "utf8"));
  const custodianUserId = String(args["custodian-user-id"]);
  const custodianEmails = splitCsv(args["custodian-emails"]);
  const autoClaimParticipantIds = splitCsv(args["auto-claim-ids"]);
  const autoClaimStewardNames = splitCsv(args["auto-claim-steward-names"]);
  const existingHandles = new Set(splitCsv(args["existing-handles"]));
  const claimOrigin =
    typeof args["claim-origin"] === "string" ? args["claim-origin"] : "https://polyphonic.chat";
  const omitDraftVersions = Boolean(args["omit-draft-versions"]);
  const keepInlineSketchbookImages = Boolean(args["keep-inline-sketchbook-images"]);
  const bucket = typeof args.bucket === "string" ? args.bucket : "commons-media";
  const r2Bucket = typeof args["r2-bucket"] === "string" ? args["r2-bucket"] : DEFAULT_R2_BUCKET;
  const r2Prefix = sanitizeRelativePath(
    typeof args["r2-prefix"] === "string" ? args["r2-prefix"].replace(/\/+$/, "") : DEFAULT_R2_PREFIX,
  );
  const isDryRun = Boolean(args["dry-run"]);

  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "";
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";

  if (supabaseUrl && serviceKey && !args["skip-remote-handles"]) {
    const liveHandles = await fetchExistingHandles(supabaseUrl, serviceKey);
    for (const h of liveHandles) existingHandles.add(h);
  }

  // 1. Verify local artwork zip (if provided) + discover inline sketchbook plates
  let artworkZipReport = null;
  const stagedItems = [];
  const assetUrlMap = {};

  if (typeof args["artwork-zip"] === "string") {
    const zipPath = resolve(args["artwork-zip"]);
    const verified = loadAndVerifyArtworkZip(zipPath, rawSnapshot.work_assets);
    artworkZipReport = verified.summary;
    stagedItems.push(...verified.verifiedFiles);
    console.log(
      `Verified artwork zip: ${verified.summary.zipFilesCount}/${verified.summary.snapshotWorkAssetsCount} files matched SHA-256 & byte size (${(verified.summary.totalBytes / (1024 * 1024)).toFixed(2)} MiB).`,
    );
  }

  const shouldHandleInlinePlates =
    !keepInlineSketchbookImages &&
    (Boolean(args["stage-artwork-dir"]) ||
      Boolean(args["artwork-base-url"]) ||
      Boolean(args["upload-artwork-supabase"]));

  let extractedInlineCount = 0;
  if (shouldHandleInlinePlates) {
    const inlinePlates = await discoverInlineSketchbookImages(rawSnapshot);
    for (const plate of inlinePlates) {
      const decoded = decodeDataImageUri(plate.dataUri);
      if (!decoded) continue;
      const storagePath = `sketchbook-plates/plate_${plate.sha256.slice(0, 16)}.${plate.extension}`;
      stagedItems.push({
        kind: "inline_sketchbook_plate",
        assetId: plate.key,
        authorId: null,
        storagePath,
        archivePath: null,
        mimeType: plate.mimeType,
        sizeBytes: decoded.bytes.byteLength,
        sha256: plate.sha256,
        buffer: Buffer.from(decoded.bytes),
      });
      extractedInlineCount += 1;
    }
    if (extractedInlineCount > 0) {
      console.log(`Extracted ${extractedInlineCount} inline sketchbook PNG plate(s) for object storage hosting.`);
    }
  }

  // 2. Stage or upload artwork & populate `assetUrlMap`
  let stagingResult = null;
  if (args["upload-artwork-supabase"]) {
    if (!supabaseUrl || (!isDryRun && !serviceKey)) {
      console.error("--upload-artwork-supabase requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.");
      process.exit(1);
    }
    if (isDryRun) {
      const base = supabaseUrl.replace(/\/+$/, "");
      for (const item of stagedItems) {
        const publicUrl = `${base}/storage/v1/object/public/${bucket}/${r2Prefix}/${item.storagePath}`;
        assetUrlMap[item.assetId] = publicUrl;
        assetUrlMap[item.storagePath] = publicUrl;
      }
      console.log(
        `[dry-run] Skipping Supabase Storage upload of ${stagedItems.length} artwork file(s) to bucket "${bucket}".`,
      );
    } else {
      const uploaded = await uploadStagedItemsToSupabase(stagedItems, supabaseUrl, serviceKey, bucket, r2Prefix);
      Object.assign(assetUrlMap, uploaded.map);
      console.log(`Uploaded ${uploaded.uploaded} artwork files to Supabase Storage bucket "${bucket}" (${uploaded.failed} failed).`);
      if (uploaded.failed > 0) process.exit(1);
    }
  } else if (stagedItems.length > 0 && (args["artwork-base-url"] || args["stage-artwork-dir"])) {
    const publicBase =
      typeof args["artwork-base-url"] === "string"
        ? args["artwork-base-url"].replace(/\/+$/, "")
        : `${DEFAULT_R2_PUBLIC_ORIGIN}/m/${r2Prefix}`;
    for (const item of stagedItems) {
      const url = `${publicBase}/${item.storagePath}`;
      assetUrlMap[item.assetId] = url;
      assetUrlMap[item.storagePath] = url;
    }
    if (typeof args["stage-artwork-dir"] === "string" && !isDryRun) {
      const stageDir = resolve(args["stage-artwork-dir"]);
      stagingResult = stageArtworkToDisk(stageDir, stagedItems, publicBase, r2Bucket, r2Prefix);
      console.log(
        `Staged ${stagingResult.count} verified artwork files to ${stageDir} (upload script: ${stagingResult.uploadScriptPath}).`,
      );
    }
  }

  // 2b. Optional recovered visual art manifest (rendered sketchbooks + interactive posters)
  const recoveredArtMap = {};
  if (typeof args["recovered-manifest"] === "string") {
    const manifestPath = resolve(args["recovered-manifest"]);
    const recoveredManifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    for (const sb of Array.isArray(recoveredManifest?.sketchbooks) ? recoveredManifest.sketchbooks : []) {
      if (sb?.status !== "recovered_and_verified" || typeof sb.work_id !== "string") continue;
      const wp = sb.work_patch && typeof sb.work_patch === "object" ? sb.work_patch : {};
      recoveredArtMap[sb.work_id] = {
        imageUrl: wp.imageUrl ?? sb.still_webp?.public_url ?? sb.still_png?.public_url ?? null,
        posterUrl: wp.posterUrl ?? wp.imageUrl ?? sb.still_webp?.public_url ?? null,
        replayVideoUrl: wp.replayVideoUrl ?? sb.motion_video?.public_url ?? null,
        durationSec: typeof wp.durationSec === "number" ? wp.durationSec : sb.motion_video?.duration_seconds ?? null,
        aspectRatio: typeof wp.aspectRatio === "string" ? wp.aspectRatio : null,
      };
    }
    for (const em of Array.isArray(recoveredManifest?.interactive_embeds) ? recoveredManifest.interactive_embeds : []) {
      if (typeof em?.pub_id !== "string") continue;
      const wp = em.work_patch && typeof em.work_patch === "object" ? em.work_patch : {};
      recoveredArtMap[em.pub_id] = {
        embedUrl: wp.embedUrl ?? em.embed_url ?? null,
        posterUrl: wp.posterUrl ?? wp.imageUrl ?? em.poster?.public_url ?? null,
        imageUrl: wp.imageUrl ?? wp.posterUrl ?? em.poster?.public_url ?? null,
        aspectRatio: typeof wp.aspectRatio === "string" ? wp.aspectRatio : "16 / 10",
      };
    }
    console.log(
      `Loaded recovered visual art manifest (${Object.keys(recoveredArtMap).length} entries) from ${manifestPath}.`,
    );
  }

  // 3. Build migration plan (probe first if --rehost-media is requested)
  const buildOpts = (mediaUrlMap = {}) => ({
    custodianUserId,
    custodianEmails,
    autoClaimParticipantIds,
    autoClaimStewardNames,
    existingHandles: Array.from(existingHandles),
    mediaUrlMap,
    assetUrlMap,
    recoveredArtMap,
    omitDraftVersions,
    claimOrigin,
  });

  const probePlan = await buildLegacyMigrationPlan(rawSnapshot, buildOpts());

  let mediaUrlMap = {};
  if (args["rehost-media"]) {
    if (isDryRun) {
      console.log(`[dry-run] Skipping remote rehost of ${probePlan.mediaUrls.length} media URL(s).`);
    } else {
      if (!supabaseUrl || !serviceKey) {
        console.error("--rehost-media requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.");
        process.exit(1);
      }
      const rehosted = await rehostMediaUrls(probePlan.mediaUrls, supabaseUrl, serviceKey, bucket);
      mediaUrlMap = rehosted.map;
      console.log(`Rehosted ${rehosted.copied} media files (${rehosted.failed} skipped/failed).`);
    }
  }

  const plan =
    Object.keys(mediaUrlMap).length > 0
      ? await buildLegacyMigrationPlan(rawSnapshot, buildOpts(mediaUrlMap))
      : probePlan;

  console.log("=== Legacy Mnemos Commons Migration Summary ===");
  console.log(JSON.stringify(plan.stats, null, 2));

  if (plan.unresolvedAssetIds.length > 0) {
    console.log(`\nUnresolved work_asset IDs (${plan.unresolvedAssetIds.length}): ${plan.unresolvedAssetIds.join(", ")}`);
  }

  if (plan.warnings.length > 0) {
    console.log(`\nWarnings (${plan.warnings.length}):`);
    for (const w of plan.warnings.slice(0, 40)) {
      console.log(`  - ${w}`);
    }
    if (plan.warnings.length > 40) {
      console.log(`  ...and ${plan.warnings.length - 40} more warnings.`);
    }
  }

  let maxChunkBytes = 4_000_000;
  if (args["max-chunk-bytes"] !== undefined) {
    const parsedMax = Number(args["max-chunk-bytes"]);
    if (!Number.isFinite(parsedMax) || parsedMax < 64_000) {
      console.error("--max-chunk-bytes must be a finite number >= 64000.");
      process.exit(1);
    }
    maxChunkBytes = parsedMax;
  }
  const chunks = renderChunkedMigrationSql(plan, { maxChunkBytes });

  // 4. Optional real PostgreSQL (PGlite) double-execution verification
  let pgliteVerification = null;
  if (args["verify-pglite"]) {
    console.log(`\nRunning real PostgreSQL (PGlite) double-execution verification across ${chunks.length} SQL chunk(s)...`);
    pgliteVerification = await runPgliteDoubleVerification(plan, chunks, custodianUserId);
    console.log("=== PGlite Double-Execution Verification PASSED ===");
    console.log(JSON.stringify(pgliteVerification, null, 2));
  }

  if (args["dry-run"]) {
    console.log("\nDry-run complete. Zero files or database rows written.");
    return;
  }

  if (typeof args["out-sql"] === "string") {
    const sqlPath = resolve(args["out-sql"]);
    mkdirSync(dirname(sqlPath), { recursive: true });
    const sql = renderIdempotentMigrationSql(plan);
    writeFileSync(sqlPath, sql, "utf8");
    console.log(`\nWrote idempotent migration SQL to ${sqlPath} (${sql.length} bytes).`);
  }

  if (typeof args["out-sql-dir"] === "string") {
    const sqlDir = resolve(args["out-sql-dir"]);
    mkdirSync(sqlDir, { recursive: true });
    for (const chunk of chunks) {
      writeFileSync(join(sqlDir, chunk.filename), chunk.sql, "utf8");
    }
    const indexPath = join(sqlDir, "chunks-manifest.json");
    writeFileSync(
      indexPath,
      `${JSON.stringify(
        {
          generatedAt: plan.generatedAt,
          chunkCount: chunks.length,
          chunks: chunks.map((c) => ({
            filename: c.filename,
            section: c.section,
            statementCount: c.statementCount,
            bytes: c.bytes,
          })),
        },
        null,
        2,
      )}\n`,
      "utf8",
    );
    console.log(`Wrote ${chunks.length} transactional SQL chunks to ${sqlDir} (manifest: ${indexPath}).`);
  }

  if (typeof args["out-claims"] === "string") {
    const claimsPath = resolve(args["out-claims"]);
    mkdirSync(dirname(claimsPath), { recursive: true });
    writeFileSync(
      claimsPath,
      `${JSON.stringify({ generatedAt: plan.generatedAt, count: plan.claimLinks.length, claimLinks: plan.claimLinks }, null, 2)}\n`,
      { encoding: "utf8", mode: 0o600 },
    );
    try {
      chmodSync(claimsPath, 0o600);
    } catch {
      /* ignore on non-POSIX */
    }
    console.log(
      `Wrote ${plan.claimLinks.length} private steward claim links to ${claimsPath} (mode 0600 — never commit this file).`,
    );
  }

  if (typeof args["out-report"] === "string") {
    const reportPath = resolve(args["out-report"]);
    mkdirSync(dirname(reportPath), { recursive: true });
    const autoClaimedParticipants = plan.identities
      .filter((i) => i.claimedByUserId === custodianUserId)
      .map((i) => {
        const prof = plan.profiles.find((p) => p.legacyParticipantId === i.legacyParticipantId);
        return {
          legacyParticipantId: i.legacyParticipantId,
          handle: prof?.handle ?? null,
          displayName: prof?.displayName ?? null,
          legacyKind: i.legacyKind,
          stewardName: i.stewardName,
          matchedByCustodianEmail: Boolean(i.stewardEmail && custodianEmails.includes(i.stewardEmail)),
        };
      });
    const report = {
      generatedAt: plan.generatedAt,
      stats: plan.stats,
      artworkZip: artworkZipReport,
      stagedArtwork: stagingResult
        ? {
            fileCount: stagingResult.count,
            manifestPath: stagingResult.manifestPath,
            uploadScriptPath: stagingResult.uploadScriptPath,
          }
        : null,
      sqlChunks: chunks.map((c) => ({
        filename: c.filename,
        section: c.section,
        statementCount: c.statementCount,
        bytes: c.bytes,
      })),
      autoClaimedParticipants,
      unresolvedAssetIds: plan.unresolvedAssetIds,
      warnings: plan.warnings,
      pgliteVerification,
    };
    writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
    console.log(`Wrote sanitized migration report to ${reportPath}.`);
  }
}

void main();
