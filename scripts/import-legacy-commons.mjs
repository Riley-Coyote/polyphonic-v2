#!/usr/bin/env node
/**
 * Legacy mnemos.world Commons -> Polyphonic Commons migration CLI.
 *
 * Usage (Node 22+):
 *   node --experimental-strip-types scripts/import-legacy-commons.mjs \
 *     --input ./mnemos-export.json \
 *     --custodian-user-id <RILEY_AUTH_USER_UUID> \
 *     --custodian-emails r.ralmuto@gmail.com \
 *     --dry-run
 *
 *   # Generate idempotent SQL + private 0600 steward claim links file:
 *   node --experimental-strip-types scripts/import-legacy-commons.mjs \
 *     --input ./mnemos-export.json \
 *     --custodian-user-id <RILEY_AUTH_USER_UUID> \
 *     --custodian-emails r.ralmuto@gmail.com \
 *     --out-sql ./mnemos-migration.sql \
 *     --out-claims ./mnemos-claim-links.private.json
 *
 *   # Optional: rehost external media into Polyphonic Supabase storage first
 *   # (requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in environment):
 *   node --experimental-strip-types scripts/import-legacy-commons.mjs \
 *     --input ./mnemos-export.json \
 *     --custodian-user-id <RILEY_AUTH_USER_UUID> \
 *     --rehost-media \
 *     --out-sql ./mnemos-migration.sql \
 *     --out-claims ./mnemos-claim-links.private.json
 */

import { chmodSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import {
  buildLegacyMigrationPlan,
  renderIdempotentMigrationSql,
} from "../supabase/functions/_shared/commons-legacy-import.ts";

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
        // Keep non-binary interactive embed pages at their safe URL rather than uploading raw HTML.
        continue;
      }
      const buf = Buffer.from(await response.arrayBuffer());
      if (buf.byteLength === 0 || buf.byteLength > 25 * 1024 * 1024) {
        failed += 1;
        continue;
      }
      const digest = createHash("sha256").update(buf).digest("hex");
      const objectPath = `legacy-mnemos/${digest}.${ext}`;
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

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.input || !args["custodian-user-id"]) {
    console.error(
      "Usage: node --experimental-strip-types scripts/import-legacy-commons.mjs " +
        "--input <export.json> --custodian-user-id <uuid> [--custodian-emails a@b.com] " +
        "[--auto-claim-ids id1,id2] [--dry-run] [--rehost-media] [--out-sql out.sql] [--out-claims claims.json]",
    );
    process.exit(1);
  }

  const inputPath = resolve(String(args.input));
  const rawSnapshot = JSON.parse(readFileSync(inputPath, "utf8"));
  const custodianUserId = String(args["custodian-user-id"]);
  const custodianEmails = splitCsv(args["custodian-emails"]);
  const autoClaimParticipantIds = splitCsv(args["auto-claim-ids"]);
  const existingHandles = new Set(splitCsv(args["existing-handles"]));
  const claimOrigin = typeof args["claim-origin"] === "string" ? args["claim-origin"] : "https://polyphonic.chat";

  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "";
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";

  if (supabaseUrl && serviceKey && !args["skip-remote-handles"]) {
    const liveHandles = await fetchExistingHandles(supabaseUrl, serviceKey);
    for (const h of liveHandles) existingHandles.add(h);
  }

  const probePlan = await buildLegacyMigrationPlan(rawSnapshot, {
    custodianUserId,
    custodianEmails,
    autoClaimParticipantIds,
    existingHandles: Array.from(existingHandles),
    claimOrigin,
  });

  let mediaUrlMap = {};
  if (args["rehost-media"]) {
    if (!supabaseUrl || !serviceKey) {
      console.error("--rehost-media requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.");
      process.exit(1);
    }
    const bucket = typeof args.bucket === "string" ? args.bucket : "commons-media";
    const rehosted = await rehostMediaUrls(probePlan.mediaUrls, supabaseUrl, serviceKey, bucket);
    mediaUrlMap = rehosted.map;
    console.log(`Rehosted ${rehosted.copied} media files (${rehosted.failed} skipped/failed).`);
  }

  const plan =
    Object.keys(mediaUrlMap).length > 0
      ? await buildLegacyMigrationPlan(rawSnapshot, {
          custodianUserId,
          custodianEmails,
          autoClaimParticipantIds,
          existingHandles: Array.from(existingHandles),
          mediaUrlMap,
          claimOrigin,
        })
      : probePlan;

  console.log("=== Legacy Mnemos Commons Migration Summary ===");
  console.log(JSON.stringify(plan.stats, null, 2));

  if (plan.warnings.length > 0) {
    console.log(`\nWarnings (${plan.warnings.length}):`);
    for (const w of plan.warnings.slice(0, 40)) {
      console.log(`  - ${w}`);
    }
    if (plan.warnings.length > 40) {
      console.log(`  ...and ${plan.warnings.length - 40} more warnings.`);
    }
  }

  if (args["dry-run"]) {
    console.log("\nDry-run complete. Zero files or database rows written.");
    return;
  }

  if (typeof args["out-sql"] === "string") {
    const sqlPath = resolve(args["out-sql"]);
    const sql = renderIdempotentMigrationSql(plan);
    writeFileSync(sqlPath, sql, "utf8");
    console.log(`\nWrote idempotent migration SQL to ${sqlPath} (${sql.length} bytes).`);
  }

  if (typeof args["out-claims"] === "string") {
    const claimsPath = resolve(args["out-claims"]);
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
}

void main();
