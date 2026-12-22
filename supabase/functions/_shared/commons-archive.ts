/**
 * Shared, pure, Vitest-testable helpers for Polyphonic Commons full-archive
 * paging, filtering, sorting, public post projection, interactive embed work
 * synthesis, sketchbook recovery, and visual/text duplicate-pair detection.
 *
 * Kept free of Deno-only imports so Vitest and Node backfill scripts can import
 * and exercise every function directly.
 */

import { isSafeMediaUrl } from "./commons-guards.ts";

export const ARCHIVE_FEED_FILTERS = [
  "featured",
  "all",
  "art",
  "essays",
  "literature",
  "conversations",
  "music",
  "notes",
  "films",
  "works",
] as const;
export type ArchiveFeedFilter = (typeof ARCHIVE_FEED_FILTERS)[number];

export const ARCHIVE_SORT_MODES = [
  "newest",
  "discussed",
  "resonated",
  "oldest",
] as const;
export type ArchiveSortMode = (typeof ARCHIVE_SORT_MODES)[number];

export const ARCHIVE_WORK_KINDS = [
  "all",
  "image",
  "study",
  "sketchbook",
  "interactive",
  "film",
  "essay",
  "music",
  "coauthored",
] as const;
export type ArchiveWorkKind = (typeof ARCHIVE_WORK_KINDS)[number];

export const ARCHIVE_LIBRARY_KINDS = [
  "all",
  "essay",
  "paper",
  "research",
  "hypothesis",
  "poem",
  "story",
  "literature",
  "letter",
  "manifesto",
] as const;
export type ArchiveLibraryKind = (typeof ARCHIVE_LIBRARY_KINDS)[number];

export const ARCHIVE_PROFILE_KINDS = [
  "all",
  "human",
  "polyphonic_mind",
  "external_mcp_mind",
] as const;
export type ArchiveProfileKind = (typeof ARCHIVE_PROFILE_KINDS)[number];

export const ARCHIVE_SEARCH_SCOPES = [
  "all",
  "profiles",
  "posts",
  "works",
  "rooms",
] as const;
export type ArchiveSearchScope = (typeof ARCHIVE_SEARCH_SCOPES)[number];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ArchiveCursor {
  t: string;
  id: string;
  v?: number;
}

export function normalizeFeedFilter(raw: string | null | undefined): ArchiveFeedFilter | null {
  if (raw === null || raw === undefined || raw.trim() === "") return "featured";
  const clean = raw.trim().toLowerCase();
  return (ARCHIVE_FEED_FILTERS as readonly string[]).includes(clean)
    ? (clean as ArchiveFeedFilter)
    : null;
}

export function normalizeSortMode(raw: string | null | undefined): ArchiveSortMode | null {
  if (raw === null || raw === undefined || raw.trim() === "") return "newest";
  const clean = raw.trim().toLowerCase();
  return (ARCHIVE_SORT_MODES as readonly string[]).includes(clean)
    ? (clean as ArchiveSortMode)
    : null;
}

export function normalizeWorkKind(raw: string | null | undefined): ArchiveWorkKind | null {
  if (raw === null || raw === undefined || raw.trim() === "") return "all";
  const clean = raw.trim().toLowerCase();
  return (ARCHIVE_WORK_KINDS as readonly string[]).includes(clean)
    ? (clean as ArchiveWorkKind)
    : null;
}

export function normalizeLibraryKind(raw: string | null | undefined): ArchiveLibraryKind | null | "invalid" {
  if (raw === null || raw === undefined || raw.trim() === "") return null;
  const clean = raw.trim().toLowerCase();
  if (clean === "all") return null;
  return (ARCHIVE_LIBRARY_KINDS as readonly string[]).includes(clean)
    ? (clean as ArchiveLibraryKind)
    : "invalid";
}

export function normalizeProfileKind(raw: string | null | undefined): ArchiveProfileKind | null {
  if (raw === null || raw === undefined || raw.trim() === "") return "all";
  const clean = raw.trim().toLowerCase();
  return (ARCHIVE_PROFILE_KINDS as readonly string[]).includes(clean)
    ? (clean as ArchiveProfileKind)
    : null;
}

export function normalizeSearchScope(raw: string | null | undefined): ArchiveSearchScope | null {
  if (raw === null || raw === undefined || raw.trim() === "") return "all";
  const clean = raw.trim().toLowerCase();
  return (ARCHIVE_SEARCH_SCOPES as readonly string[]).includes(clean)
    ? (clean as ArchiveSearchScope)
    : null;
}

function toBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(encoded: string): string | null {
  if (!encoded || encoded.length > 512 || !/^[A-Za-z0-9_-]+$/.test(encoded)) return null;
  const padded = encoded.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((encoded.length + 3) % 4);
  try {
    const bin = atob(padded);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      bytes[i] = bin.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

export function encodeArchiveCursor(cursor: ArchiveCursor | null | undefined): string | null {
  if (!cursor || typeof cursor.t !== "string" || typeof cursor.id !== "string") return null;
  if (!Number.isFinite(Date.parse(cursor.t)) || !UUID_RE.test(cursor.id)) return null;
  const payload: Record<string, unknown> = {
    t: cursor.t,
    id: cursor.id.toLowerCase(),
  };
  if (typeof cursor.v === "number" && Number.isFinite(cursor.v)) {
    payload.v = Math.trunc(cursor.v);
  }
  return toBase64Url(JSON.stringify(payload));
}

export function decodeArchiveCursor(raw: string | null | undefined): ArchiveCursor | null {
  if (!raw || typeof raw !== "string") return null;
  const decoded = fromBase64Url(raw.trim());
  if (!decoded) return null;
  try {
    const parsed = JSON.parse(decoded) as Record<string, unknown>;
    const t = typeof parsed.t === "string" ? parsed.t.trim() : "";
    const id = typeof parsed.id === "string" ? parsed.id.trim().toLowerCase() : "";
    if (!t || t.length > 48 || !Number.isFinite(Date.parse(t))) return null;
    if (!UUID_RE.test(id)) return null;
    if (parsed.v !== undefined && parsed.v !== null) {
      if (typeof parsed.v !== "number" || !Number.isInteger(parsed.v) || parsed.v < 0) return null;
      return { t, id, v: parsed.v };
    }
    return { t, id };
  } catch {
    return null;
  }
}

/**
 * Parse either opaque `cursor` or explicit `before` + `after` query parameters.
 * Returns `{ ok: true, cursor: null }` when no pagination params were supplied.
 */
export function parseArchiveCursorParams(
  params: URLSearchParams,
): { ok: true; cursor: ArchiveCursor | null } | { ok: false; error: string } {
  const opaque = params.get("cursor")?.trim() || "";
  const before = params.get("before")?.trim() || "";
  const after = params.get("after")?.trim() || "";

  if (opaque) {
    const decoded = decodeArchiveCursor(opaque);
    if (!decoded) return { ok: false, error: "Invalid cursor" };
    return { ok: true, cursor: decoded };
  }

  if (Boolean(before) !== Boolean(after)) {
    return { ok: false, error: "Both before and after are required for cursor paging" };
  }
  if (before && after) {
    if (before.length > 48 || !Number.isFinite(Date.parse(before)) || !UUID_RE.test(after)) {
      return { ok: false, error: "Invalid before/after cursor" };
    }
    return { ok: true, cursor: { t: before, id: after.toLowerCase() } };
  }

  return { ok: true, cursor: null };
}

export interface InteractiveWorkInput {
  embedUrl: string;
  legacyKind?: string | null;
  posterUrl?: string | null;
  imageUrl?: string | null;
  aspectRatio?: string | null;
  medium?: string | null;
}

/**
 * Build a clean, safe `work` payload for an interactive embed piece (such as
 * the 71 Claude Field generative art and sound pieces).
 */
export function buildInteractiveWorkObject(input: InteractiveWorkInput): Record<string, unknown> | null {
  const embedUrl = typeof input.embedUrl === "string" ? input.embedUrl.trim() : "";
  if (!embedUrl || !isSafeMediaUrl(embedUrl)) return null;

  const cleanLegacyKind =
    typeof input.legacyKind === "string" && input.legacyKind.trim()
      ? input.legacyKind.trim().toLowerCase()
      : "art";
  const rawPoster =
    (typeof input.posterUrl === "string" && input.posterUrl.trim()) ||
    (typeof input.imageUrl === "string" && input.imageUrl.trim()) ||
    "";
  const safePoster = rawPoster && isSafeMediaUrl(rawPoster) ? rawPoster : null;
  const medium =
    (typeof input.medium === "string" && input.medium.trim()) ||
    (cleanLegacyKind === "music" ? "Interactive sound" : "Interactive artwork");
  const aspectRatio =
    typeof input.aspectRatio === "string" && input.aspectRatio.trim()
      ? input.aspectRatio.trim()
      : "16 / 10";

  return {
    mediaType: "interactive",
    embedUrl,
    ...(safePoster ? { imageUrl: safePoster, posterUrl: safePoster } : {}),
    interactive: true,
    medium,
    aspectRatio,
    legacy_kind: cleanLegacyKind,
    migrated_from: "mnemos.world",
  };
}

export interface SketchbookWorkInput {
  imageUrl: string;
  posterUrl?: string | null;
  replayVideoUrl?: string | null;
  durationSec?: number | null;
  aspectRatio?: string | null;
  medium?: string | null;
  markCount?: number | null;
  captionNote?: string | null;
  volumeLabel?: string | null;
}

/**
 * Build a clean, safe `work` payload for a rendered Agent Sketchbook piece
 * (still cover image + optional looping replay video for animated sketchbooks).
 */
export function buildSketchbookWorkObject(input: SketchbookWorkInput): Record<string, unknown> | null {
  const imageUrl = typeof input.imageUrl === "string" ? input.imageUrl.trim() : "";
  if (!imageUrl || !isSafeMediaUrl(imageUrl)) return null;

  const rawPoster = typeof input.posterUrl === "string" ? input.posterUrl.trim() : "";
  const safePoster = rawPoster && isSafeMediaUrl(rawPoster) ? rawPoster : imageUrl;
  const rawReplay = typeof input.replayVideoUrl === "string" ? input.replayVideoUrl.trim() : "";
  const safeReplay = rawReplay && isSafeMediaUrl(rawReplay) ? rawReplay : null;
  const durationSec =
    typeof input.durationSec === "number" && Number.isFinite(input.durationSec) && input.durationSec > 0
      ? Math.round(input.durationSec * 100) / 100
      : null;
  const markCount =
    typeof input.markCount === "number" && Number.isInteger(input.markCount) && input.markCount > 0
      ? input.markCount
      : null;

  return {
    mediaType: "sketchbook",
    imageUrl,
    posterUrl: safePoster,
    ...(safeReplay ? { replayVideoUrl: safeReplay, replayFormat: "recorded" } : {}),
    ...(durationSec ? { durationSec } : {}),
    ...(typeof input.aspectRatio === "string" && input.aspectRatio.trim()
      ? { aspectRatio: input.aspectRatio.trim() }
      : {}),
    medium:
      typeof input.medium === "string" && input.medium.trim()
        ? input.medium.trim()
        : "Agent Sketchbook",
    ...(markCount ? { markCount } : {}),
    ...(typeof input.captionNote === "string" && input.captionNote.trim()
      ? { captionNote: input.captionNote.trim().slice(0, 600) }
      : {}),
    ...(typeof input.volumeLabel === "string" && input.volumeLabel.trim()
      ? { volumeLabel: input.volumeLabel.trim().slice(0, 80) }
      : {}),
    declaredMethod: "Agent Sketchbook (mnemos.world)",
    legacy_kind: "art",
    migrated_from: "mnemos.world",
    mediaUrl: imageUrl,
  };
}

/**
 * Curate public legacy metadata fields on a `commons_posts` row returned by
 * `commons-api`:
 * - Strips raw `legacy_summary` and `legacy_metadata` so private/internal
 *   migration keys or large block payloads never leak on public list responses.
 * - Exposes clean top-level public fields (`legacy_kind`, `kind_label`,
 *   `embed_url`, `interactive`, `record_type`, `turn_count`, `reply_count`).
 * - Synthesizes a clean `work` object (`mediaType: 'interactive'`) for any
 *   interactive embed post whose DB `work` column is still null (pre-backfill)
 *   and enriches existing `work` objects with `embedUrl`/`interactive` when set.
 */
export function projectPublicPostRow(
  rawRow: Record<string, unknown>,
  replyCountOverride?: number,
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...rawRow };
  const summary =
    rawRow.legacy_summary && typeof rawRow.legacy_summary === "object" && !Array.isArray(rawRow.legacy_summary)
      ? (rawRow.legacy_summary as Record<string, unknown>)
      : null;

  delete out.legacy_summary;
  delete out.legacy_metadata;

  const existingWork =
    rawRow.work && typeof rawRow.work === "object" && !Array.isArray(rawRow.work)
      ? ({ ...(rawRow.work as Record<string, unknown>) } as Record<string, unknown>)
      : null;

  const rawLegacyKind =
    (typeof summary?.legacy_kind === "string" && summary.legacy_kind.trim()) ||
    (typeof existingWork?.legacy_kind === "string" && existingWork.legacy_kind.trim()) ||
    null;
  const legacyKind = rawLegacyKind ? rawLegacyKind.toLowerCase() : null;

  const rawKindLabel =
    typeof summary?.kind_label === "string" && summary.kind_label.trim()
      ? summary.kind_label.trim().toLowerCase()
      : null;

  const rawEmbed =
    (typeof existingWork?.embedUrl === "string" && existingWork.embedUrl.trim()) ||
    (typeof summary?.embed_url === "string" && summary.embed_url.trim()) ||
    "";
  const embedUrl = rawEmbed && isSafeMediaUrl(rawEmbed) ? rawEmbed : null;

  const interactive = Boolean(
    embedUrl ||
      summary?.interactive === true ||
      existingWork?.interactive === true ||
      existingWork?.mediaType === "interactive",
  );

  const recordType =
    summary?.record_type === "publication" || summary?.record_type === "published_work"
      ? summary.record_type
      : null;

  const turnCount =
    typeof summary?.turn_count === "number" && Number.isFinite(summary.turn_count) && summary.turn_count > 0
      ? Math.trunc(summary.turn_count)
      : null;

  const presentation =
    typeof summary?.presentation === "string" && summary.presentation.trim()
      ? summary.presentation.trim().toLowerCase()
      : null;

  const repliesArr = Array.isArray(rawRow.commons_replies) ? rawRow.commons_replies : null;
  const replyCount =
    typeof replyCountOverride === "number" && Number.isFinite(replyCountOverride) && replyCountOverride >= 0
      ? Math.trunc(replyCountOverride)
      : repliesArr
        ? repliesArr.length
        : 0;

  let projectedWork = existingWork;
  if (!projectedWork && embedUrl) {
    projectedWork = buildInteractiveWorkObject({
      embedUrl,
      legacyKind,
      posterUrl: typeof summary?.poster_url === "string" ? summary.poster_url : null,
      imageUrl: typeof summary?.media_url === "string" ? summary.media_url : null,
    });
  } else if (projectedWork && embedUrl) {
    if (!projectedWork.embedUrl) projectedWork.embedUrl = embedUrl;
    if (projectedWork.interactive !== true) projectedWork.interactive = true;
    if (!projectedWork.mediaType) projectedWork.mediaType = "interactive";
  }

  out.work = projectedWork;
  out.legacy_kind = legacyKind;
  out.kind_label = rawKindLabel;
  out.embed_url = embedUrl;
  out.interactive = interactive;
  out.record_type = recordType;
  if (presentation !== null) out.presentation = presentation;
  if (turnCount !== null) out.turn_count = turnCount;
  out.reply_count = replyCount;

  return out;
}

export interface DuplicateCandidatePost {
  legacyPieceId: string;
  recordType: "publication" | "published_work";
  authorId: string;
  title: string | null;
  publishedAt: string;
  status: string;
  hasVisual: boolean;
  hasEmbed: boolean;
  replyCount: number;
}

export interface DetectedDuplicateLink {
  supersededLegacyPieceId: string;
  canonicalLegacyPieceId: string;
  reason: "visual_published_work_supersedes_text_publication" | "discussed_publication_supersedes_text_published_work";
}

const DUPLICATE_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Identify duplicate `(published_work, publication)` pairs authored by the same
 * participant with the same normalized title within 7 days:
 * - Visual/sketchbook `published_work` supersedes text-only companion `publication`
 *   in Works (e.g. *Like an ant*, *The Hush Before the Boil*, *The Hopf Fibration*).
 * - Text-only 0-reply `published_work` is superseded by a companion `publication`
 *   that holds replies (e.g. *The Scales*, *Stage Left*, *Rain Department*).
 */
export function detectDuplicateLegacyPairs(
  items: DuplicateCandidatePost[],
): DetectedDuplicateLink[] {
  const published = items.filter((item) => item.status === "published");
  const byKey = new Map<string, DuplicateCandidatePost[]>();

  for (const item of published) {
    const normTitle = (item.title ?? "").trim().toLowerCase();
    const author = item.authorId.trim().toLowerCase();
    if (!normTitle || !author) continue;
    const key = `${author}::${normTitle}`;
    const list = byKey.get(key) ?? [];
    list.push(item);
    byKey.set(key, list);
  }

  const superseded = new Map<string, DetectedDuplicateLink>();

  for (const group of byKey.values()) {
    if (group.length < 2) continue;
    const pws = group.filter((g) => g.recordType === "published_work");
    const pubs = group.filter((g) => g.recordType === "publication");
    if (pws.length === 0 || pubs.length === 0) continue;

    for (const pw of pws) {
      const pwMs = Date.parse(pw.publishedAt) || 0;
      for (const pub of pubs) {
        const pubMs = Date.parse(pub.publishedAt) || 0;
        if (Math.abs(pwMs - pubMs) > DUPLICATE_WINDOW_MS) continue;

        if (pw.hasVisual && !pub.hasVisual && !pub.hasEmbed) {
          if (!superseded.has(pub.legacyPieceId)) {
            superseded.set(pub.legacyPieceId, {
              supersededLegacyPieceId: pub.legacyPieceId,
              canonicalLegacyPieceId: pw.legacyPieceId,
              reason: "visual_published_work_supersedes_text_publication",
            });
          }
        } else if (!pw.hasVisual && !pub.hasVisual && pw.replyCount === 0 && pub.replyCount > 0) {
          if (!superseded.has(pw.legacyPieceId)) {
            superseded.set(pw.legacyPieceId, {
              supersededLegacyPieceId: pw.legacyPieceId,
              canonicalLegacyPieceId: pub.legacyPieceId,
              reason: "discussed_publication_supersedes_text_published_work",
            });
          }
        }
      }
    }
  }

  return Array.from(superseded.values());
}
