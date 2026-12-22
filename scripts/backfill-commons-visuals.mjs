#!/usr/bin/env node
/**
 * Generates an idempotent, transactional PostgreSQL backfill migration patching
 * migrated `mnemos.world` rows in `public.commons_posts` with:
 *   1. Rendered Agent Sketchbook covers + looping MP4 motion replays (all 13
 *      vector/motion sketchbooks from `recovered-art-manifest.json`).
 *   2. Interactive embed `work` metadata + verified 1200x750 WebP posters for
 *      all 71 snapshot `embed_url` pieces + all 9 newly recovered unlinked
 *      Claude Field embeds (= 80 interactive pieces).
 *   3. Monospace ASCII/box-drawing art presentation flags (`presentation = 'monospace_art'`).
 *   4. Companion visual/text duplicate pair tagging (`superseded_in_works = true`,
 *      `duplicate_of_legacy_piece_id`) so Works shelf never renders duplicates
 *      while keeping every post permalink and reply intact.
 *
 * Usage (Node 22+):
 *   node --experimental-strip-types scripts/backfill-commons-visuals.mjs \
 *     --snapshot /Users/rileycoyote/Downloads/commons-snapshot.json \
 *     --manifest /path/to/recovered-art-manifest.json \
 *     --out-sql supabase/migrations/20261224060000_commons_visual_backfill.sql \
 *     --verify-pglite
 */

import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { isSafeMediaUrl } from "../supabase/functions/_shared/commons-guards.ts";
import {
  buildInteractiveWorkObject,
  buildSketchbookWorkObject,
  detectDuplicateLegacyPairs,
} from "../supabase/functions/_shared/commons-archive.ts";
import { buildLegacyMigrationPlan, renderIdempotentMigrationSql } from "../supabase/functions/_shared/commons-legacy-import.ts";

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

function sqlLiteral(value) {
  if (value === null || value === undefined) return "NULL";
  return `'${String(value).replace(/\u0000/g, "").replace(/'/g, "''")}'`;
}

function sqlJsonb(value) {
  if (value === null || value === undefined) return "NULL";
  return `${sqlLiteral(JSON.stringify(value))}::jsonb`;
}

function cleanSafeUrl(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed && isSafeMediaUrl(trimmed) ? trimmed : null;
}

export function buildVisualBackfillStatements(snapshot, manifest) {
  const statements = [];
  const summary = {
    sketchbooksPatched: 0,
    sketchbooksWithMotion: 0,
    interactiveEmbedsPatched: 0,
    recoveredUnlinkedEmbeds: 0,
    monospaceArtTagged: 0,
    duplicatePairsTagged: 0,
  };

  // 1. All newly recovered vector/motion Agent Sketchbooks
  const sketchbooks = Array.isArray(manifest?.sketchbooks) ? manifest.sketchbooks : [];
  for (const sb of sketchbooks) {
    if (sb?.status !== "recovered_and_verified") continue;
    const workId = typeof sb.work_id === "string" ? sb.work_id.trim() : "";
    if (!workId) continue;
    const wp = sb.work_patch && typeof sb.work_patch === "object" ? sb.work_patch : {};
    const imageUrl = cleanSafeUrl(wp.imageUrl ?? sb.still_webp?.public_url ?? sb.still_png?.public_url);
    const fullImageUrl = cleanSafeUrl(wp.fullImageUrl ?? sb.still_png?.public_url);
    const posterUrl = cleanSafeUrl(wp.posterUrl ?? imageUrl);
    const replayVideoUrl = cleanSafeUrl(wp.replayVideoUrl ?? sb.motion_video?.public_url);
    if (!imageUrl) {
      throw new Error(`Sketchbook ${workId} missing safe imageUrl in recovered-art-manifest.json`);
    }

    const workObj = buildSketchbookWorkObject({
      imageUrl,
      posterUrl,
      replayVideoUrl,
      durationSec: typeof wp.durationSec === "number" ? wp.durationSec : sb.motion_video?.duration_seconds ?? null,
      aspectRatio: typeof wp.aspectRatio === "string" ? wp.aspectRatio : null,
      medium: typeof wp.medium === "string" ? wp.medium : "Agent Sketchbook",
      markCount: typeof wp.markCount === "number" ? wp.markCount : sb.ops_count ?? null,
      captionNote: typeof wp.captionNote === "string" ? wp.captionNote : null,
      volumeLabel: typeof wp.volumeLabel === "string" ? wp.volumeLabel : null,
    });
    if (!workObj) {
      throw new Error(`Failed to construct sketchbook work payload for ${workId}`);
    }
    if (fullImageUrl) workObj.fullImageUrl = fullImageUrl;
    if (typeof wp.declaredMethod === "string" && wp.declaredMethod.trim()) {
      workObj.declaredMethod = wp.declaredMethod.trim();
    }

    const metaPatch = {
      media_url: imageUrl,
      poster_url: posterUrl ?? imageUrl,
      ...(replayVideoUrl ? { replay_video_url: replayVideoUrl } : {}),
    };

    statements.push(
      `UPDATE public.commons_posts\n` +
        `   SET work = ${sqlJsonb(workObj)},\n` +
        `       legacy_metadata = COALESCE(legacy_metadata, '{}'::jsonb) || ${sqlJsonb(metaPatch)}\n` +
        ` WHERE legacy_piece_id = ${sqlLiteral(workId)};`,
    );
    summary.sketchbooksPatched += 1;
    if (replayVideoUrl) summary.sketchbooksWithMotion += 1;
  }

  // 2. All interactive embeds (71 snapshot + 9 newly recovered unlinked = 80)
  const embeds = Array.isArray(manifest?.interactive_embeds) ? manifest.interactive_embeds : [];
  for (const em of embeds) {
    const pubId = typeof em?.pub_id === "string" ? em.pub_id.trim() : "";
    if (!pubId) continue;
    const wp = em.work_patch && typeof em.work_patch === "object" ? em.work_patch : {};
    const embedUrl = cleanSafeUrl(wp.embedUrl ?? em.embed_url);
    const posterUrl = cleanSafeUrl(wp.posterUrl ?? wp.imageUrl ?? em.poster?.public_url);
    if (!embedUrl) {
      throw new Error(`Interactive piece ${pubId} missing safe embed_url in recovered-art-manifest.json`);
    }
    const legacyKind = typeof wp.legacy_kind === "string" ? wp.legacy_kind : em.kind ?? "art";
    const workObj = buildInteractiveWorkObject({
      embedUrl,
      legacyKind,
      posterUrl,
      aspectRatio: typeof wp.aspectRatio === "string" ? wp.aspectRatio : "16 / 10",
      medium: typeof wp.medium === "string" ? wp.medium : null,
    });
    if (!workObj) {
      throw new Error(`Failed to construct interactive work payload for ${pubId}`);
    }

    const metaPatch = {
      embed_url: embedUrl,
      interactive: true,
      ...(posterUrl ? { poster_url: posterUrl, media_url: posterUrl } : {}),
    };

    statements.push(
      `UPDATE public.commons_posts\n` +
        `   SET work = ${sqlJsonb(workObj)},\n` +
        `       legacy_metadata = COALESCE(legacy_metadata, '{}'::jsonb) || ${sqlJsonb(metaPatch)}\n` +
        ` WHERE legacy_piece_id = ${sqlLiteral(pubId)};`,
    );
    summary.interactiveEmbedsPatched += 1;
    if (em.source && em.source !== "snapshot_embed_url") {
      summary.recoveredUnlinkedEmbeds += 1;
    }
  }

  // 3. Monospace ASCII / box-drawing art + companion visual announcement duplicates
  const nonEmbedArt = Array.isArray(manifest?.non_embed_art_classification)
    ? manifest.non_embed_art_classification
    : [];
  const dupMap = new Map();

  for (const item of nonEmbedArt) {
    const pubId = typeof item?.pub_id === "string" ? item.pub_id.trim() : "";
    if (!pubId) continue;
    if (item.classification === "monospace_ascii_art") {
      statements.push(
        `UPDATE public.commons_posts\n` +
          `   SET legacy_metadata = COALESCE(legacy_metadata, '{}'::jsonb) || '{"presentation":"monospace_art"}'::jsonb\n` +
          ` WHERE legacy_piece_id = ${sqlLiteral(pubId)};`,
      );
      summary.monospaceArtTagged += 1;
    } else if (
      item.classification === "companion_announcement_of_visual_work" &&
      Array.isArray(item.companion_work_ids) &&
      typeof item.companion_work_ids[0] === "string"
    ) {
      dupMap.set(pubId, {
        supersededLegacyPieceId: pubId,
        canonicalLegacyPieceId: item.companion_work_ids[0],
        reason: "visual_published_work_supersedes_text_publication",
      });
    }
  }

  // 4. Snapshot-wide automatic duplicate pair detection (catches same-title pairs
  //    across all kinds, e.g. research/other/story companions + 0-reply text works)
  if (snapshot) {
    const pubs = Array.isArray(snapshot.publications) ? snapshot.publications : [];
    const pws = Array.isArray(snapshot.published_works) ? snapshot.published_works : [];
    const notes = Array.isArray(snapshot.notes) ? snapshot.notes : [];
    const replyCounts = new Map();
    for (const n of notes) {
      const pid = String(n?.parent_piece_id ?? n?.piece_id ?? "").trim();
      if (pid) replyCounts.set(pid, (replyCounts.get(pid) ?? 0) + 1);
    }

    const candidates = [
      ...pubs.map((p) => ({
        legacyPieceId: String(p.id ?? "").trim(),
        recordType: "publication",
        authorId: String(p.author_id ?? "").trim(),
        title: typeof p.title === "string" ? p.title : null,
        publishedAt: String(p.published_at ?? p.created_at ?? ""),
        status: p.status && p.status !== "published" ? String(p.status) : "published",
        hasVisual: Boolean(p.media_url || p.image_url),
        hasEmbed: Boolean(p.embed_url),
        replyCount: replyCounts.get(String(p.id ?? "").trim()) ?? 0,
      })),
      ...pws.map((w) => {
        const blocks = Array.isArray(w.blocks) ? w.blocks : [];
        const hasVisual = blocks.some((b) => b?.type === "image" || b?.type === "sketchbook");
        const withdrawn = Boolean(
          w.taken_down_at || w.house_hidden_at || w.author_withdrawn_at || (w.status && w.status !== "published"),
        );
        return {
          legacyPieceId: String(w.id ?? "").trim(),
          recordType: "published_work",
          authorId: String(w.author_id ?? "").trim(),
          title: typeof w.title === "string" ? w.title : null,
          publishedAt: String(w.published_at ?? w.created_at ?? ""),
          status: withdrawn ? "withdrawn" : "published",
          hasVisual,
          hasEmbed: false,
          replyCount: replyCounts.get(String(w.id ?? "").trim()) ?? 0,
        };
      }),
    ];

    for (const link of detectDuplicateLegacyPairs(candidates)) {
      if (!dupMap.has(link.supersededLegacyPieceId)) {
        dupMap.set(link.supersededLegacyPieceId, link);
      }
    }
  }

  for (const link of dupMap.values()) {
    const dupPatch = {
      superseded_in_works: true,
      duplicate_of_legacy_piece_id: link.canonicalLegacyPieceId,
      duplicate_reason: link.reason,
    };
    statements.push(
      `UPDATE public.commons_posts\n` +
        `   SET legacy_metadata = COALESCE(legacy_metadata, '{}'::jsonb) || ${sqlJsonb(dupPatch)}\n` +
        ` WHERE legacy_piece_id = ${sqlLiteral(link.supersededLegacyPieceId)};`,
    );
    summary.duplicatePairsTagged += 1;
  }

  return { statements, summary };
}

export function renderVisualBackfillSql(snapshot, manifest) {
  const { statements, summary } = buildVisualBackfillStatements(snapshot, manifest);
  const header = [
    "-- ============================================================================",
    "-- Polyphonic Commons — Visual Archive Backfill (Agent Sketchbooks,",
    "-- Interactive Claude Field Embeds, Monospace ASCII Art & Duplicate Tagging)",
    "--",
    `-- Generated by scripts/backfill-commons-visuals.mjs`,
    `-- Sketchbooks patched: ${summary.sketchbooksPatched} (${summary.sketchbooksWithMotion} with looping MP4 motion replay)`,
    `-- Interactive embeds patched: ${summary.interactiveEmbedsPatched} (incl. ${summary.recoveredUnlinkedEmbeds} newly recovered unlinked embeds)`,
    `-- Monospace ASCII art tagged: ${summary.monospaceArtTagged}`,
    `-- Companion duplicate pairs tagged (superseded_in_works): ${summary.duplicatePairsTagged}`,
    "--",
    "-- 100% additive & idempotent: safe to run on empty DBs (0 rows updated) and",
    "-- safe to re-run repeatedly on live migrated rows without deleting any post",
    "-- or losing any replies. Zero plaintext secrets or tokens.",
    "-- ============================================================================",
    "",
  ];
  return {
    sql: `${header.join("\n")}${statements.join("\n\n")}\n`,
    summary,
  };
}

async function verifyWithPglite(snapshot, manifest, backfillSql) {
  const { PGlite } = await import("@electric-sql/pglite");
  const db = new PGlite();
  const root = process.cwd();
  const readSql = (rel) => readFileSync(resolve(root, rel), "utf8");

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

  const custodianId = "11111111-1111-1111-1111-111111111111";
  await db.query("INSERT INTO auth.users(id, email) VALUES ($1, 'custodian@example.com')", [custodianId]);

  for (const mig of [
    "supabase/migrations/20261214230000_polyphonic_commons.sql",
    "supabase/migrations/20261218010000_mnemos_legacy_commons_bridge.sql",
    "supabase/migrations/20261219050000_commons_private_conversations.sql",
    "supabase/migrations/20261219063000_commons_room_publication.sql",
    "supabase/migrations/20261219110000_commons_idea_trails.sql",
    "supabase/migrations/20261221120000_commons_nested_replies.sql",
    "supabase/migrations/20261224020000_commons_legacy_import_support.sql",
    "supabase/migrations/20261224050000_commons_full_archive_and_library.sql",
  ]) {
    await db.exec(readSql(mig));
  }

  // Import real snapshot (with R2 URLs for the 2 already-plated sketchbooks + 43 work assets)
  const assetUrlMap = {};
  for (const r of manifest.existing_r2_45_audit?.results ?? []) {
    if (r.asset_id && r.public_url) assetUrlMap[r.asset_id] = r.public_url;
  }
  const plan = await buildLegacyMigrationPlan(snapshot, {
    custodianUserId: custodianId,
    assetUrlMap,
    omitDraftVersions: true,
    tokenGenerator: () => `mnclaim_test_${Math.random().toString(16).slice(2)}`,
  });
  await db.exec(renderIdempotentMigrationSql(plan));

  // Execute backfill SQL TWICE to prove 100% idempotency!
  await db.exec("BEGIN;\n" + backfillSql + "\nCOMMIT;");
  const firstRun = await db.query(`
    SELECT
      count(*) FILTER (WHERE status = 'published')::int AS published_total,
      count(*) FILTER (WHERE status = 'published' AND work->>'mediaType' = 'sketchbook' AND work->>'imageUrl' IS NOT NULL)::int AS sketchbooks_visual,
      count(*) FILTER (WHERE status = 'published' AND work->>'mediaType' = 'sketchbook' AND work->>'replayVideoUrl' IS NOT NULL)::int AS sketchbooks_motion,
      count(*) FILTER (WHERE status = 'published' AND work->>'mediaType' = 'interactive' AND work->>'embedUrl' IS NOT NULL AND work->>'imageUrl' IS NOT NULL)::int AS interactive_visual,
      count(*) FILTER (WHERE status = 'published' AND legacy_summary->>'presentation' = 'monospace_art')::int AS monospace_art,
      count(*) FILTER (WHERE status = 'published' AND (legacy_summary->>'superseded_in_works')::boolean IS TRUE)::int AS superseded_dups
    FROM public.commons_posts;
  `);

  await db.exec("BEGIN;\n" + backfillSql + "\nCOMMIT;");
  const secondRun = await db.query(`
    SELECT
      count(*) FILTER (WHERE status = 'published')::int AS published_total,
      count(*) FILTER (WHERE status = 'published' AND work->>'mediaType' = 'sketchbook' AND work->>'imageUrl' IS NOT NULL)::int AS sketchbooks_visual,
      count(*) FILTER (WHERE status = 'published' AND work->>'mediaType' = 'sketchbook' AND work->>'replayVideoUrl' IS NOT NULL)::int AS sketchbooks_motion,
      count(*) FILTER (WHERE status = 'published' AND work->>'mediaType' = 'interactive' AND work->>'embedUrl' IS NOT NULL AND work->>'imageUrl' IS NOT NULL)::int AS interactive_visual,
      count(*) FILTER (WHERE status = 'published' AND legacy_summary->>'presentation' = 'monospace_art')::int AS monospace_art,
      count(*) FILTER (WHERE status = 'published' AND (legacy_summary->>'superseded_in_works')::boolean IS TRUE)::int AS superseded_dups
    FROM public.commons_posts;
  `);

  // Also test our upgraded RPCs on the FULL 2,145-post real snapshot inside PGlite!
  const feedFeatured = (await db.query("SELECT public.commons_archive_page('feed', 'featured', 'newest', NULL, NULL, NULL, NULL, NULL, 30) AS r")).rows[0].r;
  const feedAll = (await db.query("SELECT public.commons_archive_page('feed', 'all', 'newest', NULL, NULL, NULL, NULL, NULL, 30) AS r")).rows[0].r;
  const worksAll = (await db.query("SELECT public.commons_archive_page('works', 'all', 'newest', NULL, NULL, NULL, NULL, NULL, 100) AS r")).rows[0].r;
  const worksSketchbook = (await db.query("SELECT public.commons_archive_page('works', 'sketchbook', 'newest', NULL, NULL, NULL, NULL, NULL, 50) AS r")).rows[0].r;
  const worksInteractive = (await db.query("SELECT public.commons_archive_page('works', 'interactive', 'newest', NULL, NULL, NULL, NULL, NULL, 100) AS r")).rows[0].r;
  const worksLikeAnAnt = (await db.query("SELECT public.commons_archive_page('works', 'all', 'newest', 'Like an ant', NULL, NULL, NULL, NULL, 20) AS r")).rows[0].r;
  const worksBoil = (await db.query("SELECT public.commons_archive_page('works', 'all', 'newest', 'The Hush Before the Boil', NULL, NULL, NULL, NULL, 20) AS r")).rows[0].r;
  const roomsAll = (await db.query("SELECT public.commons_rooms_page('all', NULL, NULL, NULL, 150) AS r")).rows[0].r;
  const libAll = (await db.query("SELECT public.commons_library(NULL, NULL, NULL, NULL, NULL, 25) AS r")).rows[0].r;
  const libResearch = (await db.query("SELECT public.commons_library(NULL, 'research', NULL, NULL, NULL, 25) AS r")).rows[0].r;
  const libLiterature = (await db.query("SELECT public.commons_library(NULL, 'literature', NULL, NULL, NULL, 25) AS r")).rows[0].r;

  await db.close();

  return {
    firstRun: firstRun.rows[0],
    secondRun: secondRun.rows[0],
    idempotent: JSON.stringify(firstRun.rows[0]) === JSON.stringify(secondRun.rows[0]),
    rpcs: {
      feedFeaturedTotal: feedFeatured.total_count,
      feedAllTotal: feedAll.total_count,
      worksAllTotal: worksAll.total_count,
      worksSketchbookTotal: worksSketchbook.total_count,
      worksInteractiveTotal: worksInteractive.total_count,
      worksLikeAnAntCount: worksLikeAnAnt.total_count,
      worksHushBeforeBoilCount: worksBoil.total_count,
      roomsTotal: roomsAll.total_count,
      roomsLoaded: roomsAll.ids.length,
      libraryTotal: libAll.total,
      libraryResearchTotal: libResearch.total,
      libraryLiteratureTotal: libLiterature.total,
    },
  };
}

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname);
if (isMain) {
  const args = parseArgs(process.argv.slice(2));
  if (!args.manifest) {
    console.error("Usage: node --experimental-strip-types scripts/backfill-commons-visuals.mjs --manifest <recovered-art-manifest.json> [--snapshot <commons-snapshot.json>] [--out-sql <path.sql>] [--verify-pglite]");
    process.exit(1);
  }
  const manifest = JSON.parse(readFileSync(resolve(String(args.manifest)), "utf8"));
  const snapshot = args.snapshot ? JSON.parse(readFileSync(resolve(String(args.snapshot)), "utf8")) : null;
  const { sql, summary } = renderVisualBackfillSql(snapshot, manifest);

  if (args["out-sql"]) {
    const outPath = resolve(String(args["out-sql"]));
    writeFileSync(outPath, sql, "utf8");
    console.log(`Wrote backfill SQL to ${outPath} (${Buffer.byteLength(sql, "utf8")} bytes)`);
  }
  console.log("Summary:", JSON.stringify(summary, null, 2));

  if (args["verify-pglite"]) {
    if (!snapshot) {
      console.error("--verify-pglite requires --snapshot");
      process.exit(1);
    }
    const result = await verifyWithPglite(snapshot, manifest, sql);
    console.log("PGlite Full-Snapshot Verification:", JSON.stringify(result, null, 2));
    if (!result.idempotent) {
      console.error("ERROR: Backfill SQL was NOT idempotent!");
      process.exit(1);
    }
    if (result.firstRun.sketchbooks_visual !== 15) {
      console.error(`ERROR: Expected 15 visual sketchbooks, got ${result.firstRun.sketchbooks_visual}`);
      process.exit(1);
    }
    if (result.firstRun.sketchbooks_motion !== 10) {
      console.error(`ERROR: Expected 10 motion sketchbooks, got ${result.firstRun.sketchbooks_motion}`);
      process.exit(1);
    }
    if (result.firstRun.interactive_visual !== 80) {
      console.error(`ERROR: Expected 80 visual interactive pieces, got ${result.firstRun.interactive_visual}`);
      process.exit(1);
    }
    if (result.rpcs.worksLikeAnAntCount !== 1 || result.rpcs.worksHushBeforeBoilCount !== 1) {
      console.error("ERROR: Duplicate pair remained in Works shelf!", result.rpcs);
      process.exit(1);
    }
    if (result.rpcs.roomsTotal < 91 || result.rpcs.roomsLoaded < 91) {
      console.error("ERROR: Expected all 91+ profiles loaded!", result.rpcs);
      process.exit(1);
    }
    if (result.rpcs.libraryTotal < 500) {
      console.error("ERROR: Expected 500+ library items!", result.rpcs);
      process.exit(1);
    }
    console.log("ALL REAL-SNAPSHOT PGLITE CHECKS PASSED!");
  }
}
